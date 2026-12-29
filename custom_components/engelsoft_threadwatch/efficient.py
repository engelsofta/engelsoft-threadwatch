"""Incremental, per-connection updates and lossless storage for radio history."""
from __future__ import annotations

import base64
from collections import deque
import json
import zlib


def delta(old, new):
    if old is None:
        return {"full": new}
    changes = {}
    packet = {"set": changes, "remove": list(old.keys() - new.keys())}
    for key, value in new.items():
        previous = old.get(key)
        if key in old and previous == value:
            continue
        if key in ("history", "events") and previous:
            # Append-only, bounded buffers. Identity avoids ambiguous timestamps.
            for index in range(len(value) - 1, -1, -1):
                if value[index] is previous[-1]:
                    packet[key] = {"keep": index + 1, "append": value[index + 1:]}
                    break
            else:
                changes[key] = value
        elif key == "devices" and previous:
            known = {device["id"]: device for device in previous}
            packet[key] = {"order": [device["id"] for device in value],
                           "changed": [device for device in value if known.get(device["id"]) != device]}
        else:
            changes[key] = value
    return packet


def pack_history(rows):
    """Compress one immutable block in the executor, reusing repeated IDs."""
    raw = json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode()
    return base64.b64encode(zlib.compress(raw, 3)).decode("ascii")


class History:
    """Bounded live rows, cached compressed blocks and a small unsealed tail."""
    def __init__(self, limit, saved=None):
        self.rows = deque(maxlen=limit)
        self.blocks = deque(maxlen=limit // 60)
        self.tail = []
        saved = saved or {}
        for payload in saved.get("history_blocks", []):
            block = json.loads(zlib.decompress(base64.b64decode(payload)))
            if len(block) != 60:
                raise ValueError("Invalid history block")
            self.blocks.append(payload)
            self.rows.extend(block)
        pending = saved.get("history_tail", saved.get("history", []))
        self.rows.extend(pending)
        for i in range(0, len(pending), 60):
            part = pending[i:i+60]
            if len(part) == 60:
                self.blocks.append(pack_history(part))
            else:
                self.tail = part

    async def append(self, sample, executor):
        self.rows.append(sample)
        self.tail.append(sample)
        if len(self.tail) >= 60:
            payload = await executor(pack_history, self.tail[:60])
            self.blocks.append(payload)
            del self.tail[:60]

    def dump(self):
        return {"history_blocks": list(self.blocks), "history_tail": list(self.tail)}


def priority_ids(devices):
    result = set()
    for device in devices:
        t = device.get("thread") or {}
        if device.get("reserve") or device["status"] == "offline":
            continue
        if (device["status"] != "online" or not t or t.get("unconfirmed") or t.get("weak")
                or any(link.get("parent") and link.get("lqi") == 1 for link in t.get("links", []))
                or any(hop.get("weak") for path in t.get("paths", []) for hop in path["links"])):
            result.add(device["id"])
    return result
