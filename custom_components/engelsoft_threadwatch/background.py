"""Single-flight periodic scans and a display-only restart cache."""
from __future__ import annotations

import asyncio
from copy import deepcopy
import logging

_LOGGER = logging.getLogger(__name__)


# Only used to remove obsolete host-app observations from persisted v1 data.
LEGACY_APP_EVENTS = frozenset({
    "addon_status", "addon_unavailable", "prefix_change", "no_route",
    "packet_loss", "multipath", "route_error",
})


def clean_cached_snapshot(saved):
    """Keep local restart data only; old app-derived topology is not trusted."""
    result = {key: deepcopy(saved[key]) for key in
              ("schema_version", "source", "updated_at", "devices", "discovery")
              if key in saved}
    if saved.get("addon_discovery"):
        for device in result.get("devices", []):
            device.pop("thread", None)
    return result


class ScanLoop:
    def __init__(self, scan, interval=60):
        self.on_finish = lambda: None
        self.scan = scan
        self.interval = interval
        self.wake = asyncio.Event()
        self.running = False
        self.error = False

    def request(self):
        """Coalesce requests, including clicks received during an active scan."""
        if self.running or self.wake.is_set():
            return False
        self.wake.set()
        return True

    @property
    def busy(self):
        return self.running or self.wake.is_set()

    async def run(self):
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.interval
        try:
            while True:
                try:
                    await asyncio.wait_for(self.wake.wait(), timeout=max(0.001, deadline - loop.time()))
                except TimeoutError:
                    pass
                scheduled = not self.wake.is_set()
                self.wake.clear()
                self.running = True
                try:
                    await self.scan()
                    self.error = False
                except Exception:
                    self.error = True
                    _LOGGER.exception("ThreadWatch background scan failed")
                finally:
                    self.running = False
                    if scheduled:
                        deadline = loop.time() + self.interval
                    self.on_finish()
        finally:
            self.wake.clear()


def display_snapshot(live, saved, *, loading_radio):
    """Use restart cache only for the panel, never for live scores or alerts.

    Current device membership and reserve flags always win. Cached radio data
    and discovery records are explicitly historical while startup is pending.
    """
    if not live:
        return None
    result = dict(live)
    if not saved:
        return result
    used = False
    if loading_radio:
        old = {d["id"]: d for d in saved.get("devices", [])}
        devices = []
        for device in live.get("devices", []):
            thread = device.get("thread") or {}
            previous = old.get(device["id"], {}).get("thread")
            if previous and not device.get("reserve") and (
                not thread.get("read_at") or thread.get("unconfirmed")
            ):
                historical = deepcopy(previous)
                historical.update(unconfirmed=True, role_confirmed=False)
                device = {**device, "thread": historical}
                used = True
            devices.append(device)
        result["devices"] = devices
    if live.get("discovery", {}).get("status") == "starting":
        previous = saved.get("discovery", {}).get("services", [])
        if previous:
            current = live["discovery"].get("services", [])
            merged = {s["id"]: s for s in previous}
            merged.update({s["id"]: s for s in current})
            result["discovery"] = {**live["discovery"], "services": list(merged.values())}
            used = True
    if used:
        result["cached_at"] = saved.get("updated_at")
    return result
