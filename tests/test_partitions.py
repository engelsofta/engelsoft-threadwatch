import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "custom_components" / "engelsoft_threadwatch"))
from partitions import PartitionTracker


class PartitionTests(unittest.TestCase):
    def setUp(self):
        self.tracker = PartitionTracker()
        self.events = []
        self.devices = [{"id": k, "name": k, "status": "online",
                         "thread": {"mesh_scope": "A/" + k, "read_at": "now",
                                    "role": 6, "role_confirmed": k == "1"}} for k in "12"]

    def scan(self, now, full=True):
        return self.tracker.update(self.devices, set("12"), set("12") if full else None,
                                   now, lambda *event: self.events.append(event))

    def test_persistence(self):
        self.assertEqual(self.scan(0)[0]["state"], "split")
        self.assertEqual(self.scan(50, False)[0]["scans"], 1)
        self.scan(100)
        self.assertEqual(self.scan(180)[0]["state"], "split")
        self.assertEqual(self.scan(360)[0]["state"], "persistent")
        self.assertEqual(self.scan(660, False), [])
        self.assertEqual(self.scan(680)[0]["scans"], 1)

    def test_network_and_exclusions(self):
        self.devices[1]["thread"]["mesh_scope"] = "B/2"
        self.assertEqual([x["state"] for x in self.scan(0)], ["limited", "limited"])
        self.devices[1]["reserve"] = True
        self.devices[0]["thread"]["unconfirmed"] = True
        self.assertEqual(self.scan(10), [])

    def test_change_and_leader(self):
        groups = self.scan(0)[0]["groups"]
        self.assertEqual([g["members"][0]["leader"] for g in groups], [True, False])
        self.devices[1]["thread"]["mesh_scope"] = "A/1"
        self.assertEqual(self.scan(60, False)[0]["state"], "limited")
        self.assertEqual(self.scan(180)[0]["state"], "single")
        self.assertEqual(len(self.events), 1)
        self.assertEqual(self.events[0][0], "partition_change")

    def test_leader_signal(self):
        t = self.devices[0]["thread"]
        t["links"] = [{"router": 0, "last_rssi": -95}, {"router": None, "rssi": -50},
                      {"router": 2, "age": 350, "rssi": -60}, {"router": 3, "rssi": -98}]

        def tone(now, full=True):
            return self.scan(now, full)[0]["groups"][0]["members"][0]["tone"]

        self.assertEqual(tone(0), "warn")
        self.assertEqual(tone(180), "warn")
        self.assertEqual(tone(310, False), "warn")
        self.assertEqual(tone(360), "bad")
        t["links"].append({"router": 4, "rssi": -72})
        self.assertEqual(tone(540), "good")
        t["links"] = []
        self.assertEqual(tone(720), "muted")

    def test_leader_churn(self):
        self.devices[1]["thread"]["mesh_scope"] = "A/1"
        for i in range(5):
            for j, device in enumerate(self.devices):
                device["thread"].update(role_confirmed=True, role=6 if i % 2 == j else 5)
            self.scan(i * 180)
            self.scan(i * 180 + 1, False)
        kinds = [e[0] for e in self.events]
        self.assertEqual(kinds.count("leader_change"), 4)
        self.assertEqual(kinds.count("leader_churn"), 1)
        self.assertEqual(self.scan(4400)[0]["groups"][0]["members"][0]["changes"], 0)

    def test_partition_change_is_not_a_leader_change(self):
        self.devices[1]["thread"]["mesh_scope"] = "A/1"
        self.scan(0)
        for i, device in enumerate(self.devices):
            device["thread"].update(mesh_scope="A/2", role_confirmed=True, role=5+i)
        self.scan(180)
        self.assertEqual([e[0] for e in self.events], ["partition_change"] * 2)
