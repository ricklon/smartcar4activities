# /// script
# requires-python = ">=3.10"
# dependencies = ["mujoco>=3.2", "numpy", "pillow"]
# ///
"""Load smartcar_v4.urdf in MuJoCo and check that it matches the dimensions and drives sensibly.

    uv run robot-model/check_model.py
    uv run robot-model/check_model.py --render robot-model/preview.png
"""
import argparse
import json
import math
import sys
from pathlib import Path

import mujoco
import numpy as np

HERE = Path(__file__).resolve().parent
WHEELS = ["front_left", "front_right", "rear_left", "rear_right"]
sys.path.insert(0, str(HERE))
from build_urdf import build  # noqa: E402

dims = json.loads((HERE / "robot-dimensions.json").read_text(encoding="utf-8"))
failed = []


def check(what, got, want, tol):
    ok = abs(got - want) <= tol
    print(f"{'ok  ' if ok else 'FAIL'} {what}: {got:.4g} (expected {want:.4g} +/- {tol:.2g})")
    if not ok:
        failed.append(what)


def val(group, key):
    return dims[group][key]["value"]


def make_spec():
    """The car on a floor, free to move, with a speed-controlled motor on each wheel."""
    urdf = (HERE / "smartcar_v4.urdf").read_text(encoding="utf-8")
    if urdf != build(dims):
        print("FAIL smartcar_v4.urdf is out of date: run build_urdf.py")
        failed.append("urdf up to date")
    settings = (f'<mujoco><compiler meshdir="{HERE.as_posix()}" discardvisual="false" fusestatic="false"/></mujoco>')
    spec = mujoco.MjSpec.from_string(urdf.replace("</robot>", settings + "</robot>"))
    spec.option.timestep = 0.0005
    spec.option.integrator = mujoco.mjtIntegrator.mjINT_IMPLICITFAST
    spec.option.impratio = 10
    spec.option.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
    # MuJoCo welds a URDF's root to the world; give the car its freedom.
    spec.body("base_footprint").add_freejoint()
    mu = val("drive", "tire_friction")
    spec.worldbody.add_geom(type=mujoco.mjtGeom.mjGEOM_PLANE, size=[5, 5, 0.1], friction=[mu, 0.005, 0.0001], rgba=[0.82, 0.84, 0.86, 1])
    for x, y in ((0.8, 0.8), (0.8, -0.8), (-0.8, 0.8)):
        spec.worldbody.add_light(pos=[x, y, 1.2], dir=[-x, -y, -1.1], diffuse=[0.3] * 3, ambient=[0.08] * 3, cutoff=80, castshadow=x * y > 0)
    for w in WHEELS:
        for g in spec.body(f"{w}_wheel").geoms:
            g.friction = [mu, 0.005, 0.0001]
        # A small rotor feels heavy through 1:48 gears (assumed 0.4 g cm^2). Without it the wheels chatter.
        spec.joint(f"{w}_wheel_joint").armature = 4e-8 * 48 ** 2
        a = spec.add_actuator(name=w, target=f"{w}_wheel_joint", trntype=mujoco.mjtTrn.mjTRN_JOINT)
        a.set_to_velocity(kv=0.02)
        a.forcerange = [-val("drive", "wheel_stall_torque"), val("drive", "wheel_stall_torque")]
        a.forcelimited = True
    return spec


def yaw(d):
    w, x, y, z = d.body("base_link").xquat
    return math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))


def drive(m, d, left, right, seconds):
    """Hold wheel speeds (rad/s); return the heading change, unwrapped."""
    d.ctrl[:] = [left, right, left, right]
    turned, last = 0.0, yaw(d)
    for _ in range(int(seconds / m.opt.timestep)):
        mujoco.mj_step(m, d)
        now = yaw(d)
        turned += (now - last + math.pi) % (2 * math.pi) - math.pi
        last = now
    return turned


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--render", type=Path)
    args = ap.parse_args()
    m = make_spec().compile()
    d = mujoco.MjData(m)
    mujoco.mj_forward(m, d)
    r = val("wheels", "diameter") / 2000

    print("-- shape, with the servo centered")
    cam = d.body("camera_link")
    for i, k in enumerate(("lens_x", "lens_y", "lens_z")):
        check(k + " (mm)", cam.xpos[i] * 1000, val("camera", k), 0.1)
    fwd = d.body("camera_optical_frame").xmat.reshape(3, 3)[:, 2]
    check("optical axis tilt (deg)", math.degrees(math.asin(fwd[2])), val("camera", "tilt_up"), 0.1)
    lo, hi = np.full(3, np.inf), np.full(3, -np.inf)
    for i in range(m.ngeom):
        if m.geom_type[i] == mujoco.mjtGeom.mjGEOM_MESH:
            k = m.geom_dataid[i]
            verts = m.mesh_vert[m.mesh_vertadr[k]:m.mesh_vertadr[k] + m.mesh_vertnum[k]]
            pts = verts @ d.geom_xmat[i].reshape(3, 3).T + d.geom_xpos[i]
            lo, hi = np.minimum(lo, pts.min(0)), np.maximum(hi, pts.max(0))
    for axis, k in enumerate(("length", "width", "height")):
        e = dims["overall"][k]
        check(f"overall {k} (mm)", (hi - lo)[axis] * 1000, e["value"], e.get("tolerance", 1))
    check("lowest point (mm)", lo[2] * 1000, 0, 0.2)

    total = m.body_subtreemass[m.body("base_footprint").id]
    com = d.subtree_com[m.body("base_footprint").id] * 1000
    print(f"     mass {total * 1000:.0f} g, center of mass x {com[0]:.1f}, y {com[1]:.1f}, z {com[2]:.1f} mm")

    print("-- physics")
    drive(m, d, 0, 0, 1)
    check("axle height at rest (mm)", d.body("base_link").xpos[2] * 1000, r * 1000, 0.5)
    touching = {m.body(m.geom_bodyid[g]).name for c in d.contact for g in c.geom} - {"world"}
    check("wheels on the ground, nothing else", len(touching & {w + "_wheel" for w in WHEELS}) - 10 * len(touching - {w + "_wheel" for w in WHEELS}), 4, 0)

    omega = 8
    drive(m, d, omega, omega, 1)
    start = d.body("base_link").xpos.copy()
    turned = drive(m, d, omega, omega, 2)
    moved = d.body("base_link").xpos - start
    check("straight run (m)", moved[0], omega * r * 2, 0.03 * omega * r * 2)
    check("drift while straight (deg)", math.degrees(turned), 0, 2)

    drive(m, d, 0, 0, 0.5)
    drive(m, d, -omega, omega, 1)
    angles = lambda: np.array([d.joint(w + "_wheel_joint").qpos[0] for w in WHEELS])
    before = angles()
    turned = drive(m, d, -omega, omega, 3)
    wheel = np.mean(np.abs(angles() - before))
    ok = turned > 0
    print(f"{'ok  ' if ok else 'FAIL'} left wheels back and right wheels forward turns left")
    if not ok:
        failed.append("spin direction")
    print(f"     spin {math.degrees(turned) / 3:.0f} deg/s; simulated effective track width "
          f"{2 * wheel * r / turned * 1000:.0f} mm\n"
          "     (depends on the assumed grip and solver settings: do the spin test on a real car)")

    print("-- pan servo")
    mujoco.mj_resetData(m, d)
    d.joint("pan_joint").qpos[0] = math.pi / 2
    mujoco.mj_forward(m, d)
    look = d.body("camera_optical_frame").xmat.reshape(3, 3)[:, 2]
    check("servo at 180 deg looks left", look[1], math.cos(math.radians(val("camera", "tilt_up"))), 0.01)

    if args.render:
        from PIL import Image
        mujoco.mj_resetData(m, d)
        mujoco.mj_forward(m, d)
        opt = mujoco.MjvOption()
        shots = []
        m.vis.global_.offwidth, m.vis.global_.offheight = 900, 700
        with mujoco.Renderer(m, 700, 900) as ren:
            for az, el in ((215, -22), (90, -4)):
                c = mujoco.MjvCamera()
                c.lookat[:] = [0, 0, 0.075]
                c.distance, c.azimuth, c.elevation = 0.48, az, el
                # Show the visual meshes, not the collision boxes.
                ren.update_scene(d, c, opt)
                for i in range(ren.scene.ngeom):
                    g = ren.scene.geoms[i]
                    if g.objtype == mujoco.mjtObj.mjOBJ_GEOM and g.objid >= 0 and m.geom_bodyid[g.objid] != 0 \
                            and m.geom_type[g.objid] != mujoco.mjtGeom.mjGEOM_MESH:
                        g.rgba[3] = 0
                shots.append(ren.render().copy())
        Image.fromarray(np.hstack(shots)).save(args.render)
        print(f"wrote {args.render}")

    if failed:
        sys.exit(f"{len(failed)} failed: " + ", ".join(failed))
    print("all checks passed")


if __name__ == "__main__":
    main()
