"""Diagnostic sensors for HA automation and Recorder."""
from homeassistant.components.sensor import SensorEntity, SensorEntityDescription, SensorStateClass
from homeassistant.const import PERCENTAGE, EntityCategory
from homeassistant.core import callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .const import DOMAIN, TITLE, VERSION

DESCRIPTIONS = (
    SensorEntityDescription(key="score", name="Health score", icon="mdi:heart-pulse",
        native_unit_of_measurement=PERCENTAGE, state_class=SensorStateClass.MEASUREMENT, entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="devices", name="Matter devices", icon="mdi:devices", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="reserve", name="Reserve devices", icon="mdi:seat-outline", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="online", name="Available Matter devices", icon="mdi:check-network", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="offline", name="Unavailable Matter devices", icon="mdi:network-off", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="partial", name="Partially available Matter devices", icon="mdi:alert-circle-outline", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="unknown", name="Unknown Matter devices", icon="mdi:help-network-outline", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="border_routers", name="Discovered border routers", icon="mdi:router-wireless", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="matter_advertisements", name="Operational mDNS advertisements", icon="mdi:access-point-network", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="findings", name="Active warnings", icon="mdi:alert", entity_category=EntityCategory.DIAGNOSTIC),

)


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([ThreadWatchSensor(entry.runtime_data, entry.entry_id, d) for d in DESCRIPTIONS])


class ThreadWatchSensor(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True

    def __init__(self, coordinator, entry_id, description):
        super().__init__(coordinator)
        self.entity_description = description
        self._attr_unique_id = f"{entry_id}_{description.key}"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry_id)}, name=TITLE,
            manufacturer="Engelsoft", model="ThreadWatch", sw_version=VERSION)

    @callback
    def _handle_coordinator_update(self):
        state = (self.available, self.native_value)
        if state != getattr(self, "_last_report", None):
            super()._handle_coordinator_update()
            self._last_report = state

    @property
    def native_value(self):
        data = self.coordinator.data
        key = self.entity_description.key
        if key == "score":
            return data["health"]["score"]
        if key == "findings":
            return sum(f["level"] in ("alert", "warning") for f in data["health"]["findings"])
        return data["counts"].get(key)
