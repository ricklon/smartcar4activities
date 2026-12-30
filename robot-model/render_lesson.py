# /// script
# requires-python = ">=3.10"
# dependencies = ["mujoco>=3.2", "numpy", "pillow"]
# ///
"""Take the two cut-out pictures of the simulated car that the "Calibrate your robot car" lesson uses.

    uv run robot-model/render_lesson.py --out ../stem-lessons/calibrate-car

Writes sim-car.webp (from the front corner) and sim-top.webp (from straight above, nose to the right).
On a Linux machine with no screen, put MUJOCO_GL=egl in front of the command.
"""
import argparse
from pathlib import Path

import mujoco
import numpy as np
from PIL import Image

import check_model as car

COLLISION = 5  # a geom group that is switched off, so the collision boxes stay out of the picture


def shot(m, d, size, distance, azimuth, elevation, look_at, fov):
    """One picture with everything but the car see-through, cropped to the car."""
    m.vis.global_.fovy = fov
    view = mujoco.MjvCamera()
    view.lookat[:] = look_at
    view.distance, view.azimuth, view.elevation = distance, azimuth, elevation
    show = mujoco.MjvOption()
    show.geomgroup[COLLISION] = 0
    with mujoco.Renderer(m, size[1], size[0]) as ren:
        ren.scene.flags[mujoco.mjtRndFlag.mjRND_SHADOW] = 0
        ren.update_scene(d, view, show)
        color = ren.render().copy()
        ren.enable_segmentation_rendering()
        ren.update_scene(d, view, show)
        geom = ren.render()[:, :, 0]
    on_car = m.geom_bodyid != 0
    alpha = np.where((geom >= 0) & on_car[np.clip(geom, 0, None)], 255, 0).astype(np.uint8)
    picture = Image.fromarray(np.dstack([color, alpha]))
    return picture.crop(picture.getchannel("A").getbbox())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=Path("."), help="folder to write to (default: this one)")
    args = ap.parse_args()
    if not args.out.is_dir():
        raise SystemExit(f"{args.out} is not a folder")

    m = car.make_spec().compile()
    d = mujoco.MjData(m)
    mujoco.mj_forward(m, d)
    m.vis.global_.offwidth, m.vis.global_.offheight = 2000, 1600
    m.geom_group[(m.geom_bodyid != 0) & (m.geom_type != mujoco.mjtGeom.mjGEOM_MESH)] = COLLISION
    m.vis.headlight.ambient[:] = m.vis.headlight.diffuse[:] = 0.38
    m.vis.headlight.specular[:] = 0.1
    m.light_diffuse[:], m.light_ambient[:], m.light_specular[:] = 0.16, 0.04, 0

    for name, longest, view in (
        ("sim-car.webp", 900, dict(size=(1800, 1500), distance=0.5, azimuth=215, elevation=-20, look_at=[0.01, 0, 0.075], fov=45)),
        # Far away with a narrow view, so the car looks flat, like a map.
        ("sim-top.webp", 420, dict(size=(1600, 1200), distance=6, azimuth=90, elevation=-90, look_at=[0, 0, 0.05], fov=2.6)),
    ):
        picture = shot(m, d, **view)
        picture.thumbnail((longest, longest), Image.LANCZOS)
        picture.save(args.out / name, quality=86)
        print(f"wrote {args.out / name}, {picture.width} x {picture.height}")


if __name__ == "__main__":
    main()
