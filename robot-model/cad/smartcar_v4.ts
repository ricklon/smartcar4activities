// ELEGOO Smart Robot Car V4.0: visual model, built with SolidCraft's run_script.
//
// Frame: millimetres, X forward, Y left, Z up, origin midway between the axles
// AT AXLE HEIGHT (the URDF's base_link), with the servo centred.
// Body names are "<link>.<material>.<part>"; meshes are exported per link and material.
//
// Shapes are simplified. Plates follow ELEGOO's STL files; the rest is scaled from
// the manual (pages 23, 24 and 26 of the English PDF) or typical for the part.

const box = (name: string, x: number[], y: number[], z: number[]) =>
  solid.box({ corner: [x[0], y[0], z[0]], length: x[1] - x[0], width: y[1] - y[0], height: z[1] - z[0],
    operation: "new", name: `F ${name}`, body_name: name });
const cyl = (name: string, base: number[], axis: any, d: number, h: number) =>
  solid.cylinder({ base, axis, diameter: d, height: h, operation: "new", name: `F ${name}`, body_name: name });

// ---- heights, relative to the axles -----------------------------------------
const T = 4.5, GAP = 40;
const bottomTop = -11.7, bottomZ = bottomTop - T;   // scaled from the side view
const topZ = bottomTop + GAP, deck = topZ + T;

// ---- plates: two round ends, a 94 mm waist and a tab between the wheels ------
function plate(name: string, z: number, holes: number[][]) {
  const end = (tag: string, cx: number, r: number, x: number[]) => {
    const n = `${name} ${tag}`;
    solid.cylinder({ base: [cx, 0, z], axis: "Z", radius: r, height: T, operation: "new", name: `F ${n}`, body_name: n });
    solid.box({ corner: [x[0], -66.25, z - 1], length: x[1] - x[0], width: 132.5, height: T + 2,
      operation: "intersect", targets: [n], name: `F ${n} trim` });
    return n;
  };
  box(name, [-77, 76], [-47, 47], [z, z + T]);
  const front = end("front", 42.68, 74.32, [75.5, 120]);
  const rear = end("rear", -34.6, 79.2, [-120, -76.75]);
  const tab = `${name} tab`;
  box(tab, [-4.1, 4.1], [-66.25, 66.25], [z, z + T]);
  solid.combine({ target: name, tools: [front, rear, tab], operation: "join", name: `F ${name} join` });
  holes.forEach(([x, y, d], i) => solid.cylinder({ base: [x, y, z - 1], axis: "Z", diameter: d, height: T + 2,
    operation: "cut", targets: [name], name: `F ${name} hole ${i + 1}` }));
}
const pillars = [[84.05, 52.5], [84.05, -52.5], [0, 56.1], [0, -56.1], [-81, 56], [-81, -56]];
const wireHoles = [[55.26, 0, 18], [-58, 0, 18]];
plate("base.black.bottom_plate", bottomZ, wireHoles);
plate("base.black.top_plate", topZ, wireHoles);
solid.box({ corner: [76.3, -6.25, topZ - 1], length: 24, width: 12.5, height: T + 2, operation: "cut",
  targets: ["base.black.top_plate"], name: "F servo slot" });
box("base.black.dead_plate", [71.4, 112.4], [-20.6, 12.2], [deck, deck + 2.6]);
solid.box({ corner: [76.3, -6.25, deck - 1], length: 24, width: 12.5, height: 5, operation: "cut",
  targets: ["base.black.dead_plate"], name: "F dead plate slot" });
pillars.forEach(([x, y], i) => cyl(`base.brass.pillar_${i + 1}`, [x, y, bottomTop], "Z", 5.5, GAP));

// ---- four TT gearmotors, motor cans pointing away from the middle ------------
const AX = 41.5;
for (const [tag, sx, sy] of [["fl", 1, 1], ["fr", 1, -1], ["rl", -1, 1], ["rr", -1, -1]] as const) {
  const span = (a: number, b: number, s: number) => (s > 0 ? [a, b] : [-b, -a]);
  box(`base.yellow.gearbox_${tag}`, span(AX - 11.5, AX + 25.5, sx), span(28.4, 47.2, sy), [-11.25, 11.25]);
  cyl(`base.metal.motor_${tag}`, [sx * (AX + 25.5), sy * 37.8, 0], [sx, 0, 0], 20, 28.5);
  box(`base.metal.block_${tag}`, span(54.7, 68.7, sx), span(22, 28.4, sy), [bottomTop, 11.25]);
  cyl(`base.white.shaft_${tag}`, [sx * AX, sy * 47.2, 0], [0, sy, 0], 5.4, 9);
}

// ---- battery box, boards, line sensor, servo ---------------------------------
box("base.black.battery", [-112, -48], [-38, 38], [deck, deck + 20.5]);
for (const s of [1, -1]) solid.box({ corner: [-88.5, s > 0 ? 31 : -39, deck + 3], length: 18, width: 8, height: 20,
  operation: "cut", targets: ["base.black.battery"], name: `F battery notch ${s > 0 ? "left" : "right"}` });
box("base.board.uno", [-12.3, 41.1], [-40.3, 28.3], [deck + 4, deck + 5.6]);
box("base.metal.usb", [22, 34], [18.6, 34.6], [deck + 5.6, deck + 16.6]);
box("base.black.header_front", [36, 39], [-38, 12], [deck + 5.6, deck + 18]);
box("base.black.header_rear", [-10, -7], [-38, 12], [deck + 5.6, deck + 18]);
box("base.board.shield", [-12.3, 41.1], [-40.3, 28.3], [deck + 18, deck + 19.6]);
box("base.blue.imu", [-11.5, 9.5], [-35, -19], [deck + 31, deck + 32.6]);
cyl("base.brass.imu_post", [-8.5, -27, deck + 19.6], "Z", 5, 11.4);
box("base.board.line_sensor", [78.5, 110.5], [-24, 24], [bottomZ - 4.6, bottomZ - 3]);
[-14, 0, 14].forEach((y, i) => box(`base.black.line_eye_${i + 1}`, [96, 101], [y - 5, y + 5], [bottomZ - 9.7, bottomZ - 4.6]));
box("base.blue.servo", [76.8, 99.8], [-6.1, 6.1], [deck - 13, deck + 9.9]);
box("base.blue.servo_flange", [72.3, 104.3], [-6.1, 6.1], [deck + 2.6, deck + 5.1]);
cyl("base.blue.servo_boss", [85, 0, deck + 9.9], "Z", 11.8, 4.8);

// ---- pan head: L bracket and ultrasonic sensor -------------------------------
cyl("pan.white.horn", [85, 0, deck + 14.7], "Z", 7, 4.5);
box("pan.black.foot", [79.8, 93.4], [-15.5, 15.5], [deck + 19.2, deck + 21.2]);
box("pan.black.neck", [91.4, 93.4], [-15.5, 15.5], [deck + 21.2, deck + 30]);
box("pan.black.face", [91.4, 93.4], [-25, 25], [deck + 30, deck + 55]);
box("pan.blue.ultrasonic", [95, 96.6], [-22.5, 22.5], [deck + 31.3, deck + 51.3]);
for (const s of [1, -1]) cyl(`pan.metal.eye_${s > 0 ? "left" : "right"}`, [96.6, s * 13, deck + 41.3], "X", 16, 13.4);

// ---- camera, tilted up about the lens. u is forward, w is up, from the lens front
const LENS = [93, 0, 132.5], TILT = 10 * Math.PI / 180;
const c = Math.cos(TILT), s = Math.sin(TILT);
const at = (u: number, w: number) => [LENS[0] + u * c - w * s, 0, LENS[2] + u * s + w * c];
function camBox(name: string, u: number[], halfWidth: number, w: number[]) {
  const sk = `S ${name}`;
  sketch.create({ plane: { origin: at(u[0], (w[0] + w[1]) / 2), x_dir: [0, 1, 0], y_dir: [-s, 0, c] }, name: sk });
  sketch.rectangle.center({ center: [0, 0], corner: [halfWidth, (w[1] - w[0]) / 2] });
  sketch.finish({});
  // The sketch normal, y x up, is the camera's forward axis.
  solid.extrude({ distance: u[1] - u[0], operation: "new", name: `F ${name}`, body_name: name });
}
camBox("camera.black.bracket", [-18.1, -15.6], 18, [-45, 15]);
camBox("camera.black.bracket_ears", [-18.1, -15.6], 25, [-56, -45]);
camBox("camera.board.pcb", [-9.6, -8], 16.5, [-37, 15]);
camBox("camera.black.sensor", [-8, -5], 4.5, [-4.5, 4.5]);
camBox("camera.white.connector", [-8, -2], 6, [-36, -28]);
cyl("camera.black.lens", at(-5, 0), [c, 0, s], 8, 5);

// ---- wheels: 65 x 26 mm at a 130 mm track ------------------------------------
for (const [tag, sx, sy] of [["fl", 1, 1], ["fr", 1, -1], ["rl", -1, 1], ["rr", -1, -1]] as const) {
  const x = sx * AX, tyre = `wheel_${tag}.rubber.tyre`, hub = `wheel_${tag}.yellow.hub`;
  cyl(tyre, [x, sy * 65 - 13, 0], "Y", 65, 26);
  solid.cylinder({ base: [x, sy * 65 - 14, 0], axis: "Y", diameter: 52, height: 28, operation: "cut", targets: [tyre], name: `F ${tyre} bore` });
  cyl(hub, [x, sy * 65 - 11, 0], "Y", 52, 22);
  const recess = sy > 0 ? 65 + 3 : -65 - 12;
  for (let k = 0; k < 5; k++) {
    const a = 2 * Math.PI * k / 5 + Math.PI / 2;
    solid.cylinder({ base: [x + 16 * Math.cos(a), recess, 16 * Math.sin(a)], axis: "Y", diameter: 14, height: 9,
      operation: "cut", targets: [hub], name: `F ${hub} pocket ${k + 1}` });
  }
}

const m = inspect.measure({});
({ bodies: m.bodies.length, volume: m.total.volume_mm3,
   list: m.bodies.map((b: any) => [b.name, Math.round(b.volume_mm3), b.closed]) })
