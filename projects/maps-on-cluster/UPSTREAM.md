# Bier Map (Maps on cluster) in this repo

`apps/robertn_waze_cluster` is copied from [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps)
at commit `2348480` (the release of Maps on cluster 0.6.17), GPL-3.0-or-later (`LICENSE`), without its `docs/` and
`tools/`. The Store builds it on the car as a source package (`mgu-app.json`).

Changes: the title (`SID_WOC_TITLE`) is "Bier Map" in every language; the Bier icon; version 0.7.1.

Not here: the tools it controls. The car runs Hyperionism's waze-on-cluster 2.9.4 and cluster-render 2.9.8, whose
source is not in Hyperionism's repository (only release files). Hyperionism also publishes an app 0.6.17; it has not
been compared with the one copied here.

## 0.8.0: moved to `projects/sound-drive/apps/robertn_waze_cluster`

The Store now builds Bier Map from there, with the sound-drive kit: one full screen in the Bier style. Its
`waze_cluster_control`, `logs_control`, `profile_sync`, `i18n`, `locales`, `qr` and `qrcodegen` are copies of `src/`
here, unchanged (`test/bier-map/bier-map.test.js` checks it). To take a newer upstream, update `src/` here and copy
them over. This folder is no longer listed in `mgu-repo.json`; listing it again (with a higher version in
`mgu-app.json` and `package/`) goes back to upstream's menus.
