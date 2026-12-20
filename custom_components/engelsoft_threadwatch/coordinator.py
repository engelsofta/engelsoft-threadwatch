"""Passive Matter registry/state monitoring, mDNS, optional host network API."""
from __future__ import annotations

import asyncio
from collections import defaultdict, deque
from datetime import datetime, timezone, timedelta
import json
import logging
import time

from aiohttp import ClientTimeout, ClientError
from homeassistant.components import persistent_notification, zeroconf
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers import floor_registry as fr
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from .const import DEFAULTS, DOMAIN, EVENT_ALERT, TITLE, UPDATE_SECONDS, VERSION
from .thread_links import attach_thread_links, current_report, fallback_sample
from .threadwatch_common import SCHEMA_VERSION
from .threadwatch_common.discovery import Discovery
from .threadwatch_common.engine import (assess, counts, device_status, MAX_EVENTS, MAX_HISTORY,
    parse_channels, radio_overlaps, utc_now)

_LOGGER = logging.getLogger(__name__)
CONTROL_DOMAINS = {"switch", "light", "cover", "lock", "fan", "climate", "valve", "number", "select", "button"}
UNAVAILABLE = {None, "unknown", "unavailable"}


def list_values(value):
    return [value] if isinstance(value, str) else value if isinstance(value, list) else []


class ThreadWatchCoordinator(DataUpdateCoordinator):
    def __init__(self, hass, entry):
        super().__init__(hass, _LOGGER, name=TITLE, config_entry=entry, update_interval=timedelta(seconds=UPDATE_SECONDS))
        self.entry = entry
        self.settings = {**DEFAULTS, **entry.data, **entry.options}
        self.discovery = Discovery()
        self.store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}")
        self.history = deque(maxlen=MAX_HISTORY)
        self.events = deque(maxlen=MAX_EVENTS)
        self.previous_devices = {}
        self.last_commands = {}
        self.correlations = {}
        self.known_routers = {}
        self.missing_routers = set()
        self.previous_prefixes = None
        self.prefix_finding = None
        self.previous_alerts = set()
        self.previous_addon_status = None
        self.entity_to_device = {}
        self._entity_unsub = None
        self._service_unsub = None
        self._refresh_task = None
        self._last_sample = 0.0
        self._last_hops = {}
        self._signal_times = {}
        self._next_device_sample = 0
        self._stopping = False
        self._thread_reads = {}
        self._next_thread_read = 0
        self._thread_lock = asyncio.Lock()

    def _thread_sources(self, devices):
        if not self.hass.config_entries.async_loaded_entries("matter"):
            return {}
        try:
            from homeassistant.components.matter.helpers import MissingNode, get_matter, node_from_ha_device_id

            client = get_matter(self.hass).matter_client
        except (ImportError, AttributeError, IndexError, KeyError):
            return {}
        sources = {}
        for device in devices:
            try:
                node = node_from_ha_device_id(self.hass, device["id"])
                attributes = node.node_data.attributes if node else {}
            except (MissingNode, AttributeError, KeyError, RuntimeError, ValueError):
                continue
            if isinstance(attributes, dict) and any(
                path.startswith("0/53/") for path in attributes if isinstance(path, str)
            ):
                sources[device["id"]] = (client, node, attributes)
        return sources

    async def async_read_thread_links(self, *, automatic=False):
        """Refresh radio data on demand through HA's existing Matter connection."""
        async with self._thread_lock:
            if automatic and time.monotonic() < self._next_thread_read:
                return False
            self._next_thread_read = time.monotonic() + 120
            sources = self._thread_sources(self._devices())
            nodes = {(client, node.node_id): (node, attrs) for client, node, attrs in sources.values()}
            limit = asyncio.Semaphore(4)
            # Publish atomically, including failures and tasks cancelled by the batch timeout.
            samples = {key: fallback_sample(attrs, self._thread_reads.get(key))
                       for key, (_, attrs) in nodes.items()}

            async def read(key, node, attributes):
                client, node_id = key
                if not node.available:
                    return
                paths = [path for path in ("0/53/1", "0/53/4", "0/53/7", "0/53/8",
                                           "0/53/9", "0/53/63", "0/53/64") if path in attributes]
                if not paths:
                    return
                async with limit:
                    try:
                        async with asyncio.timeout(7):
                            values = await client.read_attribute(node_id, paths)
                    except Exception as err:
                        _LOGGER.debug("Thread diagnostic read for node %s failed: %s", node_id, type(err).__name__)
                        return
                    if not isinstance(values, dict):
                        return
                    # A route table alone cannot establish an end device's parent.
                    role = values.get("0/53/1", attributes.get("0/53/1"))
                    if role in (2, 3, 4) and not values.get("0/53/7") and "0/53/64" not in values:
                        return
                    if isinstance(values.get("0/53/7"), list) or isinstance(values.get("0/53/8"), list) or (
                        role in (2, 3, 4) and values.get("0/53/64") is not None
                    ):
                        samples[key] = (samples[key][0], time.monotonic(), utc_now(), values)

            if nodes:
                try:
                    async with asyncio.timeout(12):
                        await asyncio.gather(*(read(key, *source) for key, source in nodes.items()))
                except TimeoutError:
                    pass

            self._thread_reads = samples
            return True

    async def async_start(self):
        try:
            saved = await self.store.async_load() or {}
            self.history.extend(saved.get("history", []))
            self.events.extend(saved.get("events", []))
        except (ValueError, TypeError, OSError):
            _LOGGER.warning("Unable to load previous ThreadWatch history; starting fresh")
        try:
            await self.discovery.start(await zeroconf.async_get_async_instance(self.hass))
        except Exception:
            self.discovery.status = "error"
            _LOGGER.exception("Unable to initialize HA mDNS")
        self._service_unsub = self.hass.bus.async_listen(EVENT_CALL_SERVICE, self._service_called)

    async def async_stop(self):
        self._stopping = True
        if self._entity_unsub:
            self._entity_unsub()
        if self._service_unsub:
            self._service_unsub()
        if self._refresh_task and not self._refresh_task.done():
            self._refresh_task.cancel()
            await asyncio.gather(self._refresh_task, return_exceptions=True)
        await self.async_shutdown()
        await self.discovery.stop()
        await self.store.async_save(self._stored())

    def _stored(self):
        return {"history": list(self.history), "events": list(self.events)}

    @callback
    def _service_called(self, event):
        data = event.data
        if data.get("domain") not in CONTROL_DOMAINS:
            return
        target = data.get("service_data", {}) or {}
        ids = {self.entity_to_device[e] for e in list_values(target.get("entity_id")) if e in self.entity_to_device}
        ids.update(d for d in list_values(target.get("device_id")) if d in self.previous_devices)
        for device_id in ids:
            self.last_commands[device_id] = (time.monotonic(), f"{data.get('domain')}.{data.get('service')}")

    @callback
    def _state_changed(self, event):
        if self._stopping:
            return
        old = event.data.get("old_state")
        new = event.data.get("new_state")
        old_value = old.state if old else None
        new_value = new.state if new else None
        if (old_value in UNAVAILABLE or new_value in UNAVAILABLE) and old_value != new_value:
            if not self._refresh_task or self._refresh_task.done():
                self._refresh_task = self.hass.async_create_task(self.async_request_refresh())

    @callback
    def _devices(self):
        registry = er.async_get(self.hass)
        devreg = dr.async_get(self.hass)
        areas = ar.async_get(self.hass)
        floors = fr.async_get(self.hass)
        groups = defaultdict(list)
        mapping = {}
        matter_entries = {entry.entry_id for entry in self.hass.config_entries.async_entries("matter")}
        for device in devreg.devices.values():
            if matter_entries.intersection(device.config_entries):
                groups[device.id]  # include devices with no enabled entities (unknown)
        for entity in registry.entities.values():
            if entity.platform != "matter" or entity.disabled_by is not None:
                continue
            device_id = entity.device_id or entity.entity_id
            groups[device_id].append(entity.entity_id)
            mapping[entity.entity_id] = device_id
        if set(mapping) != set(self.entity_to_device):
            if self._entity_unsub:
                self._entity_unsub()
                self._entity_unsub = None
            if mapping:
                self._entity_unsub = async_track_state_change_event(self.hass, list(mapping), self._state_changed)
        self.entity_to_device = mapping
        devices = []
        for device_id, entity_ids in groups.items():
            device = devreg.async_get(device_id)
            area = areas.async_get_area(device.area_id) if device and device.area_id else None
            floor = floors.async_get_floor(area.floor_id) if area and area.floor_id else None
            states = [self.hass.states.get(entity_id) for entity_id in sorted(entity_ids)]
            values = [state.state if state else None for state in states]
            status = device_status(values)
            devices.append({
                "id": device_id, "name": (device.name_by_user or device.name or device_id) if device else device_id,
                "manufacturer": device.manufacturer if device else None,
                "area": area.name if area else None,
                "floor": floor.name if floor else None,
                "floor_id": area.floor_id if floor else None,
                "floor_level": floor.level if floor else None,
                "model": device.model if device else None, "status": status,
                "entities": [{"id": entity_id, "state": state.state if state else None}
                             for entity_id, state in zip(sorted(entity_ids), states)],
            })
        return sorted(devices, key=lambda d: d["name"].casefold())

    def _event(self, kind, level, subject, detail, device_id=None):
        event = {"time": utc_now(), "kind": kind, "level": level, "subject": subject, "detail": detail}
        if device_id:
            event["device_id"] = device_id
        self.events.append(event)
        if level == "warning":
            if kind != "after_command":
                self.hass.bus.async_fire(EVENT_ALERT, {**event, "code": kind})

    def _observe_links(self, devices):
        """Compare confirmed hops for each destination separately."""
        for device in devices:
            t = device.get("thread", {})
            if t.get("unconfirmed") or not t.get("read_at"):
                continue
            hops = []
            if t.get("parent_router") is not None:
                hops.append(("parent", t["parent_router"], t["parent"]))
            elif t.get("role") in (5, 6):
                for path in t["paths"]:
                    if path["links"]:
                        first = path["links"][0]
                        hops.append((path["target_router"], first["to_router"], first["to"]))
            for destination, rid, label in hops:
                key = (device["id"], t.get("network_id"), destination)
                old = self._last_hops.get(key)
                self._last_hops[key] = (rid, label)
                if old and old[0] != rid:
                    kind = "Parent" if destination == "parent" else f"Next Hop zu Router {destination}"
                    self._event("hop_change", "info", device["name"],
                                f"{kind}: {old[1]} ({old[0]}) -> {label} ({rid})", device["id"])

    def _device_sample(self, device):
        t = device.get("thread", {})
        signal = None
        stamp = t.get("read_at")
        if stamp and not t.get("unconfirmed") and self._signal_times.get(device["id"]) != stamp:
            self._signal_times[device["id"]] = stamp
            link = next((link for link in t["links"] if link["parent"]), None)
            if link:
                signal = link["last_rssi"] if link["last_rssi"] is not None else link["rssi"]
        return [device["status"], signal]

    def _observe_devices(self, devices):
        now = time.monotonic()
        current = {}
        for device in devices:
            key, status = device["id"], device["status"]
            old = self.previous_devices.get(key)
            if old and old != status:
                self._event("availability", "info", device["name"], f"{old} → {status}", key)
                if status in {"offline", "partial"} and key in self.last_commands:
                    command_time, command = self.last_commands[key]
                    if now - command_time <= 120:
                        self._event("after_command", "warning", device["name"],
                                    f"{command} → {status} innerhalb von 120 s")
                        self.correlations[key] = {"subject": device["name"], "expires": now + 600}
            if status == "online":
                self.correlations.pop(key, None)
            current[key] = status
        self.previous_devices = current
        self.last_commands = {k: v for k, v in self.last_commands.items() if k in current and now - v[0] <= 120}
        self.correlations = {k: v for k, v in self.correlations.items() if k in current and now < v["expires"]}

    async def _addon(self):
        if not self.settings["addon_token"]:
            return "disabled", None
        session = async_get_clientsession(self.hass)
        try:
            async with session.get(self.settings["addon_url"] + "/api/v1/snapshot",
                headers={"Authorization": "Bearer " + self.settings["addon_token"]},
                timeout=ClientTimeout(total=5), allow_redirects=False) as response:
                if response.status == 401:
                    return "unauthorized", None
                if response.status != 200:
                    return "error", None
                raw = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    raw.extend(chunk)
                    if len(raw) > 4_000_000:
                        return "error", None
                snapshot = json.loads(raw)
                if snapshot.get("schema_version") != SCHEMA_VERSION:
                    return "incompatible", None
                if snapshot.get("addon_status") != "connected" or not snapshot.get("updated_at"):
                    return "starting" if snapshot.get("addon_status") == "starting" else "error", None
                updated = datetime.fromisoformat(snapshot["updated_at"])
                age = (datetime.now(timezone.utc) - updated).total_seconds()
                freshness = max(120, min(600, int(snapshot.get("interval_seconds", 60))) * 2 + 60)
                if age < -60 or age > freshness:
                    return "stale", None
                if not isinstance(snapshot.get("network"), dict):
                    return "error", None
                return "connected", snapshot
        except (ClientError, TimeoutError, ValueError, TypeError, AttributeError):
            return "unreachable", None

    def _observe_routers(self, discovery):
        if discovery["status"] != "ready":
            return
        current = {s["id"]: s["name"] for s in discovery["services"] if s["kind"] == "border_router"}
        self.known_routers.update(current)
        missing = set(self.known_routers) - set(current)
        for router in missing - self.missing_routers:
            self._event("router_missing", "info", self.known_routers[router], "Nicht mehr per mDNS sichtbar")
        for router in self.missing_routers - missing:
            self._event("router_returned", "info", self.known_routers[router], "Wieder per mDNS sichtbar")
        self.missing_routers = missing
        if len(self.known_routers) > 256:
            self.known_routers = dict(list(self.known_routers.items())[-256:])
            self.missing_routers.intersection_update(self.known_routers)

    def _alerts(self, findings):
        important = [f for f in findings if f["level"] in {"warning", "alert"}]
        active = {(f["code"], f["subject"]) for f in important}
        for f in important:
            key = f["code"], f["subject"]
            if key not in self.previous_alerts:
                self.hass.bus.async_fire(EVENT_ALERT, {"time": utc_now(), **f})
                # Correlations already have an explicit event.
                if f["code"] not in {"after_command", "prefix_change"}:
                    self.events.append({"time": utc_now(), "kind": f["code"], "level": f["level"],
                                        "subject": f["subject"], "detail": f["title"] + " – " + f["detail"]})
        if active != self.previous_alerts and self.settings["notifications"]:
            if important:
                persistent_notification.async_create(self.hass, "\n\n".join(
                    f"**{f['title']}** — {f['subject'] or 'Netzwerk'}: {f['detail']}" for f in important),
                    title=TITLE, notification_id=DOMAIN)
            else:
                persistent_notification.async_dismiss(self.hass, DOMAIN)
        self.previous_alerts = active

    async def _async_update_data(self):
        devices = self._devices()
        self._observe_devices(devices)
        discovery = self.discovery.snapshot()
        self._observe_routers(discovery)
        addon_status, app = await self._addon()
        if self.previous_addon_status is not None and addon_status != self.previous_addon_status:
            self._event("addon_status", "info", "Netzwerk-App", f"{self.previous_addon_status} → {addon_status}")
        self.previous_addon_status = addon_status
        network = app["network"] if app else None
        reports = {}
        report_times = {}
        sources = self._thread_sources(devices)
        keys = {(client, node.node_id) for client, node, _ in sources.values()}
        self._thread_reads = {key: value for key, value in self._thread_reads.items()
                              if key in keys}
        confirmed_roles = set()
        unconfirmed = set()
        for device_id, (client, node, attributes) in sources.items():
            key = (client, node.node_id)
            reading = self._thread_reads.get(key)
            if not node.available:
                reading = fallback_sample(attributes, reading)
                self._thread_reads[key] = reading
            report, stamp, stale = current_report(attributes, reading, time.monotonic())
            if reading and not stale and stamp is None:
                self._thread_reads.pop(key, None)
            if stale:
                unconfirmed.add(device_id)
            elif stamp and reading and reading[3].get("0/53/1") in (5, 6):
                confirmed_roles.add(device_id)
            if report:
                report["unconfirmed"] = stale or not stamp
                reports[device_id] = report
                report_times[device_id] = stamp
        addon_discovery = (app.get("discovery") or {}) if app else {}
        services = discovery["services"] + addon_discovery.get("services", [])
        attach_thread_links(devices, reports, services)
        for device in devices:
            if "thread" in device:
                device["thread"]["role_confirmed"] = device["id"] in confirmed_roles
                device["thread"]["unconfirmed"] = device["id"] in unconfirmed
                device["thread"]["read_at"] = report_times[device["id"]]
        if network and network.get("prefixes") is not None:
            prefixes = set(network["prefixes"])
            if self.previous_prefixes is not None and prefixes != self.previous_prefixes:
                detail = f"Neu: {', '.join(sorted(prefixes-self.previous_prefixes)) or '–'}; entfernt: {', '.join(sorted(self.previous_prefixes-prefixes)) or '–'}"
                self.prefix_finding = (time.monotonic() + 600, detail)
                self._event("prefix_change", "info", "IPv6", detail)
            self.previous_prefixes = prefixes
        wifi = parse_channels(self.settings["wifi_channels"], 1, 13)
        thread = parse_channels(self.settings["thread_channels"], 11, 26)
        zigbee = parse_channels(self.settings["zigbee_channels"], 11, 26)
        # Explicit HA channel settings take precedence; otherwise use optional app settings.
        if app:
            radio = app.get("radio", {})
            wifi = wifi or radio.get("wifi", [])
            thread = thread or radio.get("thread", [])
            zigbee = zigbee or radio.get("zigbee", [])
        overlaps = radio_overlaps(wifi, thread, zigbee)
        health = assess(devices, discovery, network, overlaps,
            {self.known_routers[k] for k in self.missing_routers if k in self.known_routers},
            list(self.correlations.values()))
        if self.prefix_finding and time.monotonic() < self.prefix_finding[0]:
            health["findings"].append({"code": "prefix_change", "level": "warning",
                "title": "Geroutete IPv6-Präfixe geändert", "subject": "IPv6",
                "detail": self.prefix_finding[1] + " (nicht automatisch Thread-Präfixe)", "points": 0})
        if addon_status not in {"connected", "disabled", "starting"}:
            health["findings"].append({"code": "addon_unavailable", "level": "warning",
                "title": "Netzwerk-App nicht erreichbar", "subject": "", "detail":
                f"Status: {addon_status}. HA- und mDNS-Überwachung laufen weiter.", "points": 0})
        self._alerts(health["findings"])
        self._observe_links(devices)
        totals = counts(devices, discovery)
        now = utc_now()
        if time.monotonic() - self._last_sample >= 25 or not self.history:
            sample = {"time": now, "score": health["score"], "offline": totals["offline"],
                      "border_routers": totals["border_routers"]}
            # Keep the frequent dashboard snapshots small. Capture fresh radio samples
            # immediately, even when they fall between availability samples.
            if time.monotonic() >= self._next_device_sample or any(
                (t := x.get("thread", {})).get("read_at") and not t.get("unconfirmed")
                and self._signal_times.get(x["id"]) != t["read_at"] for x in devices
            ):
                sample["devices"] = {x["id"]: self._device_sample(x) for x in devices}
                self._next_device_sample = time.monotonic() + 120
            self.history.append(sample)
            self._last_sample = time.monotonic()
        self.store.async_delay_save(self._stored, 10)
        return {"schema_version": SCHEMA_VERSION, "source": "integration", "updated_at": now, "version": VERSION,
                "devices": devices, "discovery": discovery, "addon_discovery": app.get("discovery") if app else None,
                "network": network, "counts": totals, "health": health, "events": list(self.events),
                "history": list(self.history), "addon_status": addon_status,
                "radio": {"wifi": wifi, "thread": thread, "zigbee": zigbee, "overlaps": overlaps}}
