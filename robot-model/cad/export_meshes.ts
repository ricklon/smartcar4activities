// Run after smartcar_v4.ts, in the same SolidCraft design: colors the bodies and writes the meshes.
// SolidCraft only writes to folders its agent is allowed to use, so set `folder` to one of
// those and copy the .stl files to robot-model/meshes.
const folder = "SET_THIS";

const colors: any = { black: "#26282b", yellow: "#e8b923", metal: "#b8bcc0", brass: "#c9a24a",
  white: "#eeeeea", board: "#1f3a34", blue: "#1f5fae", rubber: "#17181a" };
const names: string[] = inspect.measure({}).bodies.map((b: any) => b.name);
for (const k of Object.keys(colors)) appearance.assign({ bodies: names.filter((n) => n.split(".")[1] === k), color: colors[k] });

// One mesh per link and color. The URDF uses the front left wheel for all four.
const groups: any = {};
for (const n of names) {
  const [link, color] = n.split(".");
  if (link.startsWith("wheel_") && link !== "wheel_fl") continue;
  const key = `${link.replace("_fl", "")}_${color}`;
  (groups[key] = groups[key] || []).push(n);
}
for (const k of Object.keys(groups))
  file.export_stl({ path: `${folder}/${k}.stl`, bodies: groups[k], chord: 0.1, flat_faces: "compact", curved_faces: "chord" });
file.export_step({ path: `${folder}/smartcar_v4.step` });
file.save_as({ path: `${folder}/smartcar_v4.sc`, overwrite: true });
Object.keys(groups)
