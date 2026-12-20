"""Long-lived asynchronous DNS-SD browsing. Uses a caller-owned Zeroconf instance."""
from __future__ import annotations
import asyncio
import logging
from ipaddress import ip_address

from .engine import SERVICE_TYPES, safe_txt, service_kind, service_name, utc_now
_LOGGER = logging.getLogger(__name__)


class Discovery:
    def __init__(self) -> None:
        self.records: dict[tuple[str, str], dict] = {}
        self.tasks: dict[tuple[str, str], asyncio.Task] = {}
        self.browser = None
        self.status = "starting"
        self._closed = False
        self._ready_handle = None

    async def start(self, aiozc) -> None:
        from zeroconf.asyncio import AsyncServiceBrowser
        self.aiozc = aiozc
        try:
            self.browser = AsyncServiceBrowser(aiozc.zeroconf, list(SERVICE_TYPES), handlers=[self._changed])
            self._ready_handle = asyncio.get_running_loop().call_later(12, self._ready)
        except Exception:
            self.status = "error"
            _LOGGER.exception("Unable to start DNS-SD discovery")

    def _ready(self):
        if not self._closed:
            self.status = "ready"

    def _changed(self, zeroconf, service_type, name, state_change):
        from zeroconf import ServiceStateChange
        if self._closed:
            return
        key = (service_type, name)
        if (previous := self.tasks.pop(key, None)) is not None:
            previous.cancel()
        if state_change == ServiceStateChange.Removed:
            self.records.pop(key, None)
            return
        task = asyncio.create_task(self._resolve(key))
        self.tasks[key] = task
        task.add_done_callback(lambda done: self._done(key, done))

    def _done(self, key, task):
        if self.tasks.get(key) is task:
            self.tasks.pop(key, None)
        if not task.cancelled() and task.exception() is not None:
            _LOGGER.debug("DNS-SD record unavailable: %s", task.exception())

    async def _resolve(self, key):
        from zeroconf.asyncio import AsyncServiceInfo
        service_type, name = key
        info = AsyncServiceInfo(service_type, name)
        if not await info.async_request(self.aiozc.zeroconf, 3500):
            return
        addresses = []
        for address in info.parsed_scoped_addresses():
            try:
                addresses.append(str(ip_address(address)))
            except ValueError:
                continue
        self.records[key] = {
            "id": name, "name": service_name(name, service_type),
            "kind": service_kind(service_type), "host": info.server or "",
            "addresses": sorted(set(addresses)), "port": info.port,
            "metadata": safe_txt(info.properties), "seen_at": utc_now(),
        }

    def snapshot(self):
        return {"status": self.status, "services": sorted(
            self.records.values(), key=lambda s: (s["kind"], s["name"]))}

    async def stop(self):
        self._closed = True
        if self._ready_handle:
            self._ready_handle.cancel()
        if self.browser:
            await self.browser.async_cancel()
        tasks = list(self.tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self.tasks.clear()
        self.records.clear()
