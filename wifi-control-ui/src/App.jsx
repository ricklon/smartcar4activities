import { useEffect, useMemo, useRef, useState } from 'react';
import Joystick from './components/Joystick';
import { driveCommandFromVector, parseCarFrame, probesForMode } from './lib/protocol';

const dpad = [
  null,
  { label: '↑', vec: { x: 0, y: -1 } },
  null,
  { label: '←', vec: { x: -1, y: 0 } },
  { label: '■', vec: { x: 0, y: 0 } },
  { label: '→', vec: { x: 1, y: 0 } },
  null,
  { label: '↓', vec: { x: 0, y: 1 } },
  null
];

const MODE_CODE = {
  line: 1,
  obstacle: 2,
  follow: 3
};

export default function App() {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('car-ui-theme');
    if (saved === 'bigtrak') return 'bigtrak-night'; // the Big Trak theme before day/night
    if (saved === 'bigtrak-day' || saved === 'bigtrak-night' || saved === 'default') return saved;
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'bigtrak-day' : 'bigtrak-night';
  });
  const [bridgeHost, setBridgeHost] = useState(() => localStorage.getItem('car-ui-bridge-host') || 'localhost:8787');
  const [carHost, setCarHost] = useState(() => {
    // The fleet dashboard's Drive link opens the UI with ?carHost=<car ip>.
    const fromLink = new URLSearchParams(window.location.search).get('carHost')?.trim();
    return fromLink || localStorage.getItem('car-ui-car-host') || '192.168.4.1';
  });
  const [tcpPort, setTcpPort] = useState(() => {
    const saved = Number(localStorage.getItem('car-ui-tcp-port'));
    return Number.isFinite(saved) && saved > 0 ? saved : 100;
  });
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [carConnected, setCarConnected] = useState(false);
  const [carRole, setCarRole] = useState(null); // Direct mode: 'driver' | 'watcher'
  const [lastFrame, setLastFrame] = useState('');
  const [vector, setVector] = useState({ x: 0, y: 0 });
  const [telemetry, setTelemetry] = useState({
    ultrasonicCm: null,
    obstacleDetected: null,
    irLeft: null,
    irMid: null,
    irRight: null,
    onGround: null,
    batteryCentiV: null,
    imuAx: null,
    imuAy: null,
    imuAz: null,
    imuGx: null,
    imuGy: null,
    imuGz: null,
    imuYawCdeg: null,
    linkRxFrames: 0,
    linkParseMisses: 0,
    linkLastFrameAt: null,
    updatedAt: null
  });
  const [driveCfg, setDriveCfg] = useState({
    sendIntervalMs: 80,
    minSpeed: 45,
    maxSpeed: 210,
    deadZone: 0.2
  });
  const [activeMode, setActiveMode] = useState('manual');
  const [selectedMode, setSelectedMode] = useState('manual');
  const [modeLabCfg, setModeLabCfg] = useState({
    lineLow: 250,
    lineHigh: 850,
    obstacleTeachCm: 20,
    followTeachCm: 20
  });

  const [connectionMode, setConnectionMode] = useState(() => {
    // The fleet dashboard's Drive link passes ?mode=direct (and ?carHost=). A link
    // that names a car without a mode also means Direct: the car is on this network.
    const params = new URLSearchParams(window.location.search);
    const fromLink = params.get('mode');
    if (fromLink === 'direct' || fromLink === 'bridge') return fromLink;
    if (params.get('carHost')) return 'direct';
    return localStorage.getItem('car-ui-connection-mode') || 'bridge';
  });
  // ref so interval callbacks always see the current mode without stale closures
  const connectionModeRef = useRef(connectionMode);
  useEffect(() => { connectionModeRef.current = connectionMode; }, [connectionMode]);

  const wsRef = useRef(null);
  const lastCommandRef = useRef('');
  const streamImgRef = useRef(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordCount, setRecordCount] = useState(0);
  const recordRowsRef = useRef([]);
  const [modeLog, setModeLog] = useState([]);

  const cameraUrl = useMemo(() => `http://${carHost}:81/stream`, [carHost]);

  useEffect(() => {
    // data-ui picks the look; data-theme is the brand kit's day/night switch.
    document.documentElement.setAttribute('data-ui', theme.startsWith('bigtrak') ? 'bigtrak' : 'default');
    document.documentElement.setAttribute('data-theme', theme === 'bigtrak-day' ? 'light' : 'dark');
    localStorage.setItem('car-ui-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('car-ui-bridge-host', bridgeHost);
  }, [bridgeHost]);

  useEffect(() => {
    localStorage.setItem('car-ui-car-host', carHost);
  }, [carHost]);

  useEffect(() => {
    localStorage.setItem('car-ui-tcp-port', String(tcpPort));
  }, [tcpPort]);

  useEffect(() => {
    localStorage.setItem('car-ui-connection-mode', connectionMode);
  }, [connectionMode]);

  // Parse a raw {KEY_value} frame from the car and update telemetry state.
  const handleCarFrame = (frame) => {
    setTelemetry((prev) => {
      const rx = (prev.linkRxFrames || 0) + 1;
      const base = { linkRxFrames: rx, linkLastFrameAt: Date.now(), updatedAt: Date.now() };
      const parsed = parseCarFrame(frame);
      if (!parsed) {
        return { ...prev, ...base, linkParseMisses: (prev.linkParseMisses || 0) + 1 };
      }
      const { key, numericValue: n, value } = parsed;
      const updates = {};
      if (key === 'US') updates.ultrasonicCm = n;
      if (key === 'UO') updates.obstacleDetected = value.toLowerCase() === 'true';
      if (key === 'IL') updates.irLeft = n;
      if (key === 'IM') updates.irMid = n;
      if (key === 'IR') updates.irRight = n;
      if (key === 'GR') updates.onGround = value.toLowerCase() === 'true';
      if (key === 'AX') updates.imuAx = n;
      if (key === 'AY') updates.imuAy = n;
      if (key === 'AZ') updates.imuAz = n;
      if (key === 'GX') updates.imuGx = n;
      if (key === 'GY') updates.imuGy = n;
      if (key === 'GZ') updates.imuGz = n;
      if (key === 'YW') updates.imuYawCdeg = n;
      if (key === 'BV') updates.batteryCentiV = n;
      return { ...prev, ...base, ...updates };
    });
  };

  const connectBridge = () => {
    wsRef.current?.close();

    if (connectionMode === 'direct') {
      // Direct mode: connect straight to the car's /ws WebSocket endpoint
      const ws = new WebSocket(`ws://${carHost}/ws`);
      ws.onopen = () => {
        setBridgeConnected(true);
        setCarConnected(true);
      };
      ws.onmessage = (evt) => {
        const text = String(evt.data);
        setLastFrame(text);
        // "@state {...}" is the car telling us whether we hold the driver slot. A watcher's
        // commands are dropped by the car, so do not present it as connected.
        if (text.startsWith('@state ')) {
          try {
            const role = JSON.parse(text.slice(7)).you;
            setCarRole(role);
            setCarConnected(role === 'driver');
          } catch { /* ignore a malformed state frame */ }
          return;
        }
        handleCarFrame(text);
      };
      ws.onclose = () => { setBridgeConnected(false); setCarConnected(false); setCarRole(null); };
      ws.onerror = () => { setBridgeConnected(false); setCarConnected(false); setCarRole(null); };
      wsRef.current = ws;
      return;
    }

    // Bridge mode: connect to the Node.js bridge which relays to the car over TCP
    const ws = new WebSocket(`ws://${bridgeHost}`);

    ws.onopen = () => {
      setBridgeConnected(true);
      ws.send(
        JSON.stringify({
          type: 'connect-car',
          host: carHost,
          port: Number(tcpPort)
        })
      );
    };

    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.type === 'status') {
        setCarConnected(Boolean(msg.carConnected));
      }
      if (msg.type === 'frame') {
        setLastFrame(msg.frame ?? '');
      }
      if (msg.type === 'telemetry') {
        setTelemetry((prev) => ({ ...prev, ...msg.data, updatedAt: Date.now() }));
      }
    };

    ws.onclose = () => {
      setBridgeConnected(false);
      setCarConnected(false);
    };

    ws.onerror = () => {
      setBridgeConnected(false);
      setCarConnected(false);
    };

    wsRef.current = ws;
  };

  const sendJsonCommand = (payload) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (connectionMode === 'direct') {
      ws.send(JSON.stringify(payload));
    } else {
      ws.send(JSON.stringify({ type: 'send-json', payload }));
    }
  };

  const sendDriveVectorNow = (nextVector) => {
    if (activeMode !== 'manual') return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const cmd = driveCommandFromVector(nextVector.x, nextVector.y, driveCfg);
    const body = JSON.stringify(cmd);
    lastCommandRef.current = body;
    if (connectionMode === 'direct') {
      ws.send(body);
    } else {
      ws.send(JSON.stringify({ type: 'send-json', payload: cmd }));
    }
  };

  const applyDriveVector = (nextVector) => {
    setVector(nextVector);
    sendDriveVectorNow(nextVector);
  };

  const stopCar = () => {
    setVector({ x: 0, y: 0 });
    lastCommandRef.current = '';
    sendJsonCommand({ N: 100, H: 'STOP' });
  };

  const pushModeLog = (fromMode, toMode, reason) => {
    setModeLog((prev) => [
      {
        at: Date.now(),
        fromMode,
        toMode,
        reason
      },
      ...prev
    ].slice(0, 30));
  };

  const setModeWithLog = (nextMode, reason) => {
    if (nextMode === activeMode) return;
    pushModeLog(activeMode, nextMode, reason);
    setActiveMode(nextMode);
  };

  const switchToManualMode = (reason = 'switched to manual') => {
    sendJsonCommand({ N: 110, H: 'MODE' });
    stopCar();
    setModeWithLog('manual', reason);
  };

  const selectMode = (mode) => {
    setSelectedMode(mode);
  };

  const turnSelectedModeOn = () => {
    if (selectedMode === 'manual') {
      switchToManualMode('manual turned on');
      return;
    }
    if (activeMode === selectedMode) return;
    stopCar();
    sendJsonCommand({ N: 110, H: 'MODE' });
    sendJsonCommand({ N: 101, D1: MODE_CODE[selectedMode], H: 'MODE' });
    setModeWithLog(selectedMode, `${modeLabel(selectedMode)} turned on`);
  };

  const turnSelectedModeOff = () => {
    if (activeMode === 'manual') {
      switchToManualMode('manual turned off');
      return;
    }
    switchToManualMode(`${modeLabel(activeMode)} turned off`);
  };

  useEffect(() => {
    if (activeMode !== 'manual') return;

    const timer = setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const cmd = driveCommandFromVector(vector.x, vector.y, driveCfg);
      const body = JSON.stringify(cmd);
      if (body === lastCommandRef.current) return;
      lastCommandRef.current = body;
      if (connectionModeRef.current === 'direct') {
        ws.send(body);
      } else {
        ws.send(JSON.stringify({ type: 'send-json', payload: cmd }));
      }
    }, driveCfg.sendIntervalMs);

    return () => clearInterval(timer);
  }, [vector.x, vector.y, driveCfg, activeMode]);

  // Direct mode: poll the car for telemetry (mirrors what bridge.mjs does over TCP)
  useEffect(() => {
    if (connectionMode !== 'direct' || !carConnected) return;
    let pollIndex = 0;
    const timer = setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const probes = probesForMode(activeMode);
      const probe = probes[pollIndex % probes.length];
      pollIndex++;
      ws.send(JSON.stringify(probe));
    }, 180);
    return () => clearInterval(timer);
  }, [connectionMode, carConnected, activeMode]);

  useEffect(() => {
    const onDown = (e) => {
      if (activeMode !== 'manual') return;
      if (e.repeat) return;
      if (e.key === 'ArrowUp') applyDriveVector({ x: 0, y: -1 });
      if (e.key === 'ArrowDown') applyDriveVector({ x: 0, y: 1 });
      if (e.key === 'ArrowLeft') applyDriveVector({ x: -1, y: 0 });
      if (e.key === 'ArrowRight') applyDriveVector({ x: 1, y: 0 });
      if (e.key === ' ') applyDriveVector({ x: 0, y: 0 });
    };
    const onUp = (e) => {
      if (activeMode !== 'manual') return;
      if (e.key.startsWith('Arrow') || e.key === ' ') applyDriveVector({ x: 0, y: 0 });
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [activeMode, driveCfg]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      const cmd = driveCommandFromVector(vector.x, vector.y, driveCfg);
      recordRowsRef.current.push({
        timestamp_iso: new Date().toISOString(),
        bridge_connected: bridgeConnected,
        car_connected: carConnected,
        joystick_x: round3(vector.x),
        joystick_y: round3(vector.y),
        cmd_n: cmd.N ?? '',
        cmd_d1: cmd.D1 ?? '',
        cmd_d2: cmd.D2 ?? '',
        active_mode: activeMode,
        ultrasonic_cm: telemetry.ultrasonicCm ?? '',
        obstacle_detected: telemetry.obstacleDetected ?? '',
        ir_left: telemetry.irLeft ?? '',
        ir_mid: telemetry.irMid ?? '',
        ir_right: telemetry.irRight ?? '',
        on_ground: telemetry.onGround ?? '',
        battery_centi_v: telemetry.batteryCentiV ?? '',
        imu_ax: telemetry.imuAx ?? '',
        imu_ay: telemetry.imuAy ?? '',
        imu_az: telemetry.imuAz ?? '',
        imu_gx: telemetry.imuGx ?? '',
        imu_gy: telemetry.imuGy ?? '',
        imu_gz: telemetry.imuGz ?? '',
        imu_yaw_cdeg: telemetry.imuYawCdeg ?? '',
        link_rx_frames: telemetry.linkRxFrames ?? '',
        link_parse_misses: telemetry.linkParseMisses ?? ''
      });
      setRecordCount(recordRowsRef.current.length);
    }, 150);
    return () => clearInterval(timer);
  }, [isRecording, bridgeConnected, carConnected, vector.x, vector.y, telemetry, driveCfg, activeMode]);

  const startRecording = () => {
    recordRowsRef.current = [];
    setRecordCount(0);
    setIsRecording(true);
  };

  const stopRecording = () => {
    setIsRecording(false);
  };

  const exportCsv = () => {
    const rows = recordRowsRef.current;
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const escapeCell = (v) => {
      const text = String(v ?? '');
      if (text.includes(',') || text.includes('"') || text.includes('\n')) {
        return `"${text.replace(/"/g, '""')}"`;
      }
      return text;
    };
    const lines = [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    a.href = url;
    a.download = `car_session_${stamp}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveSnapshot = () => {
    const img = streamImgRef.current;
    if (!img) return;
    const w = img.naturalWidth || 640;
    const h = img.naturalHeight || 480;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      a.href = url;
      a.download = `car_snapshot_${stamp}.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  };

  return (
    <main className="min-h-full bg-gradient-to-b from-appFrom via-appMid to-appTo text-ink">
      <div className="mx-auto grid max-w-7xl gap-4 p-4 lg:grid-cols-[1.4fr_1fr]">
        <section className="panel">
          <h1 className="mb-3 text-xl font-semibold">Robot WiFi Control Dashboard</h1>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="text-sm">
              Theme
              <select
                className="bt-input mt-1 w-full"
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
              >
                <option value="bigtrak-day">Big Trak (day)</option>
                <option value="bigtrak-night">Big Trak (night)</option>
                <option value="default">Classic dark</option>
              </select>
            </label>
            <label className="text-sm">
              Mode
              <select
                className="bt-input mt-1 w-full"
                value={connectionMode}
                onChange={(e) => setConnectionMode(e.target.value)}
              >
                <option value="bridge">Bridge (TCP relay)</option>
                <option value="direct">Direct (WebSocket)</option>
              </select>
            </label>
            <label className="text-sm">
              Car Host
              <input
                className="bt-input mt-1 w-full"
                value={carHost}
                onChange={(e) => setCarHost(e.target.value)}
              />
            </label>
            {connectionMode === 'bridge' ? (
              <label className="text-sm">
                Bridge Host:Port
                <input
                  className="bt-input mt-1 w-full"
                  value={bridgeHost}
                  onChange={(e) => setBridgeHost(e.target.value)}
                />
              </label>
            ) : (
              <div />
            )}
          </div>
          {connectionMode === 'bridge' && (
            <div className="mt-2">
              <label className="text-sm">
                Car TCP Port
                <input
                  className="bt-input mt-1 w-28"
                  value={tcpPort}
                  onChange={(e) => setTcpPort(Number(e.target.value || 100))}
                />
              </label>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              className="bt-action"
              onClick={connectBridge}
            >
              {connectionMode === 'direct' ? 'Connect Direct' : 'Connect Bridge + Car'}
            </button>
            {!isRecording ? (
              <button className="bt-action bt-action-go" onClick={startRecording}>
                Start Recording
              </button>
            ) : (
              <button className="bt-action bt-action-warn" onClick={stopRecording}>
                Stop Recording
              </button>
            )}
            <button
              className="bt-action bt-action-kp disabled:cursor-not-allowed disabled:opacity-40"
              onClick={exportCsv}
              disabled={recordCount === 0}
            >
              Export CSV
            </button>
            <button className="bt-action" onClick={saveSnapshot}>
              Snapshot
            </button>
            {connectionMode === 'direct' ? (
              <Status label={carRole === 'watcher' ? 'Car WS (watching only: someone else is driving)' : 'Car WS'} ok={carConnected} />
            ) : (
              <>
                <Status label="Bridge" ok={bridgeConnected} />
                <Status label="Car TCP" ok={carConnected} />
              </>
            )}
            <span className={`bt-chip-record ${isRecording ? 'bg-amber-500/20 text-amber-300' : 'bg-box text-soft'}`}>
              Recording: {isRecording ? 'ON' : 'OFF'} ({recordCount} rows)
            </span>
          </div>
          <div className="mt-4 overflow-hidden rounded-xl border border-boxline bg-black">
            <img
              ref={streamImgRef}
              src={cameraUrl}
              alt="Camera stream"
              crossOrigin="anonymous"
              className="aspect-video w-full object-cover"
            />
          </div>
          <CarModesPanel
            activeMode={activeMode}
            selectedMode={selectedMode}
            onSelectMode={selectMode}
            onModeOn={turnSelectedModeOn}
            onModeOff={turnSelectedModeOff}
            telemetry={telemetry}
            driveCfg={driveCfg}
            onDriveCfgChange={setDriveCfg}
            modeLabCfg={modeLabCfg}
            onModeLabCfgChange={setModeLabCfg}
            modeLog={modeLog}
            onClearLog={() => setModeLog([])}
          />
        </section>

        <section className="grid gap-4">
          <div className="panel">
            <h2 className="mb-2 text-lg font-semibold">Control</h2>
            <Joystick onChange={applyDriveVector} disabled={activeMode !== 'manual'} />
            <div className="mx-auto mt-3 grid w-44 grid-cols-3 gap-2">
              {dpad.map((a, i) =>
                a ? (
                  <button
                    key={`${a.label}-${i}`}
                    className={`bt-dpad disabled:cursor-not-allowed disabled:opacity-40 ${a.label === '■' ? 'bt-stop' : ''}`}
                    disabled={activeMode !== 'manual'}
                    onPointerDown={() => applyDriveVector(a.vec)}
                    onPointerUp={() => applyDriveVector({ x: 0, y: 0 })}
                    onPointerLeave={() => applyDriveVector({ x: 0, y: 0 })}
                    onPointerCancel={() => applyDriveVector({ x: 0, y: 0 })}
                  >
                    {a.label}
                  </button>
                ) : (
                  <div key={`blank-${i}`} />
                )
              )}
            </div>
            <p className="mt-2 text-xs text-mute">
              Keyboard: arrows + space for stop. Manual controls are disabled while an auto mode is ON.
            </p>
          </div>

          <SensorExplorer telemetry={telemetry} lastFrame={lastFrame} activeMode={activeMode} />
        </section>
      </div>
    </main>
  );
}

function Status({ label, ok }) {
  return (
    <span className={`bt-chip ${ok ? 'bt-chip-on bg-ok/20 text-ok' : 'bt-chip-off bg-bad/20 text-bad'}`}>
      {label}: {ok ? 'online' : 'offline'}
    </span>
  );
}

function Sensor({ label, value }) {
  return (
    <div className="rounded border border-boxline bg-box p-2">
      <div className="text-mute">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}

function SensorGroup({ title, subtitle, rows }) {
  return (
    <div className="rounded border border-boxline bg-box p-3">
      <div className="mb-2">
        <div className="text-sm font-semibold">{title}</div>
        <div className="text-xs text-mute">{subtitle}</div>
      </div>
      <div className="grid gap-1 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-2 rounded bg-box2 px-2 py-1">
            <span className="text-mute">{r.label}</span>
            <span className={r.muted ? 'text-faint' : 'font-semibold'}>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function CarModesPanel({
  activeMode,
  selectedMode,
  onSelectMode,
  onModeOn,
  onModeOff,
  telemetry,
  driveCfg,
  onDriveCfgChange,
  modeLabCfg,
  onModeLabCfgChange,
  modeLog,
  onClearLog
}) {
  const lineLeftHit = between(telemetry.irLeft, modeLabCfg.lineLow, modeLabCfg.lineHigh);
  const lineMidHit = between(telemetry.irMid, modeLabCfg.lineLow, modeLabCfg.lineHigh);
  const lineRightHit = between(telemetry.irRight, modeLabCfg.lineLow, modeLabCfg.lineHigh);
  const obstacleTeachHit = between(telemetry.ultrasonicCm, 0, modeLabCfg.obstacleTeachCm);
  const followTeachLock = between(telemetry.ultrasonicCm, 0, modeLabCfg.followTeachCm);

  const updateDrive = (key, raw, min, max, fallback) => {
    onDriveCfgChange((prev) => ({ ...prev, [key]: clampNum(raw, min, max, fallback) }));
  };

  const updateModeLab = (key, raw, min, max, fallback) => {
    onModeLabCfgChange((prev) => ({ ...prev, [key]: clampNum(raw, min, max, fallback) }));
  };

  return (
    <div className="panel mt-4">
      <h2 className="mb-2 text-lg font-semibold">Car Modes</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          className={`bt-mode ${selectedMode === 'manual' ? 'bt-mode-active' : ''}`}
          onClick={() => onSelectMode('manual')}
        >
          FPV / Manual {activeMode === 'manual' ? '(ACTIVE)' : ''}
        </button>
        <button
          className={`bt-mode ${selectedMode === 'line' ? 'bt-mode-active' : ''}`}
          onClick={() => onSelectMode('line')}
        >
          Line Follow {activeMode === 'line' ? '(ACTIVE)' : ''}
        </button>
        <button
          className={`bt-mode ${selectedMode === 'obstacle' ? 'bt-mode-active' : ''}`}
          onClick={() => onSelectMode('obstacle')}
        >
          Obstacle {activeMode === 'obstacle' ? '(ACTIVE)' : ''}
        </button>
        <button
          className={`bt-mode ${selectedMode === 'follow' ? 'bt-mode-active' : ''}`}
          onClick={() => onSelectMode('follow')}
        >
          Follow {activeMode === 'follow' ? '(ACTIVE)' : ''}
        </button>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          className="bt-action bt-action-go"
          onClick={onModeOn}
        >
          Turn ON Selected
        </button>
        <button
          className="bt-action bt-action-warn"
          onClick={onModeOff}
        >
          Turn OFF Selected
        </button>
      </div>
      <p className="mt-2 text-xs text-mute">
        Selected mode: <span className="font-semibold text-soft">{modeLabel(selectedMode)}</span>
      </p>
      <p className="mt-2 text-xs text-mute">
        Active mode: <span className="font-semibold text-soft">{modeLabel(activeMode)}</span>
      </p>
      <div className="mt-2 rounded border border-boxline bg-box p-2 text-xs text-soft">
        {activeMode === 'manual' && 'Manual FPV control is active.'}
        {activeMode === 'line' && 'Line follow is active. IR sensors drive steering until mode is turned off.'}
        {activeMode === 'obstacle' &&
          'Obstacle avoid is active. Triggered when ultrasonic distance is between 0 and 20 cm.'}
        {activeMode === 'follow' && 'Follow mode is active. Car attempts to maintain distance to target.'}
      </div>

      <div className="mt-3 rounded border border-boxline bg-box p-3">
        <div className="mb-2 text-sm font-semibold text-strong">Mode Lab: {modeLabel(selectedMode)}</div>
        {selectedMode === 'manual' && (
          <div className="grid gap-2">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <ModeMetric label="On Ground" value={boolTxt(telemetry.onGround)} />
              <ModeMetric label="Link Frames RX" value={fmt(telemetry.linkRxFrames)} />
              <ModeMetric label="Parse Misses" value={fmt(telemetry.linkParseMisses)} />
              <ModeMetric label="Distance (cm)" value={fmt(telemetry.ultrasonicCm, 'cm')} />
            </div>
            <div className="text-xs font-semibold text-soft">Live tunable (works now)</div>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <label>
                Command Interval (ms)
                <input
                  type="number"
                  min={60}
                  max={300}
                  className="bt-input mt-1 w-full"
                  value={driveCfg.sendIntervalMs}
                  onChange={(e) => updateDrive('sendIntervalMs', e.target.value, 60, 300, 120)}
                />
              </label>
              <label>
                Dead Zone
                <input
                  type="number"
                  min={0}
                  max={0.5}
                  step={0.01}
                  className="bt-input mt-1 w-full"
                  value={driveCfg.deadZone}
                  onChange={(e) => updateDrive('deadZone', e.target.value, 0, 0.5, 0.2)}
                />
              </label>
              <label>
                Min Speed
                <input
                  type="number"
                  min={0}
                  max={255}
                  className="bt-input mt-1 w-full"
                  value={driveCfg.minSpeed}
                  onChange={(e) => updateDrive('minSpeed', e.target.value, 0, driveCfg.maxSpeed, 45)}
                />
              </label>
              <label>
                Max Speed
                <input
                  type="number"
                  min={0}
                  max={255}
                  className="bt-input mt-1 w-full"
                  value={driveCfg.maxSpeed}
                  onChange={(e) => updateDrive('maxSpeed', e.target.value, driveCfg.minSpeed, 255, 210)}
                />
              </label>
            </div>
          </div>
        )}

        {selectedMode === 'line' && (
          <div className="grid gap-2">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <ModeMetric label="IR Left" value={fmt(telemetry.irLeft)} />
              <ModeMetric label="IR Mid" value={fmt(telemetry.irMid)} />
              <ModeMetric label="IR Right" value={fmt(telemetry.irRight)} />
              <ModeMetric label="On Ground" value={boolTxt(telemetry.onGround)} />
              <ModeMetric label="Left In Range" value={boolTxt(lineLeftHit)} />
              <ModeMetric label="Mid In Range" value={boolTxt(lineMidHit)} />
              <ModeMetric label="Right In Range" value={boolTxt(lineRightHit)} />
            </div>
            <div className="text-xs font-semibold text-soft">Teaching thresholds (analysis only)</div>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <label>
                IR Low Threshold
                <input
                  type="number"
                  min={0}
                  max={1023}
                  className="bt-input mt-1 w-full"
                  value={modeLabCfg.lineLow}
                  onChange={(e) => updateModeLab('lineLow', e.target.value, 0, modeLabCfg.lineHigh, 250)}
                />
              </label>
              <label>
                IR High Threshold
                <input
                  type="number"
                  min={0}
                  max={1023}
                  className="bt-input mt-1 w-full"
                  value={modeLabCfg.lineHigh}
                  onChange={(e) => updateModeLab('lineHigh', e.target.value, modeLabCfg.lineLow, 1023, 850)}
                />
              </label>
            </div>
            <div className="rounded border border-boxline bg-box2 p-2 text-xs text-mute">
              Firmware today uses internal thresholds (`TrackingDetection_S/E`) and this web UI cannot change them yet.
            </div>
            <div className="rounded border border-boxline bg-box2 p-2 text-xs text-mute">
              IR telemetry updates live in manual mode. During auto modes, the bridge skips `N22` polling to avoid mode disruption, so shown IR values may be stale.
            </div>
          </div>
        )}

        {selectedMode === 'obstacle' && (
          <div className="grid gap-2">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <ModeMetric label="Distance (cm)" value={fmt(telemetry.ultrasonicCm, 'cm')} />
              <ModeMetric label="Firmware Obstacle Flag" value={boolTxt(telemetry.obstacleDetected)} />
              <ModeMetric label="Teaching Trigger" value={boolTxt(obstacleTeachHit)} />
              <ModeMetric label="On Ground" value={boolTxt(telemetry.onGround)} />
            </div>
            <div className="text-xs font-semibold text-soft">Teaching threshold (analysis only)</div>
            <label className="text-sm">
              Obstacle Trigger Threshold (cm)
              <input
                type="number"
                min={5}
                max={60}
                className="bt-input mt-1 w-full"
                value={modeLabCfg.obstacleTeachCm}
                onChange={(e) => updateModeLab('obstacleTeachCm', e.target.value, 5, 60, 20)}
              />
            </label>
            <div className="rounded border border-boxline bg-box2 p-2 text-xs text-mute">
              Firmware trigger is fixed at 20 cm (`ObstacleDetection`) in current UNO code.
            </div>
          </div>
        )}

        {selectedMode === 'follow' && (
          <div className="grid gap-2">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <ModeMetric label="Distance (cm)" value={fmt(telemetry.ultrasonicCm, 'cm')} />
              <ModeMetric label="Teaching Target Lock" value={boolTxt(followTeachLock)} />
              <ModeMetric label="On Ground" value={boolTxt(telemetry.onGround)} />
            </div>
            <div className="text-xs font-semibold text-soft">Teaching lock threshold (analysis only)</div>
            <label className="text-sm">
              Target Lock Threshold (cm)
              <input
                type="number"
                min={5}
                max={60}
                className="bt-input mt-1 w-full"
                value={modeLabCfg.followTeachCm}
                onChange={(e) => updateModeLab('followTeachCm', e.target.value, 5, 60, 20)}
              />
            </label>
            <div className="rounded border border-boxline bg-box2 p-2 text-xs text-mute">
              Firmware follow behavior currently checks distance against 20 cm and uses servo scan waypoints.
            </div>
          </div>
        )}
      </div>

      <div className="mt-3 rounded border border-boxline bg-box p-3">
        <div className="mb-2 text-sm font-semibold text-strong">Challenge Card</div>
        {selectedMode === 'manual' && (
          <ChallengeCard
            title="Precision Dock"
            objective="Stop with front bumper in a 15-30 cm dock window without crossing the target line."
            setup="Start about 1.5 m from a tape line. Use joystick or D-pad only."
            metricLabel="Dock zone + parse misses"
            metricValue={`${boolTxt(between(telemetry.ultrasonicCm, 15, 30))} / misses: ${fmt(telemetry.linkParseMisses)}`}
            pass={between(telemetry.ultrasonicCm, 15, 30) && Number(telemetry.linkParseMisses ?? 0) < 3}
            recordHint="Record final distance, number of attempts, and parse misses."
            explainPrompt="Which control change (speed, dead zone, interval) improved final approach accuracy?"
            passText="PASS when distance is 15-30 cm and parse misses stay under 3."
          />
        )}
        {selectedMode === 'line' && (
          <ChallengeCard
            title="Line Sensor Detective"
            objective="Use line telemetry to identify a reliable line-detect window for your current floor and lighting."
            setup="In manual mode, capture IR L/M/R on tape and on bare floor, then switch to line mode."
            metricLabel="IR Mid in selected threshold range"
            metricValue={boolTxt(between(telemetry.irMid, modeLabCfg.lineLow, modeLabCfg.lineHigh))}
            pass={between(telemetry.irMid, modeLabCfg.lineLow, modeLabCfg.lineHigh)}
            recordHint="Record IR values on tape vs floor and your chosen low/high thresholds."
            explainPrompt="Why might the same thresholds fail under different lighting or on a different surface?"
            passText="PASS when IR Mid stays inside your selected threshold window."
          />
        )}
        {selectedMode === 'obstacle' && (
          <ChallengeCard
            title="Obstacle Reaction Distance"
            objective="Measure when the robot first shows consistent obstacle reaction behavior."
            setup="Move a flat object slowly from ~50 cm toward ~10 cm while obstacle mode is active."
            metricLabel="Firmware obstacle flag + teach threshold window"
            metricValue={`${boolTxt(telemetry.obstacleDetected)} / ${boolTxt(
              between(telemetry.ultrasonicCm, 0, modeLabCfg.obstacleTeachCm)
            )}`}
            pass={Boolean(telemetry.obstacleDetected)}
            recordHint="Record the first repeated distance where obstacleDetected flips true."
            explainPrompt="How close was your observed trigger distance to the expected ~20 cm firmware threshold?"
            passText="PASS when obstacleDetected turns true before contact."
          />
        )}
        {selectedMode === 'follow' && (
          <ChallengeCard
            title="Follow Zone Challenge"
            objective="Maintain target lock as long as possible while a target object moves in front of the car."
            setup="Move the target slowly and steadily; avoid sudden jumps or side exits."
            metricLabel="Distance below follow lock threshold"
            metricValue={boolTxt(between(telemetry.ultrasonicCm, 0, modeLabCfg.followTeachCm))}
            pass={between(telemetry.ultrasonicCm, 0, modeLabCfg.followTeachCm)}
            recordHint="Record longest lock duration and the movement pattern that broke lock."
            explainPrompt="What target speed or path caused lock loss first, and why?"
            passText="PASS when target remains inside follow lock range."
          />
        )}
      </div>

      <div className="mt-2 rounded border border-boxline bg-box p-2 text-xs">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold text-soft">Mode Transition Log</span>
          <button className="rounded border border-boxline px-2 py-1 text-soft" onClick={onClearLog}>
            Clear
          </button>
        </div>
        {!modeLog.length ? (
          <div className="text-faint">No transitions yet.</div>
        ) : (
          <div className="grid gap-1">
            {modeLog.map((e, idx) => (
              <div key={`${e.at}-${idx}`} className={`rounded px-2 py-1 ${modeLogClass(e.toMode)}`}>
                {new Date(e.at).toLocaleTimeString()} | {modeLabel(e.fromMode)} {'->'} {modeLabel(e.toMode)} |{' '}
                {e.reason}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ModeMetric({ label, value }) {
  return (
    <div className="rounded border border-boxline bg-box2 px-2 py-1">
      <div className="text-mute">{label}</div>
      <div className="font-semibold text-strong">{value}</div>
    </div>
  );
}

function ChallengeCard({ title, objective, setup, metricLabel, metricValue, recordHint, explainPrompt, pass, passText }) {
  return (
    <div className="rounded border border-boxline bg-box2 p-3 text-xs">
      <div className="text-sm font-semibold text-strong">{title}</div>
      <div className="mt-1 text-soft">Objective: {objective}</div>
      {setup ? <div className="mt-1 text-soft">Setup: {setup}</div> : null}
      <div className="mt-1 text-soft">
        Metric: {metricLabel} = <span className="font-semibold text-strong">{metricValue}</span>
      </div>
      {recordHint ? <div className="mt-1 text-soft">Record: {recordHint}</div> : null}
      {explainPrompt ? <div className="mt-1 text-soft">Explain: {explainPrompt}</div> : null}
      <div
        className={`bt-badge mt-2 ${
          pass ? 'bt-pass bg-ok/20 text-ok' : 'bt-progress bg-bad/20 text-bad'
        }`}
      >
        {pass ? 'PASS' : 'IN PROGRESS'}
      </div>
      <div className="mt-2 text-mute">{passText}</div>
    </div>
  );
}

function SensorExplorer({ telemetry, lastFrame, activeMode }) {
  const batteryVolts =
    Number.isFinite(telemetry.batteryCentiV) ? `${(telemetry.batteryCentiV / 100).toFixed(2)} V` : '---';
  return (
    <div className="panel">
      <h2 className="mb-2 text-lg font-semibold">Sensor Explorer</h2>
      <p className="mb-2 text-xs text-mute">
        Mode context: <span className="font-semibold text-soft">{modeLabel(activeMode)}</span>
      </p>
      <div className="grid gap-2">
        <SensorGroup
          title="Distance / Obstacle"
          subtitle="Ultrasonic status and measured range"
          rows={[
            { label: 'Obstacle Detected', value: boolTxt(telemetry.obstacleDetected) },
            { label: 'Distance (cm)', value: fmt(telemetry.ultrasonicCm, 'cm') }
          ]}
        />
        <SensorGroup
          title="Line Tracking"
          subtitle="Raw analog values from 3 IR tracking sensors"
          rows={[
            { label: 'IR Left', value: fmt(telemetry.irLeft) },
            { label: 'IR Mid', value: fmt(telemetry.irMid) },
            { label: 'IR Right', value: fmt(telemetry.irRight) }
          ]}
        />
        <SensorGroup
          title="Safety / Chassis"
          subtitle="Ground contact and stop safety context"
          rows={[
            { label: 'On Ground', value: boolTxt(telemetry.onGround) },
            { label: 'Battery', value: batteryVolts }
          ]}
        />
        <SensorGroup
          title="IMU / MPU6050"
          subtitle="Raw accelerometer and gyroscope readings from the UNO"
          rows={[
            { label: 'Accel X', value: fmt(telemetry.imuAx) },
            { label: 'Accel Y', value: fmt(telemetry.imuAy) },
            { label: 'Accel Z', value: fmt(telemetry.imuAz) },
            { label: 'Gyro X', value: fmt(telemetry.imuGx) },
            { label: 'Gyro Y', value: fmt(telemetry.imuGy) },
            { label: 'Gyro Z', value: fmt(telemetry.imuGz) },
            { label: 'Yaw (cdeg)', value: fmt(telemetry.imuYawCdeg) }
          ]}
        />
        <SensorGroup
          title="Link / Protocol"
          subtitle="Raw command channel health from bridge"
          rows={[
            { label: 'Frames RX', value: fmt(telemetry.linkRxFrames) },
            { label: 'Parse Misses', value: fmt(telemetry.linkParseMisses) },
            {
              label: 'Last Frame Time',
              value: telemetry.linkLastFrameAt
                ? new Date(telemetry.linkLastFrameAt).toLocaleTimeString()
                : '---'
            },
            { label: 'Last Raw Frame', value: lastFrame || '---' }
          ]}
        />
        <SensorGroup
          title="Not Exposed by Current Firmware"
          subtitle="Requires UNO protocol/firmware extension"
          rows={[
            { label: 'Motor PWM / Wheel Speed', value: 'not exposed', muted: true }
          ]}
        />
      </div>
      <p className="mt-2 text-xs text-mute">
        {telemetry.updatedAt ? `Updated ${new Date(telemetry.updatedAt).toLocaleTimeString()}` : 'No telemetry yet'}
      </p>
    </div>
  );
}

function modeLabel(mode) {
  if (mode === 'line') return 'Line Follow';
  if (mode === 'obstacle') return 'Obstacle Avoid';
  if (mode === 'follow') return 'Follow';
  return 'FPV / Manual';
}

function modeLogClass(mode) {
  if (mode === 'line') return 'mode-tag bg-emerald-500/20 text-emerald-100';
  if (mode === 'obstacle') return 'mode-tag bg-amber-500/20 text-amber-100';
  if (mode === 'follow') return 'mode-tag bg-fuchsia-500/20 text-fuchsia-100';
  return 'mode-tag bg-cyan-500/20 text-cyan-100';
}

function fmt(v, suffix = '') {
  if (v == null) return '---';
  return `${v}${suffix ? ` ${suffix}` : ''}`;
}

function boolTxt(v) {
  if (v == null) return '---';
  return v ? 'yes' : 'no';
}

function between(v, min, max) {
  if (v == null) return null;
  return v >= min && v <= max;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function clampNum(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
