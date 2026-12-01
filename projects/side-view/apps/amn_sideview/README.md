# Side View

The camera on the side you signal, on the instrument cluster, over Waze and Cockpit+.

- **Left signal:** the left camera. **Right signal:** the right camera.
- **Signal off:** it goes 1.5 s later (Settings: 1 to 4 s). **No signal and hazards:** nothing.
- **Position:** arrows move it 10 px per press, the slider (or - and +) sets its size, Reset puts back 800 x 300 over
  the middle of the map. Each change shows the camera for 8 s.
- It is drawn over everything on the cluster that apps draw, so a large or moved picture can cover the speed or the
  gear while you signal.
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
