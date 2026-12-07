# bier-apps — working notes for Claude Code

@AGENTS.md

Nathan's MGU Store source for his BMW G20 330e (plug-in hybrid), iDrive 7 (MGU/ID7), KOMBI4 cluster (1920 x 720), HUD,
wireless CarPlay on an iPhone. Nathan writes in Dutch: answer in Dutch, short and concrete, one clear way forward
rather than a list of options. Code, comments and commit messages stay in English.

## Names

Shown names are one family; ids, folders and logs keep the old ones: Bier Cockpit (`id7_cockpit_plus`), Bier Map
(`robertn_waze_cluster`), Bier Route (`waze_eta_ro`), Bier Comfort (`scaune_calde_ro`, Bier Heat until 0.4.0), Bier View (`amn_sideview`).
Below, the old names still mean these apps.

Icons: `python3 icons/make_icons.py` draws all five (style: graphite tile, three stripes, white mark); raise the
app's version when its icon changes.

Bier Heat 0.2.0 (own threshold and level for the passenger) is not tried on the car yet. Nathan uses IterioDev's Seats
app unchanged from their own source: its licence (PolyForm Strict) allows no copy, rename or derivative here, and its
code is not to be read for ours.

App ideas proposed so far (Nathan was not convinced; none started): Bier Trip (electric vs petrol km and cost per ride),
Bier Charge (charging screen), Bier Winter (seat and wheel heating by temperature), Bier Park (one-tap camera on the
cluster), Bier Doctor (versions, status and errors of all Bier apps as a QR code).

## What is in here

| Path | What | Upstream |
| --- | --- | --- |
| `projects/cockpit-plus/` | Cockpit+ app (`id7_cockpit_plus`) and its tool `cockpit-fullview` | Hyperionism/idrive7-cockpit-plus, see `projects/cockpit-plus/UPSTREAM.md` |
| `projects/sound-drive/apps/waze_eta_ro` | Waze ETA iOS: arrival and maneuvers on the cluster and HUD | metil31/idrive-apps, branch mgu-romania |
| `projects/sound-drive/tools/waze-eta-reader` | Waze CarPlay Reader: captures the CarPlay screen and reads it (`ocr.js`) | metil31/idrive-apps |
| `projects/sound-drive/apps/scaune_calde_ro` | Seat Comfort: seat heating at a cold start | metil31/idrive-apps |
| `projects/side-view/` | Side View (`amn_sideview`) and its camera tool `amn-sideview-cam` (C++, binary committed) | M850i-amn/idrive7-apps, see `projects/side-view/UPSTREAM.md` |
| `projects/maps-on-cluster/` | Upstream's Bier Map menus app, kept unlisted as the way back; the Store builds `sound-drive/apps/robertn_waze_cluster` | robertnisipeanu/idrive-apps, see `projects/maps-on-cluster/UPSTREAM.md` |
| `test/side-view/` | Side View's logic with a stand-in camera unit and tool | ours |
| `projects/sound-drive/kit/` | metil31's build kit for the sound-drive apps | metil31/idrive-apps |
| `test/waze-eta-reader/` | Frames captured on the car and a test that reads them | ours |

`mgu-repo.json` at the root is what the MGU Store reads. Every app or tool the Store should offer must be listed there;
`projects/sound-drive/mgu-repo.json` is upstream's and is not read.

## How the MGU Store uses this repo

- The car adds this repo as a source: `Biermienjo/bier-apps`, branch `main`. Work on `main`.
- On a branch source the Store builds each app on the car with the `build` entry in `mgu-repo.json` (cwd = repo root),
  fetching only the app's folder plus its `build.shared` paths. Keep `shared` complete when an app needs more files.
- An update is offered only when the version goes up: raise `version` in the app's `app.json` or the tool's
  `component.json` with every change that should reach the car. Raise an app's `requires` when it needs a newer tool.
- The Store updates an installed component only from the source it came from. Nathan removed the metil31 and
  Hyperionism sources so this repo took the apps over by title.
- Cockpit+ needs cluster-render 2.9.8 and waze-on-cluster 2.9.4 from Hyperionism's releases. They are installed on the
  car and are not built here.

## Building and testing here

- Waze ETA iOS / Seat Comfort: `cd projects/sound-drive && python3 kit/tools/build.py <app_id> --preview-only`
  (the real build needs BMW's oap-sdk, which only exists on the car).
- Cockpit+: from the repo root,
  `python3 projects/cockpit-plus/vendor/cauliflowermossgrape-idrive7-apps/kit/tools/build.py --app-root projects/cockpit-plus --language en --omit-sdk id7_cockpit_plus`
  builds the full package into `projects/cockpit-plus/dist/` (do not commit `dist/`).
- Reader OCR: `node test/waze-eta-reader/frames.test.js` must print `ok` for every frame. Run it after any change to
  `ocr.js`. The frames are raw 1920 x 720 RGBA from the car's centre screen, gzipped.

- Side View: `node test/side-view/side-view.test.js`. After a change in `tools/amn-sideview-cam/vendor/`, rebuild the
  binary in Docker (`colima start`; the command is in that tool's README) and raise its `component.json` version.

## What the Store needs (learned on the car, 1 Dec 2026)

- A build script's `output` in `mgu-repo.json` must name the `.tgz` it leaves, never the staged folder.
- A tool's `component.json` `files[]` and `units[]` are read from its own folder: give `from` when a file sits deeper.
- An installed tool whose source was removed is taken over only by a listing with the same title: after a rename the
  old tool has to be removed on the car first.
- The displays hold two videos (cluster-render). Waze on cluster and HUD plus Bier View's camera is three: the camera
  was refused ("too many video buffers"). Bier View 0.6.3 pauses the HUD map while it shows (`cam/hudpause.js`);
  tried on the car: works (1 Dec 2026).
- Bier View 0.7.0 draws its frame as image layers (`cluster/camframe.js`, alert z 1000) over the video (z 990).
  The frame is not yet tried on the car. 0.8.0 (not tried): default 672 x 252, camera and frame fade 0.2 s. Keep Waze
  on the cluster while the camera shows: without it BMW's speed shows under Bier Cockpit's (Nathan keeps Cockpit's).
- cluster-render has 16 MB of pixel memory for all apps (image layers count twice, a video about four times its
  frame). On the car (1 Dec, after updating Bier Cockpit 0.9.24, Bier View 0.8.0, Bier Route 0.4.0) the camera was
  refused: "the service's pixel memory is full"; who holds it is not yet known (read cluster-render's status). Bier
  View 0.8.1 holds its frame only while the camera shows and sends nothing when idle (0.8.0 held 669 KB and sent 40
  messages a second). Same day: Cockpit did not start by itself, Bier Route read no ETA or turns, a black box showed;
  causes not found yet (the built packages are set to autostart).
- Shortcut buttons 1-8: highlight the app in BMW's app list without opening it, then hold the button.
- `oap_12237` is Bier Route on this car (not Cockpit+, as said below).

## The car's CarPlay layouts (1280 x 480 reference coordinates in `ocr.js`)

- Split screen (CarPlay dashboard): ETA row `01:19 ETA 7 min 5 km` at x 300-594, y 423-442; turn card top right with
  the icon at x 835-874, y 82-121 and the distance at x 903-1016, y 89-114. A "then" row moves the card up; `cardAreas()`
  finds the distance row instead of using fixed boxes. Roundabout icons are gradient rings with gaps (`wholeGlyph()`).
- Full screen: turn card top left (arrow x 139-181, y 38-86; distance x 209-296, y 49-75); ETA card bottom left
  (`01:33 arrival` x 131-312, y 393-417; `7 min · 4,3 km` x 130-288, y 433-454).
- Waze must be visible on the CarPlay screen. Over CarPlay Waze sends the car only its ETA
  (`ProjectedModeGuiding.waypoints`), no turns: maneuvers can only be read from the screen.
- Speed-limit sign: purple-blue rim (about 115,115,254), centre at 695,59 split / 1185,52 full screen; the Waze icon in
  the dock has its own shape here (`WAZE_DOCK_CAR`, needed before a limit is read). Calibrated on the two kept frames,
  both showing 30; other numbers and the car itself not yet tried. Bier Route 0.5.0 (`limit_card.js`) shows the limit
  with the car's own speed beside it, red above the limit (Nathan's choice, 1 Dec 2026; no margin). 0.5.1: the speed stays without a limit, because Nathan uses the cluster card as his main speed in
  place of Bier Cockpit's: never let it disappear while it is switched on. Tests:
  `node test/waze-eta-reader/{frames,limit-card,limit-app}.test.js`. The later limit checks in upstream's
  `test_waze_eta_ro.js` use its old positions (it already stops at line 49).
- Waze alerts, speed-limit sign and turn card on 84 frames from a drive (1 Dec 2026, 52 full screen, 32 split; kept
  outside the repo, they show the map): Reader 0.5.1 reads the limit on 73 of 75 frames with an ETA (it missed every
  90: Waze's digit 9; and a sign lower down while Waze shows its top buttons) and the turn distance on 68 of 75 (the
  first digit was cut when a narrow arrow, such as straight on, lets the text start earlier: 290 m read as 390 m,
  2,8 km not at all). Straight on is a kind now, and an icon it does not know ('other') still gives the distance.
  Reader 0.5.2 also reads: "0 m" at a roundabout, the card 130 px lower while Waze shows its top buttons (so does the
  sign), a split-screen card whose first row is centred (lane row, "Go straight on"), and Waze's alert cards (speed
  camera, average speed check, "Still there / Not there": kind camera or alert, with the distance; they cover the
  arrival card, which is why the ETA vanished from those 8 frames). Bier Route 0.7.0 shows alerts as cards of their
  own (HUD and cluster). Still unread: the sign mid-animation when speeding (one frame) and a card under the
  CarPlay app switcher. It looks every 0.5 s (was 4; reading takes ~10 ms on a PC) and the app asks every 0.25 s
  (was 2): a limit or turn took 8 s to show and then trailed. The Frames page shows the real pace in its Reader chip
  ("every 0.6 s"): read it off the car if it is still slow. Only speed cameras have been seen as alerts; police,
  hazard and jam cards are expected to read as kind alert with their distance. Tests: `test/waze-eta-reader/crops.test.js` (small crops, no street names).
- Lane guidance (`readLanes`) still uses upstream's positions and is not calibrated for this car.

## Frame collector (calibrating the Waze reader)

Bier Route 0.4.0 has "Keep screen frames this drive" (off by default, switches itself off when the car is no longer
ready). The reader (0.4.0, `collector.js`) keeps a 1920 x 720 frame every 10 s while Waze's arrival time reads (and
20 s after), at most 150 / 100 MB, newest kept, in `/var/opt/waze-eta-reader/frames` on the car. It needs a route in
Waze. Fetch them with Phone Terminal: `cd /var/opt/waze-eta-reader && tar -cf /tmp/waze-frames.tar frames`, download
`/tmp/waze-frames.tar`, then `rm /tmp/waze-frames.tar`. They show the map: keep them out of git (`.gitignore`); only
cropped parts Nathan has seen go into `test/`. Test: `node test/waze-eta-reader/collector.test.js`.
`projects/sound-drive/kit/tools/test_waze_eta_ro.js` already failed (line 49, a roundabout) before 0.4.0.

## Black boxes (Bier Cockpit 0.10.0; the box shows on the HUD in the car)

0.13.1 (not tried): the cluster's box (Box 4) also shows while waze-on-cluster has the map itself (Center Small Map /
Pure Stock Map), so it can cover BMW's own speed there; on the cluster black is black (on the HUD it is no light and BMW's
speed shines through). Box 4 starts at 348, 300, 300 x 150 (off); put it over BMW's speed, then Bier Route's speed card
(z 12, over the box's z 5) on top of it. Why: FullView's map is 2.1 times the pixels of Robert's and the KOMBI link
caps the frame rate; Center Small Map is the smooth one but shows BMW's speed.

`black_boxes.js`: cluster-render class `content` z 5 (over the map, under every `overlay` / `alert` layer), 4 x 4 black
images stretched, only while the map is drawn on that screen (HUD: waze-on-cluster's `hud_state` showing; cluster:
FullView hosted). Saved in setting `blackBoxes`. Box 3 (off) sits over BMW's HUD speed (x 135-395, y 308-378) to find
out whether BMW draws above apps. Car result (1 Dec 2026): laid over it, BMW's speed shines through the box, so an app
box cannot hide it; BMW's HUD settings have no speed switch either (only Navigatie; M View none). Nathan must
always keep some speed in view. Test: `node test/cockpit/black-boxes.test.js`.

## Map on the cluster: the options (1 Dec 2026)

Tried and dropped (1 Dec 2026): a hosted "small map on top of BMW" (1088 x 480 at 416,120, no mask): Nathan's photo
showed a hard rectangle over BMW's dials and bottom row, much uglier than Center Small Map, which is the layout he
likes (BMW's own map window with its chrome, Cockpit's widgets beside it). The speed card on the cluster (Bier Route
0.7.3 upright, 0.7.4 opaque) had BMW's big "0" showing through it because it was not solid. Use Center Small Map, the
opaque card, and Box 4 (0.13.1) over BMW's small digital speed if it still bothers. Nathan then asked for a map ABOVE the
speed in the OEM map's style, wider (his green lines: out to the dials' inner curves): Bier Cockpit 0.14.2 adds
`wide_band` (a band at FullView's width): wrong, Nathan's photo showed it far wider than he wanted and over the gear "D".
His green line follows the INSIDE of the dials (panel x ~390-1480, y ~110-620), which is what FullView shows (the map
between the dials, over BMW's speed and the dial's line). `oem_top` (mask_mode 3, 0.14.3) gave an oval: dropped. `fullview_lite` (0.14.4: smaller host rect, same mask) gave a plain
rectangle on the car: the mask belongs to the host rectangle, so the rectangle must stay FullView's. Dropped in 0.14.5.
Nathan wants EXACTLY FullView's shape (the black window between the grey dials), only a bit further left (BMW's small line
above the speed is still on the grey part). 0.14.5: setting `mapExtendLeft` (default 70 px, steps 0-160) widens FullView's
rectangle to the left only (x 144-ext, w 1632+ext): the shape's left edge moves ~0.85 x ext out, the right edge ~0.18 x ext
inwards. Not tried on the car. Test: `node test/cockpit/map-host.test.js`.

## Bier style screens

Nathan wants every app in Bier View's style: clear, friendly, very customisable. Shared look:
`projects/sound-drive/kit/runtime/bierui.js` (rail, switches, cards, steppers, chips; targets keyed so focus stays)
with `fullscreen.js` (from M850i-amn's kit, MIT). Done: Bier View, Bier Heat 0.3.0 (touch works on the car) and Bier
Bier Route 0.6.0 (`apps/waze_eta_ro/screen.js`, not tried on
the car; test `node test/waze-eta-reader/screen.test.js`). Cockpit 0.12.1 (`bier_shell.js` / `bier_menu.js`, not tried on the car; the kit's Settings list is the fallback; test:
`node test/cockpit/screen.test.js`). bierui.js is copied in both kits: keep them the same. Bier Map 0.8.0
(`sound-drive/apps/robertn_waze_cluster`, not tried on the car: kit build instead of the unit source package, driver
profile through `profile_proxy.js`, shortcut button must be assigned again; if its screen fails the map itself keeps
running; test `node test/bier-map/bier-map.test.js`). Bier Cockpit 0.11.0 moves each readout on its own (`element_offsets.js`); test:
`node test/cockpit/element-offsets.test.js`. 0.13.0: Move readouts has an Example button (`demo_readouts.js`: car ahead,
turn, road, arrival time; only standing still, 2 minutes; test `node test/cockpit/demo-readouts.test.js`).

Bier Heat on this car: it loads and touch works (1 Dec), but nothing switched on at 5.5 C. Likely: its command path is
for BDC_G05 and seats without their own module (this G20 has memory seats, option 459), or no real cold start was
seen. 0.4.0 has a Test page (one seat, level 1-3, no cold start or temperature; ready, standstill and the controller
and seat checks unchanged) that shows the car's raw answers. Do not weaken those checks without those answers.

## Working on the car

Nathan has root on the head unit through the **Phone Terminal** app (NamelsMissing/mgu-apps, with its tool Phone
Terminal Bridge): New session, scan the QR code, type commands in the phone browser. Commands time out after 15 s, so
never `find /`. Useful paths:

- Store-installed apps: `/var/opt/public/oap/oap_<uid>/source/` (Cockpit+ is `oap_12237`)
- Tools: `/var/opt/<tool-id>/current/` (e.g. `/var/opt/waze-eta-reader/current/ocr.js`), services `systemctl restart <id>`
- waze-on-cluster: `/var/opt/waze-on-cluster/features.conf` has `always_packed = 1` and `hosted_vpp_scale = 1`;
  its log is `/var/opt/waze-on-cluster/log/waze-on-cluster.log` (`grep -i packed` shows whether packing is used)
- Capture the centre screen: see the comment at the top of `test/waze-eta-reader/frames.test.js`

Patching files on the car is for trying things out; the lasting fix goes in this repo with a version bump.

## Bier View 0.9.0 (not tried on the car)

Shapes Wide / 16:9 / 4:3 / Square on the Position page (`camShape`, default wide; the size keeps meaning the 8:3
width, so a squarer shape keeps the height). Squarer: tool 0.5.0 crops, left signal the picture's left part, right the
right (Nathan: that is the blind spot; check on the car that the sides are right). The show was slow partly by our own
doing: 0.8.0 kept the picture invisible until the tool's word or 0.6 s, and the frame was drawn at each signal. Now it
fades in at once and each side's frame is drawn ahead. The Cameras page shows "Last time to picture" (and the camera
unit's share): ask for that number if it is still slow. Nathan also said the layout was no longer nice (no detail yet:
ask for a photo); the frame's edge and bar are slimmer now.

## Settings must survive updates (Nathan's rule)

Every layout, position and setting must still be there after an update, in every app: never rename or remove a saved
key without carrying its value over, never add `"reset"` or `retiredSettings` for a choice he made, and save through
the kit's `settings.set` (whole file, then rename). Run `node test/settings/keep.test.js` after any change to settings
or a kit. The kits keep `data/settings.json` in the app's own folder; whether the Store keeps that folder on an update
is not yet seen on the car. Bier Map's map settings are kept by its patch service (upstream).

## Open items

- [ ] **Bier Cockpit FPS and slow start** (FullView map much less smooth than Robert's; 1 Dec 2026 measurements).
  Cockpit's own drawing is cheap (~3 ms a tick, 0.06 MB/s). On the car (Waze over CarPlay) the phone's picture changes only
  3-4 times a second (163-217 of ~1806 decoded frames a minute "changed"); Apple Maps changes ~20 a second yet did not feel
  smoother, so the limit is the link to the KOMBI: cluster-render caps at 5500 KB/s (the cluster flashed black at 8000 and
  dropped a map at 5774 average), so it cannot be raised. FullView sends 1632 x 660, ~2.1 times Robert's 1088 x 480: about
  half the updates for the same bytes. Smoother but smaller: "Full-screen CarPlay map host" = Center Small Map, or the Bier
  Cluster small map (about 640 x 380 inside the hole, far fewer bytes; not yet measured). Slow start: render up 20:33:20,
  phone's stream 20:33:46, Cockpit hosts the map 20:34:30 (44 s after the stream); loading Cockpit takes tens of ms on the
  Mac, so the delay is not its code: still need the boot timeline from the car. In Phone Terminal after a ride:
  - `grep -E -i "packed|multiple of 4|in the last minute|waze:" /var/opt/waze-on-cluster/log/waze-on-cluster.log | tail -n 25`
  - `grep -v "^#" /var/opt/waze-on-cluster/features.conf`
  - `head -n 60 /run/cluster-render/status.txt`
- [ ] **Test the seats app** snorkmitzumi's Cockpit (not Bier Cockpit), unchanged, from `snorkmitzumi/idrive-apps`,
  Releases. Its seat control is PolyForm Noncommercial (copy, change and rename allowed with the notice); tested by
  its author on a G26 only, moves seats only while standing still, 2 memories. It needs a renderer and
  `mgu-inputgate`: stop if the Store wants to replace or remove something. Only the Seats tab on (Driving stays),
  Easy entry off, IterioDev's Seats not active at the same time (note its memories first). Test parked, passenger
  seat first, nobody on it, nothing behind the seats, a hand at the seat switches. Send a photo of the Seats page,
  what worked, any red error, and whether Bier View and Bier Cockpit still work. If good: make "Bier Seats" from it
  (seats only, Bier icon, keep its licence and Required Notice).
- [ ] Try Bier View 0.8.0 on the car: speed free beside the frame, the fade, frame on top of the picture.
- Waze ETA iOS: show Waze's ETA from `ProjectedModeGuiding.waypoints` when the screen cannot be read (needs that
  interface added to the app's `signals` in `app.json`; see arefahmad/idrive7-apps `apps/aref_eta` for the fields).
- Calibrate lane guidance and the "then" layout once frames of them exist.
- [ ] **Wanted by Nathan (1 Dec 2026), Bier Route, on HUD and cluster.** All need frames from the car first.
  Decided: keep our own cards (placeable, own style), not BMW's HUD arrows through `ProjectedModeGuiding` as
  JustAnotherPU/waze-hud does (which also reads Waze from the screen: Waze sends CarPlay no turns). Work goes into
  better reading and nicer cards.
  Card style chosen: B "Bier-stijl" (as the icons and Bier View's frame): graphite card (#1c1c1e), round corners
  (radius about 22 at 640 wide), three slanted stripes bottom right, white text. Turn card: white arrow and distance,
  lanes under it with the right one white. Alert card: round icon, kind and distance. Speeding: limit sign (white disc,
  red rim) with the true speed in red and "km/u, te snel"; under the limit only the sign. Show red only some km/h over
  the limit (margin: Nathan picks later).
  - Waze alerts (police, accident, jam, hazard) with their distance: the Reader reads them (kind + distance, since 0.5.x) and Bier Cluster shows a chip; real card kinds still to collect (frames list below).
  - Speed limit with the true speed beside it: done in 0.5.0 (see the CarPlay layouts above), to try on the car.
  - Lane guidance: `readLanes` and `drawLanes` exist (fullscreen layout only), not calibrated for this car.
  - Arrival time from `ProjectedModeGuiding.waypoints` when the screen cannot be read (the item above).
- Reader 0.5.3 keeps small crops by itself (no switch) of what it sees but cannot read: a speed-limit sign with a digit
  it does not know (the reader knows 0 1 2 3 5 7 9 on Waze's sign: 40, 60, 80 are unread, never guessed), an alert
  card with no readable distance, a turn icon it only calls 'other'. Only the sign, the card or the icon, one of a kind
  per 30 s, at most 60, in `/var/opt/waze-eta-reader/unknown` (`unknown.js`). Fetch: Phone Terminal,
  `cd /var/opt/waze-eta-reader && tar -cf /tmp/waze-unknown.tar unknown`, then `rm /tmp/waze-unknown.tar`. Bier Route's
  Frames page shows the count and can delete them. On the 84 frames of 1 Dec it would have kept 3 icons, no sign, no alert.
  Alerts and turn icons are read by structure (an orange button over a "In N m" row; an icon left of a distance), so a
  new kind of alert should still come out as kind alert with its distance, a new icon as 'other' with its distance.
- [ ] **Frames still wanted for the reader** (research 1 Dec 2026, Waze help pages; no source shows the CarPlay cards):
  alerts Waze users can report: police (visible, hidden, other side, mobile camera), accident (minor, major), traffic
  jam (moderate, heavy, standstill), hazard on the road (construction, car on shoulder, broken traffic light, pothole,
  object, blocked lane left / centre / right), on the shoulder, bad weather (slippery, flood, fog, ice), closure, map
  issue, roadside help; cameras (speed, red light, speed + red light, stop sign, mobile). Seen so far: speed camera,
  average speed check, and a "Still there / Not there" card (blue icon, "In 360 m"). Not seen: all the others, any
  alert in split screen. Limits seen: 30, 50, 70, 90, 120; wanted: 20, 40, 60, 80, 100, 130, no sign. Turns seen: left,
  right, roundabout exit 1, fork left / right, straight, an unknown icon; wanted: roundabout exit 2+, U-turn, exits,
  "then" rows, arrival. Waze keeps no variable limits (it stores the regular one).
- [ ] **Test the frame collector** (Bier Route 0.4.0 and its reader). Best two separate rides, fetching the frames after
  each (only about 22 minutes are kept): one with Waze full screen (lanes are only read there), one split screen. Change
  the layout parked. Switch "Keep screen frames this drive" on (it goes off when the car is no longer ready), have a
  route, aim for alerts, speed-limit signs and multi-lane exits. Check the kept count rises. Fetch as in "Frame
  collector" above, put the tar in Downloads (not in the repo) and say so.
- [ ] **Emergency-braking recording** (wanted by Nathan). Parked, in iDrive: find the Drive Recorder settings (sources
  say Car > Settings > Driver assistance > Drive Recorder, or Settings > Drive Recorder), switch recording allowed
  and automatic recording on (and "before the event" if offered), send a photo; check again after a software update.
  Never brake hard on purpose to test. Then send the output of the command below. Mind Belgian dashcam privacy rules.
  First on the car: does BMW's own Drive Recorder (option 6DR)
  already save on hard braking with automatic recording on? BMW names accidents; braking only in unofficial sources.
  If not: signals seen in open apps are `longitudinalAccelerationCentreOfGravity` and `statusBrakingDriver`; no open
  code found that makes an app save a clip. Next, read-only on the car:
  `grep -o -i "[A-Za-z0-9_.]*\(recorder\|record\|accident\|crash\)[A-Za-z0-9_.]*" /etc/oap/someip/someip-interfaces.json | sort | uniq -c | head -n 60`
  (do not use IterioDev's Drive Recorder code).


Earlier map-shape attempts (`oem_size`, `mapMaskShape` 1/2/3, FullView Lite) never gave Nathan's slanted OEM window; Bier Cluster's hole replaced them (see "Map on the cluster: the options"). `mapMaskShape` and `mapExtendLeft` stay for FullView.

## Bier Cluster (Bier Cockpit 0.15.1; 0.15.0 tried on the car, 0.15.1 not yet)

Nathan asked for his own cluster design over everything ("Aurora", dark blue with glow): setting `mapHostMode` =
`bier_cluster`. `bier_cluster.js` draws, `overlay_renderer.js` (`_paintBierCluster`) owns the layers, `reader_link.js` asks
the Bier Route Reader ('limit', 'alert') for Waze's limit and alerts (Cockpit has no limit itself, so it needs Bier Route's
reader tool). Layout: speed ring left (red above the limit, limit sign in its gap), outer ring = RPM when the engine runs
(rpm > 500, off under 250) and Power % (hvKw / `bcMaxKw`, blue drive, green regen) when electric, map window in the middle
(hosted in a see-through hole of the half-size background layer, no mask: the same way bimmer-lab/apps (MIT) does it),
turn pill above and Waze alert chip under the map, arrival and a big music card with the album art on the right, accu and
fuel range as small rings, temperatures (oil, water, accu) in one line. BMW's bottom strip (y >= 660: gear, range, warning
lights such as the seat belt at x 587-626, y 663-700) is never covered (`bcKeepStrip`). Pixel memory about 8 of 16 MB.
Not available: fuel level (only the fuel range `frangeKm` is read), outside temperature (`outsideTempC` is not a signal
yet). Look at the layout off-car: render the layers to a PNG (see `test/cockpit/bier-cluster.test.js` for the harness).
Inspiration (licences checked 2 Dec 2026): ALMSTRA/idv7lol (GPL-3.0-or-later, themes + editor), bimmer-lab/apps (MIT,
Cluster Themes: GT3, M view with an oval map window, Vector with a music panel, ...). No code copied; credit them if some is.
Test: `node test/cockpit/bier-cluster.test.js`.

### 0.15.1 (car test 1 fixes, Reader 0.5.4 + Route 0.7.5 must be updated together)
- Visible shape measured on Nathan's photos (panel px): top-right cut from (1593,25) to (1920,215), top-left from (0,150)
  to (318,12), BMW red P lamp near (1877,246). So the right column starts at x 1440: ETA card 290 wide from y 118, music
  card right edge <= 1840 from y 224. Everything stays inside 1920 x 720; nothing is drawn in the cut corners.
- The Reader answers a `bier` command (flag lives 6 s); Bier Cockpit sends it each poll. While it is set Bier Route hides
  its own panel parts (ETA pill, limit, ...) so nothing is drawn twice; ETA and turn come from the Reader first, Cockpit's own
  data second. Own turn icons (left/right/fork/roundabout with exit/straight).
- Music paused: "Gepauzeerd" chip and amber progress bar instead of nothing.
- Reader reads the speed limit without a route too (layout unknown: tries dashboard, then fullscreen; wrong layout reads
  nothing because ring and digits must both fit). Not yet checked on the car.

### 0.15.2 / Bier Map 0.8.1
- Cockpit writes `/dev/shm/bier-cockpit-map-host` every 2 s while Bier Cluster owns the map; Bier Map (`screen.js`, not the upstream controller, which a test keeps byte for byte) greys out its "show the map on" buttons and says so while the marker is under 6 s old. Not tried on the car.

### Reader 0.5.5 / Route 0.7.6
- Car, 2 Dec 2026: a full-screen turn card without a street name has its first row further right; the arrow stem crossed the icon area and was read as a leading "1" (120 m shown as 1120 m, arrow drawn straight). `turnAreas` now finds the icon in the row when it sticks out. Tested on a frame made from full-left, not on a real frame of that card (take one: see the command in `test/waze-eta-reader/frames.test.js`).

### 0.15.3 smooth rings (not tried on the car)
- Nathan: the orange / blue stripe felt low fps (redrawn on the 250 ms tick, whole 600 x 590 layer). Now their own layer `bc_rings`: pixels listed once by angle (`RingPainter`), eased (`RingMotion`, tau 110 ms) in a 40 ms timer, only the changed rectangle sent (~270 KB/s with both moving, 9.9 MB pixel memory). Newest speed / rpm / kW come from `renderer.bcLive` (main.js; fastKw needle when electric). 0.15.4: round ends back (`_cap`: redrawn only for the end that moved; a test checks no marks are left behind) and the speed number has its own layer `bc_num`, repainted from the ring timer as soon as the speed changes. 10.4 MB pixel memory.

### 0.15.5 GPU rings, map fills its window (not tried on the car)
- Nathan (car): the rings still stuttered with 0.15.4's 25 fps pixel updates, and a thin edge of BMW's own map showed
  between Waze and the window's rim.
- Research (2 Dec 2026): bimmer-lab/apps (MIT) draws every gauge as a cluster-render `effect` layer (a GLSL ES 1.00
  fragment shader run by the KOMBI) and sends only uniforms (20 Hz, rpm through a 120 ms filter); pixel layers there
  are only for text. cluster-render's own PROTOCOL.md ("Animations", copy in
  `projects/side-view/tools/amn-sideview-cam/vendor/cr/PROTOCOL.md`): `animate` with `property: 'uniform'` is played by
  the renderer on every frame, nothing sent per frame; sending the same `anim` again replaces it ("its first key is where
  the needle is now"). Pixel uploads share the 5500 KB/s budget with the map; uniforms and animations do not.
- So the rings are now one effect layer (`RING_FS` in bier_cluster.js, our own shader, the same glow as `glowArc`), and
  every new reading is a 140 ms linear animation of `u_ang` from where the renderer has it (`RingAnimator`). Colours are
  plain uniforms. If the service refuses the layer (`refused` event, op `layer`), the 0.15.4 pixel rings come back.
  Shader size is small (well under bimmer-lab's known-safe token counts, no texture reads).
- Map: `mapRect()` is now 14 px larger than the hole on every side (`HOLE.outset`); the background hides the overflow.
- 0.15.6: the speed number is a cluster-render text layer too (`numberFont` draws the r8 glyph atlas with the same
  Canvas font as `paintNumber`, 512 x 488 at 210 px; `setText` per change, `textStyle` red over the limit). The 128 px
  cap was only `buildSpeedGlyphAtlas`'s own clamp (Cockpit's FullView digits): the service takes an atlas up to
  2048 x 2048 and a line up to 2048 px. Refused (`refused` for its font or text ref): the pixel `bc_num` again.
  Not tried on the car.

### Reader 0.5.6 / Route 0.7.7: arrival and turn about one time in ten (car, 2 Dec 2026)
Causes found in `reader.js` (`state()`), with Bier Route and Bier Cluster both asking:
- Bier Route sends `eta` (arrival only) when none of its turn cards is on; that set the shared `maneuvers` flag off and
  cleared the turn, while Bier Cluster's `start` set it on again every 400 ms: a turn never got its two agreeing frames.
  Now turns have their own lease (`ends.maneuvers`, only `start` takes it).
- Bier Route's `stop` (its parts hidden or the car not ready for it) wiped the arrival and turn Bier Cluster was reading.
  Now `bier` is Bier Cluster's own lease for everything (arrival, turns, limit, alerts) and `stop` leaves it.
- With no CarPlay screen event since the reader started (the event only comes on a change) it stopped looking 45 s
  after the first request (`bootstrap`). Now an unknown screen is looked at; only BMW's own screen in front stops it.
- One frame without the arrival card threw the candidate away, so frames alternating with a bubble or alert never
  confirmed; now the next good frame within the lease confirms. A frame without the arrival card keeps the last
  layout for 15 s (`LAYOUT_KEEP`), and with none known the turn card is looked for in both layouts.
Test: `node test/waze-eta-reader/two-apps.test.js` (fails on 0.5.5). Not tried on the car.

### Review fixes (2 Dec 2026): Cockpit 0.15.7, Reader 0.5.7, Route 0.7.8 (not tried on the car)
- 0.15.5/0.15.6 drew the GPU rings and the GPU number in klass `content`: cluster-render draws classes in order
  (ambient, content, overlay, alert) whatever the z, so they were under the opaque background. Now `overlay`.
- A shader the KOMBI does not compile comes as a `layer` event with state `error`, not as `refused`: both now go to
  `_bcGpuFailed`, which drops the layer (and the number's font and atlas) and goes back to the pixel way.
- Reader: a screen the car has not reported (`front === null`, no phone) is looked at every 3 s until a frame shows Waze
  (dock, arrival, alert or layout; then 0.5 s for 20 s), instead of twice a second forever. `code` stays `live` while
  the arrival is fresh. The snapshot's arrival has `seen` (last frame with the card); Bier Cluster drops an arrival
  not seen for 20 s (a route that ended) instead of keeping it two minutes.
- OCR: the 0.5.5 icon search only takes an icon that starts inside the icon area, so a faint icon no longer makes the
  distance lose its first digit (test: a greyed arrow, which 0.5.6 read as nothing).
- Rings: a new animation at most every 0.7 glide, starting where the ring was 25 ms ago (the renderer starts it when
  the message arrives), so it does not step forward.
- Bier Cockpit `requires` the reader 0.5.7 now (it needs the `bier` lease).

## Bier Cluster "Platinum" (Bier Cockpit 0.16.0, not tried on the car)
Nathan did not like Aurora after all (its colours, the rings, the layout) and chose "Luxe / klassiek", silver
("Platinum", out of Cognac / Champagne / Platinum mock-ups), with the map as small as before. Aurora's code is gone;
the setting (`mapHostMode` = `bier_cluster`) and the `bc*` settings stay (only their labels changed).
- Layout (panel px): speed dial left (centre 335,352), right dial (1578,356), both radius 262, scale 240 degrees from
  lower left (`DIAL`). Map window as before (650,120 640 x 380, hosted 14 px larger). Bar above it (turn left, arrival
  right; hidden with neither), music card under it (650,514 640 x 136, cover scaled from 176 px by `blitCover`). Left dial:
  0-240 km/h, the speed large in the middle, oil and water, Waze's limit sign. Right dial: 0-7 x1000 rpm with a red zone
  from `bcRedline` while the engine runs, else Power % (CHG zone = the first 20 % of the sweep, 0-100 % of `bcMaxKw`),
  with gear (D4 / S3 / P) or eDRIVE / CHARGE and the value, and bars for petrol range (of 650 km) and battery.
- Layers (all klass overlay): `bc_bg` half size (bezel, faces, map rim, the hole), `bc_faceL` / `bc_faceR` 540 x 540 full
  size (ticks, numbers; the right one redrawn on a mode or redline change), `bc_infoL`, `bc_infoR`, `bc_top`, `bc_music`,
  `bc_alert`, `bc_num` only as the fallback of the GPU number. About 9.6 MB of pixel memory.
- Needles: two 24 x 250 image layers drawn once, turned by cluster-render about the dial centre (`px`, `py` = the
  centre, `rotate` from 240 to 480 degrees), each reading a 140 ms `animate` of `rotate` (`GlideAnimator`, the same
  pacing as 0.15.7's rings). Refused or a layer in state error: dropped, and the needle is drawn on the faces as pixels
  (`_bcFace` keeps a copy of the bare face; at most 10 times a second).
- Speed number: GPU text as in 0.15.6, now the 'light' font at 150 px.
- Off-car pictures: `test/cockpit/bier-cluster.test.js` checks the geometry; to look, composite the layers to a PNG as
  that test's renderer section does.


## Bier Comfort (`scaune_calde_ro` 0.5.0, was Bier Heat; not tried on the car)
Nathan (2 Dec 2026): one app to move the front seats, heat them and easy exit. Research (`../reports/iDrive 7 apps stoelen
en ideeën.md`): with memory seats (option 459) the seat modules SMFA 0x6D / SMBF 0x6E heat the seats; Bier Heat's BDC
path (E432 / E430, from metil31's Seat Comfort for BDC_G05) is refused by such a car, the likely reason nothing heated.
- Written from facts only (credits in the app's NOTICE): snorkmitzumi's seat findings (CC BY-NC 4.0; their Cockpit code
  is PolyForm Noncommercial and is not used) and NamelsMissing's seat-heating table (their code is GPL; not used).
  Bier Comfort stays MIT.
- `seat_link.js`: the only path to the seat modules; a gate lets out reads of a fixed list and exactly
  `2E D7 08 <motor 0-4> <0/1/2> <1-100>` and `2E D7 14 <0-3> 00 x6` to 0x6D / 0x6E (never D719, DAFC, A703, D72C, 4006,
  heating 254). STOP goes past the read queue.
- `seat_mover.js`: probe (D704 initialised + learned end stops from byte 48, D708 fitted, D702 counters; implausible
  values leave that motor alone), hold to move (max 10 s), goTo for memories (one motor after another, 3 passes,
  8 counts, coast learned), stops on release, seat switch (D712), another motor, not standing still, no answer 2.5 s,
  end stop (3 counts inside, predicted), wrong direction (motor then disabled), time; STOP until confirmed, then once more.
- `seat_heat.js`: level 1-3 resent every 60 s (it lapses after ~120 s); a different level read before the resend = the
  car's own button, then left to it; off out of READY.
- `easy_exit.js` (Nathan's choice): driver door opens -> back `easyExitCm` (default 5, ~20 counts/cm, unverified);
  brake (statusBrakingDriver differs from its value at the door opening, held 250 ms) -> back to where it was; moved by
  hand in between -> stays. Off by default (`easyExit`). Door field: DoorsWindowsRoofMirrors.
  CentralLockingSystemAndPanelStatus.statusDoorSwitchDRD.
- Standing still = the car not in drive readiness (VehicleCondition not 8/10/12) or speed raw 0 within 2.5 s.
- Settings kept (auto, threshold, driver, passenger, level, passenger's own); new: autoMinutes (15), easyExit, easyExitCm.
  Memories: `seat-memory.json` next to the settings.
- Screen: Move (hold buttons via `FS.drag`, tap = 0.4 s pulse where the kit has no onTouch; 3 memories; STOP), Heat
  (now, per seat), Cold start (Bier Heat's page + minutes), Exit, Check (what the modules answered).
- First on the car, parked, passenger seat first, nobody on it: open Check, then one short hold. Unverified on a G20:
  the module addresses, the u16 byte order (big-endian assumed; a wrong one shows as "not plausible" and nothing moves),
  plus = forward/up/upright, and the heating write. Tests: `node test/bier-comfort/bier-comfort.test.js`,
  `node test/bier-comfort/screen.test.js`.

### Car test 2 Dec 2026 (Platinum) and the fixes in Cockpit 0.16.1, Route 0.7.9, Reader 0.5.8, Comfort 0.5.1
Nathan's ten points, what was done, what still needs the car:
1. Needles and speed seconds behind. Not proven where; likely pixel traffic and memory: every pixel sent shares the
   5500 KB/s budget with the map, and GPU messages wait behind pixels on the socket. Now: background stored at a third
   (640 x 220), faces at two thirds (360), the right dial's two scales are two layers (switching revs/power sends nothing),
   the right value is GPU text, the number and needles follow hub.onSpeedChange at once (`bcSpeedNow`). 9.6 -> 6.8 MB.
   `/dev/shm/bier-cluster-stats.json` (every 5 s) says whether the GPU parts run, how late the 40 ms step comes, speed
   changes per second, pixel KB/s, socket blocked %, reader pace and ages, Bier Cluster layers not shown.
2./8. Route's grey arrival pill over the music card (the 'bier' flag lapsed): Route also hides its panel parts while the
   marker file `/dev/shm/bier-cockpit-map-host` is fresh. The arrival keeps the reader's (Waze's) numbers while the car
   knows a route (`link.eta(now, routeKnown)`), instead of flipping to Cockpit's own rounded ones.
3. Speed limit read ~1 in 50: the reader required Waze's dock icon; an arrival or alert card now counts as Waze too, two
   readings may be 8 s apart (was 5), and Bier Cluster holds a limit 20 s without a new reading (`LIMIT_HOLD`).
4. Cruise set speed: DisplayDataServer2.functionalLibraryData.ldmSetSpeed (older cars DisplayDataServer ldmSymColor /
   cruiseCtrlSpeedHUD; names from idv7lol), a CRUISE chip left of the limit sign (green regulating, grey standby).
6. Roundabout: the way round drawn to the exit (1 right, 2 straight, 3 left, 4 back) and "3e afslag" in the bar.
5. Lanes, 7. music card vanishing, 9. wrong cluster at start, 10. Bier View's turn-signal camera: need car data (frames
   for lanes; the stats file; what exactly shows at start; Bier View's version and what the transition looks like).
Comfort 0.5.1: the cold-start rule is weighed again when its settings change in READY (Nathan set 10 at 9 C mid-drive),
the outside temperature is asked for (it is only sent on change) and counts up to an hour old, the rule waits 3 min.
- 9 (Nathan: BMW's original cluster, for a long time, at a start): not found in code. cluster-render retries a panel the
  stock HMI holds after 2, 5, 10, 20, then every 30 s (PROTOCOL `contend`), and Cockpit's own start was 44 s late on
  1 Dec. Cockpit 0.16.2 writes `/dev/shm/bier-cockpit-boot.json`: head-unit uptime when the app loaded, seconds to
  cluster-render ready / first frame / panel allowed / Bier Cluster drawn, and the panel target's states and holders.
- 10 (Bier View's camera choppy): the camera was decoded at 1088x408 (666 KB a moving picture) while shown at 672x252,
  sharing the 5500 KB/s budget with the map. Bier View Camera 0.5.1 (conf only, binary unchanged; it still calls itself
  0.5.0 in its log) decodes at 704x264 (264 KB), tex_level_bits 2 and dirty_threshold 8 again; Bier View 0.9.1 requires it.

### Reading Waze faster (Cockpit 0.16.3, Reader 0.5.9, Route 0.8.0; not tried on the car)
Nathan (2 Dec): the turn distance "hundreds of metres behind", and sometimes another app's turn card over the bar.
- Per picture on a Mac: arrival ~5 ms, limit ~10 ms, turn ~1 ms, crops ~8 ms; the car is slower and grabbing the
  1920 x 720 picture comes on top (the stats file's reader.pace gives the real numbers). Reader 0.5.9: a picture every
  0.3 s (was 0.5); every picture reads the turn and alerts; the arrival every 3 s once the layout is known, the limit
  every 2 s once one is known, the crops every 10 s. Turns and alerts carry `seen` (when the picture was taken).
- `countdown.js` (Cockpit): an Odometer adds up the car's speed; a reading counts as "this far when the picture was
  taken", the distance driven since is taken off every step, and a new reading within Waze's rounding (10 m, 0.1 km)
  does not make it jump. Turn and alert distances in Bier Cluster use it. Test: `node test/cockpit/countdown.test.js`.
- The grey turn pill over the bar was most likely Bier Route's own cluster turn card: Route 0.8.0 keeps the reader's
  'bier' flag for 10 s, and Cockpit writes its marker file 0644 (another app's umask could have made it unreadable).
  If it still shows with Route 0.8.0, it is BMW's own CarPlay turn box (Bier Map's "Hide BMW's turn box").

- Bier Comfort 0.5.2 (Nathan): the Move page shows the seat from the side (`seat_view.js`, our own drawing; IterioDev not used) with round hold-to-move arrow buttons next to each part (forward/back on the rail, seat up/down, tilt, backrest, headrest); the part lights up while it moves; buttons only for fitted motors.

### Cockpit 0.16.4: less pixel traffic still (not tried on the car)
- GPU text for the turn's distance (`dist`, counted down from countdown.js every 40 ms step) and the music's time
  (`mtime`); the music's progress fill is a 4 x 4 image stretched by `set({ w })`. While driving, Bier Cluster then sends
  pixels only when something really changes (a new song, the arrival's minute, a new turn).
- The dial faces as `etc2rgba` assets (540 px, full sharpness) shown by an effect layer that samples them (`FACE_FS`),
  ~0.9 MB for three instead of 3.1 MB. `etc2.js` is idv7lol's encoder (GPL-3.0-or-later) ported to Node 8, credited
  in its header; encoded once per scale and kept in the data folder (`bc-face-<hash>.etc2`). Only with GPU needles;
  refused or a layer in state error: back to the image faces. Layout: the road text now starts at a fixed place
  (`ROAD_X`) and the music track has a fixed width, so the GPU parts can sit over them.
- 0.16.5: no street name in the top bar (Nathan: not needed); a roundabout keeps "3e afslag".

### Car test (Dec 2026): needles lagged; the turn count ran on after a bend or a reroute. Cockpit 0.16.6, Reader 0.6.0, Route 0.8.1
- Needles: `GlideAnimator` glides as long as the measured gap between readings (40-120 ms, was a fixed 140), sends a new
  reading at once (at most every 30 ms), starts 10 ms back (was 25). At most one reading behind.
- The turn hand-over: Cockpit asks only 'bier' every 150 ms (was start, limit, alert, bier one after another every
  400 ms); the countdown takes a new reading every 40 ms step. Reader 0.6.0: a new turn right after the last was passed
  (it was at 50 m or less) or a jump up of more than 100 m (a reroute) counts on its first picture (`quick` in state()).
  Versions: 0.6.0 rather than 0.5.10, in case the Store compares versions as text.

### Cockpit 0.16.7: cards centred, needles behind under hard acceleration (car, Dec 2026; not tried on the car)
- Map, top bar, music and alert sat right of the middle: `HOLE.x` 650 -> 636 (dials' outer edges 605 and 1308).
- Needles and speed fell further behind when the speed changed fast. Likely cause: 0.16.6 sent a reading as often as
  every 30 ms per needle plus a `setText` per km/h, so under hard acceleration messages queued in cluster-render.
  Now: each needle a fixed 100 ms glide, at most one every 100 ms; the speed number `setText` at most every 80 ms, the
  right value every 150 ms; the needles aim 100 ms ahead (speed rate, at most 6 km/h / 400 rpm), so the glide does not
  trail. A refused `animate` switches the needles to plain `set({ rotate })` (at most every 50 ms). The stats file says
  `gpu.needleMode`. Check `/dev/shm/bier-cluster-stats.json` after a drive if it still lags.

### Bier Comfort 0.5.3: easy exit the way Nathan gets out (not tried on the car)
- Nathan never presses START-STOP to get out: he opens the door and the car switches itself off. 0.5.2 then did
  nothing: the seat module was only checked when the Move page was drawn, the door opening was dropped on the first
  tick that could not act, and standing still needed a speed under 2.5 s old (the speed is only sent on change).
- Now: a door opening after a drive (READY now or under a minute ago; getting in does nothing) waits up to 8 s; the
  driver's seat module is checked ahead in READY while easy exit is on; with the driver's door open a last speed of 0
  counts as standing still. Back: the brake touched (0.1 s) or the car started again (condition 8/10 from off), waits up
  to 20 s. A foot already on the brake when the seat went back must come off first. Where the seat was is saved in
  `seat-memory.json` (`exit`), so a head-unit restart while parked still brings it back. The Exit page shows the brake.
- Unverified: whether statusBrakingDriver is sent with the car off (Cockpit's upstream notes it stayed false while
  braking on a G30). If the brake does not bring it back, the start does; ask Nathan what the Exit page's "Brake" says.
- 0.5.4 (car, Dec 2026): the Exit page said "Brake: not seen" with the car off and on: this car never sends
  StabilizationManagement.statusBrakingDriver to the app. The brake is now read from the DSC (0x29, read only, the gate
  allows DBE5 / DB29 / DBF5 only): master cylinder pressure >= 3 bar or pedal travel 4 mm past its least, every
  ~250 ms while a door opening waits, while the seat is back (up to 15 min after the last door / condition event) and
  while the Exit page is open (`brake_dsc.js`). Not while a seat move runs. The Exit page shows "pressed / released,
  bar, mm" or "DSC no answer", then the signal's raw value. Unknown: whether the DSC answers with the car off; if not,
  the start still brings the seat back.
- 0.5.5 (car, Dec 2026): easy exit moved the seat back and forth in small pieces and it still ended beside Nathan's
  position. `goTo` had up to three passes a motor, each free to reverse; the stop was predicted from a guessed run-on
  (2 counts) plus one look's travel, and a look was three reads. Now: the position every look (states and switches
  every second look, 60 ms apart), the run-on learned from where the motor came to rest, one main run and at most one
  correction, timed from the measured speed (and skipped when it would be shorter than the run-on). Easy exit keeps
  its last home when the seat is within 20 counts of it, so small misses do not creep. The log
  (`/var/opt/public/oap/oap_*/data/scaune_calde_ro.log`, lines "seat driver motor 0") now has each run's time and
  look interval: ask for it if a move still misses. Off-car comparison: a stand-in seat in the test (speed, answer
  time, run-on); the old way went -+-+ on it.
- 0.5.6 (car, Dec 2026): Nathan arrives, puts it in P, foot off the brake or not, opens the door: nothing. Likely cause:
  the car was never known to stand still in READY. `observeSpeed` took only the exact integer 0, while the speed
  (1/64 km/h) may come as `{ value }`, a string or with a little noise (Bier Route already reads it that way). Now
  under 1 km/h is 0, and the selector in P (VehicleInformation.statusGearboxDrive.statusActualStageDrive, P or 1)
  counts as standing still on its own. The Car chip shows the gear. If it still does nothing: ask what the Exit page's
  bottom line and the Car chip say right after the door opens.
- 0.5.7, from the car's log (2 Dec 20:18-20:19): out at the door 33167 -> 33075, forward on the brake to 33172 (home
  33167), then 6 s later back again and a 28 ms pulse forward. Cause: Nathan opened the door to get back in within a
  minute of leaving READY; the opening came while the seat was out and was kept until the seat was home. Now an opening
  counts only while idle, is dropped on going idle, and after leaving READY only the first opening counts. Also from the
  log: a look takes 0.8-1.9 s (UDS over TASU is slow) and the seat runs ~23 counts/s, so a stop waited a whole look past
  its target; when the target comes before the next look the STOP is now timed from the speed. The way back for
  getting out gets no correction. Test: the replay in `test/bier-comfort/bier-comfort.test.js` (seat timed as the car's).
- 0.5.8 (car: going back took very long after the door, then the brake did nothing). Causes found in code (no log of
  that ride): the car switching itself off sends the gear and speed as invalid, which cleared "standing still" right
  when the door opened (the seat waited for the car to be fully off, or stopped half-way and went idle, ignoring the
  brake); a brake press had to be seen 0.1 s apart in two readings, but a DSC reading takes ~0.5-1 s, so a tap was one
  reading and never counted; a silent DSC was asked only every 5 s; each DSC reading and two extra position reads came
  before the motor started. Now: invalid gear / speed keep the last valid one; one reading of a press counts (latched);
  the foot that was on the brake is only learnt in the 10 s after the seat is back; a silent DSC gets one read each poll;
  no DSC reads while a door opening waits; goTo takes the caller's fresh position (`from`); a move stopped on the way
  but 10+ counts back still waits for the brake. Every easy exit step is in the app log ("easy exit: ..."):
  `grep "easy exit\|seat driver" /var/opt/public/oap/oap_*/data/scaune_calde_ro.log | tail -n 30`.

### Car, 3 Dec 2026: HUD and cluster apart; cameras at start; Waze's colours (Cockpit 0.16.8, Route 0.8.2, Bier View 0.9.2, Camera 0.5.2; not tried on the car)
- HUD and cluster did not run together, and the HUD lost the limit: Bier Cluster counts the turn and alert distances down
  with the car's speed and holds the limit 20 s; Bier Route's HUD showed the raw readings (limit gone after 5.5 s).
  Cockpit now writes what the cluster shows to `/dev/shm/bier-cluster-now.json` (turn with counted distance, held limit,
  alert; on a change at most every 150 ms, every 1 s anyway; `_bcShareWrite`), and Route's HUD takes it while Bier
  Cluster is on and the file is under 1.5 s old (else the reader's own values).
- At start the cluster (BMW's own, Cockpit not up yet) showed a glitching two-view camera picture without Bier View's
  frame: the camera tool's conf had `cluster = 1`, so it showed the camera unit's own mosaic from boot until Bier View
  (which starts later) switched it off. Camera 0.5.2: `cluster = 0`; Bier View switches it on only while a side is wanted
  (the control command is not saved, so each start is off).
- Nathan's photo of Bier Cluster's map: Waze with washed-out, purple, half-loaded colours. NOT BMW's map (an
  attempted cover for that case was dropped). Most likely the decoder in waze-on-cluster (Hyperionism's release, not built
  here) showing frames without their reference (a stream started without a keyframe, or packed updates dropped). Needs
  its log: `grep -i -E "error|corrupt|keyframe|idr|refus|budget|drop|packed" /var/opt/waze-on-cluster/log/waze-on-cluster.log | tail -n 30`.
- Bier Comfort's brake again did not bring the seat back: no log yet (0.5.8 logs every easy exit step).

### Back to the small map (Dec 2026): Bier Route 0.8.3
- Nathan gave up on Bier Cluster ("you don't get the needles right"): he goes back to Bier Cockpit's "Center Small Map"
  (`mapHostMode` = `center_panel`, he sets it himself; Bier Cluster's code stays in Cockpit, unused). He wants its way of
  reading kept on the screens: Bier Route now counts the turn and alert distances down with the car's speed between
  Waze readings (`countdown.js`, a copy of Cockpit's, ours, MIT here) and holds the last limit 20 s, on the cluster and
  the HUD alike (so they show the same). A new drive (not READY) drops what was held. With Bier Cluster on, Route still
  takes Cockpit's `/dev/shm/bier-cluster-now.json`. Test: `node test/waze-eta-reader/limit-app.test.js`.
- 0.5.9 (Nathan: moving the seat sometimes gets stuck, sometimes goes on too long). From the car's look time (0.8-1.9 s):
  a release only stopped the motor at the next look (up to 2 s late); every hold first checked both seat modules again
  when the last check was over 20 s old (5-10 s of nothing), and a finger lifted in that time was missed, so the seat
  then ran the full 10 s; 2.5 s without an answer / 1.5 s to see the motor run stopped good moves. Now: STOP at once on
  release, only an unknown seat is checked (that seat only), a release before the move began cancels it, 6 s / 3 s.
- Bier Route 0.8.4: Nathan wants BMW's own speed and cruise on the cluster, from us only Waze's limit (plus arrival
  and turn): the cluster's limit card is now the sign alone, large, on nothing (`drawSign`), and no card without a
  limit; new setting `limitClusterSpeed` (default off) brings the old card with his speed back (button on the limit
  card's page). Bier Cockpit's own speed on the cluster: its setting "Digital speed overlay" = Off (his choice to set).

### The style "Bier Waze" (Bier Cockpit 0.17.0, Bier Route 0.8.5; not tried on the car)
- Nathan: one style, the normal small Waze view as before with arrival, turn and limit, no settings to fiddle with.
  The `mapHostMode` value `bier_cluster` (his saved choice; kept so nothing needs changing) now means "Bier Waze":
  Center Small Map (waze-on-cluster's map in BMW's own window, `hostModeActive` native), no Cockpit speed overlay, turn
  card or arrival pill (BMW's own speed and cruise show), his other widgets as set. Bier Cluster's code stays, unused
  (`mapBier` is always false now). The marker file says `mode: 'bier_waze'`; Bier Route then shows its cluster cards
  (arrival, turn counted down, limit sign, alerts) whatever their switches say (`partOn`), at his saved places and
  sizes (defaults made for Center Small Map), and checks the marker every 3 s. HUD cards keep their own switches.
  Tests: `node test/cockpit/bier-waze.test.js`, `node test/waze-eta-reader/limit-app.test.js`.

### Bier Comfort 0.6.0: the seat as a picture (not tried on the car)
- Nathan rejected the flat polygon side view (0.5.2), an SVG side view with arrows, a frontal shaded illustration and
  a card grid without a seat ("teken nu iets mooi zelf"). Now: a configurator-style side view of a sport seat (our own
  drawing, no BMW artwork): separate headrest on posts, shoulder wing, lumbar curve, cushion with thigh support, trim and
  rails, soft spotlight behind; the part that moves glows blue (slide / height: the whole seat, tilt: cushion, backrest:
  backrest and headrest, headrest). Source `projects/sound-drive/art/bier-comfort-seat/seat.html`;
  `make_seat_art.py` renders the five states with headless Chrome at 1.25x into `apps/scaune_calde_ro/seat_art.js`
  (PNG in base64, ~370 KB of pictures). `seat_view.js` decodes the PNG, resamples it to the screen's scale
  (`cv.textScale`) and registers it with `record.setImage` (ids 7301-7305), drawn opaque with the card colour baked in;
  it covers x 160-680 of the 760 x 266 box so the card's round corners stay. Buttons in two named groups (Tilt, Height,
  Slide left; Headrest, Backrest right), only for fitted motors; the held part's name at the top centre. The build copies
  only `.js` (and packs folders as JSON), which is why the pictures are a `.js` file. Preview: `node
  test/bier-comfort/screen.test.js <folder>` writes the pages as PNG.

### Only Waze, arrival, turn and limit (Bier Cockpit 0.17.1, Bier Route 0.8.6; not tried on the car)
- Nathan: no Cockpit readouts any more, BMW's own music player on the cluster, from us only Waze, arrival, turn and
  limit; the limit sign stood over BMW's speed. Bier Waze (the saved `mapHostMode` `bier_cluster`) is now Pure Stock
  (`rawMapMode` native: the panel is released, BMW's right card with its music player shows, no Cockpit layer on the
  panel; Center Small Map had below_speed, speed, brake_rail, corners and right_widget there). The marker
  (`bier_waze`) is written whenever the cluster is wanted, no longer only with the panel. Route puts the limit sign at a
  fixed small place top left in Waze's window (`BIER_WAZE_LIMIT`, panel 608,134 64 x 96: a ~59 px sign; estimated from
  photos, move it if it lands on the window's edge); his saved limit place is kept for the other styles.
- Bier View's turn-signal camera (Nathan: bad 9 times out of 10, wants it gone): no code change; he removes Bier View
  and Bier View Camera in the MGU Store (or switches its camera off in Bier View).
- HUD in Bier Waze (Cockpit 0.17.2, Route 0.8.7): Nathan wants only the turn arrow and the arrival there. Cockpit draws
  nothing on the HUD in Bier Waze (`wantHud` false); Route shows its HUD turn card and arrival pill whatever their
  switches, and never the HUD limit or alert cards (`partOn`). Waze's own HUD map is Bier Map's setting ("show the map
  on"): he turns the HUD off there himself.
- Route 0.8.8: Nathan wants the limit on the HUD after all: in Bier Waze the HUD shows the turn arrow, the arrival and
  the limit sign (sign alone, no card without a limit; BMW's HUD has the speed), still no alerts.
- Bier Comfort 0.6.1 (Nathan: once the heating had switched on by itself, the car's buttons no longer turned it down):
  while a level set by diagnosis is kept (resent every 60 s), the module seems to leave its own button alone and 22 D714
  keeps reading our level, so the old check never saw a press. Now, while the app heats a seat, `seat_heat.js` reads
  22 D710 STAT_SCHALTER_SITZHEIZUNG every tick (EdiabasX BFS_G11: 0 not pressed, 1 pressed, 2 not fitted / coded,
  255 invalid); a press steps the level down as BMW's button does (3 -> 2 -> 1 -> off). Unverified on the car: whether
  his centre-console buttons show in D710 at all (the log says "seat heat driver: button D710 = ..."), and whether
  the module acts on presses itself once our level lapses. If D710 stays 2 or never changes: look for the climate
  control's seat-heating request over SOME/IP (`grep -o -i "[A-Za-z0-9_.]*seat[A-Za-z0-9_.]*heat[A-Za-z0-9_.]*" /etc/oap/someip/someip-interfaces.json | sort -u`).

## Bier Waze (`bier_waze` 0.1.0, 4 Dec 2026; not tried on the car)
Nathan removed Bier Cockpit and Bier Route: one app, almost no settings, a small Waze on the cluster, BMW's own speed
and music player, from us only the arrival, the turn and the limit (cluster and HUD), and he does not want Waze on the
centre screen. Findings (research 4 Dec 2026):
- The map is no problem: waze-on-cluster shows CarPlay's own cluster stream (the "alternate screen", port 6031; Waze
  needs its server flag for it), not the centre screen. The centre screen may show anything.
- An iPhone app cannot read Waze's data (iOS sandbox); Waze's Transport SDK is for transport partners only.
- Waze sends CarPlay no maneuvers (waze-hud: it never sets CPManeuver.maneuverType; its cluster stream has no
  instruction card, only the map, the car's chevron and a white junction arrow). Waze 5.4's cluster turn-by-turn is
  shown on iDrive 8.5, nothing confirms iDrive 7. So the turn and Waze's limit exist only on the centre screen.
- The arrival does come without the screen: Waze fills ProjectedModeGuiding.waypoints (Main_Instance) through CarPlay.
- BMW's own speed-limit recognition: Nathan finds it very bad, so not used.
The app (`apps/bier_waze`, MIT, from Bier Route): `carplay_eta.js` decodes the waypoints (own code; structure from
metil31's HUD Romania test); `cards.js` is Bier Route's card drawing; fixed places (cluster: limit sign 608,134 64 x 96,
turn card and arrival pill at Route's defaults; HUD: Route's defaults); settings `cluster` and `hud` only. The arrival
from CarPlay wins over the screen's; turn and limit from the reader (`start`, `limit` leases) when Waze is on the centre
screen, the turn counted down, the limit held 20 s. A probe logs what CarPlay sends ("carplay waypoints / currentRoad /
currentLaneGuiding / projectedGuidanceActive", and the catalog's ProjectedModeGuiding names once). Needs Bier Map (the
map) and the reader tool (requires 0.6.0). Test: `node test/bier-waze/bier-waze.test.js`. After a ride:
`grep "carplay" /var/opt/public/oap/oap_*/data/bier_waze.log | tail -n 30`.

### Bier Comfort 0.6.2: no diagnostics while parked (Nathan: BMW's energy management warning, 5 Dec 2026)
Likely (not proven) partly ours: with the seat back, the brake was read from the DSC about four times a second for up
to 15 minutes after the last door or condition event, so also after the car was off, keeping it awake. Now only for
2 minutes after the driver's door last opens or closes (`BRAKE_WATCH_MS`); later a start still brings the seat back.
The test checks that no diagnostic request goes out while parked. Rule for every app: nothing asks the car's modules
repeatedly unless the car is in READY or the driver just did something. Not tried on the car.
- Bier Comfort 0.6.3 (car, 5 Dec 2026: with 0.6.1 the car's seat-heat button worked "half and very slow" while Comfort
  heated, and smoothly once Comfort had let go; so D710 does report the button on his car): the first press now switches
  Comfort's heating off and hands the seat back (no more stepping down through the app); the button is read every
  comfort tick (~250 ms, was 1 s) while heating. Not tried on the car.
- Bier Comfort 0.6.4 (car, 5 Dec 2026: getting out works every time; the seat came back only after a short absence, not
  after more than a few minutes). Reproduced in a stand-in car: the head unit sleeps and the app starts again as Nathan
  gets in, so the start (condition 8/10) or the brake came before the diagnostic link and `EasyExit` existed, and a
  failed first link waited 30 s. Now a saved "out" is acted on for a car already READY when the link comes up, the link
  is retried every 3 s while the seat is saved back, and the brake is watched for 2 minutes from the app's start.
  Not tried on the car. If it still stays back: `grep "easy exit" /var/opt/public/oap/oap_*/data/scaune_calde_ro.log | tail -n 30`.

### What the car tells CarPlay about the cluster screen (read on the car, 5 Dec 2026)
carplay 22.28.3 (build 5de62156) is patched in memory only (`/var/opt/waze-on-cluster/inmem-carplay.json`; the file on
disk stays original), waze-on-cluster tool 2.9.4: `--panel high --res 1632x720 --safe 840x570+396+40` (mapurl and showui
edits too), `tex_size = 1632x720`, `map.state.conf` cluster = 1, hud = 1, hud_width_pct 85. With this large safe area
Waze still draws only the map in the cluster stream during a route: no ETA card, turn card or limit (Nathan). So the
turn and limit stay a matter of reading the centre screen (Bier Waze). No other size was tried: don't press Bier Map's
Patch button blindly, it would write the tool's default over these values.
- Bier Waze 0.1.1 (car, 5 Dec 2026: limit and turn show, "my real speed" beside the limit, no arrival): `drawLimit`
  honoured `signOnly` only on the upright card, so 0.1.0 drew the wide card with its speed box (Bier Route 0.8.8's
  HUD had the same fault); now the sign alone on every shape. HUD limit moved top right (centre 600,90, 56 px; the old
  place lay on BMW's HUD speed). The missing arrival is not explained: 0.1.1 logs "arrival <source>, reader <code>,
  screen eta yes/no, carplay eta/no eta active=..." on each change. Ask for
  `grep -e "arrival" -e "carplay" /var/opt/public/oap/oap_*/data/bier_waze.log | tail -n 30`.
- Bier Waze 0.2.0: in READY the turn and limit show (5 Dec); every card now moves (10 px) and resizes on its own (Move
  page, `layout.js`, keys `<card>X/Y/S`), with example cards that also show while parked (off after 3 min or when the
  screen closes). Still open: the arrival (CarPlay's waypoints came empty; ask for the "arrival ..." log lines taken in
  READY with a route), and the cluster size test (1088x480 via `tex_size` in `current/waze-on-cluster.conf` plus Bier
  Map's Patch button, back by restoring the file and patching again; first ask whether Bier Map shows a Patch button).
- Arrival found (Reader 0.6.1, Bier Waze 0.2.1, 5 Dec 2026): on Nathan's screen the full-screen ETA card reads
  "17:56 arrival / 1:24 hr · 127 km". The reader knew no "h:mm hr" duration and its trip row box (to x 310) cut the
  longer line; now `#:##hr` / `##:##hr` and x 345. Checked on his screenshot and on a crop of the card only
  (`test/waze-eta-reader/crops`). Trips of an hour or more never had an arrival before this.
- Breakthrough drive (5 Dec 2026, 1088x480 test active: conf `tex_size = 1088x480` and CarPlay patched at
  1088x480/504x368+286+72; backup `/var/opt/waze-on-cluster/conf-backup.conf` holds 1632x720; back = restore it, Bier
  Map Remove patch + Patch, restart): arrival, turn and limit all show in the cluster (from Bier Waze; Waze itself still
  draws only the map). BMW's music player went away when the first card appeared: a layer on the `panel` target takes
  BMW's own boxes. Bier Waze 0.2.2 draws the cluster cards on the `map` target (the map window, panel 416,120
  1088 x 480); saved places stay in panel pixels, kept inside the window. Not tried on the car.
- Bier Waze 0.2.3 probe (not yet run on the car): the one data path not measured. In READY it asks
  `GuidanceEventList.queryContent` every 3 s and watches `Guidance` (guidanceState, guidingProvider, nextIntersection);
  logged on change as "carplay events / guidance ...". Test: a Waze route with Spotify on the CarPlay screen. If empty,
  the turn without Waze on screen is a closed matter. Read:
  `grep -e "carplay events" -e "carplay guidance" /var/opt/public/oap/oap_*/data/bier_waze.log | tail -n 30`.
- Result of the 0.2.3 probe (car, 5 Dec 2026): during a Waze CarPlay route the car's `Guidance` says INACTIVE, provider
  NONE, an empty nextIntersection, and `GuidanceEventList` holds 0 events. With ProjectedModeGuiding empty too, every
  known channel is measured: Waze's turns and limit exist only on the CarPlay screen. Closed; don't reopen without a
  new lead (e.g. Waze itself starting to send CarPlay route guidance). 0.2.4 takes the probe out again.
- Bier Waze 0.2.5 (car, 6 Dec 2026: above 10 km the cluster's turn distance kept falling back): Waze shows whole km
  there ("42 km" until "41 km"), and the countdown treated a reading as exact to 100 m. Its tolerance now follows the
  text (km without decimal 1000 m, with decimal 100 m, metres 10 m). Not tried on the car.
- Reader 0.7.0 / Bier Waze 0.3.0 (Nathan's screens, 6 Dec 2026; not tried on the car): lanes (arrow kinds by where the
  head leans, the lane to take white) and the "then" arrow (right end or left end of the row under the thin line) of the
  fullscreen turn card; upstream's lane reading did not fit this card. Arrival distances in "meter" ("520 meter") read
  too (the missing letters as wildcards). The turn card grew a lane row and a "then" row (`cards.drawTurn`, 160 x 94,
  only as tall as needed). Only fullscreen: split-screen lanes / then are not read. Fixtures: `test/waze-eta-reader/crops`
  `full-lanes-*` (road names painted out).
- Reader 0.7.1 / Bier Waze 0.3.1: split screen reads lanes and "then" too, calibrated on the 32 split frames of 1 Dec
  (all lane rows and the one "then" correct; the 52 full-screen frames' rows checked by eye on a sample). The frames are
  in `../split screen.tar` and `../Full screen .tar` (outside the repo, they show the map). Also fixed: an area ending
  before it started crashed `line()` (a centred split card). Not tried on the car.
- Reader 0.8.0 / Bier Waze 0.4.0 (Nathan's 13 day-style screens, 7 Dec 2026; not tried on the car): in Waze's day style
  no arrival, no split-screen turn and (for lack of Waze evidence) no limit showed. The light arrival card, split arrival
  row and split turn card are now read from a negative copy (`dayFrame`; the full-screen turn card stays black), and a
  light dock is recognised by Waze's light-blue tile (`hasWazeTile`). One arrow going straight and off to a side is a
  lane kind of its own (`straight-right` / `straight-left`, `active` = the straight part lit, `branch` = the side part),
  drawn as such. The split card with a road name centres its icon lower. All 13 read right and the 84 night frames read
  as before (except 3 combined lanes, now right). Not seen: day-style alerts, "then" row, roundabout.
