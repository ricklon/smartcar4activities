# Robot dimensions: ELEGOO Smart Robot Car V4.0

Recorded 2026-12-22 from the ELEGOO kit files (2023.02.01 download). Values marked `measured` below come from a real car; the rest do not. The same values are in `robot-dimensions.json` for code to load.

All lengths are in millimeters.

`build_urdf.py` turns the JSON into the simulation model. See [README.md](README.md).

## Where the numbers come from

| Status | Meaning |
|---|---|
| cad | Measured from ELEGOO's STL files. Trust it. |
| manual | Stated in the manual's parts list. Trust it. |
| scaled | Scaled from a manual drawing, using the plate as the ruler. |
| datasheet | Published by a seller of the same standard part, not by ELEGOO. |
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
| Width | 153 ± 2 | measured |
| Height, to top of camera bracket | 177 ± 5 | derived |

## Wheels

| Item | Value | Status |
|---|---|---|
| Diameter | 65.5 ± 0.5 | measured |
| Width, across the tread | 25 | measured |
| Rim diameter, inside the tire | 51.8 ± 0.5 | datasheet |
| Wheelbase (front to rear axle) | 83 ± 1 | measured |
| Track width (left to right wheel centers) | 128 ± 2 | measured |
| Effective track width, for turning | not known | needs a spin test |

## Camera, with the servo centered

| Item | Value | Status |
|---|---|---|
| Lens X (ahead of axle midpoint) | 93 ± 5 | scaled |
| Lens Y | 0 ± 3 | scaled |
| Lens Z (above ground) | 165 ± 3 | measured |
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

The whole car was weighed on 2026-12-22. ELEGOO's files give no weights, so the split between parts is still an estimate.

| Item | Value | Status |
|---|---|---|
| Whole car | 788 | measured |
| Sum of the parts below | about 848 | derived |
| Each plate (STL volume × acrylic density) | 115 ± 10 | derived |
| Each motor (30.6) with its aluminum block | 36 ± 2 | datasheet |
| Each pillar | 6.5 ± 1 | typical |
| Battery box | 130 ± 30 | typical |
| UNO and shield | 60 ± 15 | typical |
| Line sensor | 12 ± 4 | typical |
| Servo and dead plate | 12 ± 3 | typical |
| Screws and cables | 40 ± 20 | typical |
| Each wheel | 36 ± 4 | datasheet |
| Pan head: bracket and ultrasonic sensor | 17 ± 4 | typical |
| Camera with bracket | 20 ± 5 | typical |

The parts add up to 60 g more than the scale showed. The URDF uses the measured total: it keeps the wheel, pan head and camera weights, and scales the chassis parts to match.

## Motors, servo and tires

| Item | Value | Status |
|---|---|---|
| Wheel top speed, unloaded | 30 ± 5 rad/s (about 290 rpm) | derived |
| Wheel stall torque | 0.078 ± 0.03 N·m | datasheet |
| Tire friction coefficient | 0.8 ± 0.2 | typical |
| Pan range | 90° each side of center | manual |
| Servo top speed | 8.7 ± 2 rad/s | typical |
| Servo stall torque | 0.17 ± 0.03 N·m | typical |

### Where the motor and wheel values come from

These are standard parts: a "TT" gearmotor with a 1:48 gearbox, and the yellow 65 mm wheel sold with it. ELEGOO does not say who makes them, so a real car's parts may differ a little.

**Motor.** Adafruit [lists the same type of motor](https://www.adafruit.com/product/3777) at 30.6 g, with a stall torque of 0.8 kg·cm (0.078 N·m) at 6 V, and tested one:

| Voltage | Speed, no load | Current, no load | Current, stalled |
|---|---|---|---|
| 3 V | 120 rpm | 150 mA | 1.1 A |
| 4.5 V | 185 rpm | 155 mA | 1.2 A |
| 6 V | 250 rpm | 160 mA | 1.5 A |

- **Top speed:** the car's shield feeds the motors from the 7.4 V battery through a diode and the motor driver, which leaves about 6.9 V. Extending the table to 6.9 V gives about 290 rpm. The rated minimum at 6 V is only 200 rpm, so slower motors are possible.
- **Stall torque:** the 6 V value is used as it is, because the diode and driver drop more voltage when the motors draw stall current. Some sellers also print "0.15 to 0.60 Nm", which does not agree with 0.8 kg·cm and is not used.
- **Pushing hard:** each side's two motors share one channel of the driver. Two stalled motors would draw about 3 A, more than the 1.2 A the driver can supply continuously.

**Wheel.** [Handsontec](https://handsontec.com/index.php/product/65mm-yellow-rim-rubber-wheel-for-robotics-car-2-pcs) lists a five-spoke wheel like the one in ELEGOO's manual: 65 mm across (66 in its drawing), 26.6 mm wide, 51.8 mm rim, 36 g. The page does not say whether 36 g is one wheel or the pair. Another shop's listing gives 36.33 g for one. Similar wheels are listed from 32.6 to 39 g. The wheels on a real car measured 65 to 66 mm across with a 25 mm tread, so the model uses those sizes and takes only the rim and weight from the listing.

No source gave a measured grip for these tires, or the inertia of the motor's rotor.

## Measure on a real car

- [x] Total weight, with battery: 788 g
- [ ] Weight of one wheel: ______
- [ ] Weight of the battery box: ______
- [ ] Bottom plate's top face to the axle center: ______
- [ ] Wheel top speed, wheels off the ground (turns per second × 6.28): ______
- [x] Wheel diameter: 65 to 66 mm
- [x] Tread width: 25 mm
- [x] Track width: about 128 mm
- [x] Overall width: 153 mm
- [x] Lens height above ground: about 165 mm
- [x] Wheelbase: 83 mm
- [ ] Camera tilt: ______
- [ ] Effective track width, from the spin test below: ______

When you replace a value, update both files, change its status to `measured`, and remove its `measure_me` flag in the JSON. Then run `build_urdf.py`.

### Spin test

The wheels skid sideways when the car turns, so it turns less than the track width predicts. The number to use in code is the effective track width.

1. Drive straight for a timed run at a fixed motor speed. Speed = distance ÷ time.
2. Spin in place at the same motor speed and time 5 full turns.
3. Effective track width = 2 × speed × time ÷ (10 × π).

Use the same floor and a similar battery charge for both runs, because both change the result.
