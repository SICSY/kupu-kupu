'use client';

import { useState } from 'react';
import { DEFAULT_PARAMS, type FXMode, type FXParams } from './fxParams';

type NumberKey =
  | 'speed'
  | 'flap'
  | 'trail'
  | 'bloom'
  | 'radius'
  | 'tight'
  | 'glitch'
  | 'chroma'
  | 'fisheye'
  | 'grain'
  | 'scan';

const SLIDERS: { key: NumberKey; label: string; min: number; max: number; step: number }[] = [
  { key: 'speed', label: 'Ganti mode', min: 0.3, max: 3, step: 0.1 },
  { key: 'flap', label: 'Kepakan', min: 0.2, max: 2.5, step: 0.1 },
  { key: 'trail', label: 'Jejak', min: 0, max: 0.95, step: 0.01 },
  { key: 'bloom', label: 'Bloom lebar', min: 0, max: 3, step: 0.05 },
  { key: 'radius', label: 'Radius', min: 0, max: 1, step: 0.05 },
  { key: 'tight', label: 'Bloom tajam', min: 0, max: 2, step: 0.05 },
  { key: 'glitch', label: 'Glitch', min: 0, max: 2, step: 0.05 },
  { key: 'chroma', label: 'RGB split', min: 0, max: 3, step: 0.05 },
  { key: 'fisheye', label: 'Fisheye', min: 0, max: 1, step: 0.01 },
  { key: 'grain', label: 'Grain', min: 0, max: 0.5, step: 0.01 },
  { key: 'scan', label: 'Scanline', min: 0, max: 1, step: 0.01 },
];

const MODES: { value: FXMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'blue', label: 'Biru' },
  { value: 'pink', label: 'Pink' },
];

export default function FXControls({
  params,
  onChange,
}: {
  params: FXParams;
  onChange: (next: FXParams) => void;
}) {
  const [open, setOpen] = useState(true);

  const setNumber = (key: NumberKey, value: number) => {
    onChange({ ...params, [key]: value });
  };

  const setMode = (mode: FXMode) => {
    onChange({ ...params, mode });
  };

  const toggleMarkers = () => {
    onChange({ ...params, markers: !params.markers });
  };

  return (
    <div className="fixed top-14 right-6 z-30 w-56 pointer-events-auto font-mono text-[9px] text-cyan-100/80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 border border-cyan-400/30
          bg-[#050812]/85 backdrop-blur-sm tracking-[3px] uppercase text-cyan-300/80
          hover:border-cyan-300/60 transition-colors"
      >
        <span>FX · Kontrol</span>
        <span className="text-cyan-500/60">{open ? '−' : '+'}</span>
      </button>

      {open && (
        <div className="mt-1 border border-cyan-400/20 bg-[#050812]/85 backdrop-blur-sm px-3 py-3 space-y-3">
          <div>
            <p className="mb-2 tracking-[2px] uppercase text-cyan-500/50">Mode warna</p>
            <div className="grid grid-cols-3 gap-1">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  className={`py-1 border tracking-[1px] uppercase transition-colors ${
                    params.mode === m.value
                      ? 'border-cyan-300/70 bg-cyan-400/15 text-cyan-200'
                      : 'border-cyan-500/20 text-cyan-500/60 hover:border-cyan-400/50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {SLIDERS.map((row) => (
              <label key={row.key} className="block">
                <span className="flex justify-between tracking-[1px] uppercase text-cyan-300/60">
                  <span>{row.label}</span>
                  <span className="text-cyan-200/90">{params[row.key].toFixed(2)}</span>
                </span>
                <input
                  type="range"
                  min={row.min}
                  max={row.max}
                  step={row.step}
                  value={params[row.key]}
                  onChange={(e) => setNumber(row.key, Number(e.target.value))}
                  className="w-full h-1 mt-1 accent-cyan-400 cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="flex gap-1 pt-1">
            <button
              type="button"
              onClick={toggleMarkers}
              className={`flex-1 py-1 border tracking-[1px] uppercase transition-colors ${
                params.markers
                  ? 'border-emerald-400/40 text-emerald-300/80'
                  : 'border-cyan-500/20 text-cyan-500/50'
              }`}
            >
              Marker {params.markers ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_PARAMS })}
              className="flex-1 py-1 border border-cyan-500/20 text-cyan-500/60 uppercase tracking-[1px] hover:border-cyan-400/50"
            >
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
