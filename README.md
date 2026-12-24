<img src="custom_components/engelsoft_threadwatch/brand/icon.png" width="72" alt="ThreadWatch">

# Engelsoft ThreadWatch

<!-- ha-marketplace:exclude-start -->
[![Version](https://img.shields.io/github/v/release/engelsofta/engelsoft-threadwatch?color=b99745&label=Version&labelColor=444444)](https://github.com/engelsofta/engelsoft-threadwatch/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/engelsofta/engelsoft-threadwatch/total?label=Downloads&color=b99745)](https://github.com/engelsofta/engelsoft-threadwatch/releases)
[![Home Assistant Marketplace](https://img.shields.io/badge/Home%20Assistant-Marketplace-65a9dc?logo=homeassistant&logoColor=white)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=engelsofta&repository=engelsoft-threadwatch&category=integration)
[![Hassfest and HACS](https://img.shields.io/github/actions/workflow/status/engelsofta/engelsoft-threadwatch/validate.yml?branch=main&label=Hassfest%20%2B%20HACS&logo=github)](https://github.com/engelsofta/engelsoft-threadwatch/actions/workflows/validate.yml)
<!-- ha-marketplace:exclude-end -->

**Finally, a clear view of your Thread network. Less guesswork, more mesh.**

Select a Matter device in Home Assistant to see its Thread parent, inspect radio links and follow reported hops toward a border router. Compare link quality (LQI) and signal strength (RSSI) to find weak spots. A plug can be reachable over Matter even when its Thread router role is inactive, so ThreadWatch shows both states separately.

![Anonymized ThreadWatch mesh showing a weak link to Motion Sensor B](docs/mesh.webp)

*Anonymized illustration based on the dashboard.*

<!-- ha-marketplace:exclude-start -->
## Installation

[![Open in Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=engelsofta&repository=engelsoft-threadwatch&category=integration)

Open the link above in Home Assistant 2026.11 or later. If prompted, add ThreadWatch as a custom repository, then select **Install**. The built-in Marketplace is under **Settings → Marketplace**.

For manual installation, copy the folder `custom_components/engelsoft_threadwatch` into `config/custom_components/`.
<!-- ha-marketplace:exclude-end -->

## After installation

1. Restart Home Assistant and make sure your devices are set up in the Matter integration.
2. Go to **Settings → Devices & services → Add integration** and select **Engelsoft ThreadWatch**.
3. Optionally configure radio channels and notifications, then open **ThreadWatch** in the sidebar with an administrator account.

## Reading the map

The dashboard follows Home Assistant's language (German or English) and light/dark theme.

### Background monitoring

ThreadWatch monitors Home Assistant availability and discovery independently of the dashboard. Radio diagnostics run automatically after setup and again 60 seconds after each completed scan. Up to four devices are queried concurrently, with a seven-second timeout per read. Clicking **Refresh** requests a scan. Overlapping requests are coalesced.

The dashboard opens from the latest available snapshot without waiting for network reads. After a Home Assistant restart, saved radio and discovery data may be shown temporarily as historical until new observations arrive. The status indicator shows background activity and the last confirmed radio measurement. Saved display data does not generate live health alerts.

### Exploring the mesh

Hover to highlight connections. Double-click a device to open it in Home Assistant. Click once to toggle details and see its availability, latest reported RSSI/LQI and confirmed measurements from the last 24 hours. End devices show parent RSSI. Router neighbors are tracked individually when their stable radio address is known. A border router may show a measured link reported by a neighboring Matter device, rather than its own diagnostics. New peer histories build up after upgrading. Missing data is not estimated.

### Reserve bench

Drag a Matter device from the mesh or device list onto the **Reserve** segment of the glass status strip to exclude it from availability monitoring and the Health Score. The segment glows gold while dragging and confirms a successful drop. Select **Reserve** to open the popover and select **Reactivate** for an individual device to resume monitoring. The mesh remains visible underneath.

ThreadWatch stores the reserve list locally in Home Assistant and retains the last known radio diagnostics. Returning devices are marked in the reserve popover and stay excluded until you manually reactivate them. This setting does not change the device or its Thread router role. Independent network-wide findings remain active.

The map uses the diagnostics your devices expose. A neighbor link shows radio reachability. Highlighted paths are inferred from reported data and may differ from actual packet routes. Gaps indicate missing evidence.

[Changelog](https://github.com/engelsofta/engelsoft-threadwatch/blob/main/CHANGELOG.md) · [Report an issue](https://github.com/engelsofta/engelsoft-threadwatch/issues)

## License

Copyright 2026 engelsofta. Licensed under the [GNU General Public License, version 3 only](LICENSE) (GPL-3.0-only).
