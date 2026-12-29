"""UI setup for local ThreadWatch monitoring."""
from __future__ import annotations
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.core import callback
from .const import DEFAULTS, DOMAIN, TITLE
from .threadwatch_common.engine import parse_channels


def schema(values):
    return vol.Schema({
        vol.Optional("wifi_channels", default=values["wifi_channels"]): str,
        vol.Optional("thread_channels", default=values["thread_channels"]): str,
        vol.Optional("zigbee_channels", default=values["zigbee_channels"]): str,
        vol.Optional("passive_routes", default=values["passive_routes"]): bool,
        vol.Optional("notifications", default=values["notifications"]): bool,
    })


def validate(data):
    data = {key: data.get(key, default) for key, default in DEFAULTS.items()}
    for key, low, high in (("wifi_channels", 1, 13), ("thread_channels", 11, 26), ("zigbee_channels", 11, 26)):
        try:
            values = parse_channels(data[key], low, high)
            data[key] = ",".join(map(str, values))
        except (ValueError, TypeError):
            return {key: "invalid_channels"}
    return data


class ThreadWatchConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 2

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        errors = {}
        if user_input is not None:
            result = validate(user_input)
            if "notifications" in result:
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
            if "notifications" in result:
                return self.async_create_entry(title="", data=result)
            errors = result
        return self.async_show_form(step_id="init", data_schema=schema({**values, **(user_input or {})}), errors=errors)
