"""Diagnostic sensors for HA automation and Recorder."""
from homeassistant.components.sensor import SensorEntity, SensorEntityDescription, SensorStateClass
from homeassistant.const import EntityCategory, PERCENTAGE
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .const import DOMAIN, TITLE, VERSION

DESCRIPTIONS = (
    SensorEntityDescription(key="score", name="Health score", icon="mdi:heart-pulse",
        native_unit_of_measurement= PERCENTAGE, state_class=SensorStateClass.MEASUREMENT, entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="devices", name="Matter devices", icon="mdi:devices", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="online", name="Available Matter devices", icon="mdi:check-network", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="offline", name="Unavailable Matter devices", icon="mdi:network-off", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="partial", name="Partially available Matter devices", icon="mdi:alert-circle-outline", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="unknown", name="Unknown Matter devices", icon="mdi:help-network-outline", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="border_routers", name="Discovered border routers", icon="mdi:router-wireless", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="matter_advertisements", name="Operational mDNS advertisements", icon="mdi:access-point-network", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="findings", name="Active warnings", icon="mdi:alert", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="addon_status", name="Network app status", icon="mdi:lan-connect", entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="packet_loss", name="Maximum measured IPv6 packet loss", icon="mdi:chart-line",
        native_unit_of_measurement=PERCENTAGE, state_class=SensorStateClass.MEASUREMENT, entity_category=EntityCategory.DIAGNOSTIC),
    SensorEntityDescription(key="prefixes", name="Routed IPv6 prefixes", icon="mdi:routes", entity_category=EntityCategory.DIAGNOSTIC),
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

    @property
    def native_value(self):
        data = self.coordinator.data
        key = self.entity_description.key
        if key == "score":
            return data["health"]["score"]
        if key == "findings":
            return sum(f["level"] in ("alert", "warning") for f in data["health"]["findings"])
        if key == "addon_status":
            return data["addon_status"]
        if key == "packet_loss":
            values = [p["loss_pct"] for p in (data.get("network") or {}).get("probes", [])
                      if p.get("loss_pct") is not None]
            return max(values) if values else None
        if key == "prefixes":
            prefixes = (data.get("network") or {}).get("prefixes")
            return len(prefixes) if prefixes is not None else None
        return data["counts"].get(key)
