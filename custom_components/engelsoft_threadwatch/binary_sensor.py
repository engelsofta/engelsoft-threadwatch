"""Binary diagnostic status for automation."""
from homeassistant.components.binary_sensor import BinarySensorEntity, BinarySensorDeviceClass
from homeassistant.const import EntityCategory
from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .const import DOMAIN, TITLE, VERSION


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([ThreadWatchBinary(entry.runtime_data, entry.entry_id, key) for key in ("problem",)])


class ThreadWatchBinary(CoordinatorEntity, BinarySensorEntity):
    _attr_has_entity_name = True
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator, entry_id, key):
        super().__init__(coordinator)
        self.key = key
        self._attr_unique_id = f"{entry_id}_{key}"
        self._attr_name = "Diagnostic problem"
        self._attr_device_class = BinarySensorDeviceClass.PROBLEM
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry_id)}, name=TITLE,
            manufacturer="Engelsoft", model="ThreadWatch", sw_version=VERSION)

    @callback
    def _handle_coordinator_update(self):
        state = (self.available, self.is_on)
        if state != getattr(self, "_last_report", None):
            super()._handle_coordinator_update()
            self._last_report = state

    @property
    def is_on(self):
        data = self.coordinator.data
        return any(f["level"] in ("alert", "warning") for f in data["health"]["findings"])
