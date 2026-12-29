<img src="custom_components/engelsoft_threadwatch/brand/icon.png" width="72" alt="ThreadWatch">

# Engelsoft ThreadWatch

<!-- ha-marketplace:exclude-start -->
[![Version](https://img.shields.io/github/v/release/engelsofta/engelsoft-threadwatch?color=b99745&label=Version&labelColor=444444)](https://github.com/engelsofta/engelsoft-threadwatch/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/engelsofta/engelsoft-threadwatch/total?label=Downloads&color=b99745)](https://github.com/engelsofta/engelsoft-threadwatch/releases)
[![Home Assistant Marketplace](https://img.shields.io/badge/Home%20Assistant-Marketplace-65a9dc?logo=homeassistant&logoColor=white)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=engelsofta&repository=engelsoft-threadwatch&category=integration)
[![Hassfest and HACS](https://img.shields.io/github/actions/workflow/status/engelsofta/engelsoft-threadwatch/validate.yml?branch=main&label=Hassfest%20%2B%20HACS&logo=github)](https://github.com/engelsofta/engelsoft-threadwatch/actions/workflows/validate.yml)
<!-- ha-marketplace:exclude-end -->

**Let sleeping sensors lie.** 💤

ThreadWatch maps your Matter devices in Home Assistant. Follow a sensor’s route to a border router, rewind an outage or see which devices depend on a single plug. A plug can still respond to commands while its Thread router role is on standby, so the map shows both states separately.

**New in v0.1.55** · Watch live activity, compare snapshots and give battery devices longer breaks between radio checks. [Read the release notes](https://github.com/engelsofta/engelsoft-threadwatch/releases/tag/v0.1.55).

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

| What you want to find out | Where to look |
| --- | --- |
| What do the new views look like? | Open the layers icon beside zoom and choose **Demo**. Select **Exit demo** to return to your devices. |
| Why did several sensors drop out? | Open **Events**, follow **Mesh ↗** to a recording and compare snapshots from before and after the outage. |
| Can I unplug this router? | Right-click it or choose **Simulate outage** in its diagnostics. The map uses known paths. Devices may discover new routes after an actual outage. |
| Is a link weak in both directions? | Hover over a line for readings, then click for the history of each measured direction. |
| Which devices report most often? | Open **Statistics → HA activity · Top 10**. Check the device’s counters and battery trend in **Open diagnostics**. |
| How fresh are the measurements? | Open **Health Score** and select the radio reading count to locate missing measurements. |

The dashboard follows Home Assistant's theme and language. French, Italian, Dutch and Spanish use English fallbacks for untranslated text.

### Activity and diagnostics

**Teal dots** follow state updates toward Home Assistant. **Purple dots** follow commands toward devices. The traffic overlay estimates forwarding over the last ten minutes using one known path per device. Actual packets can take different routes.

The counters include Home Assistant state events, including attribute changes and multiple entities per device. Response rings show the time from an on/off or toggle command to a matching state change on the same entity and context within ten seconds. These observations start when the integration loads.

Device details show cached Matter counters, fabric labels or vendor IDs, update entities, current values and Identify when a matching HA button exists. A warning appears at five attach attempts or three detachments, or 120 HA reports per hour on a battery device. Counters can cover more than one day. The seven-day charts use local hourly data and available HA Recorder battery statistics. The linear estimate needs 12 readings over at least 72 hours and a decline of three percentage points. A rise of more than four points resets the estimate.

Use the anonymous PNG or Markdown export for sharing. Markdown includes model, firmware and diagnostic values. The named PNG and full JSON export can include personal details.

### Lovelace cards

Register `/engelsoft_threadwatch_static/cards.js?v=0.1.55` as a JavaScript module in dashboard resources. Both cards require an administrator account.

**ThreadWatch · Device** shows one device’s parent, signal and battery trend. Select a Matter device in the visual editor or use its Home Assistant device ID in YAML.

```yaml
type: custom:threadwatch-device
device_id: YOUR_HOME_ASSISTANT_DEVICE_ID
```

**ThreadWatch · Mesh** embeds the full panel. Set the height in pixels.

```yaml
type: custom:threadwatch-mesh
height: 680
```

### Background monitoring

Availability changes trigger a refresh. Health checks run every 30 seconds. After an initial scan, routers and ordinary mains-powered devices are scanned about every three minutes, with targeted checks about once a minute for weak or unconfirmed links and recent route changes. Up to four devices are queried at once, with a seven-second timeout per read.

Sleepy end devices wait at least 60 minutes between diagnostic attempts, other detected battery devices 30 minutes. For devices flagged for priority checks the minimum is 15 minutes. These automatic limits also apply to failed attempts, **Refresh** and opening device details. Restarting the integration starts a new schedule. Device diagnostics show the last attempt, last measurement and estimated next check. Confirmed readings remain valid for the regular interval plus two minutes unless invalidated earlier. Only newly confirmed readings from the same full scan contribute to partition comparisons.

The visible panel subscribes to changes over WebSocket. It receives a full snapshot on connection and incremental updates afterward. Hidden tabs unsubscribe. History is compressed in blocks and saved about every five minutes. Reserve changes are saved immediately. An unexpected power loss can discard recent samples. Older versions cannot read the new compressed history format.

For performance counters and uncompressed JSON sizes, download the integration diagnostics in Home Assistant. The counters reset when the integration reloads.

The dashboard opens from the latest available snapshot without waiting for network reads. After a Home Assistant restart, saved radio and discovery data may be shown temporarily as historical until new observations arrive. The status indicator shows background activity and the last confirmed radio measurement. Saved display data does not generate live health alerts.

### Passive border router monitoring

Click a border router to see Matter traffic observed in the last ten minutes. A green dot means return traffic was seen on the reverse UDP flow within 30 seconds. The return router can differ from the outgoing router. Amber means at least three unanswered outbound observations across two or more devices since the last return. Grey includes idle links and unavailable measurements. These observations do not verify a Matter session or prove a router failure. They never affect the health score.

Enabled by default and switchable in the integration options. On Linux this requires an already permitted packet socket and visibility of the host Ethernet traffic. ThreadWatch sends no probes. The filter selects IPv6 UDP port 5540 and limits reads to the first 62 bytes. ThreadWatch matches known Thread addresses and router MACs from the existing neighbor cache or EUI-64 addresses. It excludes reserve devices and keeps only bounded observations in memory. Missing permissions, unresolved addresses, encapsulation or a separate container network can limit visibility.

### Thread partitions

Select a partition ID above the map to focus on its devices and their routes. Select it again to clear the filter. A crown identifies a device that reported the Leader role. Device details show recorded changes over the last 24 hours, subject to event retention.

ThreadWatch compares direct readings from the same full scan and Extended PAN ID. Green means at least two measured devices share a partition. Orange indicates multiple IDs. Red requires the same set of IDs over at least three consecutive full scans spanning five minutes. A gap of five minutes resets the streak. A single reading is neutral. Unconfirmed devices and spares do not count. This is an observation of the measured devices, not proof of an outage. No extra radio requests are made.

### Leader monitoring

The crown shows the strongest measured inbound router signal from the latest full scan. Green means above -85 dBm, amber means limited or temporarily weak, and red means at most -90 dBm for at least three consecutive scans spanning five minutes. Grey means insufficient data. Child devices and neighbor records aged five minutes or more are excluded. This does not measure packet loss or prove reachability in both directions.

The event log records changes between consecutive unambiguous Leader observations in the same network and partition. Three changes within an hour trigger a warning when the threshold is crossed. The rolling counter starts over after a restart. No additional device queries are required.

### Exploring the mesh

Hover to highlight connections. Double-click a device to open it in Home Assistant. Click once to toggle details and see its availability, latest reported RSSI/LQI and confirmed measurements from the last 24 hours. End devices show parent RSSI. Router neighbors are tracked individually when their stable radio address is known. A border router may show a measured link reported by a neighboring Matter device, rather than its own diagnostics. New peer histories build up after upgrading. Missing data is not estimated.

### Reserve bench

Drag a Matter device from the mesh or device list onto the **Reserve** segment of the glass status strip to exclude it from availability monitoring and the Health Score. The segment glows gold while dragging and confirms a successful drop. Select **Reserve** to open the popover and select **Reactivate** for an individual device to resume monitoring. The mesh remains visible underneath.

ThreadWatch stores the reserve list locally in Home Assistant and retains the last known radio diagnostics. Returning devices are marked in the reserve popover and stay excluded until you manually reactivate them. This setting does not change the device or its Thread router role. Independent network-wide findings remain active.

The map uses the diagnostics your devices expose. A neighbor link shows radio reachability. Highlighted paths are inferred from reported data and may differ from actual packet routes. Gaps indicate missing evidence.

[Changelog](https://github.com/engelsofta/engelsoft-threadwatch/blob/main/CHANGELOG.md) · [Report an issue](https://github.com/engelsofta/engelsoft-threadwatch/issues)

## License

Copyright 2026 engelsofta. Licensed under the [GNU General Public License, version 3 only](LICENSE) (GPL-3.0-only).
