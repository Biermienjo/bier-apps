# bier-apps

Nathan's MGU Store source for a BMW with iDrive 7 (MGU/ID7): Bier Cockpit, Bier Map, Bier Route, Bier View and Bier Comfort,
with the fixes this car needs.

## Install

1. In MGU Store, open **Sources** and add `Biermienjo/bier-apps`, branch **main**.
2. If **Maps on cluster** is installed from another source, remove that app first, then install **Bier Map**.
   Remove `metil31/idrive-apps` and `Hyperionism/idrive7-cockpit-plus` if they are there: the Store only updates an
   app from the source it came from, and takes an app over by its title once that source is gone.
3. **Check now** and install or update.

| App | Version | Was | From | What is different here |
| --- | --- | --- | --- | --- |
| **Bier Waze** | 0.4.0 | new (from Bier Route) | [metil31/idrive-apps](https://github.com/metil31/idrive-apps) (MIT) | One app for Waze on the cluster and the HUD: the arrival from CarPlay itself (no Waze on the centre screen needed), the turn and the limit read from Waze when it is on the centre screen; BMW's own speed and music stay; two switches. Needs Bier Map for the map and the Bier Route Reader tool |
| **Bier Cockpit** | 0.17.2 | Cockpit+ | [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) (GPL-3.0) | English menus; FullView map part 1632 x 660 so waze-on-cluster can send packed updates; FullView can be widened to the left; Bier Cluster: an own design over the whole cluster ("Platinum": two silver dials whose needles the cluster turns itself, speed as GPU text, small Waze map in the middle, turn and arrival above it, music with the album art under it) |
| **Bier Map** | 0.8.1 | Maps on cluster | [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) (GPL-3.0-or-later) | 0.8.1: greys out "show the map on" and says so while Bier Cluster places the map (marker file written by Bier Cockpit); 0.8.0: its controls on one screen in the Bier style (the map code unchanged); two taps to patch or restart |
| **Bier Route** | 0.8.8 | Waze ETA iOS | [metil31/idrive-apps](https://github.com/metil31/idrive-apps) (MIT) | Cluster overlays anywhere on the 1920 x 720 panel, sizes up to 200 %; hides its panel parts while Bier Cluster draws them |
| **Bier Route Reader** (tool) | 0.8.0 | Waze CarPlay Reader | metil31 | Read boxes for this iPhone's split-screen and full-screen CarPlay layouts, gapped roundabout rings, turn card found when a "then" row moves it; `bier` flag for Bier Cluster; speed limit read without a route; Waze's day style and straight + right (or left) lanes read; full-screen turn card without a street name read right (was "1120 m" for "120 m"); Bier Route and Bier Cluster each keep their own lease |
| **Bier Cockpit FullView** (tool) | 1.0.1 | Cockpit+ FullView Companion | Hyperionism | Name only |
| **Bier Comfort** (was Bier Heat) | 0.6.4 | Seat Comfort | metil31 (MIT) | Rewritten: move the front seats (hold to move, 3 memories a seat), heat them through their seat modules (now or at a cold start) and easy exit; built from snorkmitzumi's and NamelsMissing's published seat facts, no code of theirs |
| **Bier View** | 0.9.2 | Side View | [M850i-amn/idrive7-apps](https://github.com/M850i-amn/idrive7-apps) (MIT) | Camera over Waze and Bier Cockpit, place and size set in the app, nothing without a signal |
| **Bier View Camera** (tool) | 0.5.2 | Side View camera | M850i-amn, from Robert Nisipeanu's waze-on-cluster (GPL-3.0-or-later) | Draws on the whole cluster in the top layer; can be moved while it runs |

Bier View needs the Surround View cameras and the Cluster renderer. Remove `M850i-amn/idrive7-apps` from the Store's
sources (or uninstall its Side View first): two copies would ask the camera unit at the same time.

Bier Cockpit and Bier Map also need cluster-render 2.9.8 and waze-on-cluster 2.9.4 from Hyperionism's releases; they are not built
here. Bier Cockpit 0.15.7 and later also require the Bier Route Reader tool (0.6.0 for 0.17.2) for Bier Cluster's limit, arrival and turns. Bier Route needs Waze visible on the CarPlay screen (split screen or full screen): Waze sends turns to the car
only as pixels on that screen.

`projects/cockpit-plus/UPSTREAM.md` says which upstream commit Cockpit+ comes from and how to take a newer one.
`AGENTS.md` has the rules for new iDrive settings screens.
