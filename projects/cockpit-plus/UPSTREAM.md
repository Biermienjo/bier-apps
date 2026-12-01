# Cockpit+ in this repo

Copied from [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) at commit
`c5d3bc1d556c5f2986f1df77b1c2ad76220086ca` (Cockpit+ 0.9.21), GPL-3.0-or-later (see `LICENSE`). Only the parts the
Store needs are here: `apps/id7_cockpit_plus`, `tools/cockpit-fullview` and the build kit in
`vendor/cauliflowermossgrape-idrive7-apps` (MIT, see its `LICENSE`).

Changes in this fork:

- 0.10.0: up to four black boxes between the Waze map and everything over it (`black_boxes.js`, page "Black boxes",
  from the HUD and Cluster pages).
- 0.13.0: the vendored kit saves settings whole (temp file, then rename), as the sound-drive kit does.
- 0.13.0: Move readouts has an Example button (`demo_readouts.js`): the car ahead, a turn, a road name and an arrival
  time as examples, over the live data, only standing still and for two minutes.
- 0.12.1: text on the new screen in the car. The vendored kit's `record.js` takes `fonts.baked` (new in `fonts.js`),
  because `bmw_font.js` replaces `fonts.get` with fonts whose glyph list starts empty.
- 0.12.0: one full screen in the Bier style in place of the iDrive menus (`bier_shell.js` answers main.js's menu
  calls, `bier_menu.js` holds the former menus row by row). Take upstream menu changes into `bier_menu.js`.
- 0.11.0: every readout but the speed and the right-wing widget moves on its own (`element_offsets.js`, page "Move
  readouts"), applied where layers are made.
- 0.9.22: the iDrive menus are built in English (`--language en` in `mgu-repo.json`; upstream builds them in
  Simplified Chinese).
- 0.9.22: the FullView host's source height is rounded down to a multiple of 8 (`overlay_renderer.js`,
  `_fullviewHostRect`), so waze-on-cluster's part of the map is 1632 x 660 instead of 1632 x 666 and its
  `always_packed` updates can be used.

Cockpit+ needs cluster-render 2.9.8 and waze-on-cluster 2.9.4, which upstream publishes as release assets; they are
not built here. To take a newer upstream version: copy the same folders from the new upstream commit over these,
re-apply the two changes above and raise the version in `apps/id7_cockpit_plus/app.json`.
