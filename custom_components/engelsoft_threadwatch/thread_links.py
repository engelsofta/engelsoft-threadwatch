"""Reconstruct reported Thread links from Matter diagnostic attributes."""
from __future__ import annotations

import asyncio
import logging
import time
from collections import defaultdict
from base64 import b64decode

_LOGGER = logging.getLogger(__name__)

END_DEVICE_ROLES = {2, 3, 4}
WEAK_RSSI = -90
MEDIUM_RSSI = -85


def _number(value, minimum, maximum):
    if isinstance(value, str):
        try:
            value = int(value, 16 if value.lower().startswith("0x") else 10)
        except ValueError:
            return None
    return value if type(value) is int and minimum <= value <= maximum else None


def _field(entry, name, tag):
    return entry.get(name, entry.get(str(tag), entry.get(tag)))


def _rows(value):
    return [row for row in value if isinstance(row, dict)] if isinstance(value, list) else []


def _interface_address(attributes):
    """Use the operational Thread interface when cluster 53 omits ExtAddress."""
    for row in _rows(attributes.get("0/51/0")):
        if _field(row, "type", 7) != 4 or not _field(row, "isOperational", 1):
            continue
        value = _field(row, "hardwareAddress", 4)
        try:
            raw = b64decode(value, validate=True) if isinstance(value, str) else bytes(value) if isinstance(value, (bytes, list)) else b""
        except (ValueError, TypeError, OverflowError):
            continue
        if len(raw) == 8 and any(raw):
            return int.from_bytes(raw, "big")
    return None


def thread_report(attributes):
    """Read Matter cluster 53 on the root endpoint, including JSON TLV tags."""
    data = {key[5:]: value for key, value in attributes.items()
            if isinstance(key, str) and key.startswith("0/53/")}
    if not data:
        return None
    neighbors = []
    for row in _rows(data.get("7")):
        rloc = _number(_field(row, "rloc16", 2), 0, 0xFBFF)
        address = _number(_field(row, "extAddress", 0), 1, 2**64 - 1)
        if rloc is None and address is None:
            continue
        neighbors.append({
            "rloc": rloc, "address": address,
            "child": _field(row, "isChild", 13) is True,
            "lqi": _number(_field(row, "lqi", 5), 0, 255),
            "rssi": _number(_field(row, "averageRssi", 6), -128, 0),
            "last_rssi": _number(_field(row, "lastRssi", 7), -128, 0),
            "age": _number(_field(row, "age", 1), 0, 2**32 - 1),
        })
    routes = {}
    for row in _rows(data.get("8")):
        target = _number(_field(row, "routerId", 2), 0, 62)
        if target is not None and _field(row, "allocated", 8) is True:
            routes[target] = {
                "address": _number(_field(row, "extAddress", 0), 1, 2**64 - 1),
                "next_hop": _number(_field(row, "nextHop", 3), 0, 62),
                "established": _field(row, "linkEstablished", 9) is True,
            }
    return {
        "network": _number(data.get("4"), 0, 2**64 - 1),
        "partition": _number(data.get("9"), 0, 2**32 - 1),
        "role": _number(data.get("1"), 0, 6),
        "address": _number(data.get("63"), 1, 2**64 - 1) or _interface_address(attributes),
        "rloc": _number(data.get("64"), 0, 0xFBFF),
        "neighbors": neighbors, "routes": routes,
    }


def fallback_sample(attributes, previous):
    """Retain the last observation until HA reports a change."""
    cached = thread_report(attributes)
    if previous and previous[0] == cached:
        return cached, None, previous[2], previous[3]
    return cached, None, None, None


async def read_thread_samples(sources, previous, is_reserved, stamp, *, timeout_seconds=7,
                              on_attempt=None):
    """Read each available node independently, without starving queued nodes."""
    nodes = {(client, node.node_id): (node, attrs) for client, node, attrs in sources.values()}
    device_ids = {(client, node.node_id): device_id for device_id, (client, node, _) in sources.items()}
    limit = asyncio.Semaphore(4)
    # Publish a coherent scan, with historical fallback for failed reads.
    samples = {key: fallback_sample(attrs, previous.get(key))
               for key, (_, attrs) in nodes.items()}
    attempted = 0
    confirmed = 0

    async def read(key, node, attributes):
        nonlocal attempted, confirmed
        client, node_id = key
        if not node.available:
            return
        paths = [path for path in ("0/53/1", "0/53/4", "0/53/7", "0/53/8",
                                   "0/53/9", "0/53/63", "0/53/64") if path in attributes]
        if not paths:
            return
        async with limit:
            if is_reserved(device_ids[key]) or not node.available:
                return
            attempted += 1
            if on_attempt:
                on_attempt(key)
            try:
                async with asyncio.timeout(timeout_seconds):
                    values = await client.read_attribute(node_id, paths)
            except Exception as err:
                _LOGGER.debug("Thread diagnostic read for node %s failed: %s", node_id, type(err).__name__)
                return
            if not isinstance(values, dict):
                return
            # A route table alone cannot establish an end device's parent.
            role = values.get("0/53/1", attributes.get("0/53/1"))
            if role in (2, 3, 4) and not values.get("0/53/7") and "0/53/64" not in values:
                return
            if isinstance(values.get("0/53/7"), list) or isinstance(values.get("0/53/8"), list) or (
                role in (2, 3, 4) and values.get("0/53/64") is not None
            ):
                samples[key] = (samples[key][0], time.monotonic(), stamp(), values)
                confirmed += 1

    if nodes:
        # Each read has its own timeout, so slow devices cannot starve
        # later devices in a large mesh. No global batch cutoff.
        async with asyncio.TaskGroup() as group:
            for key, source in nodes.items():
                group.create_task(read(key, *source))

    return samples, {"attempted": attempted, "confirmed": confirmed}

def current_report(attributes, reading, now, max_age=300):
    """Use a direct sample only while HA's diagnostic snapshot is unchanged."""
    cached = thread_report(attributes)
    if not reading or cached != reading[0]:
        return cached, None, False
    _, taken, stamp, values = reading
    if values is None:
        return cached, None, True
    stale = taken is None or now - taken >= max_age
    live = {k: v for k, v in attributes.items() if k not in ("0/53/7", "0/53/8", "0/53/64")}
    live.update(values)
    return thread_report(live), stamp, stale


def _router_id(rloc):
    return rloc >> 10 if rloc is not None and rloc & 0x3FF == 0 else None


def _quality(link):
    rssi = link["last_rssi"] if link["last_rssi"] is not None else link["rssi"]
    if rssi is None:
        return "unknown"
    if rssi <= WEAK_RSSI:
        return "weak"
    return "medium" if rssi <= MEDIUM_RSSI else "good"


def _route(start, target, reports, label):
    """Follow reported next hops. Preserve a visible gap when a table is missing."""
    path = [start]
    links = []
    reason = None
    while path[-1] != target:
        current = path[-1]
        report = reports.get(current, {})
        route = report.get("routes", {}).get(target)
        next_hop = route["next_hop"] if route else None
        direct = any(_router_id(row["rloc"]) == target and not row["child"]
                     for row in report.get("neighbors", []))
        if next_hop is None or next_hop in path:
            if next_hop in path:
                reason = "Widersprüchliche Routingdaten"
            elif direct or (route and route["established"]):
                reason = "Direktlink gemeldet, Routenwahl offen"
            elif not report:
                reason = "Router ohne Diagnosedaten"
            elif not route:
                reason = "Kein Routeneintrag zum Ziel"
            else:
                reason = "Kein gültiger Next Hop"
            break
        measurement = next((row for row in report.get("neighbors", [])
                            if _router_id(row["rloc"]) == next_hop), None)
        links.append({
            "unconfirmed": report.get("unconfirmed", False),
            "from": label(current), "to": label(next_hop),
            "from_router": current, "to_router": next_hop,
            "lqi": measurement["lqi"] if measurement else None,
            "rssi": (measurement["last_rssi"] if measurement["last_rssi"] is not None
                     else measurement["rssi"]) if measurement else None,
            "quality": _quality(measurement) if measurement else "unknown",
            "weak": bool(measurement and _quality(measurement) == "weak"),
        })
        path.append(next_hop)
    return {"target": label(target), "hops": [label(router) for router in path],
            "target_router": target, "routers": path,
            "links": links, "reason": reason, "complete": path[-1] == target and reason is None}


def attach_thread_links(devices, reports, services):
    """Attach per-device diagnostics without merging different Thread partitions."""
    groups = defaultdict(list)
    for device in devices:
        report = reports.get(device["id"])
        if report is None:
            continue
        scope = report["network"], report["partition"]
        # A missing network/partition ID cannot establish a shared RLOC scope.
        groups[scope if None not in scope and device.get("status") != "offline"
               else (device["id"],)].append((device, report))

    border_names = {}
    for service in services:
        if service.get("kind") != "border_router":
            continue
        metadata = service.get("metadata", {})
        try:
            key = int(metadata["xp"], 16), int(metadata["xa"], 16)
        except (KeyError, ValueError, TypeError):
            continue
        border_names[key] = service["name"]

    # Resolve physical identities independently from routing tables. Cached
    # observations can identify the same radio without supplying live routes.
    identities = defaultdict(set)
    for report in reports.values():
        for row in report["neighbors"]:
            rid = _router_id(row["rloc"])
            if rid is not None and row["address"]:
                identities[report["network"], report["partition"], rid].add(row["address"])
        for rid, row in report["routes"].items():
            if row["address"]:
                identities[report["network"], report["partition"], rid].add(row["address"])
        rid = _router_id(report["rloc"])
        if rid is not None and report["address"] and report["role"] in {5, 6}:
            identities[report["network"], report["partition"], rid].add(report["address"])

    for group in groups.values():
        names = {}
        addresses = defaultdict(set)
        router_reports = {}
        for device, report in group:
            router = _router_id(report["rloc"])
            if router is None and report["address"] and report["role"] in {5, 6}:
                matches = [rid for (net, part, rid), values in identities.items()
                           if (net, part) == (report["network"], report["partition"])
                           and net is not None and part is not None and values == {report["address"]}]
                if len(matches) == 1:
                    router = matches[0]
            report["router_id"] = router
            if router is not None and report["role"] in {5, 6}:
                router_reports[router] = report
                names[router] = " · ".join(filter(None, (device["name"], device.get("area"))))
                if report["address"] is not None:
                    addresses[router].add(report["address"])
            for link in report["neighbors"]:
                neighbor = _router_id(link["rloc"])
                if neighbor is not None and link["address"] is not None:
                    addresses[neighbor].add(link["address"])
            for target, route in report["routes"].items():
                if route["address"] is not None:
                    addresses[target].add(route["address"])

        network = group[0][1]["network"]
        borders = {}
        for router, candidates in addresses.items():
            if len(candidates) == 1:
                name = border_names.get((network, next(iter(candidates))))
                if name:
                    borders[router] = name

        def label(router):
            return borders.get(router) or names.get(router) or f"Thread-Router 0x{router << 10:04X}"

        for device, report in group:
            links = []
            parent_id = None
            if report["role"] in END_DEVICE_ROLES:
                candidates = {_router_id(row["rloc"]) for row in report["neighbors"] if not row["child"]}
                candidates.discard(None)
                rloc = report["rloc"]
                if rloc is not None and rloc & 0x3FF:
                    parent_id = rloc >> 10
                elif len(candidates) == 1:
                    parent_id = next(iter(candidates))
            for row in report["neighbors"]:
                router = _router_id(row["rloc"])
                if router is not None:
                    name = label(router)
                elif row["rloc"] is not None:
                    name = f"Thread-Nachbar 0x{row['rloc']:04X}"
                else:
                    name = f"Thread-Nachbar {row['address']:016X}"
                links.append({key: row[key] for key in ("lqi", "rssi", "last_rssi", "age")} |
                             {"name": name, "router": router, "child": row["child"],
                              "parent": not row["child"] and router is not None and router == parent_id,
                              "quality": _quality(row), "weak": _quality(row) == "weak"})

            established = {rid for rid, route in report["routes"].items()
                           if route["established"] and rid != report["router_id"]}
            for link in links:
                link["established"] = link["router"] in established
            for rid in sorted(established.difference(link["router"] for link in links)):
                links.append({"name": label(rid), "router": rid, "established": True,
                              "parent": False, "weak": False, "quality": "unknown",
                              "rssi": None, "last_rssi": None, "lqi": None, "age": None})

            first_hop = next((link for link in links if link["parent"]), None)
            start = parent_id if report["role"] in END_DEVICE_ROLES else report["router_id"]
            paths = [_route(start, target, router_reports, label) for target in sorted(borders)
                     if start is not None]
            device["thread"] = {
                "role": report["role"],
                "network_id": f"{network:016x}" if network is not None else None,
                "radio_id": f"{report['address']:016x}" if report["address"] else None,
                "router_radios": {str(rid): f"{next(iter(values)):016x}"
                                  for rid, values in addresses.items() if len(values) == 1},
                "mesh_scope": f"{network:016X}/{report['partition']:08X}" if network is not None
                              and report["partition"] is not None else None,
                "parent": label(parent_id) if parent_id is not None else None,
                "parent_router": parent_id,
                "router": start if report["role"] in {5, 6} else None,
                "scope": f"{network:016X}/{report['partition']:08X}" if network is not None
                         and report["partition"] is not None and device.get("status") != "offline" else None,
                "links": links, "paths": paths,
                "weak": bool(first_hop and first_hop["weak"]),
            }
