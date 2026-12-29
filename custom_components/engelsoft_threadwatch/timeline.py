"""Bounded local mesh history. Payloads are requested individually."""
import base64
import json
import zlib
from datetime import datetime


def battery_level(states):
    for state in states:
        if state and state.attributes.get("device_class") == "battery" and state.attributes.get("unit_of_measurement") == "%":
            try:
                value = float(state.state)
            except (TypeError, ValueError):
                continue
            if 0 <= value <= 100:
                return round(value)
    return None


def unpack(payload):
    return json.loads(zlib.decompress(base64.b64decode(payload)))


def confirmed_routers(snapshot):
    """Learn only directly verified router/leader roles, keyed by HA device ID."""
    return {device["id"] for device in (snapshot or {}).get("devices", [])
            if (t := device.get("thread")) and t.get("role_confirmed")
            and t.get("role") in (5, 6) and not t.get("unconfirmed") and t.get("read_at")}


def historical_routers(frames):
    """One-time migration of evidence captured before capability tracking."""
    known = set()
    for frame in frames:
        try:
            known.update(confirmed_routers(unpack(frame["payload"])))
        except (KeyError, TypeError, ValueError, zlib.error):
            continue
    return known


def record(frames, snapshot):
    """Run in the executor. Keep five-minute checkpoints and intervening changes."""
    stamp = snapshot["updated_at"]
    now = datetime.fromisoformat(stamp).timestamp()
    frames = [f for f in frames if 0 <= now - f["ts"] <= 86400]
    devices = []
    signature = []
    for device in snapshot["devices"]:
        if device.get("reserve"):
            continue
        devices.append({k: v for k, v in device.items() if k != "entities"})
        t = device.get("thread") or {}
        signature.append([device["id"], device["status"], t.get("mesh_scope"), t.get("parent_router"),
                          t.get("role"), device.get("router_capable"),
                          [path.get("routers") for path in t.get("paths", [])]])
    routers = [s for s in snapshot["discovery"]["services"] if s["kind"] == "border_router"]
    signature.append(sorted(s["id"] for s in routers))
    signature.append([(n["network"], n["state"], n["groups"]) for n in snapshot.get("partitions", [])])
    key = zlib.crc32(json.dumps(signature).encode())
    if frames and frames[-1]["key"] == key and now - frames[-1]["ts"] < 300:
        return frames
    if frames and frames[-1]["time"] == stamp:
        frames.pop()
    data = {"updated_at": stamp, "devices": devices, "discovery": {"services": routers},
            "partitions": snapshot.get("partitions", []),
            "health": snapshot["health"], "radio": snapshot["radio"]}
    payload = base64.b64encode(zlib.compress(json.dumps(data).encode(), 3)).decode()
    offline = {d["id"] for d in devices if d["status"] == "offline"}
    previous = set(frames[-1]["offline"]) if frames else offline
    kind = "offline" if offline - previous else "change" if frames and key != frames[-1]["key"] else "sample"
    frames.append(dict(time=stamp, ts=now, key=key, offline=sorted(offline), kind=kind, payload=payload))
    size = 0
    for i, frame in enumerate(reversed(frames)):
        size += len(frame["payload"])
        if size > 6000000 or i >= 576:
            return frames[-i:] if i else []
    return frames
