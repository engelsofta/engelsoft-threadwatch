# Changelog

## v0.1.55 · Let sleeping sensors lie.

**Your smart plug is on the night shift. Your motion sensor gets to sleep.**

ThreadWatch now gives battery devices a longer break between radio checks. Open **Layers → Demo** to explore the new activity map with fictional devices, or click a connection in your own mesh to see how reception differs by direction.

### Battery protection

- Sleepy end devices wait at least **60 minutes** between routine checks. Other detected battery end devices wait **30 minutes**. When a device needs closer attention, the minimum is **15 minutes**.
- Opening details, pressing **Refresh** or encountering a timeout respects those limits. Device diagnostics show the last attempt, the last successful reading and the next estimated check.
- Home Assistant availability updates continue between scans. Thanks to @frenck for suggesting a lighter schedule for sleepy devices.

### Follow a fault through the mesh

- Animate Home Assistant commands and state changes, highlight busy routes and inspect response times for matched on/off commands. Traffic follows estimated paths. The optional sound starts off.
- Jump from an event to a recorded mesh, compare two snapshots or simulate losing a router. Spot repeated parent changes, asymmetric reception and devices that shared a parent before an outage.
- Track partition splits and Leader changes. On supported Linux hosts, inspect passive Matter return traffic per border router.

### Devices and dashboards

- Explore up to 30 days of hourly statistics, battery estimates, device counters, firmware differences and channel overlap. Available details depend on the device and recorded history.
- Group devices by room or floor, save layouts and favorites in your browser, or use Ambient mode on a wall display.
- Add a mesh or device card to Lovelace. Export an anonymized PNG or Markdown report for troubleshooting. French, Italian, Dutch and Spanish now join German and English, with English fallback.

### Upgrading from v0.1.45

Restart Home Assistant after updating. Battery scheduling is automatic. Hourly statistics build up after installation. ThreadWatch migrates existing history to compressed storage. Older releases cannot read that format, so keep a pre-update backup if you plan to roll back.

[Card setup and usage](https://github.com/engelsofta/engelsoft-threadwatch/blob/v0.1.55/README.md#lovelace-cards) · [Full comparison](https://github.com/engelsofta/engelsoft-threadwatch/compare/v0.1.45...v0.1.55)

## v0.1.45 · My smart plug has a side gig. It’s a router.

**Your smart plug works two jobs. Now you can see when it clocks out of one.**

ThreadWatch remembers devices that have reported a router role. When a plug takes a break from routing, its split card still shows whether you can reach it over Matter. The router side distinguishes active, standby, unconfirmed and offline states.

### What else is new

- **Rewind the mesh.** Replay up to 24 hours of recorded changes and check the color-coded signal history to see when a link went downhill.
- **Follow the wires. Wait, what wires?** Hover to highlight links, click to toggle details and double-click to open the device in Home Assistant. Zoom spreads the map out while labels stay the same size.
- **Keep the substitutes warm.** Drag a device to Reserve to pause monitoring. When it comes back online, a gentle pulse lets you know. You decide when it rejoins the lineup.
- **Skip the loading ritual.** Open the last saved snapshot while fresh readings arrive in the background. Scans no longer queue up behind one another.
- **Find the odd one out.** Search, filter and sort reported partitions, even on a phone. An hourly signal dip alone no longer raises an incident.

### Upgrade note

ThreadWatch now runs as a standalone Home Assistant integration. The companion app interface has been removed. Signal history builds as new measurements arrive.

## v0.1.23 — Eye on the Mesh

**Your network has a watchful eye. It still can't find the missing remote.**

- Added a gold ThreadWatch icon in two resolutions for Home Assistant.
- Added a Marketplace installation link and a direct issue tracker link.
- Declared panel and optional Matter dependencies and added HACS and hassfest validation.

## v0.1.22 — 🧵 The Mesh Is No Longer a Mess

**Finally, a clear view of your Thread network. Less guesswork, more mesh.**

First public release of the Home Assistant integration.

- Explore Matter devices, Thread routers and border routers on an interactive map.
- Select a device to highlight its reported path and inspect LQI and RSSI.
- Distinguish radio neighbors from routing hops and spot incomplete paths.
- Track Matter availability and Thread router activity independently.
- Search the device list and review connection changes in light or dark mode.

Route visibility depends on the diagnostics exposed by your devices.
