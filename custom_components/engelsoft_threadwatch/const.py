"""ThreadWatch constants."""
DOMAIN = "engelsoft_threadwatch"
TITLE = "Engelsoft ThreadWatch"
VERSION = "0.1.55"
PANEL = "engelsoft-threadwatch"
PLATFORMS = ["sensor", "binary_sensor"]
DEFAULTS = {
    "wifi_channels": "",
    "thread_channels": "",
    "zigbee_channels": "",
    "notifications": False,
    "passive_routes": True,
}
UPDATE_SECONDS = 30
EVENT_ALERT = f"{DOMAIN}_alert"
