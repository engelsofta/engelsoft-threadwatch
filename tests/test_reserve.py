"""Test monitoring exclusions without a Home Assistant instance."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] /
                       "custom_components" / "engelsoft_threadwatch"))
from reserve import ReserveRoster
from threadwatch_common.engine import assess, counts


def device(key, status, **extra):
    return {"id": key, "name": key, "status": status, **extra}


class ReserveTests(unittest.TestCase):
    def test_explicit_reserve_excludes_offline_and_partial(self):
        bench = ReserveRoster()
        inactive = device("spare", "offline")
        real_issue = device("active", "offline")
        bench.set(inactive, True)
        active, reserve, returned = bench.apply([inactive, real_issue])
        self.assertEqual([d["id"] for d in active], ["active"])
        self.assertTrue(reserve[0]["reserve"])
        self.assertFalse(returned)
        discovery = {"status": "ready", "services": [{"kind": "border_router"}]}
        result = assess(active, discovery, [])
        self.assertEqual(result["score"], 88)
        self.assertEqual([f["subject"] for f in result["findings"]], ["active"])
        self.assertEqual(counts(active, discovery)["offline"], 1)

    def test_persistence_and_partial_recovery(self):
        reserve = ReserveRoster()
        reserve.set(device("spare", "offline"), True)
        saved = json.loads(json.dumps(reserve.entries))
        recovered = ReserveRoster(saved)
        active, bench, returned = recovered.apply([device("spare", "unknown")])
        self.assertFalse(active or returned)
        self.assertEqual(len(bench), 1)
        active, bench, returned = recovered.apply([device("spare", "partial")])
        self.assertFalse(active)
        self.assertEqual(returned, bench)
        self.assertTrue(bench[0]["reserve_returned"])
        restored = ReserveRoster(recovered.entries)
        online = device("spare", "online")
        self.assertEqual(restored.apply([online])[1], [online])
        self.assertTrue(online["reserve_returned"])
        restored.set(online, False)
        self.assertEqual(restored.apply([online])[0], [online])
        self.assertNotIn("reserve_returned", online)

    def test_online_device_remains_on_bench_after_recovery(self):
        roster = ReserveRoster()
        active = device("spare", "online")
        self.assertTrue(roster.set(active, True))
        self.assertFalse(roster.set(active, True))
        self.assertTrue(roster.apply([active])[1])
        # HA may briefly report unknown during startup.
        self.assertTrue(roster.apply([device("spare", "unknown")])[1])
        self.assertTrue(roster.apply([active])[1])
        self.assertTrue(roster.apply([device("spare", "offline")])[1])
        self.assertEqual(roster.apply([active])[2], [active])
        self.assertTrue(active["reserve"] and active["reserve_returned"])

    def test_manual_reentry_and_cached_thread_data(self):
        roster = ReserveRoster()
        offline = device("spare", "offline", thread={"links": [{"rssi": -75}],
                                                     "role_confirmed": True})
        roster.set(offline, True)
        restored = ReserveRoster(json.loads(json.dumps(roster.entries)))
        _, bench, _ = restored.apply([device("spare", "offline")])
        self.assertEqual(bench[0]["thread"]["links"][0]["rssi"], -75)
        self.assertTrue(bench[0]["thread"]["unconfirmed"])
        self.assertFalse(bench[0]["thread"]["role_confirmed"])
        self.assertTrue(restored.set(offline, False))
        active, bench, returned = restored.apply([offline])
        self.assertEqual(len(active), 1)
        self.assertFalse(bench or returned)
        self.assertFalse(restored.set(offline, False))


if __name__ == "__main__":
    unittest.main()
