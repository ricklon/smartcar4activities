export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export function driveCommandFromVector(x, y, cfg = {}) {
  const deadZone = cfg.deadZone ?? 0.2;
  const minSpeed = cfg.minSpeed ?? 35;
  const maxSpeed = cfg.maxSpeed ?? 255;
  if (Math.abs(x) < deadZone && Math.abs(y) < deadZone) {
    return { N: 100, H: 'STOP' };
  }

  let direction = 3;
  const dominant = Math.max(Math.abs(x), Math.abs(y));
  const speed = clamp(Math.round(minSpeed + dominant * (maxSpeed - minSpeed)), minSpeed, maxSpeed);

  if (Math.abs(y) >= Math.abs(x)) {
    direction = y < 0 ? 3 : 4;
  } else {
    direction = x < 0 ? 1 : 2;
  }

  return {
    N: 3,
    D1: direction,
    D2: speed,
    H: 'DRV'
  };
}

// N22 (IR status) forces CMD_Programming_mode on UNO — keep it out of auto modes.
export function probesForMode(mode) {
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

export function parseCarFrame(frame) {
  const text = String(frame || '').trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return null;
  const inner = text.slice(1, -1);
  const split = inner.split('_');
  if (split.length < 2) return null;

  const key = split[0];
  const value = split.slice(1).join('_');
  const number = Number(value);
  return {
    key,
    value,
    numericValue: Number.isFinite(number) ? number : null
  };
}
