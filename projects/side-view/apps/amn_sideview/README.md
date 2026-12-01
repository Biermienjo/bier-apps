# Side View

The camera on the side you signal, on the instrument cluster, over Waze and Cockpit+.

- **Left signal:** the left camera. **Right signal:** the right camera.
- **Signal off:** it goes 1.5 s later (Settings: 1 to 4 s). **No signal and hazards:** nothing.
- **Position:** arrows move it 10 px per press, the slider (or - and +) sets its size, Reset puts back 672 x 252 over
  the middle of the map. Each change shows the camera for 8 s.
- **Fade:** the picture and its frame fade in and out together in about 0.2 s.
- **Frame:** a graphite card with rounded corners around the picture; under it the signalled side and the three
  stripes (setting "The Bier frame around the camera"). It is drawn as still images over the video.
- It is drawn over everything on the cluster that apps draw, so a large or moved picture can cover the speed or the
  gear while you signal.
- **HUD map:** the displays hold two videos at most. With Waze on the cluster and on the HUD the camera is refused,
  so the HUD map pauses while the camera shows and comes back 0.8 s after it (switch: **Pause HUD map**). The map
  tool takes one client at a time: while the Maps app holds it, the HUD map cannot be paused.
- Starts with the car and runs in the background.

## Needs

- A car with the Surround View cameras.
- The tools **Cluster renderer** and **Side View camera** 0.3.0.
- Only one Side View: remove M850i-amn's first, or two apps ask the camera unit.

## The turn signals

They come from the light module (`de.bmw.body.Light`). On a car that does not report them, teach them once, parked,
on the **Car check** page.

## Privacy and safety

Toward the car it reads the turn signals and asks the camera unit for a view (what Drive Recorder does); it writes no
value and changes no setting. No internet.
