"""Persistent, explicit monitoring exclusions (never changes Matter state)."""
from copy import deepcopy


class ReserveRoster:
    def __init__(self, saved=None):
        self.entries = {
            key: deepcopy(value)
            for key, value in (saved.items() if isinstance(saved, dict) else ())
            if isinstance(key, str) and isinstance(value, dict)
            and isinstance(value.get("waiting"), bool)
        }

    def set(self, device, reserve):
        """Return whether the administrator changed membership."""
        key = device["id"]
        if reserve:
            if key in self.entries:
                return False
            self.entries[key] = {"waiting": device["status"] in ("offline", "unknown")}
            if device.get("thread"):
                self.entries[key]["thread"] = deepcopy(device["thread"])
            return True
        return self.entries.pop(key, None) is not None

    def apply(self, devices):
        """Only a manual action changes membership."""
        active, bench, returned = [], [], []
        for device in devices:
            key = device["id"]
            device.pop("reserve", None)
            device.pop("reserve_returned", None)
            entry = self.entries.get(key)
            if entry is None:
                active.append(device)
                continue
            if device["status"] == "offline":
                entry["waiting"] = True
            if entry["waiting"] and device["status"] in ("online", "partial"):
                device["reserve_returned"] = True
                returned.append(device)
            # Retain the last measured diagnostics across restarts. A cached
            # measurement is marked unconfirmed and never feeds the live graph.
            thread = device.get("thread")
            if thread and (not thread.get("unconfirmed") or "thread" not in entry):
                entry["thread"] = deepcopy(thread)
            if entry.get("thread"):
                device["thread"] = deepcopy(entry["thread"])
                device["thread"]["unconfirmed"] = True
                device["thread"]["role_confirmed"] = False
            device["reserve"] = True
            bench.append(device)
        return active, bench, returned
