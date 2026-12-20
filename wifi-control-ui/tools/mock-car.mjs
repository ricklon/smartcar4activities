#!/usr/bin/env node
// Desk mock of the car's web side: serves the drive page at "/" and speaks the same /ws
// role protocol as ESP32_CameraServer_WS (driver/watcher, @ka, @claim, @release,
// stop-on-silence). It mirrors the firmware's rules; it is not the firmware.
//   node tools/mock-car.mjs [port]      then open http://localhost:<port>/ in two tabs
// GET /_log returns what the "UNO" received, for tests.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(here, '..', '..', 'arduino-code', 'esp32-camera', 'drive-page', 'drive.html'));
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const KEEPALIVE_TIMEOUT_MS = 1000;
const NAME = 'mock-car', FW = 'mock+dev';

const unoLog = [];
const uno = (s) => { unoLog.push({ t: Date.now(), s }); console.log('[UNO] <-', s); };

const clients = new Set();
let driver = null, keepalive = false, moving = false, lastFrame = 0;
let bridgeActive = false; // set by POST /_bridge/1 or /_bridge/0 to simulate the TCP bridge

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(page); }
  if (url === '/_log') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(unoLog)); }
  if (url.startsWith('/_bridge/')) { bridgeActive = url.endsWith('/1'); stateIfChanged(); res.writeHead(200); return res.end('ok'); }
  if (url === '/capture') { res.writeHead(200, { 'Content-Type': 'image/gif' }); return res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')); }
  res.writeHead(404); res.end();
});
const wss = new WebSocketServer({ server, path: '/ws' });

const kind = () => (driver ? 'ws' : bridgeActive ? 'bridge' : 'none');
let lastSig = '';
function broadcastState() {
  const watchers = [...clients].filter((c) => c !== driver).length;
  for (const c of clients) {
    c.send('@state ' + JSON.stringify({ you: c === driver ? 'driver' : 'watcher', driver: kind(), watchers, name: NAME, fw: FW }));
  }
}
function stateIfChanged() {
  const sig = `${kind()}:${clients.size}:${driver ? 1 : 0}`;
  if (sig !== lastSig) { lastSig = sig; broadcastState(); }
}
function makeDriver(c) { driver = c; keepalive = false; moving = false; lastFrame = Date.now(); }
function remove(c) {
  clients.delete(c);
  if (c === driver) { driver = null; keepalive = false; moving = false; uno('{"N":100}'); }
  stateIfChanged();
}

wss.on('connection', (ws) => {
  clients.add(ws);
  if (!driver && !bridgeActive) makeDriver(ws);
  lastSig = ''; stateIfChanged();
  ws.on('message', (data) => {
    const msg = data.toString();
    if (msg.startsWith('@')) {
      if (msg === '@ka' && ws === driver) { keepalive = true; lastFrame = Date.now(); }
      if (msg === '@claim' && !driver && !bridgeActive) { makeDriver(ws); lastSig = ''; stateIfChanged(); }
      if (msg === '@release' && ws === driver) { driver = null; keepalive = false; moving = false; uno('{"N":100}'); lastSig = ''; stateIfChanged(); }
      return;
    }
    if (ws !== driver) return; // watchers' commands are dropped
    lastFrame = Date.now();
    if (msg.includes('"N":3,')) moving = true;
    else if (/"N":(100|110|101)/.test(msg)) moving = false;
    uno(msg);
    // The firmware sends everything the UNO says to every client, watchers included.
    const reply = msg.includes('"H":"US"') ? '{US_37}' : msg.includes('"H":"BV"') ? '{BV_786}' : null;
    if (reply) for (const c of clients) c.send(reply);
  });
  ws.on('close', () => remove(ws));
});

setInterval(() => {
  if (driver && keepalive && moving && Date.now() - lastFrame > KEEPALIVE_TIMEOUT_MS) {
    moving = false; uno('{"N":100}  (stop-on-silence)');
  }
  stateIfChanged();
}, 100);

server.listen(PORT, () => console.log(`mock car on http://localhost:${PORT}/`));
