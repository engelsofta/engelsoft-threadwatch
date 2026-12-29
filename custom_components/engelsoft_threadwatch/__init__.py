"""Engelsoft ThreadWatch integration lifecycle and admin-only diagnostic panel."""
from __future__ import annotations

from pathlib import Path
import logging
import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import callback
from homeassistant.helpers import config_validation as cv, entity_registry as er
from .const import DEFAULTS, DOMAIN, PANEL, PLATFORMS, TITLE, VERSION
from .timeline import unpack
from .efficient import delta
from .coordinator import ThreadWatchCoordinator

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
_LOGGER = logging.getLogger(__name__)


async def async_setup(hass, config):
    hass.data.setdefault(DOMAIN, {})
    await hass.http.async_register_static_paths([
        StaticPathConfig(f"/{DOMAIN}_static", str(Path(__file__).parent / "frontend"), False)
    ])
    websocket_api.async_register_command(hass, websocket_stream)
    websocket_api.async_register_command(hass, websocket_card)
    websocket_api.async_register_command(hass, websocket_detail)
    websocket_api.async_register_command(hass, websocket_snapshot)
    websocket_api.async_register_command(hass, websocket_timeline)
    websocket_api.async_register_command(hass, websocket_statistics)
    websocket_api.async_register_command(hass, websocket_refresh)
    websocket_api.async_register_command(hass, websocket_reserve)
    return True


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/detail", vol.Required("device_id"): str})
@callback
def websocket_detail(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    if coordinator and coordinator.data:
        coordinator.async_detail(msg["device_id"])
    connection.send_result(msg["id"])


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/card", vol.Required("device_id"): str})
@callback
def websocket_card(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    key = msg["device_id"]
    devices = coordinator.data["devices"] if coordinator and coordinator.data else []
    device = next((d for d in devices if d["id"] == key and not d.get("reserve")), None)
    if not device:
        connection.send_error(msg["id"], "not_found", "ThreadWatch device unavailable")
        return
    hours = {stamp: {"devices": {key: bucket["devices"][key].copy()}}
             for stamp, bucket in coordinator.statistics.hours.items() if key in bucket["devices"]}
    connection.send_result(msg["id"], {"device": device, "hours": hours})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/stream"})
@callback
def websocket_stream(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    if not coordinator or not coordinator.data:
        connection.send_error(msg["id"], "not_ready", "ThreadWatch is not ready")
        return
    previous = None
    sequence = 0

    @callback
    def send():
        nonlocal previous, sequence
        if coordinator._stopping:
            cancel()
            connection.send_event(msg["id"], {"reset": True})
            return
        current = coordinator.panel_snapshot()
        if not current or current == previous:
            return
        packet = delta(previous, current)
        previous = current
        sequence += 1
        packet["seq"] = sequence
        coordinator.performance["stream_messages"] += 1
        coordinator.performance["full_messages"] += int("full" in packet)
        coordinator.performance["history_rows_sent"] += len(
            packet.get("full", {}).get("history", packet.get("history", {}).get("append", [])))
        connection.send_event(msg["id"], packet)

    @callback
    def activity(packet):
        connection.send_event(msg["id"], {"activity": packet})

    coordinator.activity.listeners.add(activity)
    remove = coordinator.async_add_listener(send)
    coordinator._panel_listeners.add(send)

    @callback
    def cancel():
        if send not in coordinator._panel_listeners:
            return
        coordinator.activity.listeners.discard(activity)
        coordinator._panel_listeners.discard(send)
        remove()

    connection.subscriptions[msg["id"]] = cancel
    connection.send_result(msg["id"])
    send()


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/timeline", vol.Optional("time"): str})
@websocket_api.async_response
async def websocket_timeline(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    frames = coordinator.frames if coordinator else []
    if "time" not in msg:
        connection.send_result(msg["id"], [{"time": f["time"], "kind": f["kind"]} for f in frames])
        return
    frame = next((f for f in frames if f["time"] == msg["time"]), None)
    if not frame:
        connection.send_error(msg["id"], "not_found", "Frame expired")
        return
    connection.send_result(msg["id"], await hass.async_add_executor_job(unpack, frame["payload"]))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/statistics"})
@callback
def websocket_statistics(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    connection.send_result(msg["id"], coordinator.statistics.hours if coordinator else {})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/snapshot"})
@callback
def websocket_snapshot(hass, connection, msg):
    coordinators = hass.data.get(DOMAIN, {})
    coordinator = next(iter(coordinators.values()), None)
    if not coordinator or not coordinator.data:
        connection.send_error(msg["id"], "not_ready", "ThreadWatch is not ready")
        return
    connection.send_result(msg["id"], coordinator.panel_snapshot())


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/refresh", vol.Optional("automatic"): bool, vol.Optional("ack"): bool})
@websocket_api.async_response
async def websocket_refresh(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    if not coordinator:
        connection.send_error(msg["id"], "not_ready", "ThreadWatch is not ready")
        return
    # Older panels may still send automatic refresh requests. The scheduler
    # owns periodic scans now; only explicit manual requests wake it early.
    if not msg.get("automatic", False):
        coordinator.async_request_scan()
    connection.send_result(msg["id"], None if msg.get("ack") else coordinator.panel_snapshot())


@websocket_api.require_admin
@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/reserve",
    vol.Required("device_id"): str,
    vol.Required("reserve"): bool,
    vol.Optional("ack"): bool,
})
@websocket_api.async_response
async def websocket_reserve(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    if not coordinator:
        connection.send_error(msg["id"], "not_ready", "ThreadWatch is not ready")
        return
    try:
        data = await coordinator.async_set_reserve(msg["device_id"], msg["reserve"])
    except ValueError as err:
        connection.send_error(msg["id"], "invalid_device", str(err))
        return
    connection.send_result(msg["id"], None if msg.get("ack") else data)


async def async_migrate_entry(hass, entry):
    """Remove obsolete app settings and their entity registry entries."""
    if entry.version > 2:
        return False
    if entry.version == 1:
        obsolete = {f"{entry.entry_id}_{key}" for key in
                    ("addon", "addon_status", "packet_loss", "prefixes")}
        registry = er.async_get(hass)
        for entity in er.async_entries_for_config_entry(registry, entry.entry_id):
            if entity.platform == DOMAIN and entity.unique_id in obsolete:
                registry.async_remove(entity.entity_id)
        hass.config_entries.async_update_entry(
            entry, version=2,
            data={key: value for key, value in entry.data.items() if key in DEFAULTS},
            options={key: value for key, value in entry.options.items() if key in DEFAULTS},
        )
    return True


async def async_setup_entry(hass, entry):
    coordinator = ThreadWatchCoordinator(hass, entry)
    try:
        await coordinator.async_start()
        await coordinator.async_config_entry_first_refresh()
    except Exception:
        await coordinator.async_stop()
        raise
    entry.runtime_data = coordinator
    hass.data[DOMAIN][entry.entry_id] = coordinator
    try:
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    except Exception:
        hass.data[DOMAIN].pop(entry.entry_id, None)
        await coordinator.async_stop()
        raise
    try:
        await panel_custom.async_register_panel(hass, webcomponent_name="engelsoft-threadwatch-panel",
            frontend_url_path=PANEL, sidebar_title="ThreadWatch", sidebar_icon="mdi:lan-check",
            module_url=f"/{DOMAIN}_static/panel.js?v={VERSION}", require_admin=True)
    except Exception:
        # Monitoring must still work even if the UI API changes.
        _LOGGER.exception("Unable to register ThreadWatch sidebar panel")
    coordinator.async_start_scanning()
    entry.async_on_unload(entry.add_update_listener(_reload))
    return True


async def _reload(hass, entry):
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass, entry):
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    frontend.async_remove_panel(hass, PANEL)
    hass.data[DOMAIN].pop(entry.entry_id, None)
    await entry.runtime_data.async_stop()
    return True
