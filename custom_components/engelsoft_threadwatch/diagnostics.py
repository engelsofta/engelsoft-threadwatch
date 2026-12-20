"""Privacy-preserving diagnostic export: no names, addresses, tokens or history."""
async def async_get_config_entry_diagnostics(hass, entry):
    data = entry.runtime_data.data or {}
    return {"schema_version": data.get("schema_version"), "updated_at": data.get("updated_at"),
            "addon_status": data.get("addon_status"), "counts": data.get("counts"),
            "coverage": data.get("health", {}).get("coverage"),
            "score": data.get("health", {}).get("score"),
            "finding_codes": [f["code"] for f in data.get("health", {}).get("findings", [])]}
