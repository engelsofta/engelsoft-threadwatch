"""Replay data must stay bounded and avoid unrelated entity state."""
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "custom_components" / "engelsoft_threadwatch"))
from timeline import record, unpack, battery_level, historical_routers


class TimelineTests(unittest.TestCase):
    def test_checkpoints_changes_and_expiry(self):
        device = dict(id="a", status="online", entities=["private"], thread={"parent_router": 1})
        data = dict(updated_at="2026-12-20T12:00:00Z", devices=[device, dict(id="b", reserve=True)],
                    discovery={"services": []}, health={}, radio={})
        frames = record([], data)
        data["updated_at"] = "2026-12-20T12:01:00Z"
        self.assertEqual(len(record(frames, data)), 1)
        device["thread"]["parent_router"] = 2
        frames = record(frames, data)
        self.assertEqual(frames[-1]["kind"], "change")
        self.assertEqual(unpack(frames[0]["payload"])["devices"],
                         [dict(id="a", status="online", thread={"parent_router": 1})])
        device["status"] = "offline"
        data["updated_at"] = "2026-12-20T12:02:00Z"
        frames = record(frames, data)
        self.assertEqual(frames[-1]["kind"], "offline")
        data["updated_at"] = "2026-12-20T12:07:00Z"
        self.assertEqual(len(record(frames, data)), 4)
        data["updated_at"] = "2026-12-22T12:07:00Z"
        self.assertEqual(len(record(frames, data)), 1)

    def test_restore_router_capability(self):
        stamp = "2026-12-20T12:00:00Z"
        thread = dict(role=5, role_confirmed=True, read_at=stamp, paths=[])
        devices = [dict(id="plug", status="online", thread=thread),
                   dict(id="old", status="online", thread=dict(thread, unconfirmed=True)),
                   dict(id="unknown", status="online", thread=dict(thread, role_confirmed=False))]
        frames = record([], dict(updated_at=stamp, devices=devices, discovery={"services": []}, health={}, radio={}))
        self.assertEqual(historical_routers(frames), {"plug"})

    def test_battery(self):
        sensor = SimpleNamespace(attributes={"device_class": "battery", "unit_of_measurement": "%"}, state="15")
        self.assertEqual(battery_level([None, sensor]), 15)
        sensor.state = "unavailable"
        self.assertIsNone(battery_level([sensor]))
