// Runs the real bridge against a fake car and checks when the car is told to stop.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const BRIDGE = fileURLToPath(new URL('./bridge.mjs', import.meta.url));
const FORWARD = { N: 3, D1: 3, D2: 120, H: 'DRV' };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let car;
let bridge;
let wsPort;
let frames;
let browsers;

async function freePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

async function openBrowser() {
  const ws = new WebSocket(`ws://127.0.0.1:${wsPort}`);
  ws.statuses = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.type === 'status') ws.statuses.push(msg);
  });
  browsers.push(ws);
  await once(ws, 'open');
  return ws;
}

const send = (ws, msg) => ws.send(JSON.stringify(msg));
const command = (ws, payload) => send(ws, { type: 'send-json', payload });
const count = (n) => frames.filter((f) => f.N === n).length;

async function connectCar(ws) {
  send(ws, { type: 'connect-car', host: '127.0.0.1', port: car.address().port });
  while (!ws.statuses.some((s) => s.carConnected)) await sleep(20);
}

function holdDrive(ws, payload = FORWARD) {
  command(ws, payload);
  return setInterval(() => command(ws, payload), 80);
}

beforeEach(async () => {
  frames = [];
  browsers = [];
  car = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      for (const text of String(chunk).match(/\{[^}]*\}/g) ?? []) frames.push(JSON.parse(text));
    });
  });
  car.listen(0, '127.0.0.1');
  await once(car, 'listening');
  wsPort = await freePort();
  bridge = spawn(process.execPath, [BRIDGE], { env: { ...process.env, WS_PORT: String(wsPort) } });
  await once(bridge.stdout, 'data');
});

afterEach(async () => {
  for (const ws of browsers) ws.terminate();
  bridge.kill();
  await once(bridge, 'exit');
  car.close();
});

test('holding a direction keeps the car driving without repeats reaching it', async () => {
  const ws = await openBrowser();
  await connectCar(ws);
  const hold = holdDrive(ws);
  await sleep(1500);
  clearInterval(hold);
  assert.equal(count(3), 1);
  assert.equal(count(100), 0);
});

test('the car stops when drive commands dry up, and can drive again', async () => {
  const ws = await openBrowser();
  await connectCar(ws);
  command(ws, FORWARD);
  await sleep(1000);
  assert.equal(count(100), 1);
  command(ws, FORWARD);
  await sleep(100);
  assert.equal(count(3), 2);
});

test('the car stops at once when the driving browser disappears', async () => {
  const ws = await openBrowser();
  await openBrowser(); // someone else is still watching
  await connectCar(ws);
  command(ws, FORWARD);
  await sleep(100);
  ws.terminate();
  await sleep(200);
  assert.equal(count(100), 1);
});

test('a watching browser leaving does not stop the driver', async () => {
  const ws = await openBrowser();
  const watcher = await openBrowser();
  await connectCar(ws);
  const hold = holdDrive(ws);
  await sleep(100);
  watcher.terminate();
  await sleep(300);
  clearInterval(hold);
  assert.equal(count(100), 0);
});

test('an autonomous mode stops when the last browser disappears', async () => {
  const ws = await openBrowser();
  await connectCar(ws);
  command(ws, { N: 101, D1: 2, H: 'MODE' });
  await sleep(1000);
  assert.equal(count(100), 0);
  ws.terminate();
  await sleep(200);
  assert.equal(count(100), 1);
});

test('E-STOP stops the car and locks every browser out until released', async () => {
  const driver = await openBrowser();
  const teacher = await openBrowser();
  await connectCar(driver);
  const hold = holdDrive(driver);
  await sleep(200);
  send(teacher, { type: 'estop' });
  await sleep(1200);
  command(driver, { N: 101, D1: 1, H: 'MODE' });
  send(driver, { type: 'send-frame', payload: JSON.stringify(FORWARD) });
  await sleep(100);
  assert.equal(count(3), 1);
  assert.equal(count(101), 0);
  assert.equal(count(100), 4); // once, then three repeats
  assert.equal(driver.statuses.at(-1).estop, true);

  const late = await openBrowser();
  await sleep(100);
  assert.equal(late.statuses[0].estop, true);

  clearInterval(hold);
  send(driver, { type: 'estop-release' });
  await sleep(300);
  assert.equal(count(3), 1); // releasing does not restart the car
  command(driver, FORWARD);
  await sleep(100);
  assert.equal(count(3), 2);
});

test('reconnecting to the car leaves the link and E-STOP working', async () => {
  const first = await openBrowser();
  await connectCar(first);
  const second = await openBrowser();
  send(second, { type: 'connect-car', host: '127.0.0.1', port: car.address().port });
  await sleep(500);
  assert.equal(second.statuses.at(-1).carConnected, true);
  send(second, { type: 'estop' });
  await sleep(100);
  assert.equal(count(100), 1);
});
