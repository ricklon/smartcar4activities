# Robot dimensions: ELEGOO Smart Robot Car V4.0

Recorded 2026-12-22 from the ELEGOO kit files (2023.02.01 download). Nothing here has been measured on a real car yet. The same values are in `robot-dimensions.json` for code to load.

All lengths are in millimeters.

`build_urdf.py` turns the JSON into the simulation model. See [README.md](README.md).

## Where the numbers come from

| Status | Meaning |
|---|---|
| cad | Measured from ELEGOO's STL files. Trust it. |
| manual | Stated in the manual's parts list. Trust it. |
| scaled | Scaled from a manual drawing, using the plate as the ruler. |
| typical | Usual value for this part type, not measured. |
| derived | Calculated from other values here, so no better than they are. |
| measured | Measured on a real car. |

## Coordinates

The origin is on the ground, on the centerline, midway between the front and rear axles. X is forward, Y is left, Z is up.

## Chassis

| Item | Value | Status |
|---|---|---|
| Plate length | 230.8 | cad |
| Plate width | 132.5 | cad |
| Plate thickness | 4.5 | cad |
| Gap between plates | 40 | manual |
| Front edge of plate, X | 117 ± 3 | scaled |

## Overall size

| Item | Value | Status |
|---|---|---|
| Length | 231 | cad |
| Width | 155 ± 10 | derived |
| Height, to top of camera bracket | 177 ± 5 | derived |

## Wheels

| Item | Value | Status |
|---|---|---|
| Diameter | 65 ± 2 | typical |
| Width | 26 ± 2 | typical |
| Wheelbase (front to rear axle) | 83 ± 3 | scaled |
| Track width (left to right wheel centers) | 130 ± 10 | derived |
| Effective track width, for turning | not known | needs a spin test |

## Camera, with the servo centered

| Item | Value | Status |
|---|---|---|
| Lens X (ahead of axle midpoint) | 93 ± 5 | scaled |
| Lens Y | 0 ± 3 | scaled |
| Lens Z (above ground) | 165 ± 5 | derived |
| Upward tilt | 10° ± 3° | scaled |
| Pan axis X | 85 ± 5 | scaled |

The camera shares a servo with the ultrasonic sensor, so the two turn together.

## Mounting positions

| Item | Value | Status |
|---|---|---|
| Top of bottom plate, below the axles | 11.7 ± 1 | scaled |
| Ultrasonic sensor, front face X | 110 ± 5 | scaled |
| Ultrasonic sensor, center Z | 106.6 ± 5 | scaled |
| Line sensor X | 98.5 ± 3 | scaled |
| Line sensor Z, lowest point | 6.6 ± 3 | scaled |
| IMU X, Y, Z | -1 ± 5, -27 ± 5, 97.9 ± 3 | scaled |

Two values from the plate STLs back up the scaled numbers. The motor mounting holes put the wheelbase at about 82, and the plate's front edge at X = 117.

## Mass, in grams

ELEGOO's files give no weights, so these are the weakest numbers here.

| Item | Value | Status |
|---|---|---|
| Whole car | not known | weigh it |
| Sum of the parts below | about 844 | derived |
| Each plate (STL volume × acrylic density) | 115 ± 10 | derived |
| Each motor with its aluminum block | 36 ± 5 | typical |
| Each pillar | 6.5 ± 1 | typical |
| Battery box | 130 ± 30 | typical |
| UNO and shield | 60 ± 15 | typical |
| Line sensor | 12 ± 4 | typical |
| Servo and dead plate | 12 ± 3 | typical |
| Screws and cables | 40 ± 20 | typical |
| Each wheel | 35 ± 5 | typical |
| Pan head: bracket and ultrasonic sensor | 17 ± 4 | typical |
| Camera with bracket | 20 ± 5 | typical |

Once `mass.total` has a value, the URDF uses it and scales the chassis parts to match.

## Motors, servo and tires

| Item | Value | Status |
|---|---|---|
| Wheel top speed | 25 ± 5 rad/s | typical |
| Wheel stall torque | 0.08 ± 0.03 N·m | typical |
| Tire friction coefficient | 0.8 ± 0.2 | typical |
| Pan range | 90° each side of center | manual |
| Servo top speed | 8.7 ± 2 rad/s | typical |
| Servo stall torque | 0.17 ± 0.03 N·m | typical |

## Measure on a real car

- [ ] Total weight, with battery: ______
- [ ] Weight of one wheel: ______
- [ ] Weight of the battery box: ______
- [ ] Bottom plate's top face to the axle center: ______
- [ ] Wheel top speed, wheels off the ground (turns per second × 6.28): ______
- [ ] Wheel diameter, with the car's weight on it: ______
- [ ] Track width: ______
- [ ] Overall width: ______
- [ ] Lens height above ground: ______
- [ ] Camera tilt: ______
- [ ] Effective track width, from the spin test below: ______

When you replace a value, update both files, change its status to `measured`, and remove its `measure_me` flag in the JSON. Then run `build_urdf.py`.

### Spin test

The wheels skid sideways when the car turns, so it turns less than the track width predicts. The number to use in code is the effective track width.

1. Drive straight for a timed run at a fixed motor speed. Speed = distance ÷ time.
2. Spin in place at the same motor speed and time 5 full turns.
3. Effective track width = 2 × speed × time ÷ (10 × π).

Use the same floor and a similar battery charge for both runs, because both change the result.
