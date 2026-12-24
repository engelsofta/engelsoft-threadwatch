"""Passive Matter registry/state monitoring, mDNS and Thread diagnostics."""
from __future__ import annotations

import asyncio
from collections import defaultdict, deque
from datetime import timedelta
import logging
import time

from homeassistant.components import persistent_notification, zeroconf
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import callback
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.helpers import floor_registry as fr
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from .const import DEFAULTS, DOMAIN, EVENT_ALERT, TITLE, UPDATE_SECONDS, VERSION
from .thread_links import attach_thread_links, current_report, fallback_sample, read_thread_samples
from .reserve import ReserveRoster
from .timeline import battery_level, confirmed_routers, historical_routers, record
from .radio_history import device_sample
from .background import ScanLoop, display_snapshot, clean_cached_snapshot, LEGACY_APP_EVENTS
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
        self.settings = {key: entry.options.get(key, entry.data.get(key, default))
                         for key, default in DEFAULTS.items()}
        self.discovery = Discovery()
        self.store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}")
        self.frame_store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.timeline")
        self.frames = []
        self.router_capable = set()
        self.history = deque(maxlen=MAX_HISTORY)
        self.events = deque(maxlen=MAX_EVENTS)
        self.previous_devices = {}
        self.online_since = {}
        self.last_commands = {}
        self.correlations = {}
        self.known_routers = {}
        self.missing_routers = set()
        self.previous_alerts = set()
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
        self._scanner = ScanLoop(self._async_scan)
        self._scan_task = None
        self._last_scan = None
        self._last_radio_success = None
        self._scan_counts = None
        self._first_scan_complete = False
        self._startup_snapshot = None
        self._last_snapshot = None
        self.reserve = ReserveRoster()
        self._reserve_lock = asyncio.Lock()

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

    async def _read_thread_links(self):
        """One bounded-concurrency scan, owned exclusively by the background loop."""
        if self._stopping:
            return
        # Do not actively query benched devices. HA availability is still
        # observed, to mark reachable devices in the reserve list.
        sources = self._thread_sources([
            d for d in self._devices() if d["id"] not in self.reserve.entries
        ])
        self._thread_reads, self._scan_counts = await read_thread_samples(
            sources, self._thread_reads, lambda device_id: device_id in self.reserve.entries, utc_now
        )
        if self._scan_counts["confirmed"]:
            self._last_radio_success = utc_now()

    async def _async_scan(self):
        await self._read_thread_links()
        self._first_scan_complete = True
        self._last_scan = utc_now()
        await self.async_refresh()

    @callback
    def async_start_scanning(self):
        """Start after setup, independently of panel and entity subscribers."""
        self._scanner.request()
        self._scan_task = self.entry.async_create_background_task(
            self.hass, self._scanner.run(), f"{DOMAIN} scan loop"
        )

    @callback
    def async_request_scan(self):
        if not self._stopping:
            self._scanner.request()

    @callback
    def panel_snapshot(self):
        result = display_snapshot(self.data, self._startup_snapshot,
                                  loading_radio=not self._first_scan_complete)
        if result is None:
            return None
        result["scan"] = {
            "running": self._scanner.busy, "last_finished": self._last_scan,
            "last_success": self._last_radio_success, "counts": self._scan_counts,
            "error": self._scanner.error, "interval_seconds": self._scanner.interval,
        }
        return result

    async def async_start(self):
        migrate_roles = True
        try:
            saved = await self.store.async_load() or {}
            self.history.extend(saved.get("history", []))
            self.events.extend(event for event in saved.get("events", [])
                               if event.get("kind") not in LEGACY_APP_EVENTS)
            self.reserve = ReserveRoster(saved.get("reserve"))
            migrate_roles = "router_capable" not in saved
            self.router_capable.update(saved.get("router_capable", []))
            cached = saved.get("snapshot")
            self.router_capable.update(confirmed_routers(cached))
            if isinstance(cached, dict) and cached.get("schema_version") == SCHEMA_VERSION:
                self._startup_snapshot = self._last_snapshot = clean_cached_snapshot(cached)
            self._last_radio_success = saved.get("last_radio_success")
        except (ValueError, TypeError, OSError):
            _LOGGER.warning("Unable to load previous ThreadWatch history; starting fresh")
        try:
            self.frames = await self.frame_store.async_load() or []
            if migrate_roles and self.frames:
                self.router_capable.update(await self.hass.async_add_executor_job(historical_routers, self.frames))
        except (ValueError, TypeError, OSError):
            _LOGGER.warning("Unable to load previous mesh timeline")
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
        if self._scan_task and not self._scan_task.done():
            self._scan_task.cancel()
            await asyncio.gather(self._scan_task, return_exceptions=True)
        if self._refresh_task and not self._refresh_task.done():
            self._refresh_task.cancel()
            await asyncio.gather(self._refresh_task, return_exceptions=True)
        await self.async_shutdown()
        await self.discovery.stop()
        await self.store.async_save(self._stored())
        await self.frame_store.async_save(self.frames)

    def _stored(self):
        return {"router_capable": sorted(self.router_capable), "history": list(self.history), "events": list(self.events),
                "reserve": self.reserve.entries, "snapshot": self._last_snapshot,
                "last_radio_success": self._last_radio_success}

    async def async_set_reserve(self, device_id, reserve):
        """Persist a manual roster change and recalculate diagnostics."""
        async with self._reserve_lock:
            device = next((d for d in self._devices() if d["id"] == device_id), None)
            if device is None:
                raise ValueError("Unknown Matter device")
            previous = next((d for d in (self.data or {}).get("devices", [])
                             if d["id"] == device_id), None)
            if previous and previous.get("thread"):
                device["thread"] = previous["thread"]
            if self.reserve.set(device, reserve):
                self.previous_devices.pop(device_id, None)
                self.last_commands.pop(device_id, None)
                self.correlations.pop(device_id, None)
                self._last_hops = {k: v for k, v in self._last_hops.items() if k[0] != device_id}
                self._event("reserve_enter" if reserve else "reserve_exit", "info",
                            device["name"], "Auf die Auswechselbank" if reserve else "Wieder im Einsatz", device_id)
                await self.store.async_save(self._stored())
            await self.async_refresh()
            if not reserve:
                self.async_request_scan()
            return self.panel_snapshot()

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
                "battery": battery_level(states),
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
        return device_sample(device, self._signal_times)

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
        self.online_since = {key: self.online_since.get(key) or utc_now()
                             for key, status in current.items() if status == "online"}
        for device in devices:
            device["online_since"] = self.online_since.get(device["id"])
        self.previous_devices = current
        self.last_commands = {k: v for k, v in self.last_commands.items() if k in current and now - v[0] <= 120}
        self.correlations = {k: v for k, v in self.correlations.items() if k in current and now < v["expires"]}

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
                if f["code"] != "after_command":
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
        discovery = self.discovery.snapshot()
        self._observe_routers(discovery)
        devices = self._devices()
        reports = {}
        report_times = {}
        sources = self._thread_sources(devices)
        keys = {(client, node.node_id) for client, node, _ in sources.values()}
        self._thread_reads = {key: value for key, value in self._thread_reads.items()
                              if key in keys}
        confirmed_roles = set()
        confirmed_endpoints = set()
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
            if stale or not stamp:
                unconfirmed.add(device_id)
            elif stamp and reading and reading[3].get("0/53/1") in (5, 6):
                confirmed_roles.add(device_id)
            elif reading and reading[3].get("0/53/1") in (2, 3, 4):
                confirmed_endpoints.add(device_id)
            if report:
                report["unconfirmed"] = stale or not stamp
                reports[device_id] = report
                report_times[device_id] = stamp
        attach_thread_links(devices, reports, discovery["services"])
        self.router_capable.update(confirmed_roles)
        for device in devices:
            device["router_capable"] = device["id"] in self.router_capable
            if "thread" in device:
                device["thread"]["end_role_confirmed"] = device["id"] in confirmed_endpoints
                device["thread"]["role_confirmed"] = device["id"] in confirmed_roles
                device["thread"]["unconfirmed"] = device["id"] in unconfirmed
                device["thread"]["read_at"] = report_times[device["id"]]
        old_waiting = {key: value["waiting"] for key, value in self.reserve.entries.items()}
        active_devices, reserve_devices, _ = self.reserve.apply(devices)
        if old_waiting != {key: value["waiting"] for key, value in self.reserve.entries.items()}:
            # Remember an offline observation across restarts.
            await self.store.async_save(self._stored())
        self._observe_devices(active_devices)
        wifi = parse_channels(self.settings["wifi_channels"], 1, 13)
        thread = parse_channels(self.settings["thread_channels"], 11, 26)
        zigbee = parse_channels(self.settings["zigbee_channels"], 11, 26)
        overlaps = radio_overlaps(wifi, thread, zigbee)
        health = assess(active_devices, discovery, overlaps,
            {self.known_routers[k] for k in self.missing_routers if k in self.known_routers},
            list(self.correlations.values()))
        self._alerts(health["findings"])
        self._observe_links(active_devices)
        totals = counts(active_devices, discovery)
        totals.update(devices=len(devices), active=len(active_devices), reserve=len(reserve_devices))
        now = utc_now()
        if time.monotonic() - self._last_sample >= 25 or not self.history:
            sample = {"time": now, "score": health["score"], "offline": totals["offline"],
                      "border_routers": totals["border_routers"]}
            # Keep the frequent dashboard snapshots small. Capture fresh radio samples
            # immediately, even when they fall between availability samples.
            if time.monotonic() >= self._next_device_sample or any(
                (t := x.get("thread", {})).get("read_at") and not t.get("unconfirmed")
                and self._signal_times.get(x["id"]) != t["read_at"] for x in active_devices
            ):
                sample["devices"] = {x["id"]: self._device_sample(x) for x in active_devices}
                self._next_device_sample = time.monotonic() + 120
            self.history.append(sample)
            self._last_sample = time.monotonic()
        snapshot = {"schema_version": SCHEMA_VERSION, "source": "integration", "updated_at": now, "version": VERSION,
                "devices": devices, "discovery": discovery, "counts": totals,
                "health": health, "events": list(self.events), "history": list(self.history),
                "radio": {"wifi": wifi, "thread": thread, "zigbee": zigbee, "overlaps": overlaps}}
        # Keep the previous full snapshot during the restart warm-up, without
        # duplicating the potentially large event and history buffers on disk.
        if not self._startup_snapshot or (self._first_scan_complete and discovery["status"] != "starting"):
            if self._first_scan_complete and discovery["status"] != "starting":
                try:
                    frames = await self.hass.async_add_executor_job(record, self.frames, snapshot)
                    if frames != self.frames:
                        self.frames = frames
                        self.frame_store.async_delay_save(lambda: self.frames, 10)
                except (KeyError, TypeError, ValueError):
                    _LOGGER.exception("Could not record mesh checkpoint")
            self._last_snapshot = {k: v for k, v in snapshot.items() if k not in ("history", "events")}
            if self._first_scan_complete:
                self._startup_snapshot = None
        self.store.async_delay_save(self._stored, 10)
        return snapshot
