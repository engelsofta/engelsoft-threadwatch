"""Engelsoft ThreadWatch integration lifecycle and admin-only diagnostic panel."""
from __future__ import annotations

from pathlib import Path
import logging
import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import callback
from homeassistant.helpers import config_validation as cv
from .const import DOMAIN, PANEL, PLATFORMS, TITLE, VERSION
from .coordinator import ThreadWatchCoordinator

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
_LOGGER = logging.getLogger(__name__)


async def async_setup(hass, config):
    hass.data.setdefault(DOMAIN, {})
    await hass.http.async_register_static_paths([
        StaticPathConfig(f"/{DOMAIN}_static", str(Path(__file__).parent / "frontend"), False)
    ])
    websocket_api.async_register_command(hass, websocket_snapshot)
    websocket_api.async_register_command(hass, websocket_refresh)
    return True


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/snapshot"})
@callback
def websocket_snapshot(hass, connection, msg):
    coordinators = hass.data.get(DOMAIN, {})
    coordinator = next(iter(coordinators.values()), None)
    if not coordinator or not coordinator.data:
        connection.send_error(msg["id"], "not_ready", "ThreadWatch is not ready")
        return
    connection.send_result(msg["id"], coordinator.data)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/refresh", vol.Optional("automatic"): bool})
@websocket_api.async_response
async def websocket_refresh(hass, connection, msg):
    coordinator = next(iter(hass.data.get(DOMAIN, {}).values()), None)
    if not coordinator:
        connection.send_error(msg["id"], "not_ready", "ThreadWatch is not ready")
        return
    if await coordinator.async_read_thread_links(automatic=msg.get("automatic", False)):
        await coordinator.async_refresh()
    connection.send_result(msg["id"], coordinator.data)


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
