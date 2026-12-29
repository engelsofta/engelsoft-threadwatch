"""Passive activity and a public subset of the Matter cache."""
from collections import defaultdict, deque
import time

from .thread_links import _field, _rows


def cached_details(attributes):
    # Never forward fabric keys, node identifiers or raw interface addresses.
    fields = {"reboots": "0/51/1", "detached": "0/53/14", "attach": "0/53/18",
              "changes": "0/53/21", "channel": "0/53/0", "pan": "0/53/3",
              "wifi_channel": "0/54/3", "wifi_rssi": "0/54/4"}
    result = {name: attributes[path] for name, path in fields.items()
              if type(attributes.get(path)) is int}
    for interface in _rows(attributes.get("0/51/0")):
        if _field(interface, "isOperational", 1):
            transport = {1: "Wi-Fi", 2: "Ethernet", 4: "Thread"}.get(_field(interface, "type", 7))
            if transport:
                result["transport"] = transport
                if transport == "Thread":
                    break
    systems = []
    for fabric in _rows(attributes.get("0/62/1")):
        label = _field(fabric, "label", 5)
        vendor = _field(fabric, "vendorID", 2)
        if isinstance(label, str) and label.strip():
            systems.append(label[:64])
        elif type(vendor) is int:
            systems.append(f"Vendor 0x{vendor:04X}")
    if systems:
        result["systems"] = systems
    for key, value in attributes.items():
        if str(key).endswith("/47/19") and isinstance(value, str):
            result["battery_type"] = value[:64]
    return result


class Activity:
    """Bounded per-second buckets. Publish individual events to open panels."""
    def __init__(self):
        self.buckets = defaultdict(lambda: deque(maxlen=3601))
        self.pending = {}
        self.listeners = set()

    def record(self, device, outbound=False, latency=None):
        second = int(time.time())
        rows = self.buckets[device]
        if not rows or rows[-1][0] != second:
            rows.append([second, 0, 0, 0, 0, None])
        row = rows[-1]
        row[1 if outbound else 2] += 1
        if latency is not None:
            row[3] += latency
            row[4] += 1
            row[5] = latency
        packet = dict(id=device, out=outbound, ms=latency, at=second)
        for listener in tuple(self.listeners):
            listener(packet)

    def command(self, device, entities, service, context):
        self.record(device, True)
        if context and service in ("turn_on", "turn_off", "toggle"):
            for entity in entities:
                self.pending[entity] = (time.monotonic(), context, service)

    def change(self, device, entity, value, context):
        latency = None
        pending = self.pending.get(entity)
        if pending:
            start, token, service = pending
            elapsed = time.monotonic() - start
            if elapsed > 10:
                self.pending.pop(entity)
            elif context == token and value in ("on", "off") and service in ("toggle", "turn_" + value):
                self.pending.pop(entity)
                latency = round(elapsed * 1000)
        self.record(device, latency=latency)

    def summary(self, device):
        rows = self.buckets.get(device)
        if not rows:
            return {}
        now = int(time.time())
        while rows and rows[0][0] <= now - 3600:
            rows.popleft()
        if not rows:
            return {}
        total = sum(r[4] for r in rows)
        return dict(tx=sum(r[1] for r in rows), rx=sum(r[2] for r in rows),
                    minute=sum(r[1]+r[2] for r in rows if r[0] > now-60),
                    recent=sum(r[1]+r[2] for r in rows if r[0] > now-600),
                    last=rows[-1][0], ms=next((r[5] for r in reversed(rows) if r[4]), None),
                    mean=round(sum(r[3] for r in rows)/total) if total else None)
