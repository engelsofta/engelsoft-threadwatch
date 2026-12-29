"""Synthetic Ethernet headers only; no network access."""
import asyncio
from base64 import b64encode
from ipaddress import IPv6Address
from pathlib import Path
import struct
import sys
import unittest
from unittest.mock import patch
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] /
                       "custom_components" / "engelsoft_threadwatch"))
from border_activity import BorderActivity, FILTER, router_macs, thread_addresses

A, B = bytes.fromhex("021122334455"), bytes.fromhex("021122334466")
HA = IPv6Address("fd01::1").packed
ONE, TWO = (IPv6Address("fd02::" + n).packed for n in ("1", "2"))


def header(mac, peer, outgoing=True, port=5540):
    data = bytearray(62)
    data[12:14] = bytes.fromhex("86dd")
    data[20] = 17
    data[:12] = mac + bytes(6) if outgoing else bytes(6) + mac
    data[22:54] = HA + peer if outgoing else peer + HA
    data[54:58] = struct.pack("!HH", 50501, port) if outgoing else struct.pack("!HH", port, 50501)
    return bytes(data)


def filter_result(data):
    pc = 0
    while True:
        op, yes, no, k = FILTER[pc]
        if op == 6:
            return k
        if op == 0x15:
            pc += yes if value == k else no
        else:
            value = int.from_bytes(data[k:k+(2 if op == 0x28 else 1)], "big")
        pc += 1


class BorderTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.b = BorderActivity()
        self.b.state = "listening"
        self.b.macs = {A: "A", B: "B"}
        self.b.devices = {ONE: "one", TWO: "two"}

    def test_header_filter(self):
        for outbound in (True, False):
            self.assertEqual(filter_result(header(A, ONE, outbound)), 62)
            self.assertEqual(filter_result(header(A, ONE, outbound, 5000)), 0)
        data = bytearray(header(A, ONE))
        data[20] = 6
        self.assertEqual(filter_result(data), 0)

    def test_asymmetric_and_expiry(self):
        self.b.observe(header(A, ONE), True, 100)
        self.b.observe(header(B, TWO, False), False, 101)
        self.assertEqual(self.b.summary("A", 102)["state"], "sent")
        self.b.observe(header(B, ONE, False), False, 103)
        self.assertEqual(self.b.summary("A", 104)["other"], 1)
        self.assertEqual(self.b.summary("A", 104)["state"], "exchange")
        self.assertEqual(self.b.summary("B", 104)["state"], "incoming")
        self.b.observe(header(B, ONE), True, 104)
        self.assertEqual(self.b.summary("B", 105)["tx"], 0)
        self.assertEqual(self.b.summary("A", 704)["state"], "idle")

    def test_retries_and_independent_targets(self):
        for t in (10, 11, 12, 50, 90):
            self.b.observe(header(A, ONE), True, t)
        self.assertEqual(self.b.summary("A", 125)["state"], "sent")
        self.b.observe(header(A, TWO), True, 130)
        self.assertEqual(self.b.summary("A", 165)["state"], "quiet")
        self.b.observe(header(A, TWO), True, 170)
        self.b.observe(header(A, TWO, False), False, 171)
        self.assertEqual(self.b.summary("A", 172)["state"], "exchange")

    def test_mapping(self):
        service = dict(id="a", kind="border_router", addresses=["fd00::11:22ff:fe33:4455"])
        self.assertEqual(router_macs([service], {}), {A: "a"})
        self.assertFalse(router_macs([service, dict(service, id="b")], {}))
        self.assertEqual(list(thread_addresses({"0/51/0": [{"7": 4, "6": [
            b64encode(ONE).decode(), "fe80::1", "bad"]}]})), [ONE])

    async def test_reserve_and_permissions(self):
        hass = SimpleNamespace(async_add_executor_job=asyncio.to_thread)
        self.b.observe(header(A, ONE), True, 10)
        self.b.next_arp = float("inf")
        with patch("border_activity.time.time", return_value=15):
            await self.b.update(hass, [], {"one": (None, None, {"0/51/0": [
                {"7": 4, "6": [ONE]}]})}, {"one"})
        self.assertFalse(self.b.devices or self.b.pending or self.b.events)
        with patch("border_activity.sys.platform", "linux"), patch(
                "border_activity.socket.AF_PACKET", 17, create=True), patch(
                "border_activity.open_monitor", side_effect=PermissionError()):
            await self.b.start(hass)
        self.assertEqual(self.b.summary("A", 20)["state"], "permission")
