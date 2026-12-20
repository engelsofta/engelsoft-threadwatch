"""ThreadWatch constants."""
DOMAIN = "engelsoft_threadwatch"
TITLE = "Engelsoft ThreadWatch"
VERSION = "0.1.23"
PANEL = "engelsoft-threadwatch"
PLATFORMS = ["sensor", "binary_sensor"]
DEFAULTS = {
    "addon_url": "http://127.0.0.1:8098",
    "addon_token": "",
    "wifi_channels": "",
    "thread_channels": "",
    "zigbee_channels": "",
    "notifications": False,
}
UPDATE_SECONDS = 30
EVENT_ALERT = f"{DOMAIN}_alert"
