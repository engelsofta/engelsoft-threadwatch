"""Exercise the actual scheduler, read concurrency and restart display cache."""
import asyncio
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] /
                       "custom_components" / "engelsoft_threadwatch"))
from background import ScanLoop, display_snapshot, clean_cached_snapshot, LEGACY_APP_EVENTS
from thread_links import read_thread_samples


class BackgroundTests(unittest.IsolatedAsyncioTestCase):
    def test_legacy_app_cache_is_removed_without_mutating_saved_data(self):
        old = {"schema_version": 1, "addon_status": "connected",
               "network": {"probes": []}, "addon_discovery": {"services": []},
               "devices": [{"id": "test", "thread": {"role": "router"}}],
               "discovery": {"services": []}, "health": {"score": 70}}
        cleaned = clean_cached_snapshot(old)
        self.assertEqual(cleaned["devices"], [{"id": "test"}])
        self.assertNotIn("network", cleaned)
        self.assertNotIn("addon_status", cleaned)
        self.assertNotIn("health", cleaned)
        self.assertIn("thread", old["devices"][0])
        old["addon_discovery"] = None
        self.assertIn("thread", clean_cached_snapshot(old)["devices"][0])
        self.assertIn("packet_loss", LEGACY_APP_EVENTS)
        self.assertNotIn("reserve_returned", LEGACY_APP_EVENTS)

    async def test_unattended_scan_and_manual_requests_coalesce(self):
        started = asyncio.Queue()
        release = asyncio.Event()
        calls = 0

        async def scan():
            nonlocal calls
            calls += 1
            await started.put(calls)
            await release.wait()

        loop = ScanLoop(scan, interval=.02)
        self.assertTrue(loop.request())
        self.assertFalse(loop.request())
        task = asyncio.create_task(loop.run())
        try:
            self.assertEqual(await asyncio.wait_for(started.get(), 1), 1)
            self.assertTrue(loop.busy)
            for _ in range(10):
                self.assertFalse(loop.request())
            await asyncio.sleep(.04)
            self.assertEqual(calls, 1)
            release.set()
            # Next scan is scheduled without a UI or a manual request.
            self.assertEqual(await asyncio.wait_for(started.get(), 1), 2)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        self.assertFalse(loop.busy)

    async def test_timeouts_do_not_starve_later_nodes_and_reserve_is_skipped(self):
        active = 0
        peak = 0
        called = []

        class Client:
            async def read_attribute(self, node_id, paths):
                nonlocal active, peak
                active += 1
                peak = max(peak, active)
                called.append(node_id)
                try:
                    if node_id < 4:
                        await asyncio.Event().wait()  # canceled by the read timeout
                    else:
                        await asyncio.sleep(0)
                    return {"0/53/1": 5, "0/53/7": []}
                finally:
                    active -= 1

        client = Client()
        attrs = {"0/53/1": 5, "0/53/7": []}
        sources = {str(i): (client, SimpleNamespace(node_id=i, available=i!=9), attrs)
                   for i in range(10)}
        samples, stats = await read_thread_samples(
            sources, {}, lambda key: key == "8", lambda: "fresh", timeout_seconds=.1
        )
        self.assertEqual(set(called), set(range(8)))
        self.assertEqual(peak, 4)
        self.assertEqual(stats, {"attempted": 8, "confirmed": 4})
        self.assertIsNone(samples[(client, 0)][1])
        self.assertEqual(samples[(client, 7)][2], "fresh")

    async def test_cancellation_releases_inflight_reads(self):
        entered = asyncio.Event()
        released = asyncio.Event()

        class Client:
            async def read_attribute(self, node_id, paths):
                entered.set()
                try:
                    await asyncio.sleep(10)
                finally:
                    released.set()

        client = Client()
        task = asyncio.create_task(read_thread_samples(
            {"a": (client, SimpleNamespace(node_id=1, available=True), {"0/53/7": []})},
            {}, lambda _: False, lambda: "now",
        ))
        await asyncio.wait_for(entered.wait(), 1)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        self.assertTrue(released.is_set())

    def test_restart_cache_is_display_only_and_respects_current_roster(self):
        thread = {"read_at": "yesterday", "role_confirmed": True, "links": []}
        saved = json.loads(json.dumps({
            "updated_at": "yesterday",
            "devices": [{"id": key, "thread": thread} for key in ("a", "b", "c")],
            "discovery": {"status": "ready", "services": [{"id": "router"}]},
            "health": {"score": 99},
        }))
        live = {
            "updated_at": "today", "devices": [{"id": "a"}, {"id": "b", "reserve": True}],
            "discovery": {"status": "starting", "services": []}, "health": {"score": 80},
        }
        panel = display_snapshot(live, saved, loading_radio=True)
        self.assertEqual(panel["cached_at"], "yesterday")
        self.assertTrue(panel["devices"][0]["thread"]["unconfirmed"])
        self.assertFalse(panel["devices"][0]["thread"]["role_confirmed"])
        self.assertNotIn("thread", panel["devices"][1])
        self.assertNotIn("thread", live["devices"][0])
        self.assertEqual(panel["health"], live["health"])
        self.assertEqual(panel["discovery"]["services"], [{"id": "router"}])
        self.assertTrue(saved["devices"][0]["thread"]["role_confirmed"])
        live["discovery"]["status"] = "ready"
        self.assertEqual(display_snapshot(live, saved, loading_radio=False), live)


if __name__ == "__main__":
    unittest.main()
