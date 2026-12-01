# bier-apps

Nathan's MGU Store source for a BMW with iDrive 7 (MGU/ID7): Cockpit+, Waze ETA iOS, Seat Comfort and Side View,
with the fixes this car needs.

## Install

1. In MGU Store, open **Sources** and add `Biermienjo/bier-apps`, branch **main**.
2. Remove `metil31/idrive-apps` and `Hyperionism/idrive7-cockpit-plus` if they are there: the Store only updates an
   app from the source it came from, and takes an app over by its title once that source is gone.
3. **Check now** and install or update.

| App | Version | From | What is different here |
| --- | --- | --- | --- |
| **Cockpit+** | 0.9.22 | [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) (GPL-3.0) | English menus; FullView map part 1632 x 660 so waze-on-cluster can send packed updates |
| **Waze ETA iOS** | 0.3.12 | [metil31/idrive-apps](https://github.com/metil31/idrive-apps) (MIT) | Cluster overlays anywhere on the 1920 x 720 panel, sizes up to 200 % |
| **Waze CarPlay Reader** (tool) | 0.3.4 | [metil31/idrive-apps](https://github.com/metil31/idrive-apps) | Read boxes for this iPhone's split-screen and full-screen CarPlay layouts, gapped roundabout rings, turn card found when a "then" row moves it |
| **Cockpit+ FullView Companion** (tool) | 1.0.0 | Hyperionism | unchanged |
| **Seat Comfort** | 0.1.2 | [metil31/idrive-apps](https://github.com/metil31/idrive-apps) (MIT) | unchanged: front-seat heating at a cold start below a set outside temperature |
| **Side View** | 0.6.0 | [M850i-amn/idrive7-apps](https://github.com/M850i-amn/idrive7-apps) (MIT) | Camera over Waze and Cockpit+, place and size set in the app, nothing without a signal |
| **Side View camera** (tool) | 0.3.0 | M850i-amn, from Robert Nisipeanu's waze-on-cluster (GPL-3.0-or-later) | Draws on the whole cluster in the top layer; can be moved while it runs |

Side View needs the Surround View cameras and the Cluster renderer. Remove `M850i-amn/idrive7-apps` from the Store's
sources (or uninstall its Side View first): two copies would ask the camera unit at the same time.

Cockpit+ also needs cluster-render 2.9.8 and waze-on-cluster 2.9.4 from Hyperionism's releases; they are not built
here. Waze ETA iOS needs Waze visible on the CarPlay screen (split screen or full screen): Waze sends turns to the car
only as pixels on that screen.

`projects/cockpit-plus/UPSTREAM.md` says which upstream commit Cockpit+ comes from and how to take a newer one.
`AGENTS.md` has the rules for new iDrive settings screens.
