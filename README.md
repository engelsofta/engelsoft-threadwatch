<img src="custom_components/engelsoft_threadwatch/brand/icon.png" width="72" alt="ThreadWatch">

# Engelsoft ThreadWatch

<!-- ha-marketplace:exclude-start -->
[![Version](https://img.shields.io/github/v/release/engelsofta/engelsoft-threadwatch?label=Version&color=b99745)](https://github.com/engelsofta/engelsoft-threadwatch/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/engelsofta/engelsoft-threadwatch/total?label=Downloads&color=b99745)](https://github.com/engelsofta/engelsoft-threadwatch/releases)
[![Home Assistant Marketplace](https://img.shields.io/badge/Home%20Assistant-Marketplace-65a9dc?logo=homeassistant&logoColor=white)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=engelsofta&repository=engelsoft-threadwatch&category=integration)
[![Hassfest and HACS](https://img.shields.io/github/actions/workflow/status/engelsofta/engelsoft-threadwatch/validate.yml?branch=main&label=Hassfest%20%2B%20HACS&logo=github)](https://github.com/engelsofta/engelsoft-threadwatch/actions/workflows/validate.yml)
<!-- ha-marketplace:exclude-end -->

**Finally, a clear view of your Thread network. Less guesswork, more mesh.**

Select a Matter device in Home Assistant to see its Thread parent, inspect radio links and follow reported hops toward a border router. Compare link quality (LQI) and signal strength (RSSI) to find weak spots. A plug can be reachable over Matter even when its Thread router role is inactive, so ThreadWatch shows both states separately.

![Anonymized ThreadWatch mesh showing a weak link to a water leak sensor](docs/mesh.svg)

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
3. Leave the optional token blank for standalone use. Open **ThreadWatch** in the sidebar with an administrator account.

## Reading the map

The map uses the diagnostics your devices expose. A neighbor link shows radio reachability. Highlighted paths are inferred from reported data and may differ from actual packet routes. Gaps indicate missing evidence.

[Changelog](https://github.com/engelsofta/engelsoft-threadwatch/blob/main/CHANGELOG.md) · [Report an issue](https://github.com/engelsofta/engelsoft-threadwatch/issues)

## License

Copyright 2026 engelsofta. Licensed under the [GNU General Public License, version 3 only](LICENSE) (GPL-3.0-only).
