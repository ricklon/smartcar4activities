# /// script
# requires-python = ">=3.10"
# dependencies = ["mujoco>=3.2", "numpy"]
# ///
"""Spin the simulated car at different tire grips and print its turning width at each one.

    uv run robot-model/grip_sweep.py
    uv run robot-model/grip_sweep.py --grips 0.6 0.7 0.8 --speed 25

The wheels chatter while they skid, so one run can differ from the next, most of all at high grip.
Each grip is run several times at slightly different speeds. The table shows the average and how far
apart the runs were.

The last line is the GRIP table used by the "Calibrate your robot car" lesson:
https://github.com/ricklon/stem-lessons/blob/main/calibrate-car/index.html
"""
import argparse
import json
import math

import mujoco
import numpy as np

import check_model as car


def turning_width(grip, wheel_speed, seconds=6):
    """Spin in place. Return the turning width in mm and the spin rate in degrees per second.

    The width uses how far the wheels really turned, so motors slowing down under load do not change it.
    """
    car.dims["drive"]["tire_friction"]["value"] = grip
    m = car.make_spec().compile()
    d = mujoco.MjData(m)
    angles = lambda: np.array([d.joint(w + "_wheel_joint").qpos[0] for w in car.WHEELS])
    car.drive(m, d, 0, 0, 0.5)
    car.drive(m, d, -wheel_speed, wheel_speed, 2)
    before = angles()
    turned = car.drive(m, d, -wheel_speed, wheel_speed, seconds)
    rolled = np.mean(np.abs(angles() - before)) * car.val("wheels", "diameter") / 2
    return 2 * rolled / turned, math.degrees(turned) / seconds


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--grips", type=float, nargs="+", default=[g / 10 for g in range(2, 13)])
    ap.add_argument("--speed", type=float, default=30, help="wheel speed over the ground, cm per second (default 30)")
    ap.add_argument("--runs", type=int, default=9, help="runs to average at each grip, at speeds within 4%% of --speed (default 9)")
    args = ap.parse_args()
    # Grip normally changes the URDF too. make_spec() sets it directly, so skip the "out of date" check.
    urdf = (car.HERE / "smartcar_v4.urdf").read_text(encoding="utf-8")
    if urdf != car.build(car.dims):
        raise SystemExit("smartcar_v4.urdf is out of date: run build_urdf.py")
    car.build = lambda dims: urdf

    wheel_speed = args.speed * 10 / (car.val("wheels", "diameter") / 2)
    print(f"wheels set to {args.speed:g} cm/s; ruler track width {car.val('wheels', 'track_width'):g} mm")
    print("grip  turning width  runs differed by  spin")
    table = []
    for grip in args.grips:
        speeds = wheel_speed * np.linspace(0.96, 1.04, args.runs) if args.runs > 1 else [wheel_speed]
        widths, rates = zip(*(turning_width(grip, s) for s in speeds))
        width, rate = np.mean(widths), np.mean(rates)
        table.append([grip, round(float(width) / 10, 1)])
        print(f"{grip:4.2f}  {width:6.0f} mm      {max(widths) - min(widths):6.0f} mm         {rate:4.0f} deg/s", flush=True)
    print("const GRIP=" + json.dumps(table, separators=(",", ":")) + ";")


if __name__ == "__main__":
    main()
