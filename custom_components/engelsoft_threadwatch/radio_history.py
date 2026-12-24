"""Confirmed RSSI history for parent and identified Thread neighbors."""
from __future__ import annotations


def peer_key(thread, link):
    """Use a stable extended radio address, never only a reusable router ID."""
    network = thread.get("network_id")
    address = thread.get("router_radios", {}).get(str(link.get("router")))
    return f"{network}:{address}" if network and address else None


def signal_value(link):
    value = link.get("last_rssi")
    if value is None:
        value = link.get("rssi")
    return value if type(value) is int and -128 <= value <= 0 else None


def device_sample(device, signal_times):
    """Preserve the legacy [state, parent RSSI] format; append fresh peer readings."""
    thread = device.get("thread", {})
    stamp = thread.get("read_at")
    sample = [device["status"], None]
    if not stamp or thread.get("unconfirmed") or signal_times.get(device["id"]) == stamp:
        return sample
    signal_times[device["id"]] = stamp
    peers = {}
    for link in thread.get("links", []):
        if link.get("unconfirmed"):
            continue
        value = signal_value(link)
        if value is None:
            continue
        if link.get("parent"):
            sample[1] = value
        key = peer_key(thread, link)
        if key:
            peers[key] = value
    if sample[1] is not None or peers:
        # Keep a bounded set of observed router neighbors per reading.
        sample.append({"time": stamp, "peers": dict(list(peers.items())[:32])})
    return sample
