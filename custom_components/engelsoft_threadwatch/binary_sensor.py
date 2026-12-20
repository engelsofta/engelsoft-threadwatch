"""Binary diagnostic status for automation."""
from homeassistant.components.binary_sensor import BinarySensorEntity, BinarySensorDeviceClass
from homeassistant.const import EntityCategory
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .const import DOMAIN, TITLE, VERSION


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([ThreadWatchBinary(entry.runtime_data, entry.entry_id, key) for key in ("problem", "addon")])


class ThreadWatchBinary(CoordinatorEntity, BinarySensorEntity):
    _attr_has_entity_name = True
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator, entry_id, key):
        super().__init__(coordinator)
        self.key = key
        self._attr_unique_id = f"{entry_id}_{key}"
        self._attr_name = "Diagnostic problem" if key == "problem" else "Network app connected"
        self._attr_device_class = BinarySensorDeviceClass.PROBLEM if key == "problem" else BinarySensorDeviceClass.CONNECTIVITY
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry_id)}, name=TITLE,
            manufacturer="Engelsoft", model="ThreadWatch", sw_version=VERSION)

    @property
    def is_on(self):
        data = self.coordinator.data
        if self.key == "addon":
            return None if data["addon_status"] == "disabled" else data["addon_status"] == "connected"
        return any(f["level"] in ("alert", "warning") for f in data["health"]["findings"])
