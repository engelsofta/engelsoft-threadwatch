"""Protocol-independent diagnostics. Unknown is never counted as offline."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from ipaddress import IPv6Address, IPv6Network
from typing import Any

SERVICE_TYPES = ("_meshcop._udp.local.", "_matter._tcp.local.", "_matterc._udp.local.")
MAX_HISTORY = 2880
MAX_EVENTS = 500


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def device_status(states: list[str | None]) -> str:
    if not states or all(s in (None, "unknown") for s in states):
        return "unknown"
    if all(s in (None, "unknown", "unavailable") for s in states):
        return "offline" if all(s == "unavailable" for s in states) else "unknown"
    return "partial" if any(s == "unavailable" for s in states) else "online"


def service_kind(service_type: str) -> str:
    return {
        SERVICE_TYPES[0]: "border_router",
        SERVICE_TYPES[1]: "matter_operational",
        SERVICE_TYPES[2]: "matter_commissionable",
    }.get(service_type, "other")


def service_name(name: str, service_type: str) -> str:
    suffix = "." + service_type
    return name[:-len(suffix)] if name.endswith(suffix) else name


def safe_txt(properties: dict[bytes, bytes | None]) -> dict[str, str]:
    """Only public discovery metadata needed by the UI; never credentials."""
    result = {}
    for key in (b"nn", b"xp", b"xa", b"tv", b"vn", b"mn"):
        value = properties.get(key)
        if value is not None:
            result[key.decode()] = value.hex() if key in {b"xp", b"xa"} else value.decode("utf-8", "replace")[:128]
    return result


def normalized_routes(raw: list[dict]) -> list[dict]:
    result = []
    for row in raw:
        if not isinstance(row, dict):
            continue
        dst = row.get("dst", "default")
        try:
            dst = str(IPv6Network(dst, strict=False)) if dst != "default" else "::/0"
        except (ValueError, TypeError):
            continue
        nexthops = row.get("nexthops") or [row]
        for hop in nexthops:
            result.append({
                "prefix": dst, "table": str(row.get("table", "main")),
                "metric": row.get("metric", 0), "protocol": row.get("protocol", ""),
                "type": row.get("type", "unicast"), "gateway": hop.get("gateway", ""),
                "interface": hop.get("dev", ""), "weight": hop.get("weight"),
            })
    # Deduplicate routes while retaining different next hops.
    return sorted({tuple(r.items()): r for r in result}.values(),
                  key=lambda r: (r["prefix"], r["table"], str(r["metric"]), r["gateway"], r["interface"]))


def tracked_prefixes(routes: list[dict]) -> list[str]:
    """Routed ULA/GUA prefixes, not automatically proven Thread prefixes."""
    result = set()
    for row in routes:
        try:
            net = IPv6Network(row["prefix"])
        except (KeyError, ValueError):
            continue
        if row.get("type") == "unicast" and 0 < net.prefixlen < 128 and (
            net.subnet_of(IPv6Network("fc00::/7")) or net.subnet_of(IPv6Network("2000::/3"))
        ):
            result.add(str(net))
    return sorted(result)


def route_candidates(routes: list[dict]) -> list[dict]:
    """Potential equal-cost/multipath routes; never assert actual traffic distribution."""
    groups = defaultdict(set)
    for row in routes:
        if row.get("type") != "unicast":
            continue
        groups[(row["prefix"], row["table"], row["metric"])].add(
            (row["gateway"], row["interface"]))
    return [
        {"prefix": prefix, "table": table, "metric": metric,
         "next_hops": [{"gateway": gateway, "interface": interface}
                       for gateway, interface in sorted(hops)]}
        for (prefix, table, metric), hops in groups.items() if len(hops) > 1
    ]


def parse_channels(value: str | list[int], low: int, high: int) -> list[int]:
    if isinstance(value, str):
        value = [int(x.strip()) for x in value.split(",") if x.strip()]
    if any(type(x) is not int or not low <= x <= high for x in value):
        raise ValueError(f"Channels must be between {low} and {high}")
    return sorted(set(value))


def radio_overlaps(wifi: list[int], thread: list[int], zigbee: list[int]) -> list[dict]:
    """Approximate center-frequency overlap for 20 MHz 2.4 GHz Wi-Fi."""
    result = []
    for protocol, channels in (("Thread", thread), ("Zigbee", zigbee)):
        for channel in channels:
            freq = 2405 + 5 * (channel - 11)
            for w in wifi:
                delta = abs((2407 + 5 * w) - freq)
                if delta <= 12:
                    result.append({"a": f"WLAN {w}", "b": f"{protocol} {channel}",
                                   "delta_mhz": delta, "severity": "high" if delta <= 7 else "possible"})
    for t in thread:
        for z in zigbee:
            if t == z:
                result.append({"a": f"Thread {t}", "b": f"Zigbee {z}",
                               "delta_mhz": 0, "severity": "high"})
    return result


def ipv6_target(value: str) -> str:
    """Accept IPv6 literals only, requiring an interface scope for link-local."""
    address = IPv6Address(value)
    scope = address.scope_id
    if address.is_multicast or address.is_unspecified or address.is_loopback or address.ipv4_mapped:
        raise ValueError("Unicast IPv6 address required")
    if address.is_link_local and not scope:
        raise ValueError("Link-local IPv6 needs %interface")
    if scope and (len(scope) > 32 or not all(c.isascii() and (c.isalnum() or c in "_.-") for c in scope)):
        raise ValueError("Invalid IPv6 interface scope")
    return str(address)


def assess(devices: list[dict], discovery: dict, network: dict | None,
           overlaps: list[dict], lost_routers: set[str] | None = None,
           correlations: list[dict] | None = None) -> dict:
    """Return transparent heuristic warnings and a score based only on observed evidence."""
    findings = []
    def add(code, level, title, detail, subject="", points=0):
        findings.append(dict(code=code, level=level, title=title, detail=detail,
                             subject=subject, points=points))
    observed = any(d["status"] in ("online", "offline", "partial") for d in devices)
    for device in devices:
        if device["status"] == "offline":
            add("device_offline", "alert", "Matter-Gerät nicht verfügbar",
                "Alle aktivierten HA-Entitäten melden unavailable.", device["name"], 12)
        elif device["status"] == "partial":
            add("device_partial", "warning", "Matter-Gerät teilweise verfügbar",
                "Mindestens eine HA-Entität ist unavailable.", device["name"], 4)
    if discovery.get("status") == "ready":
        routers = [s for s in discovery.get("services", []) if s["kind"] == "border_router"]
        observed |= bool(routers)
        if not routers:
            add("no_border_router", "info", "Kein Border Router per mDNS sichtbar",
                "Bei Matter über WLAN normal; andere Netze/VLANs oder mDNS-Filter sind möglich.")
        for router in sorted(lost_routers or []):
            observed = True
            add("router_missing", "warning", "Border Router nicht mehr sichtbar",
                "Zuvor gesehen, jetzt nicht mehr per mDNS entdeckt; kein Nachweis eines Ausfalls.", router, 10)
    elif discovery.get("status") == "error":
        add("discovery_error", "info", "mDNS-Diagnose nicht verfügbar", "Discovery konnte nicht gestartet werden.")
    if network and network.get("status") == "ready":
        observed |= network.get("routes") is not None
        for probe in network.get("probes", []):
            target = probe["target"]
            loss = probe.get("loss_pct")
            if probe.get("route_status") == "no_route":
                add("no_route", "alert", "IPv6-Route fehlt", "Der Host hat keine nutzbare Route zu diesem Prüfziel.", target, 15)
            elif loss is not None and loss > 10:
                observed = True
                add("packet_loss", "warning", "ICMPv6-Paketverlust",
                    f"{loss:g}% im letzten Messfenster; ICMP kann blockiert oder gedrosselt sein.", target, 8)
        if network.get("multipath"):
            add("multipath", "info", "Mehrere mögliche IPv6-Nächste-Hops",
                "Gleiche Präfixe, Routingtabellen und Metriken. Kein Fehlernachweis.")
        if network.get("route_error"):
            add("route_error", "info", "IPv6-Routingdaten fehlen", "iproute2-Abfrage fehlgeschlagen.")
    if overlaps:
        add("radio_overlap", "warning", "Mögliche Funkkanal-Überlappung",
            "Aus manuell eingetragenen Kanälen berechnet (20 MHz WLAN angenommen).", points=5)
    for event in correlations or []:
        add("after_command", "warning", "Nicht verfügbar kurz nach HA-Befehl",
            "Zeitlicher Zusammenhang, kein Nachweis der Ursache.", event.get("subject", ""), 3)
    penalty = sum(f["points"] for f in findings)
    return {"score": max(0, 100 - penalty) if observed else None,
            "findings": findings, "coverage": {
                "matter": bool(devices), "mdns": discovery.get("status") == "ready",
                "host_routes": bool(network and network.get("routes") is not None),
                "icmp": bool(network and any(p.get("loss_pct") is not None for p in network.get("probes", []))),
            }}


def counts(devices: list[dict], discovery: dict) -> dict:
    services = discovery.get("services", [])
    mdns_known = discovery.get("status") == "ready"
    return {"devices": len(devices), **{status: sum(d["status"] == status for d in devices)
            for status in ("online", "offline", "partial", "unknown")},
            "border_routers": sum(s["kind"] == "border_router" for s in services) if mdns_known else None,
            "matter_advertisements": sum(s["kind"] == "matter_operational" for s in services) if mdns_known else None}
