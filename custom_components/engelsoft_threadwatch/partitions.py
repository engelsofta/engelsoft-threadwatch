"""Compare direct measurements within one full scan, separately per network."""
from collections import defaultdict


class PartitionTracker:
    def __init__(self):
        self.previous = {}
        self.cohort = {}
        self.runs = {}
        self.last_full = None
        self.leaders = {}
        self.changes = {}

    def _leaders(self, groups, devices, now, emit):
        """Compare unique full-scan reports. Never mix concurrent partitions."""
        by_id = {d["id"]: d for d in devices}
        current = {}
        for net, partitions in groups.items():
            for pid, members in partitions.items():
                candidates = [m for m in members if m["leader"]]
                if len(candidates) != 1:
                    continue
                key = (net, pid)
                device = by_id[candidates[0]["id"]]
                thread = device["thread"]
                signals = []
                for link in thread.get("links", []):
                    if (link.get("router") is None or link["router"] == thread.get("router")
                            or link.get("child") or (link.get("age") or 0) >= 300):
                        continue
                    value = link.get("last_rssi")
                    if value is None:
                        value = link.get("rssi")
                    if value is not None and -128 < value < 0:
                        signals.append(value)
                best = max(signals, default=None)
                old = self.leaders.get(key)
                changes = self.changes.get(key, [])
                if old and old["id"] != device["id"]:
                    self.changes[key] = changes
                    changes.append(now)
                    emit("leader_change", "info", device["name"],
                         f"Leader {net}/{pid}: {old['name']} → {device['name']}", device["id"])
                    if len(changes) == 3:
                        emit("leader_churn", "warning", device["name"],
                             "Mindestens 3 Leader-Wechsel in einer Stunde", device["id"])
                weak = best is not None and best <= -90
                same = old and old["id"] == device["id"] and old["pid"] == pid
                since = old["since"] if weak and same and old["weak"] else now
                count = old["count"] + 1 if weak and same else int(weak)
                tone = ("muted" if best is None else "good" if best > -85 else
                        "bad" if count >= 3 and now - since >= 300 else "warn")
                current[key] = dict(id=device["id"], name=device["name"], pid=pid,
                                    since=since, count=count, weak=weak, tone=tone, best=best)
        self.leaders = current


    def update(self, devices, direct, full, now, emit):
        # Only a successful direct read of BOTH attributes can establish membership.
        observed = {}
        active = {d["id"] for d in devices if not d.get("reserve")}
        for device in devices:
            key = device["id"]
            t = device.get("thread") or {}
            scope = t.get("mesh_scope")
            if (key not in active or key not in direct or device["status"] not in ("online", "partial")
                    or not scope or t.get("unconfirmed") or not t.get("read_at")):
                continue
            network, partition = scope.split("/")
            observed[key] = (network, partition)
            old = self.previous.get(key)
            if old and old[0] == network and old[1] != partition:
                emit("partition_change", "info", device["name"],
                     f"Partition {old[1]} → {partition}", key)
        self.previous = {k: v for k, v in self.previous.items() if k in active}
        self.previous.update(observed)

        if self.last_full is None or now - self.last_full >= 300:
            self.runs.clear()
            self.cohort.clear()
            self.leaders.clear()
        if full is not None:
            self.last_full = now
            self.cohort = {k: v for k, v in observed.items() if k in full}
        else:
            # A targeted read can invalidate old evidence, never create a new split.
            self.cohort = {k: v for k, v in self.cohort.items() if observed.get(k) == v}

        groups = defaultdict(lambda: defaultdict(list))
        for device in devices:
            key = device["id"]
            if key not in self.cohort:
                continue
            network, partition = self.cohort[key]
            t = device["thread"]
            leader = t.get("role_confirmed") and t.get("role") == 6
            groups[network][partition].append({"id": key, "leader": bool(leader)})

        for key, times in list(self.changes.items()):
            times[:] = [ts for ts in times if now - ts < 3600]
            if not times:
                del self.changes[key]
        if full is not None:
            self._leaders(groups, devices, now, emit)
        for net, partitions in groups.items():
            for pid, members in partitions.items():
                key = (net, pid)
                sample = self.leaders.get(key)
                leaders = [m for m in members if m["leader"]]
                if (len(leaders) == 1 and sample and sample["pid"] == pid
                        and sample["id"] == leaders[0]["id"]):
                    leaders[0].update(tone=sample["tone"], best=sample["best"],
                                      changes=len(self.changes.get(key, [])))
        result = []
        streaks = {}
        for network, partitions in sorted(groups.items()):
            ids = tuple(sorted(partitions))
            previous_ids, count, since = self.runs.get(network, ((), 0, now))
            if ids != previous_ids:
                count, since = 0, now
            if len(ids) > 1:
                if count == 0:
                    since = now
                count += int(full is not None)
                streaks[network] = (ids, count, since)
            members = sum(map(len, partitions.values()))
            state = ("persistent" if count >= 3 and self.last_full - since >= 300 else "split" if len(ids) > 1
                     else "single" if members >= 2 else "limited")
            result.append({"network": network, "state": state, "scans": count,
                           "groups": [{"id": pid, "members": partitions[pid]} for pid in ids]})
        self.runs = streaks
        return result
