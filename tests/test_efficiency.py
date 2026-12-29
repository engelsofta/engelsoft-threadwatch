"""Local regression tests for compact storage and bounded incremental messages."""
import asyncio
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] /
                       "custom_components" / "engelsoft_threadwatch"))
from efficient import History, delta, priority_ids


class EfficiencyTests(unittest.IsolatedAsyncioTestCase):
    async def test_short_history_and_block_rollover(self):
        history = History(120)
        rows = []
        for i in range(244):
            row = {"time": i, "devices": {"a": ["online", -60, {"peers": {"p": -71}}]}}
            rows.append(row)
            await history.append(row, asyncio.to_thread)
            if i in (0, 58, 59, 60, 119, 120, 178, 240):
                saved = json.loads(json.dumps(history.dump()))
                self.assertEqual(saved, history.dump())
                history = History(120, saved)
                self.assertEqual(list(history.rows), rows[-120:])

    def test_existing_history_is_migrated(self):
        rows = [{"time": i, "devices": {"d" * 32: ["online", -70]}} for i in range(2880)]
        history = History(2880, {"history": rows})
        self.assertEqual(list(History(2880, history.dump()).rows), rows)
        self.assertLess(len(json.dumps(history.dump())), len(json.dumps(rows)) // 3)

    def test_incremental_reorder_rollover_and_reset(self):
        a, b = {"id": "a"}, {"id": "b"}
        x, y, z = ({"time": i} for i in range(3))
        old = {"history": [x, y], "devices": [a, b], "events": [x], "cached_at": "old"}
        new = {"history": [y, z], "devices": [b, dict(a, battery=5)], "events": [z]}
        self.assertEqual(delta(None, old), {"full": old})
        patch = delta(old, new)
        self.assertEqual(patch["devices"], {"order": ["b", "a"], "changed": [new["devices"][1]]})
        self.assertEqual(patch["history"], {"keep": 1, "append": [z]})
        self.assertEqual(patch["set"], {"events": [z]})
        self.assertEqual(patch["remove"], ["cached_at"])
        self.assertEqual(delta(new, dict(new, scan=True)), {"set": {"scan": True}, "remove": []})

    def test_adaptive_filter(self):
        def device(key, **thread):
            return {"id": key, "status": "online", "thread": {"role": 3, **thread}}
        devices = [device("ok"), device("weak", weak=True), device("old", unconfirmed=True),
                   dict(device("offline", weak=True), status="offline"),
                   dict(device("bench", weak=True), reserve=True),
                   device("poor", links=[{"parent": True, "lqi": 1}])]
        self.assertEqual(priority_ids(devices), {"weak", "old", "poor"})
