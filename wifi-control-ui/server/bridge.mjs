import net from 'node:net';
import { WebSocketServer } from 'ws';

const WS_PORT = Number(process.env.WS_PORT || 8787);

let carSocket = null;
let carConnected = false;
let readBuffer = '';
let pollTimer = null;
let pollIndex = 0;
let rxFrames = 0;
let parseMisses = 0;
let bridgeMode = 'manual';

// The car keeps doing the last thing it was told, so the bridge has to notice
// when nobody is driving any more. See "Stopping the car" in SYSTEM_PROTOCOL.md.
const DRIVE_TIMEOUT_MS = Number(process.env.DRIVE_TIMEOUT_MS || 600);
const DRIVE_COMMANDS = new Set([1, 2, 3, 4, 102]);
const STOP_FRAME = JSON.stringify({ N: 100, H: 'STOP' });
let driver = null; // the browser whose drive command the car is following
let lastDriveAt = 0;
let lastDriveFrame = '';
let estop = false;
let estopRepeats = 0;

const wss = new WebSocketServer({ port: WS_PORT });
console.log(`[bridge] websocket listening on ws://0.0.0.0:${WS_PORT}`);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'status', carConnected, estop }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      handleClientMessage(ws, msg);
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: `Bad JSON message: ${err.message}` }));
    }
  });

  ws.on('close', () => {
    // The bridge keeps running for reconnects, but the car must not.
    if (ws === driver) stopCar('driver disconnected');
    else if (wss.clients.size === 0 && bridgeMode !== 'manual') stopCar('last browser disconnected');
  });
});

function handleClientMessage(ws, msg) {
  if (msg.type === 'connect-car') {
    connectCar(msg.host || '192.168.4.1', Number(msg.port || 100));
    return;
  }

  if (msg.type === 'estop') {
    estop = true;
    estopRepeats = 3;
    stopCar('E-STOP');
    broadcast({ type: 'status', carConnected, estop });
    return;
  }

  if (msg.type === 'estop-release') {
    estop = false;
    console.log('[bridge] E-STOP released');
    broadcast({ type: 'status', carConnected, estop });
    return;
  }

  if (msg.type === 'send-frame' && typeof msg.payload === 'string') {
    let payload = null;
    try {
      payload = JSON.parse(msg.payload);
    } catch {
      // Not JSON, such as {Heartbeat}.
    }
    sendCommand(ws, payload, msg.payload);
    return;
  }

  if (msg.type === 'send-json' && msg.payload && typeof msg.payload === 'object') {
    sendCommand(ws, msg.payload, JSON.stringify(msg.payload));
  }
}

function sendCommand(ws, payload, frame) {
  if (estop) return; // the car is already stopped; nothing else gets through
  updateBridgeModeFromPayload(payload);

  const n = Number(payload?.N);
  if (DRIVE_COMMANDS.has(n)) {
    driver = ws;
    lastDriveAt = Date.now();
    // Browsers repeat the command while driving. The car only needs changes,
    // and its 9600-baud link has no room for the repeats.
    if (frame === lastDriveFrame) return;
    lastDriveFrame = frame;
  } else if (n === 100 || n === 101 || n === 110) {
    clearDriver();
  }
  sendRawToCar(frame);
}

function clearDriver() {
  driver = null;
  lastDriveFrame = '';
}

function stopCar(reason) {
  clearDriver();
  bridgeMode = 'manual';
  sendRawToCar(STOP_FRAME);
  console.log(`[bridge] stopping car: ${reason}`);
}

setInterval(() => {
  if (driver && Date.now() - lastDriveAt > DRIVE_TIMEOUT_MS) stopCar('drive commands stopped arriving');
}, 50);

// Send an E-STOP a few more times in case the car missed the first one.
setInterval(() => {
  if (!estop || estopRepeats <= 0) return;
  estopRepeats -= 1;
  sendRawToCar(STOP_FRAME);
}, 250);

function connectCar(host, port) {
  disconnectCar();

  const socket = new net.Socket();
  carSocket = socket;
  carSocket.setNoDelay(true);
  carSocket.connect(port, host, () => {
    carConnected = true;
    readBuffer = '';
    rxFrames = 0;
    parseMisses = 0;
    broadcast({ type: 'status', carConnected, estop, host, port });
    if (estop) sendRawToCar(STOP_FRAME);
    startPolling();
    console.log(`[bridge] connected to ${host}:${port}`);
  });

  carSocket.on('data', (chunk) => {
    readBuffer += chunk.toString('utf8');
    while (true) {
      const end = readBuffer.indexOf('}');
      if (end < 0) break;
      const frame = readBuffer.slice(0, end + 1);
      readBuffer = readBuffer.slice(end + 1);
      if (!frame.includes('{')) continue;
      const cleaned = frame.slice(frame.indexOf('{'));
      processCarFrame(cleaned);
    }
  });

  carSocket.on('error', (err) => {
    console.error(`[bridge] socket error: ${err.message}`);
    broadcast({ type: 'error', message: err.message });
  });

  carSocket.on('close', () => {
    if (carSocket !== socket) return; // replaced by a newer connection
    carConnected = false;
    stopPolling();
    clearDriver();
    broadcast({ type: 'status', carConnected, estop });
    console.log('[bridge] car socket closed');
  });
}

function disconnectCar() {
  stopPolling();
  carConnected = false;
  if (carSocket) {
    carSocket.destroy();
    carSocket = null;
  }
}

function sendRawToCar(frame) {
  if (!carSocket || !carConnected) return;
  const payload = frame.startsWith('{') ? frame : `{${frame}}`;
  carSocket.write(payload);
}

function startPolling() {
  stopPolling();

  pollTimer = setInterval(() => {
    if (!carConnected || !carSocket) return;
    const probes = probesForMode(bridgeMode);
    if (!probes.length) return;
    const probe = probes[pollIndex % probes.length];
    pollIndex += 1;
    sendRawToCar(JSON.stringify(probe));
  }, 180);
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function processCarFrame(frame) {
  if (String(frame).trim() === '{Heartbeat}') {
    sendRawToCar('{Heartbeat}');
    return;
  }

  rxFrames += 1;
  broadcast({ type: 'frame', frame });
  broadcast({
    type: 'telemetry',
    data: { linkRxFrames: rxFrames, linkParseMisses: parseMisses, linkLastFrameAt: Date.now() }
  });

  const parsed = parseReply(frame);
  if (!parsed) {
    parseMisses += 1;
    broadcast({
      type: 'telemetry',
      data: { linkParseMisses: parseMisses, linkLastFrameAt: Date.now() }
    });
    return;
  }

  if (parsed.key === 'US') {
    broadcast({ type: 'telemetry', data: { ultrasonicCm: parsed.number } });
  }
  if (parsed.key === 'UO') {
    const val = parsed.value.toLowerCase();
    if (val === 'true' || val === 'false') {
      broadcast({ type: 'telemetry', data: { obstacleDetected: val === 'true' } });
    }
  }
  if (parsed.key === 'IL') {
    broadcast({ type: 'telemetry', data: { irLeft: parsed.number } });
  }
  if (parsed.key === 'IM') {
    broadcast({ type: 'telemetry', data: { irMid: parsed.number } });
  }
  if (parsed.key === 'IR') {
    broadcast({ type: 'telemetry', data: { irRight: parsed.number } });
  }
  if (parsed.key === 'GR') {
    const val = parsed.value.toLowerCase();
    if (val === 'true' || val === 'false') {
      broadcast({ type: 'telemetry', data: { onGround: val === 'true' } });
    }
  }
  if (parsed.key === 'AX') {
    broadcast({ type: 'telemetry', data: { imuAx: parsed.number } });
  }
  if (parsed.key === 'AY') {
    broadcast({ type: 'telemetry', data: { imuAy: parsed.number } });
  }
  if (parsed.key === 'AZ') {
    broadcast({ type: 'telemetry', data: { imuAz: parsed.number } });
  }
  if (parsed.key === 'GX') {
    broadcast({ type: 'telemetry', data: { imuGx: parsed.number } });
  }
  if (parsed.key === 'GY') {
    broadcast({ type: 'telemetry', data: { imuGy: parsed.number } });
  }
  if (parsed.key === 'GZ') {
    broadcast({ type: 'telemetry', data: { imuGz: parsed.number } });
  }
  if (parsed.key === 'YW') {
    broadcast({ type: 'telemetry', data: { imuYawCdeg: parsed.number } });
  }
  if (parsed.key === 'BV') {
    broadcast({ type: 'telemetry', data: { batteryCentiV: parsed.number } });
  }
}

function parseReply(frame) {
  const text = String(frame || '').trim();
  const m = text.match(/^\{([^_{}]+)_([^{}]+)\}$/);
  if (!m) return null;
  const key = m[1];
  const value = m[2];
  const number = Number(value);
  return {
    key,
    value,
    number: Number.isFinite(number) ? number : null
  };
}

function updateBridgeModeFromPayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.N === 101) {
    if (payload.D1 === 1) bridgeMode = 'line';
    if (payload.D1 === 2) bridgeMode = 'obstacle';
    if (payload.D1 === 3) bridgeMode = 'follow';
  }
  if (payload.N === 100 || payload.N === 110 || payload.N === 102) {
    bridgeMode = 'manual';
  }
}

function probesForMode(mode) {
  // N22 (IR status) forces CMD_Programming_mode on UNO firmware.
  // Keep it out of auto modes so line/obstacle/follow can continue running.
  if (mode === 'line' || mode === 'obstacle' || mode === 'follow') {
    return [
      { N: 25, H: 'BV' },
      { N: 21, D1: 1, H: 'UO' },
      { N: 21, D1: 2, H: 'US' },
      { N: 23, H: 'GR' }
    ];
  }
  return [
    { N: 25, H: 'BV' },
    { N: 21, D1: 1, H: 'UO' },
    { N: 21, D1: 2, H: 'US' },
    { N: 22, D1: 0, H: 'IL' },
    { N: 22, D1: 1, H: 'IM' },
    { N: 22, D1: 2, H: 'IR' },
    { N: 23, H: 'GR' },
    { N: 24, D1: 1, H: 'AX' },
    { N: 24, D1: 2, H: 'AY' },
    { N: 24, D1: 3, H: 'AZ' },
    { N: 24, D1: 4, H: 'GX' },
    { N: 24, D1: 5, H: 'GY' },
    { N: 24, D1: 6, H: 'GZ' },
    { N: 24, D1: 7, H: 'YW' }
  ];
}

function broadcast(msg) {
  const payload = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
}

process.on('SIGINT', () => {
  disconnectCar();
  wss.close();
  process.exit(0);
});
