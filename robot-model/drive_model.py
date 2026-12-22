# /// script
# requires-python = ">=3.10"
# dependencies = ["mujoco>=3.2", "numpy"]
# ///
"""Open the car in MuJoCo's viewer and drive it.

    uv run robot-model/drive_model.py

Click the 3D view first, then:
    Up / Down      drive forward / backward
    Left / Right   spin left / right
    Enter          stop
    8 / 9          turn the camera left / right
    Backspace      put the car back at the start
A press keeps the car moving until you press Enter or another arrow.
"""
import math
import time

import mujoco
import mujoco.viewer

from check_model import WHEELS, make_spec, val

SPEED = 10  # rad/s at the wheels, about 0.33 m/s
PAN_STEP = math.radians(15)
RIGHT, LEFT, DOWN, UP, ENTER, BACKSPACE = 262, 263, 264, 265, 257, 259
MOVES = {UP: (1, 1), DOWN: (-1, -1), LEFT: (-1, 1), RIGHT: (1, -1), ENTER: (0, 0)}


def load():
    spec = make_spec()
    top = val("drive", "wheel_max_speed")
    for a in spec.actuators:
        a.ctrlrange, a.ctrllimited = [-top, top], True
    limit = math.radians(val("servo", "pan_limit"))
    torque = val("servo", "stall_torque")
    pan = spec.add_actuator(name="pan", target="pan_joint", trntype=mujoco.mjtTrn.mjTRN_JOINT)
    pan.set_to_position(kp=0.5, kv=0.02)
    pan.ctrlrange, pan.ctrllimited = [-limit, limit], True
    pan.forcerange, pan.forcelimited = [-torque, torque], True
    m = spec.compile()
    # Group 3 is hidden until you press 3: keep the collision shapes there.
    for i in range(m.ngeom):
        if m.geom_bodyid[i] != 0 and m.geom_type[i] != mujoco.mjtGeom.mjGEOM_MESH:
            m.geom_group[i] = 3
    m.stat.center[:] = [0, 0, 0.07]
    m.stat.extent = 0.35
    return m, mujoco.MjData(m)


def handle_key(m, d, key):
    if key in MOVES:
        left, right = MOVES[key]
        d.ctrl[:4] = [SPEED * (left if w.endswith("left") else right) for w in WHEELS]
    elif key in (ord("8"), ord("9")):
        low, high = m.actuator("pan").ctrlrange
        step = PAN_STEP if key == ord("8") else -PAN_STEP
        d.ctrl[4] = min(high, max(low, d.ctrl[4] + step))
    elif key == BACKSPACE:
        mujoco.mj_resetData(m, d)


def main():
    m, d = load()
    keys = []  # filled by the viewer's thread, handled between steps
    print(__doc__)
    with mujoco.viewer.launch_passive(m, d, key_callback=keys.append, show_left_ui=False) as viewer:
        with viewer.lock():
            viewer.cam.type = mujoco.mjtCamera.mjCAMERA_TRACKING
            viewer.cam.trackbodyid = m.body("base_link").id
            viewer.cam.distance, viewer.cam.azimuth, viewer.cam.elevation = 0.8, 145, -25
        while viewer.is_running():
            start = time.perf_counter()
            with viewer.lock():
                while keys:
                    handle_key(m, d, keys.pop(0))
                until = d.time + 1 / 60
                while d.time < until:
                    mujoco.mj_step(m, d)
            viewer.sync()
            time.sleep(max(0, 1 / 60 - (time.perf_counter() - start)))


if __name__ == "__main__":
    main()
