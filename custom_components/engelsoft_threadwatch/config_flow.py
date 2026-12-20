"""UI setup; the network app is optional and no token leaves the HA host."""
from __future__ import annotations
from urllib.parse import urlsplit
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers import selector
from .const import DEFAULTS, DOMAIN, TITLE
from .threadwatch_common.engine import parse_channels


def schema(values):
    return vol.Schema({
        vol.Optional("addon_url", default=values["addon_url"]): str,
        vol.Optional("addon_token", default=values["addon_token"]): selector.TextSelector(
            selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)),
        vol.Optional("wifi_channels", default=values["wifi_channels"]): str,
        vol.Optional("thread_channels", default=values["thread_channels"]): str,
        vol.Optional("zigbee_channels", default=values["zigbee_channels"]): str,
        vol.Optional("notifications", default=values["notifications"]): bool,
    })


def validate(data):
    data = {**DEFAULTS, **data}
    url = data["addon_url"].strip().rstrip("/")
    token = data["addon_token"]
    try:
        parts = urlsplit(url)
        if (parts.scheme != "http" or parts.hostname != "127.0.0.1" or not parts.port
                or parts.username or parts.password or parts.path or parts.query or parts.fragment):
            raise ValueError
    except ValueError:
        return {"addon_url": "invalid_url"}
    if token and (len(token) < 32 or not token.isascii() or any(c.isspace() for c in token)):
        return {"addon_token": "invalid_token"}
    for key, low, high in (("wifi_channels", 1, 13), ("thread_channels", 11, 26), ("zigbee_channels", 11, 26)):
        try:
            values = parse_channels(data[key], low, high)
            data[key] = ",".join(map(str, values))
        except (ValueError, TypeError):
            return {key: "invalid_channels"}
    data["addon_url"] = url
    return data


class ThreadWatchConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        errors = {}
        if user_input is not None:
            result = validate(user_input)
            if "addon_url" in result and "notifications" in result:
                return self.async_create_entry(title=TITLE, data=result)
            errors = result
        return self.async_show_form(step_id="user", data_schema=schema({**DEFAULTS, **(user_input or {})}), errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return ThreadWatchOptions()


class ThreadWatchOptions(config_entries.OptionsFlow):
    async def async_step_init(self, user_input=None):
        values = {**DEFAULTS, **self.config_entry.data, **self.config_entry.options}
        errors = {}
        if user_input is not None:
            result = validate(user_input)
            if "addon_url" in result and "notifications" in result:
                return self.async_create_entry(title="", data=result)
            errors = result
        return self.async_show_form(step_id="init", data_schema=schema({**values, **(user_input or {})}), errors=errors)
