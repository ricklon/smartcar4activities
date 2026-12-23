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
