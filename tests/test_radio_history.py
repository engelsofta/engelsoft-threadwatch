"""Radio history preserves old parent samples and records confirmed, identified links."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "custom_components" / "engelsoft_threadwatch"))
from radio_history import device_sample


class RadioHistoryTests(unittest.TestCase):
    def test_confirmed_measurement_and_no_duplicate(self):
        times = {}
        device = {"id": "p", "status": "online", "thread": {
            "network_id": "n", "read_at": "2026-12-21T12:00:00Z",
            "router_radios": {"1": "a", "2": "b"},
            "links": [{"parent": True, "router": 1, "last_rssi": -66},
                      {"router": 2, "last_rssi": None, "rssi": -91},
                      {"router": 3, "rssi": -50}]}}
        state, parent, detail = device_sample(device, times)
        self.assertEqual((state, parent), ("online", -66))
        self.assertEqual(detail["peers"], {"n:a": -66, "n:b": -91})
        self.assertEqual(device_sample(device, times), ["online", None])
        device["thread"]["read_at"] = "2026-12-21T12:01:00Z"
        device["thread"]["unconfirmed"] = True
        self.assertEqual(device_sample(device, times), ["online", None])

    def test_unknown_peer_does_not_create_history(self):
        device = {"id": "p", "status": "online", "thread": {
            "network_id": "n", "read_at": "2026-12-21T12:00:00Z",
            "links": [{"router": 2, "rssi": -91}]}}
        self.assertEqual(device_sample(device, {}), ["online", None])
