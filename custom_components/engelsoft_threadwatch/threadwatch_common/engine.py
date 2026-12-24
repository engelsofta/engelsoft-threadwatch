"""Protocol-independent diagnostics. Unknown is never counted as offline."""
from __future__ import annotations

from datetime import datetime, timezone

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


def assess(devices: list[dict], discovery: dict, overlaps: list[dict], lost_routers: set[str] | None = None,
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
            }}


def counts(devices: list[dict], discovery: dict) -> dict:
    services = discovery.get("services", [])
    mdns_known = discovery.get("status") == "ready"
    return {"devices": len(devices), **{status: sum(d["status"] == status for d in devices)
            for status in ("online", "offline", "partial", "unknown")},
            "border_routers": sum(s["kind"] == "border_router" for s in services) if mdns_known else None,
            "matter_advertisements": sum(s["kind"] == "matter_operational" for s in services) if mdns_known else None}
