# Robot model: ELEGOO Smart Robot Car V4.0

A 3D model of the car and a URDF for physics simulation.

![The model from the front and from the side](preview.png)

**The total weight, wheel size, track width, wheelbase, overall width and lens height have been measured on a real car.** The rest have not. The shape comes from ELEGOO's files and is close. Motor values and the wheel weight come from sellers of the same standard parts. The weights of the other parts and the tire grip are mostly typical values. [robot-dimensions.md](robot-dimensions.md) gives the source of every number and a list of what to measure.

## Files

| File | What it is |
|---|---|
| `robot-dimensions.json` | Every number the URDF uses. Edit this one. |
| `robot-dimensions.md` | The same numbers explained, with the measuring checklist |
| `smartcar_v4.urdf` | The simulation model, generated. Do not edit it. |
| `build_urdf.py` | Writes the URDF from the JSON |
| `check_model.py` | Loads the URDF in MuJoCo, checks its size, and drives it |
| `drive_model.py` | Opens the car in MuJoCo's viewer so you can drive it |
| `grip_sweep.py` | Spins the car at different tire grips and prints its turning width at each one |
| `render_lesson.py` | Takes the pictures of the car used in the calibration lesson |
| `meshes/` | STL files, one per moving part and color, in millimeters |
| `cad/` | The SolidCraft design, a STEP copy, and the scripts that build and export it |

## Drive it in the simulator

You need [uv](https://docs.astral.sh/uv/), which installs MuJoCo for you the first time. From the repository root:

```bash
uv run robot-model/drive_model.py
```

Click the 3D view, then use the arrow keys to drive, Enter to stop, 8 and 9 to turn the camera left and right, and Backspace to start over. Press 3 to show the collision shapes.

On a Mac, MuJoCo needs its own launcher: `uv run --with mujoco --with numpy mjpython robot-model/drive_model.py`.

Do not open `smartcar_v4.urdf` in the viewer directly. A URDF has no floor or motors, and MuJoCo fixes the car in place and hides its meshes.

## Update the model after measuring

From the repository root:

1. Change the value in `robot-dimensions.json` and `robot-dimensions.md`.
2. Run `uv run robot-model/build_urdf.py`.
3. Run `uv run robot-model/check_model.py`.

Wheel size, track width, wheelbase, lens position, camera tilt and weights need nothing more. The plate sizes and heights are built into the meshes, so `build_urdf.py` stops and says so if one of those changes. In that case, edit `cad/smartcar_v4.ts`, run it in an empty SolidCraft design with `run_script`, then run `cad/export_meshes.ts` the same way. Update `CAD_SHAPE` in `build_urdf.py` to match.

## Update the calibration lesson

The [Calibrate your robot car](https://ricklon.github.io/stem-lessons/calibrate-car/) lesson uses numbers and pictures from this model. After you change a measurement, run these from the repository root, with [stem-lessons](https://github.com/ricklon/stem-lessons) cloned next to this repository:

```bash
uv run robot-model/grip_sweep.py
uv run robot-model/render_lesson.py --out ../stem-lessons/calibrate-car
```

The first prints a `const GRIP=...` line. Paste it over the one in `calibrate-car/index.html`. The lesson's text also says how far the turning width went (18 cm to 33 cm), and its list of measured numbers is typed in by hand, so check both.

The turning width here is how far apart the wheels act when the car skids. More grip makes it wider, so the car turns less. The wheels chatter while they skid, and at high grip two runs can differ by about a centimeter, so the script averages 9 runs.

## Links and joints

Units are meters, kilograms and radians. X is forward, Y is left, Z is up.

| Link | Attached to | Joint |
|---|---|---|
| `base_footprint` | | On the ground, midway between the axles |
| `base_link` | `base_footprint` | Fixed, at axle height |
| `front_left_wheel`, `front_right_wheel`, `rear_left_wheel`, `rear_right_wheel` | `base_link` | `<name>_joint`, continuous. Positive drives forward. |
| `pan_link` | `base_link` | `pan_joint`, ±90°. Positive looks left. |
| `camera_link` | `pan_link` | Fixed, at the lens, tilted up |
| `camera_optical_frame` | `camera_link` | Fixed. X right, Y down, Z out of the lens. |
| `ultrasonic_link` | `pan_link` | Fixed, at the front face of the sensor |
| `line_sensor_link`, `imu_link` | `base_link` | Fixed |

The pan angle is the firmware's servo angle minus 90°, so a servo at 150° is a pan of +60°, to the left. This follows from the firmware's obstacle mode, which turns left when the way is clear at 150°.

`imu_link` gives the position only. The direction of the chip's own axes has not been checked.

## Use it

- **MuJoCo:** `make_spec()` in `check_model.py` shows how to load the URDF, free it from the world, and add wheel motors and a floor.
- **ROS:** put this folder in a package and give the package's path:
  `uv run robot-model/build_urdf.py --mesh-prefix package://your_package/ --out your_package/smartcar_v4.urdf`
- **Gazebo:** tire friction is included. You still need to add a drive plugin.

## Limits

- Turning is the least certain part. The wheels skid when the car turns, so the result depends on tire grip and solver settings. Do the spin test before you trust turn rates.
- Collision shapes are boxes and cylinders, simpler than the meshes.
- The URDF does not include gear friction or the inertia of the motor rotors. `check_model.py` adds an assumed rotor inertia, which keeps the simulated wheels from chattering.
- Cables and screws are not drawn, but their weight is counted.
