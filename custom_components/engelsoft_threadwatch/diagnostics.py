"""Privacy-preserving diagnostic export: no names, addresses, tokens or history."""
import json


def payload_size(data):
    return len(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode())


async def async_get_config_entry_diagnostics(hass, entry):
    data = entry.runtime_data.data or {}
    performance = dict(entry.runtime_data.performance)
    performance["snapshot_json_bytes"] = await hass.async_add_executor_job(payload_size, data)
    performance["storage_json_bytes"] = await hass.async_add_executor_job(
        payload_size, entry.runtime_data._stored())
    return {"performance": performance,
            "schema_version": data.get("schema_version"), "updated_at": data.get("updated_at"),
            "counts": data.get("counts"),
            "coverage": data.get("health", {}).get("coverage"),
            "score": data.get("health", {}).get("score"),
            "finding_codes": [f["code"] for f in data.get("health", {}).get("findings", [])]}
