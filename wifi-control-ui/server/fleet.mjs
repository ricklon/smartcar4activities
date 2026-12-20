import http from 'node:http';
import { WebSocketServer } from 'ws';

const FLEET_PORT = Number(process.env.FLEET_PORT || 8788);
const UI_PORT = Number(process.env.UI_PORT || 5173);
const CAR_TTL_MS = 45_000;

// Registry: id → { id, ip, version, battery, lastSeen }
const cars = new Map();

function pruneExpired() {
  const now = Date.now();
  for (const [id, car] of cars) {
    if (now - car.lastSeen > CAR_TTL_MS) {
      cars.delete(id);
    }
  }
}

function carList() {
  pruneExpired();
  return [...cars.values()];
}

const wss = new WebSocketServer({ noServer: true });

function broadcast(msg) {
  const payload = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(payload);
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET' });
    res.end();
    return;
  }

  if (req.method === 'POST' && url.pathname === '/register') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const id = String(data.id || data.ip || 'unknown');
        const entry = {
          id,
          ip: String(data.ip || ''),
          version: String(data.version || 'unknown'),
          battery: data.battery != null ? Number(data.battery) : null,
          lastSeen: Date.now(),
        };
        cars.set(id, entry);
        broadcast({ type: 'cars', cars: carList() });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end('{"ok":true}');
        console.log(`[fleet] registered: ${id} @ ${entry.ip} (${entry.version})`);
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"error":"bad json"}');
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/cars') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(carList()));
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/dashboard')) {
    const uiHost = (req.headers.host || 'localhost').replace(/:\d+$/, '');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(dashboardHtml(uiHost));
    return;
  }

  res.writeHead(404);
  res.end('not found');
});

server.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'cars', cars: carList() }));
});

// Prune expired cars every 10s and notify clients if anything changed
setInterval(() => {
  const before = cars.size;
  pruneExpired();
  if (cars.size !== before) {
    broadcast({ type: 'cars', cars: carList() });
  }
}, 10_000);

server.listen(FLEET_PORT, '0.0.0.0', () => {
  console.log(`[fleet] dashboard at http://0.0.0.0:${FLEET_PORT}`);
  console.log(`[fleet] cars register via POST http://0.0.0.0:${FLEET_PORT}/register`);
});

process.on('SIGINT', () => { server.close(); process.exit(0); });
process.on('SIGTERM', () => { server.close(); process.exit(0); });

function dashboardHtml(uiHost) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Smartcar Fleet</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font-family: sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1rem; }
  h1 { margin-bottom: .25rem; }
  .subtitle { color: #666; margin-bottom: 1.5rem; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: .6rem .8rem; text-align: left; border-bottom: 1px solid #ddd; }
  th { background: #f5f5f5; font-weight: 600; }
  .online { color: #16a34a; font-weight: 600; }
  .stale { color: #b45309; }
  a.drive-btn {
    background: #2563eb; color: #fff; padding: .35rem .8rem;
    border-radius: 6px; text-decoration: none; font-size: .9rem;
  }
  a.drive-btn:hover { background: #1d4ed8; }
  #status { color: #888; font-size: .85rem; margin-top: 1rem; }
  .empty { color: #999; text-align: center; padding: 2rem; font-style: italic; }
</style>
</head>
<body>
<h1>Smartcar Fleet</h1>
<p class="subtitle">Cars register automatically when connected to the network.</p>
<table id="tbl">
  <thead>
    <tr>
      <th>Car ID</th><th>IP</th><th>Version</th><th>Battery</th><th>Last Seen</th><th></th>
    </tr>
  </thead>
  <tbody id="tbody">
    <tr><td colspan="6" class="empty">No cars registered yet.</td></tr>
  </tbody>
</table>
<p id="status">Connecting to dashboard...</p>

<script>
const UI_PORT = ${UI_PORT};
const uiHost = ${JSON.stringify(uiHost)};
let lastCars = [];

function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return s + 's ago';
  return Math.round(s / 60) + 'm ago';
}

function render(cars) {
  lastCars = cars;
  const tbody = document.getElementById('tbody');
  if (!cars.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">No cars registered yet.</td></tr>';
    return;
  }
  tbody.innerHTML = cars.map((c) => {
    const stale = Date.now() - c.lastSeen > 30000;
    const batt = c.battery != null ? (c.battery / 100).toFixed(2) + '\u202fV' : '\u2014';
    const driveUrl = 'http://' + uiHost + ':' + UI_PORT + '?mode=direct&carHost=' + encodeURIComponent(c.ip);
    return '<tr>' +
      '<td><span class="' + (stale ? 'stale' : 'online') + '">' + escHtml(c.id) + '</span></td>' +
      '<td>' + escHtml(c.ip) + '</td>' +
      '<td><code>' + escHtml(c.version) + '</code></td>' +
      '<td>' + batt + '</td>' +
      '<td class="ts" data-ts="' + c.lastSeen + '">' + ago(c.lastSeen) + '</td>' +
      '<td><a class="drive-btn" href="' + driveUrl + '" target="_blank">Drive</a></td>' +
      '</tr>';
  }).join('');
}

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function refreshTimestamps() {
  document.querySelectorAll('.ts[data-ts]').forEach((td) => {
    td.textContent = ago(Number(td.dataset.ts));
  });
}

function connect() {
  const ws = new WebSocket('ws://' + location.host);
  ws.onopen = () => {
    document.getElementById('status').textContent = 'Connected.';
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'cars') render(msg.cars);
  };
  ws.onclose = () => {
    document.getElementById('status').textContent = 'Disconnected — reconnecting...';
    setTimeout(connect, 3000);
  };
}

connect();
setInterval(refreshTimestamps, 5000);
</script>
</body>
</html>`;
}
