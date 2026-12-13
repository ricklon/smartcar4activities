import { useEffect, useMemo, useRef, useState } from 'react';
import { clamp } from '../lib/protocol';

export default function Joystick({ onChange, disabled = false }) {
  const padRef = useRef(null);
  const activePointer = useRef(null);
  const [vector, setVector] = useState({ x: 0, y: 0 });

  const handlePoint = (clientX, clientY) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width / 2;
    const nx = clamp((clientX - cx) / radius, -1, 1);
    const ny = clamp((clientY - cy) / radius, -1, 1);

    const len = Math.sqrt(nx * nx + ny * ny);
    const v = len > 1 ? { x: nx / len, y: ny / len } : { x: nx, y: ny };
    setVector(v);
    onChange?.(v);
  };

  const reset = () => {
    activePointer.current = null;
    const zero = { x: 0, y: 0 };
    setVector(zero);
    onChange?.(zero);
  };

  useEffect(() => {
    if (disabled) reset();
  }, [disabled]);

  const thumbStyle = useMemo(
    () => ({
      transform: `translate(calc(-50% + ${vector.x * 36}px), calc(-50% + ${vector.y * 36}px))`
    }),
    [vector.x, vector.y]
  );

  const releaseCapture = (el, pointerId) => {
    if (!el) return;
    try {
      if (pointerId != null && el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore capture release errors; reset still clears local state.
    }
  };

  return (
    <div
      ref={padRef}
      className="relative mx-auto h-44 w-44 touch-none rounded-full border border-boxline bg-box"
      onPointerDown={(e) => {
        if (disabled) return;
        activePointer.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Some environments can reject capture; drag still works without it.
        }
        handlePoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (disabled) return;
        if (activePointer.current !== e.pointerId) return;
        handlePoint(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (activePointer.current !== e.pointerId) return;
        releaseCapture(e.currentTarget, e.pointerId);
        reset();
      }}
      onPointerCancel={(e) => {
        if (activePointer.current !== e.pointerId) return;
        releaseCapture(e.currentTarget, e.pointerId);
        reset();
      }}
      onLostPointerCapture={reset}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-mute" />
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 rounded-full border border-accent bg-sky-400/20"
        style={thumbStyle}
      />
    </div>
  );
}
