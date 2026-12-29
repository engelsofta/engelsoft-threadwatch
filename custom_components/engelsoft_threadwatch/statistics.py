"""Bounded hourly observations, independent of dashboard polling."""
import time
from copy import deepcopy

from .radio_history import signal_value


class Statistics:
    def __init__(self):
        self.hours = {}
        self.previous = {}
        self.started = time.monotonic()
        self.stable_since = None
        self.settled = None
        self.signature = None

    def bucket(self):
        hour = int(time.time() // 3600)
        key = str(hour)
        if key not in self.hours:
            self.hours = {k: v for k, v in self.hours.items()
                          if k.isdecimal() and hour - 720 < int(k) <= hour}
        return self.hours.setdefault(key, {"devices": {}, "borders": {}})

    def snapshot(self):
        """Freeze only the open bucket. Closed hours are immutable."""
        hours = self.hours.copy()
        if hours:
            latest = max(hours, key=int)
            hours[latest] = deepcopy(hours[latest])
        return hours

    def event(self, event):
        device = event.get("device_id")
        if not device:
            return
        if event["kind"] == "hop_change":
            field = "moves"
        elif event["kind"] == "availability" and event["detail"].endswith("offline"):
            field = "losses"
        else:
            return
        row = self.bucket()["devices"].setdefault(device, {})
        row[field] = row.get(field, 0) + 1

    def observe(self, devices, services, radio, ready):
        bucket = self.bucket()
        bucket["radio"] = radio
        bucket.setdefault("start", int(time.time()))
        bucket["end"] = int(time.time())
        current = {}
        for device in devices:
            key = device["id"]
            thread = device.get("thread") or {}
            row = bucket["devices"].setdefault(key, {})
            if device.get("battery") is not None:
                row["battery"] = device["battery"]
            row["samples"] = row.get("samples", 0) + 1
            row["online"] = row.get("online", 0) + int(device["status"] == "online")
            last, role, previous_time = self.previous.get(key, (None, None, None))
            stamp = thread.get("read_at")
            if stamp and not thread.get("unconfirmed") and stamp != last:
                last = stamp
                links = [link for link in thread.get("links", [])
                         if not link.get("unconfirmed") and signal_value(link) is not None]
                parent = next((link for link in links if link.get("parent")), None)
                if links:
                    value = signal_value(parent) if parent else max(map(signal_value, links))
                    row["count"] = row.get("count", 0) + 1
                    row["sum"] = row.get("sum", 0) + value
                    row["square"] = row.get("square", 0) + value ** 2
                    row["min"] = min(row.get("min", value), value)
                    row["max"] = max(row.get("max", value), value)
                if thread.get("role_confirmed") or thread.get("end_role_confirmed"):
                    new_role = thread.get("role")
                    now = time.monotonic()
                    if role is not None and role != new_role:
                        row["roles"] = row.get("roles", 0) + 1
                    if previous_time is not None and now - previous_time <= 300 and role in (5, 6):
                        row["active"] = row.get("active", 0) + round(now - previous_time)
                    role, previous_time = new_role, now
            current[key] = (last, role, previous_time)
        self.previous = current
        for service in services:
            if service.get("kind") == "border_router":
                key = service["id"]
                bucket.setdefault("names", {})[key] = service.get("name", key)
                bucket["borders"][key] = bucket["borders"].get(key, 0) + 1
        bucket["samples"] = bucket.get("samples", 0) + 1
        signature = [(d["id"], d["status"], d.get("thread", {}).get("mesh_scope"),
                      d.get("thread", {}).get("parent_router"), d.get("thread", {}).get("role"))
                     for d in devices]
        if self.settled is None:
            now = time.monotonic()
            if not ready or not devices:
                self.stable_since = None
            elif signature != self.signature or self.stable_since is None:
                self.stable_since = now
            elif now - self.stable_since >= 300:
                self.settled = round(now - self.started)
            self.signature = signature
