# amn-sideview-cam — Side View's camera

For the app **Side View**: while you signal, the left (or right) camera in the instrument cluster's centre.

- The camera unit sends its pictures as H.264 on BMW's media bus (`media_transport.avb_streaming.1`, the stream
  Drive Recorder and the parking cameras use; found on the car 16 Nov 2026).
- This tool joins that stream as one more receiver, decodes it on the GPU (Intel Media SDK) and draws it in the
  cluster's central map area through **Cluster renderer**. It shows a picture only while the camera unit sends one.
- The **Side View** app asks the camera unit for one side (ICAM2Proxy, Drive Recorder's view 3 = left, 4 = right)
  while a turn signal is on, and gives the camera back after it.

## Changed in this repo (0.3.0, Biermienjo/bier-apps)

The picture goes to the whole-cluster `panel` target instead of the map slot, in the top layer class (`alert`,
z 990, under Bier View's frame at 1000), so it is over Waze in Cockpit+'s FullView and over Cockpit+'s widgets. A control command
`{"cmd":"rect","rect":"X,Y,W,H"}` moves and sizes it while it runs (`vendor/woc/src/main.cpp`, `map_feed.*`,
`map_feeds.*`).

0.5.0: a control command `{"cmd":"crop","v":"left"|"right"|"off"}`: in a rect squarer than the picture (8:3) the whole
height and only the left or right part of the width are drawn, so nothing is stretched (`map_rect.h` `side_crop`,
through the scaling worker upstream uses for the HUD; the cluster's feed now wakes the loop for that worker).

0.4.0: a control command `{"cmd":"opacity","v":"0".."100"}` sets the video layer's opacity, for the app's fade.

## Whose code

The program is **Robert Nisipeanu's waze-on-cluster** (`vendor/woc`, GPL-3.0-or-later, Copyright (C) 2026 Robert
Nisipeanu) with the client and kit of his **cluster-render** (`vendor/cr`, GPL-3.0-or-later / MPL-2.0 for the client
library), copied from github.com/robertnisipeanu/idrive-apps at the commit in `vendor/UPSTREAM`. One change (0.2.0, marked in each file's header): the night look in `vendor/woc/src/video_producer.cpp` (a contrast curve on the luma, the colour removed) and its control command `{"cmd":"look","on":"0"|"1"}` in `vendor/woc/src/main.cpp`. Side View
runs it with its own settings (`amn-sideview-cam.conf`): the camera stream instead of CarPlay's, no CarPlay
connection to watch, the picture down a second after the camera stops. Their licences are in `vendor/woc/LICENSE`,
`vendor/cr/LICENSE` and `vendor/cr/LICENSES`.

Build it again after a change in `vendor/` (from this folder; Ubuntu 18.04 amd64 matches the unit's glibc and
libstdc++, and the build checks every import against stubs of the unit's libmfxhw64, libva and IAS AVB bridge):

```
docker run --rm --platform linux/amd64 -v "$PWD:/w" -w /w/vendor/woc ubuntu:18.04@sha256:dca176c9663a7ba4c1f0e710986f5a25e672842963d95b960191e2d9f7185ebe sh -ec 'apt-get update -qq; apt-get install -y --no-install-recommends g++ make binutils python3 python3-pyelftools; make -j2 BUILD=/tmp/build CR=/w/vendor/cr target-in-docker; cp /tmp/build/target/waze-on-cluster /w/amn-sideview-cam'
```

Then update `amn-sideview-cam.sha256` and raise `version` in `component.json`.

License: GPL-3.0-or-later.
