// Runs the protocol rules from #31 against tools/mock-car.mjs:  node tools/mock-car.test.mjs
import { spawn } from 'node:child_process';
import WebSocket from 'ws';

const PORT = 18090;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn('node', ['tools/mock-car.mjs', String(PORT)], { stdio: 'ignore' });
await sleep(600);

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const log = async () => (await (await fetch(`http://localhost:${PORT}/_log`)).json()).map((e) => e.s);
const open = (store) => new Promise((res) => {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  ws.state = null; ws.frames = [];
  ws.on('message', (d) => { const t = d.toString(); if (t.startsWith('@state ')) ws.state = JSON.parse(t.slice(7)); else ws.frames.push(t); });
  ws.on('open', async () => { await sleep(250); res(ws); });
});
const drive = '{"N":3,"D1":3,"D2":150,"H":"DRV"}';

const a = await open();
check('first client is the driver', a.state?.you === 'driver' && a.state.driver === 'ws');
const b = await open();
check('second client is a watcher', b.state?.you === 'watcher' && b.state.watchers === 1);
check('driver is told a watcher joined', a.state?.watchers === 1);
check('state carries car name and firmware', b.state?.name === 'mock-car' && !!b.state?.fw);

b.send(drive); await sleep(150);
check("watcher's drive command is dropped", !(await log()).includes(drive));
b.send('@claim'); await sleep(150);
check('watcher cannot claim while a driver exists', b.state.you === 'watcher');

a.send(drive); a.send('{"H":"US","N":21,"D1":2}'); await sleep(150);
check("driver's command reaches the UNO", (await log()).includes(drive));
check('UNO replies reach the watcher too', b.frames.includes('{US_37}'));

// Stop-on-silence: only for a driver that sends keepalives.
const n0 = (await log()).length;
a.send('@ka'); await sleep(1500);
check('keepalive driver that goes silent while moving is stopped', (await log()).slice(n0).some((s) => s.includes('stop-on-silence')));

// A dashboard-style driver (no @ka) is never stopped by the watchdog.
a.close(); await sleep(300);
check('driver leaving stops the car', (await log()).slice(-1)[0].startsWith('{"N":100}'));
check('watcher is told the slot is free', b.state.driver === 'none');
b.send('@claim'); await sleep(200);
check('watcher can claim a free slot', b.state.you === 'driver');
const n1 = (await log()).length;
b.send(drive); await sleep(1500);
check('driver without keepalive is left alone', !(await log()).slice(n1).some((s) => s.includes('stop-on-silence')));

// Bridge first-come-first-served.
b.send('@release'); await sleep(200);
await fetch(`http://localhost:${PORT}/_bridge/1`); await sleep(300);
const c = await open();
check('while a bridge drives, a new WS client only watches', c.state?.you === 'watcher' && c.state.driver === 'bridge');
c.send('@claim'); await sleep(150);
check('watcher cannot claim from a bridge', c.state.you === 'watcher');
await fetch(`http://localhost:${PORT}/_bridge/0`); await sleep(300);
check('watchers see the slot free when the bridge leaves', c.state.driver === 'none');

[b, c].forEach((w) => w.close());
srv.kill();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
