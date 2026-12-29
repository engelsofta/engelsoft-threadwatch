"""Passive Matter flow observations. No probes, payloads or packet logs."""
from __future__ import annotations

import asyncio
from base64 import b64decode
from collections import defaultdict, deque
import ctypes
from ipaddress import IPv6Address
import socket
import struct
import sys
import time

WINDOW = 600
REPLY = 30
PORT = 5540


def thread_addresses(attributes):
    for interface in attributes.get("0/51/0") or ():
        if not isinstance(interface, dict):
            continue
        if interface.get("type", interface.get("7", interface.get(7))) != 4:
            continue
        for address in interface.get("IPv6Addresses", interface.get("6", interface.get(6))) or ():
            try:
                if isinstance(address, str):
                    address = IPv6Address(address).packed if ":" in address else b64decode(address, validate=True)
                if isinstance(address, (bytes, list)) and len(address) == 16:
                    ip = IPv6Address(bytes(address))
                    if not (ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_loopback):
                        yield ip.packed
            except (TypeError, ValueError):
                continue


def arp_cache():
    """Only read the existing neighbor cache. Never resolve a host actively."""
    result = defaultdict(set)
    try:
        with open("/proc/net/arp", encoding="ascii") as table:
            for line in table:
                fields = line.split()
                if len(fields) == 6 and fields[2] == "0x2":
                    mac = bytes.fromhex(fields[3].replace(":", ""))
                    if len(mac) == 6 and any(mac):
                        result[fields[0]].add(mac)
    except (OSError, ValueError):
        return {}
    return result


def router_macs(services, arp):
    """Match only unambiguous advertised EUI-64 or cached IPv4 neighbors."""
    candidates = defaultdict(set)
    for service in services:
        if service["kind"] != "border_router":
            continue
        for address in service.get("addresses", []):
            for mac in arp.get(address, ()):
                candidates[mac].add(service["id"])
            try:
                iid = IPv6Address(address).packed[8:]
            except ValueError:
                continue
            if iid[3:5] == b"\xff\xfe":
                mac = bytes([iid[0] ^ 2]) + iid[1:3] + iid[5:]
                candidates[mac].add(service["id"])
    return {mac: next(iter(ids)) for mac, ids in candidates.items() if len(ids) == 1}


# Classic Linux socket filter: Ethernet, IPv6, direct UDP and port 5540.
# The kernel delivers at most 14 + 40 + 8 bytes, never Matter contents.
FILTER = (
    (0x28, 0, 0, 12), (0x15, 0, 7, 0x86DD),
    (0x30, 0, 0, 20), (0x15, 0, 5, 17),
    (0x28, 0, 0, 54), (0x15, 2, 0, PORT),
    (0x28, 0, 0, 56), (0x15, 0, 1, PORT),
    (0x06, 0, 0, 62), (0x06, 0, 0, 0),
)


def open_monitor():
    program = ctypes.create_string_buffer(b"".join(struct.pack("HBBI", *row) for row in FILTER))
    option = struct.pack("@HP", len(FILTER), ctypes.addressof(program))
    sock = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(3))
    try:
        sock.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_ATTACH_FILTER", 26), option)
        sock.setblocking(False)
    except BaseException:
        sock.close()
        raise
    return sock


class BorderActivity:
    def __init__(self):
        self.state = "disabled"
        self.sock = None
        self.macs = {}
        self.devices = {}
        self.events = deque(maxlen=1024)
        self.pending = {}
        self.incoming = {}
        self.arp = {}
        self.next_arp = 0

    async def start(self, hass):
        if sys.platform != "linux" or not hasattr(socket, "AF_PACKET"):
            self.state = "unsupported"
            return
        try:
            self.sock = await hass.async_add_executor_job(open_monitor)
            asyncio.get_running_loop().add_reader(self.sock.fileno(), self._consume)
            self.state = "listening"
        except (OSError, NotImplementedError, AttributeError) as err:
            self.close()
            self.state = "permission" if isinstance(err, PermissionError) else "unsupported"

    def close(self):
        if self.sock is not None:
            asyncio.get_running_loop().remove_reader(self.sock.fileno())
            self.sock.close()
            self.sock = None
        self.state = "disabled"
        self.pending.clear()
        self.incoming.clear()
        self.events.clear()

    def _consume(self):
        try:
            for _ in range(32):
                data, addr = self.sock.recvfrom(62)
                if addr[2] in (0, 4) and addr[3] == 1:
                    self.observe(data, addr[2] == 4, time.time())
        except BlockingIOError:
            pass
        except OSError:
            self.close()
            self.state = "unsupported"

    def observe(self, frame, outgoing, now):
        if len(frame) != 62 or frame[12:14] != b"\x86\xdd" or frame[20] != 17:
            return
        src, dst = frame[22:38], frame[38:54]
        sport, dport = struct.unpack_from("!HH", frame, 54)
        remote = dst if outgoing else src
        device = self.devices.get(remote)
        if not device or (dport if outgoing else sport) != PORT:
            return
        router = self.macs.get(frame[:6] if outgoing else frame[6:12])
        flow = (src, sport, dst) if outgoing else (dst, dport, src)
        if outgoing:
            if not router:
                self.pending.pop(flow, None)
                return
            # A local ACK immediately after an unsolicited report is not a request.
            if 0 <= now - self.incoming.get(flow, -10) < 2:
                return
            previous = self.pending.get(flow)
            if previous and previous[1] == router and 0 <= now - previous[0] < REPLY:
                return
            if len(self.pending) >= 256:
                self.pending.pop(next(iter(self.pending)))
            self.pending[flow] = (now, router, device)
            self.events.append((now, router, device, "tx", None))
        else:
            if len(self.incoming) >= 256:
                self.incoming.pop(next(iter(self.incoming)))
            self.incoming[flow] = now
            if router:
                self.events.append((now, router, device, "rx", None))
            request = self.pending.pop(flow, None)
            if request and request[2] == device and 0 <= now - request[0] <= REPLY:
                self.events.append((now, request[1], device, "reply", router))

    async def update(self, hass, services, sources, reserve):
        now = time.time()
        if self.state == "listening":
            if now >= self.next_arp:
                self.arp = await hass.async_add_executor_job(arp_cache)
                self.next_arp = now + 300
            self.macs = router_macs(services, self.arp)
            addresses = defaultdict(set)
            for device, (_, _, attrs) in sources.items():
                for ip in thread_addresses(attrs):
                    addresses[ip].add(device)
            self.devices = {ip: next(iter(ids)) for ip, ids in addresses.items()
                            if len(ids) == 1 and not ids.intersection(reserve)}
            self.incoming = {k: v for k, v in self.incoming.items() if 0 <= now-v < 2}
            self.pending = {k: v for k, v in self.pending.items()
                            if 0 <= now - v[0] <= REPLY and self.devices.get(k[2]) == v[2]}
            self.events = deque((e for e in self.events if 0 <= now-e[0] < WINDOW
                                 and e[2] not in reserve), maxlen=1024)
        names = {s["id"]: s["name"] for s in services if s["kind"] == "border_router"}
        return [dict(s, activity=self.summary(s["id"], now, names))
                if s["kind"] == "border_router" else s for s in services]

    def summary(self, router, now, names=None):
        if self.state != "listening":
            return {"state": self.state}
        if router not in self.macs.values():
            return {"state": "unmapped"}
        if not self.devices:
            return {"state": "no_targets"}
        records = [e for e in self.events if e[1] == router and 0 <= now-e[0] < WINDOW]
        sent = [e for e in records if e[3] == "tx"]
        replies = [e for e in records if e[3] == "reply"]
        received = [e for e in records if e[3] == "rx"]
        last = replies[-1][0] if replies else 0
        missed = [e for e in sent if e[0] > last and now-e[0] > REPLY]
        if len(missed) >= 3 and len({e[2] for e in missed}) >= 2:
            state = "quiet"
        elif replies:
            state = "exchange"
        elif received:
            state = "incoming"
        elif sent:
            state = "sent"
        else:
            state = "idle"
        return {"state": state, "tx": len(sent), "rx": len(received),
                "replies": len(replies), "last": int(last) if replies else None,
                "via": (names or {}).get(replies[-1][4]) if replies else None,
                "other": sum(1 for e in replies if e[4] and e[4] != router)}
