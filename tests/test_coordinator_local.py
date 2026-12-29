"""Run the actual coordinator against simulated HA and Matter boundaries."""
import asyncio
from importlib import import_module
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch


class Base:
    def __init__(self, hass, *args, **kwargs):
        self.hass = hass
        self.data = None


def coordinator_class():
    modules = {}
    for name in ("", ".components", ".const", ".core", ".helpers", ".helpers.event",
                 ".helpers.storage", ".helpers.update_coordinator"):
        key = "homeassistant" + name
        modules[key] = Mock()
    modules["homeassistant.core"].callback = lambda f: f
    modules["homeassistant.helpers.update_coordinator"].DataUpdateCoordinator = Base
    modules["homeassistant.helpers.storage"].Store.side_effect = lambda *args: Mock()
    package = ModuleType("local_tw")
    package.__path__ = [str(Path(__file__).resolve().parents[1] /
                            "custom_components" / "engelsoft_threadwatch")]
    modules["local_tw"] = package
    with patch.dict(sys.modules, modules):
        return import_module("local_tw.coordinator").ThreadWatchCoordinator


class CoordinatorTests(unittest.IsolatedAsyncioTestCase):
    def test_activity_context_and_filtered_attributes(self):
        helpers = coordinator_class().__init__.__globals__
        activity = helpers["Activity"]()
        packets = []
        activity.listeners.add(packets.append)
        activity.command("plug", ["switch.plug"], "turn_on", "command")
        activity.change("plug", "switch.plug", "on", "other")
        self.assertIsNone(packets[-1]["ms"])
        activity.change("plug", "switch.plug", "on", "command")
        self.assertIsNotNone(packets[-1]["ms"])
        self.assertEqual(activity.summary("plug")["minute"], 3)
        details = helpers["cached_details"]({
            "0/62/1": [{"5": "Home", "1": "private"}],
            "0/51/0": [{"1": True, "7": 1}], "0/53/18": 8, "0/54/4": -64
        })
        self.assertEqual(details, {"systems": ["Home"], "transport": "Wi-Fi",
                                   "attach": 8, "wifi_rssi": -64})

    async def test_fixed_battery_intervals_and_failed_attempts(self):
        hass = Mock()
        hass.async_add_executor_job = asyncio.to_thread
        c = coordinator_class()(hass, SimpleNamespace(options={}, data={}, entry_id="test"))
        c.discovery.status = "ready"
        roles = {1: 2, 2: 3, 3: 5, 4: 2, 5: 3}
        c._devices = lambda: [dict(id=str(n), name=str(n), status="online", area=None,
                                   battery=0 if n in (2, 3) else None, entities=[]) for n in roles]
        calls = []

        class Client:
            async def read_attribute(self, node_id, paths):
                calls.append(node_id)
                if node_id == 4:
                    raise TimeoutError
                return {"0/53/1": roles[node_id], "0/53/4": 42, "0/53/9": 1,
                        "0/53/64": 1024 + node_id, "0/53/7": []}

        client = Client()
        c._thread_sources = lambda devices: {
            d["id"]: (client, SimpleNamespace(node_id=int(d["id"]), available=True),
                      {"0/53/1": roles[int(d["id"])], "0/53/7": []}) for d in devices}
        clock = Mock()
        clock.monotonic.return_value = 100
        clock.time.return_value = 1000
        with patch.dict(c._read_thread_links.__globals__, time=clock), patch.dict(
                c._read_thread_links.__globals__["read_thread_samples"].__globals__, time=clock):
            await c._read_thread_links()
            self.assertEqual(calls, list(roles))
            c.data = await c._async_update_data()
            self.assertEqual(c.data["devices"][0]["next_attempt"], 4600)
            calls.clear()
            clock.monotonic.return_value = 500
            c.async_detail("1")
            self.assertFalse(c._details)
            c.async_request_scan()
            await c._read_thread_links()
            self.assertEqual(calls, [3, 5])
            self.assertEqual(c._partition_batch, {"3", "5"})
            c.data = await c._async_update_data()
            self.assertFalse(c.data["devices"][0]["thread"]["unconfirmed"])
            for elapsed, expected in [(900, [3, 4, 5]), (1800, [2, 3, 4, 5]), (3600, list(roles))]:
                calls.clear()
                clock.monotonic.return_value = 100 + elapsed
                await c._read_thread_links()
                self.assertEqual(calls, expected)

    def test_hourly_statistics_restart_and_retention(self):
        make = coordinator_class()
        entry = SimpleNamespace(options={}, data={}, entry_id="test")
        c = make(Mock(), entry)
        device = {"id": "plug", "status": "online", "thread": {
            "role": 5, "role_confirmed": True, "read_at": "t1",
            "links": [{"rssi": -67}]}}
        with patch("time.time", return_value=1000 * 3600):
            c.statistics.hours["280"] = {}
            c.statistics.observe([device], [], {}, True)
            c.statistics.observe([device], [], {}, True)
            c._event("availability", "info", "Plug", "online → offline", "plug")
            saved = c._stored()["hours"]
            c._event("availability", "info", "Plug", "online → offline", "plug")
            self.assertNotIn("280", saved)
            restored = make(Mock(), entry)
            restored.statistics.hours = saved
            device["thread"]["read_at"] = "t2"
            restored.statistics.observe([device], [], {}, True)
            row = restored.statistics.bucket()["devices"]["plug"]
            self.assertEqual((row["count"], row["sum"], row["losses"]), (2, -134, 1))

    async def test_registry_lookup_without_deprecated_attributes(self):
        hass = Mock()
        hass.config_entries.async_entries.return_value = [SimpleNamespace(entry_id="matter1")]
        c = coordinator_class()(hass, SimpleNamespace(options={}, data={}, entry_id="test"))
        helpers = c._devices.__globals__
        registry = SimpleNamespace(async_get=lambda key: None)
        helpers["dr"].async_get.return_value = registry
        lookup = helpers["dr"].async_entries_for_config_entry
        lookup.return_value = [SimpleNamespace(id="no_entities")]
        helpers["er"].async_get.return_value = SimpleNamespace(entities={})
        self.assertEqual(c._devices()[0]["id"], "no_entities")
        self.assertEqual(c._devices()[0]["status"], "unknown")
        lookup.assert_called_once_with(registry, "matter1")
        c._invalidate_registry(None)
        lookup.return_value = []
        self.assertEqual(c._devices(), [])

    async def test_sensor_platform_imports_and_setup(self):
        class CoordinatorEntity:
            def __init__(self, coordinator):
                self.coordinator = coordinator

        package = ModuleType("local_platforms")
        package.__path__ = [str(Path(__file__).resolve().parents[1] /
                                "custom_components" / "engelsoft_threadwatch")]
        modules = {
            "local_platforms": package,
            "homeassistant.core": SimpleNamespace(callback=lambda f: f),
            "homeassistant.const": SimpleNamespace(
                PERCENTAGE="%", EntityCategory=SimpleNamespace(DIAGNOSTIC="diagnostic")),
            "homeassistant.components.sensor": SimpleNamespace(
                SensorEntity=object, SensorEntityDescription=SimpleNamespace,
                SensorStateClass=SimpleNamespace(MEASUREMENT="measurement")),
            "homeassistant.components.binary_sensor": SimpleNamespace(
                BinarySensorEntity=object, BinarySensorDeviceClass=SimpleNamespace(PROBLEM="problem")),
            "homeassistant.helpers.device_registry": SimpleNamespace(DeviceInfo=SimpleNamespace),
            "homeassistant.helpers.update_coordinator": SimpleNamespace(CoordinatorEntity=CoordinatorEntity),
        }
        entry = SimpleNamespace(entry_id="test", runtime_data=SimpleNamespace(
            data={"health": {"score": 95, "findings": []}, "counts": {}}))
        with patch.dict(sys.modules, modules):
            entities = []
            for name in ("sensor", "binary_sensor"):
                platform = import_module("local_platforms." + name)
                await platform.async_setup_entry(None, entry, entities.extend)
            self.assertEqual(entities[0].entity_description.native_unit_of_measurement, "%")
            self.assertEqual(entities[0].native_value, 95)
            self.assertFalse(entities[-1].is_on)

    async def test_scan_cache_reserve_and_delayed_save(self):
        hass = Mock()
        hass.async_add_executor_job = asyncio.to_thread
        c = coordinator_class()(hass, SimpleNamespace(options={}, data={}, entry_id="test"))
        c.discovery.status = "ready"
        c._devices = lambda: [dict(id=str(n), name=str(n), status="online",
                                  area=None, entities=[]) for n in (1, 2)]
        calls = []

        class Client:
            async def read_attribute(self, node_id, paths):
                calls.append(node_id)
                return {"0/53/4": 42, "0/53/9": node_id, "0/53/1": 3, "0/53/64": 1024 + node_id, "0/53/7": []}

        client = Client()
        c._thread_sources = lambda devices: {
            d["id"]: (client, SimpleNamespace(node_id=int(d["id"]), available=True),
                      {"0/53/1": 3, "0/53/7": []}) for d in devices}
        await c._read_thread_links()
        self.assertEqual(calls, [1, 2])
        c._first_scan_complete = True
        c.data = await c._async_update_data()
        c.data = await c._async_update_data()
        self.assertEqual(c.data["partitions"][0]["state"], "split")
        self.assertEqual(c.performance["mesh_hits"], 1)
        self.assertFalse(await c._read_thread_links())
        c._priority_until["1"] = float("inf")
        await c._read_thread_links()
        self.assertEqual(calls, [1, 2, 1])
        self.assertEqual(len(c._thread_reads), 2)
        c.reserve.set(c.data["devices"][0], True)
        c.async_request_scan()
        await c._read_thread_links()
        self.assertEqual(calls, [1, 2, 1, 2])
        c.store.async_delay_save.assert_called_once_with(c._checkpoint, 300)
        saved = c._checkpoint()
        self.assertEqual(saved["history_tail"], c.data["history"])
        self.assertEqual(saved, c._stored())
