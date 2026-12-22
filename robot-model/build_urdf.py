# /// script
# requires-python = ">=3.10"
# ///
"""Write smartcar_v4.urdf from robot-dimensions.json.

    uv run robot-model/build_urdf.py
    uv run robot-model/build_urdf.py --mesh-prefix package://smartcar_description/

Most measured values need only this script. The CAD has to be rebuilt only when a
value in CAD_SHAPE below changes, because those are baked into the meshes; the
script stops if one no longer matches.
"""
import argparse
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent

# What cad/smartcar_v4.ts was built with (mm, deg).
CAD_SHAPE = {
    ("chassis", "plate_length"): 230.8,
    ("chassis", "plate_width"): 132.5,
    ("chassis", "plate_thickness"): 4.5,
    ("chassis", "plate_gap"): 40,
    ("chassis", "front_edge_x"): 117,
    ("mounting", "bottom_plate_top_below_axle"): 11.7,
}
# Where the CAD drew the parts that the URDF is free to move (base_link frame, mm).
CAD_WHEEL = dict(x=41.5, y=65, diameter=65, width=26)
CAD_PAN = (85, 0, 47.5)
CAD_LENS = (93, 0, 132.5)
CAD_TILT = 10

COLORS = {
    "black": "0.12 0.13 0.14 1", "yellow": "0.91 0.73 0.14 1", "metal": "0.72 0.74 0.75 1",
    "brass": "0.79 0.64 0.29 1", "white": "0.93 0.93 0.92 1", "board": "0.10 0.24 0.20 1",
    "blue": "0.12 0.37 0.68 1", "rubber": "0.07 0.07 0.08 1",
}


def num(v):
    return f"{v:.7g}" if abs(v) > 1e-12 else "0"


def vec(v):
    return " ".join(num(x) for x in v)


def m(v):
    """Millimeters to meters."""
    return [x / 1000 for x in v]


def origin(xyz, rpy=(0, 0, 0)):
    return f'<origin xyz="{vec(m(xyz))}" rpy="{vec(rpy)}"/>'


def combine(parts):
    """Mass (kg), center (mm) and inertia (kg m^2) of solid boxes: (grams, size, center)."""
    total = sum(p[0] for p in parts)
    com = [sum(p[0] * p[2][i] for p in parts) / total for i in range(3)]
    tensor = [[0.0] * 3 for _ in range(3)]
    for g, size, center in parts:
        kg = g / 1000
        s, d = m(size), m([center[i] - com[i] for i in range(3)])
        for i in range(3):
            j, k = (i + 1) % 3, (i + 2) % 3
            tensor[i][i] += kg * ((s[j] ** 2 + s[k] ** 2) / 12 + d[j] ** 2 + d[k] ** 2)
            tensor[i][j] -= kg * d[i] * d[j]
            tensor[j][i] -= kg * d[i] * d[j]
    return total / 1000, com, tensor


def inertial(mass, com, t):
    return (f'    <inertial>\n      {origin(com)}\n      <mass value="{num(mass)}"/>\n'
            f'      <inertia ixx="{num(t[0][0])}" ixy="{num(t[0][1])}" ixz="{num(t[0][2])}" '
            f'iyy="{num(t[1][1])}" iyz="{num(t[1][2])}" izz="{num(t[2][2])}"/>\n    </inertial>\n')


def build(dims, mesh_prefix=""):
    def v(group, key):
        value = dims[group][key]["value"]
        if value is None:
            raise SystemExit(f"{group}.{key} has no value")
        return value

    for (group, key), used in CAD_SHAPE.items():
        if abs(v(group, key) - used) > 0.05:
            raise SystemExit(f"{group}.{key} is {v(group, key)} but the meshes were built with {used}. "
                             "Update cad/smartcar_v4.ts, export the meshes again, then update CAD_SHAPE.")

    radius = v("wheels", "diameter") / 2
    half_base, half_track = v("wheels", "wheelbase") / 2, v("wheels", "track_width") / 2
    deck_bottom = -v("mounting", "bottom_plate_top_below_axle") - v("chassis", "plate_thickness")
    deck_top = deck_bottom + 2 * v("chassis", "plate_thickness") + v("chassis", "plate_gap")
    pan = (v("camera", "pan_axis_x"), 0, CAD_PAN[2])
    tilt = math.radians(v("camera", "tilt_up"))
    lens = (v("camera", "lens_x"), v("camera", "lens_y"), v("camera", "lens_z") - radius)

    def visual(mesh, xyz, rpy=(0, 0, 0), scale=(1, 1, 1)):
        color = mesh.split("_")[1]
        return (f'    <visual>\n      {origin(xyz, rpy)}\n      <geometry><mesh filename="{mesh_prefix}meshes/{mesh}.stl" '
                f'scale="{vec(m(scale))}"/></geometry>\n      <material name="{color}"/>\n    </visual>\n')

    def collision(shape, xyz, rpy=(0, 0, 0)):
        return f'    <collision>\n      {origin(xyz, rpy)}\n      <geometry>{shape}</geometry>\n    </collision>\n'

    def box(x, y, z, offset=(0, 0, 0), rpy=(0, 0, 0)):
        size = [b - a for a, b in (x, y, z)]
        center = [(a + b) / 2 - o for (a, b), o in zip((x, y, z), offset)]
        return collision(f'<box size="{vec(m(size))}"/>', center, rpy)

    def joint(name, kind, parent, child, xyz, rpy=(0, 0, 0), extra=""):
        return (f'  <joint name="{name}" type="{kind}">\n    <parent link="{parent}"/>\n    <child link="{child}"/>\n'
                f'    {origin(xyz, rpy)}\n{extra}  </joint>\n')

    # ---- masses -----------------------------------------------------------------
    g = lambda key: v("mass", key)
    lower, upper = deck_bottom + 2.25, deck_top - 2.25
    # The plates count as 200 x 110 mm: a box that size matches their waisted outline.
    base_parts = [(g("plate_each"), (200, 110, 4.5), (1.6, 0, z)) for z in (lower, upper)]
    for sx in (1, -1):
        for sy in (1, -1):
            base_parts.append((g("motor_with_block_each"), (65, 21, 22.5), (sx * (half_base + 21), sy * 37, 0)))
    for x, y in ((84, 52.5), (0, 56), (-81, 56)):
        for s in (1, -1):
            base_parts.append((g("pillar_each"), (5.5, 5.5, 40), (x, s * y, (lower + upper) / 2)))
    base_parts += [
        (g("battery_box"), (64, 76, 20.5), (-80, 0, deck_top + 10.25)),
        (g("uno_and_shield"), (53.4, 68.6, 17), (14.4, -6, deck_top + 12)),
        (g("line_sensor"), (32, 48, 6), (94.5, 0, deck_bottom - 5)),
        (g("servo_and_dead_plate"), (30, 15, 23), (88.3, 0, deck_top)),
        (g("screws_and_cables"), (160, 90, 50), (0, 0, (lower + upper) / 2)),
    ]
    others = 4 * g("wheel_each") + g("pan_head") + g("camera_with_bracket")
    base_mass = sum(p[0] for p in base_parts)
    weighed = dims["mass"]["total"]["value"]
    if weighed is not None:
        # A weighed total wins: the parts of the chassis are scaled to meet it.
        if weighed <= others:
            raise SystemExit("mass.total is less than the wheels, pan head and camera together")
        base_parts = [(p[0] * (weighed - others) / base_mass, p[1], p[2]) for p in base_parts]

    out = ['<?xml version="1.0"?>\n<!-- Generated by build_urdf.py from robot-dimensions.json. Do not edit by hand. -->\n'
           '<!-- Meters, kilograms, radians. X forward, Y left, Z up. base_footprint is on the ground, midway between the axles. -->\n'
           '<robot name="smartcar_v4">\n']
    out += [f'  <material name="{n}"><color rgba="{c}"/></material>\n' for n, c in COLORS.items()]

    # ---- chassis ----------------------------------------------------------------
    out.append('\n  <link name="base_footprint"/>\n')
    out.append(joint("base_joint", "fixed", "base_footprint", "base_link", (0, 0, radius)))
    out.append('  <link name="base_link">\n' + inertial(*combine(base_parts)))
    out += [visual(f"base_{c}", (0, 0, 0)) for c in ("black", "brass", "yellow", "metal", "white", "board", "blue")]
    # The middle box stays inside the wheels; the ends clear them.
    out.append(box((-77, 76), (-47, 47), (deck_bottom, deck_top)))
    out.append(box((76, 100), (-60, 60), (deck_bottom, deck_top)))
    out.append(box((100, 117), (-40, 40), (deck_bottom, deck_top)))
    out.append(box((-99, -77), (-60, 60), (deck_bottom, deck_top)))
    out.append(box((-113.8, -99), (-40, 40), (deck_bottom, deck_top)))
    out.append(box((-112, -48), (-38, 38), (deck_top, deck_top + 20.5)))
    out.append(box((-12.3, 41.1), (-40.3, 34.6), (deck_top, deck_top + 32.6)))
    out.append(box((78.5, 110.5), (-24, 24), (deck_bottom - 9.7, deck_bottom)))
    out.append(box((72.3, 104.3), (-6.1, 6.1), (deck_top, deck_top + 14.7)))
    out.append("  </link>\n")

    # ---- wheels -----------------------------------------------------------------
    wheel_d, wheel_w = v("wheels", "diameter"), v("wheels", "width")
    scale = (wheel_d / CAD_WHEEL["diameter"], wheel_w / CAD_WHEEL["width"], wheel_d / CAD_WHEEL["diameter"])
    kg, r, w = g("wheel_each") / 1000, radius / 1000, wheel_w / 1000
    # A thick ring: the wheel is hollow, with its mass in the tire and rim.
    ring = r * r + (v("wheels", "rim_diameter") / 2000) ** 2
    side, spin = kg * (3 * ring + w * w) / 12, kg * ring / 2
    limit = f'    <axis xyz="0 1 0"/>\n    <limit effort="{num(v("drive", "wheel_stall_torque"))}" velocity="{num(v("drive", "wheel_max_speed"))}"/>\n'
    for name, sx, sy in (("front_left", 1, 1), ("front_right", 1, -1), ("rear_left", -1, 1), ("rear_right", -1, -1)):
        out.append(joint(f"{name}_wheel_joint", "continuous", "base_link", f"{name}_wheel",
                         (sx * half_base, sy * half_track, 0), extra=limit))
        out.append(f'  <link name="{name}_wheel">\n')
        out.append(inertial(kg, (0, 0, 0), [[side, 0, 0], [0, spin, 0], [0, 0, side]]))
        # The mesh is the left wheel; the right side turns it around so the hub faces out.
        turn = 0 if sy > 0 else math.pi
        at = [-CAD_WHEEL["x"] * scale[0], -CAD_WHEEL["y"] * scale[1], 0]
        if sy < 0:
            at = [-at[0], -at[1], 0]
        for color in ("rubber", "yellow"):
            out.append(visual(f"wheel_{color}", at, (0, 0, turn), scale))
        out.append(collision(f'<cylinder radius="{num(r)}" length="{num(w)}"/>', (0, 0, 0), (math.pi / 2, 0, 0)))
        out.append("  </link>\n")

    # ---- pan servo, ultrasonic sensor and camera -----------------------------------
    pan_limit = math.radians(v("servo", "pan_limit"))
    out.append("\n  <!-- pan = servo angle - 90 deg; positive looks left -->\n")
    out.append(joint("pan_joint", "revolute", "base_link", "pan_link", pan, extra=(
        f'    <axis xyz="0 0 1"/>\n    <limit lower="{num(-pan_limit)}" upper="{num(pan_limit)}" '
        f'effort="{num(v("servo", "stall_torque"))}" velocity="{num(v("servo", "max_speed"))}"/>\n')))
    ultrasonic = (v("mounting", "ultrasonic_x"), 0, v("mounting", "ultrasonic_z") - radius)
    out.append('  <link name="pan_link">\n' + inertial(*combine([
        (g("pan_head") * 0.45, (4, 40, 35), (7.4, 0, 22)),
        (g("pan_head") * 0.55, (15, 45, 20), (18, 0, 26.6)),
    ])))
    out += [visual(f"pan_{c}", [-x for x in CAD_PAN]) for c in ("white", "black", "blue", "metal")]
    out.append(box((79.8, 110), (-25, 25), (52, 87.8), CAD_PAN) + "  </link>\n")

    out.append(joint("camera_joint", "fixed", "pan_link", "camera_link",
                     [a - b for a, b in zip(lens, pan)], (0, -tilt, 0)))
    out.append('  <link name="camera_link">\n' + inertial(*combine([
        (g("camera_with_bracket") * 0.45, (2.5, 38, 71), (-16.9, 0, -20.5)),
        (g("camera_with_bracket") * 0.55, (6, 33, 52), (-7, 0, -11)),
    ])))
    # Undo the pose the CAD drew the camera in, so the mesh follows a measured lens height or tilt.
    a = math.radians(CAD_TILT)
    lx, _, lz = CAD_LENS
    undo = (-(lx * math.cos(a) + lz * math.sin(a)), 0, -(-lx * math.sin(a) + lz * math.cos(a)))
    out += [visual(f"camera_{c}", undo, (0, a, 0)) for c in ("black", "board", "white")]
    out.append(box((-18.1, 0), (-18, 18), (-45, 15)) + "  </link>\n")

    # ---- sensor frames -----------------------------------------------------------
    out.append("\n  <!-- Optical frame: X right, Y down, Z out of the lens -->\n")
    frames = [
        ("camera_optical_frame", "camera_link", (0, 0, 0), (-math.pi / 2, 0, -math.pi / 2)),
        ("ultrasonic_link", "pan_link", [a - b for a, b in zip(ultrasonic, pan)], (0, 0, 0)),
        ("line_sensor_link", "base_link", (v("mounting", "line_sensor_x"), 0, v("mounting", "line_sensor_z") - radius), (0, 0, 0)),
        ("imu_link", "base_link", (v("mounting", "imu_x"), v("mounting", "imu_y"), v("mounting", "imu_z") - radius), (0, 0, 0)),
    ]
    for name, parent, xyz, rpy in frames:
        out.append(f'  <link name="{name}"/>\n' + joint(f"{name}_joint", "fixed", parent, name, xyz, rpy))

    mu = num(v("drive", "tire_friction"))
    out.append("\n  <!-- Gazebo reads tire grip from here; plain URDF has no friction -->\n")
    out += [f'  <gazebo reference="{n}_wheel"><mu1>{mu}</mu1><mu2>{mu}</mu2></gazebo>\n'
            for n in ("front_left", "front_right", "rear_left", "rear_right")]
    out.append("</robot>\n")
    return "".join(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mesh-prefix", default="", help="put before each mesh path, such as package://smartcar_description/")
    ap.add_argument("--out", type=Path, default=HERE / "smartcar_v4.urdf")
    args = ap.parse_args()
    dims = json.loads((HERE / "robot-dimensions.json").read_text(encoding="utf-8"))
    args.out.write_text(build(dims, args.mesh_prefix), encoding="utf-8", newline="\n")
    print(f"wrote {args.out}")
