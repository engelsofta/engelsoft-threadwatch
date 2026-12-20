# Engelsoft ThreadWatch

**Finally, a clear view of your Thread network. Less guesswork, more mesh.**

Select a Matter device in Home Assistant to see its Thread parent, inspect radio links and follow reported hops toward a border router. Compare link quality (LQI) and signal strength (RSSI) to find weak spots. A plug can be reachable over Matter even when its Thread router role is inactive, so ThreadWatch shows both states separately.

![Anonymized ThreadWatch mesh showing a weak link to a water leak sensor](docs/mesh.svg)

*Anonymized illustration based on the dashboard.*

## Installation

1. In HACS, open **Custom repositories** and add `https://github.com/engelsofta/engelsoft-threadwatch` as an **Integration**. Download **Engelsoft ThreadWatch**.
2. Restart Home Assistant.
3. Go to **Settings → Devices & services → Add integration** and select **Engelsoft ThreadWatch**. Leave the optional token blank for standalone use.
4. Open **ThreadWatch** in the sidebar with an administrator account.

For manual installation, copy `custom_components/engelsoft_threadwatch` into your Home Assistant `config/custom_components/` directory, then follow steps 2–4.

## Reading the map

Set up your devices in Home Assistant's Matter integration first. The map uses the diagnostics your devices expose. A neighbor link shows radio reachability. Highlighted paths are inferred from reported data and may differ from actual packet routes. Gaps indicate missing evidence.

[Changelog](CHANGELOG.md)

