/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { getBoxCenter } from '../../utils/pcbLocalVision';
import {
  mapNormalizedTempToRgb,
  samplePcbThermalFieldAtPoint,
  type ComponentThermalProfile,
  type PcbThermalPaletteId,
} from '../../simulation/pcb/PcbDiagnosticEngine';
import type { DetailedPcbComponent } from './pcbScannerTypes';

interface PcbThermalCanvasLayerProps {
  components: DetailedPcbComponent[];
  thermalMap: Record<string, ComponentThermalProfile>;
  ambientTempC: number;
  palette: PcbThermalPaletteId;
  opacity?: number;
  splitCurtainPct?: number | null;
  pointerPos: { xNorm: number; yNorm: number } | null;
}

const GRID_W = 160;
const GRID_H = 120;
const MAX_SCALE_TEMP_C = 150;

export const PcbThermalCanvasLayer: React.FC<PcbThermalCanvasLayerProps> = ({
  components,
  thermalMap,
  ambientTempC,
  palette,
  opacity = 0.78,
  splitCurtainPct = null,
  pointerPos,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const scaleMaxC = useMemo(() => {
    const peak = Object.values(thermalMap).reduce(
      (max, item) => Math.max(max, item.tempC),
      ambientTempC + 20
    );
    return Math.max(100, Math.min(MAX_SCALE_TEMP_C, Math.ceil(peak / 10) * 10 + 10));
  }, [thermalMap, ambientTempC]);

  // Render smooth 2D Gaussian + copper-plane heat diffusion FLIR field
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imageData = ctx.createImageData(GRID_W, GRID_H);
    const data = imageData.data;
    const span = Math.max(15, scaleMaxC - ambientTempC);

    // Precompute component thermal emitters for fast O(GRID_W * GRID_H * N) field evaluation
    const emitters = components
      .map((comp) => {
        const profile = thermalMap[comp.refDes];
        if (!profile) return null;
        const rise = Math.max(0, profile.tempC - ambientTempC);
        if (rise <= 0.1) return null;
        const center = getBoxCenter(comp.bbox);
        return {
          cx: center.x,
          cy: center.y,
          invHalfW: 1 / Math.max(36, (comp.bbox.xmax - comp.bbox.xmin) * 0.65),
          invHalfH: 1 / Math.max(36, (comp.bbox.ymax - comp.bbox.ymin) * 0.65),
          rise,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);

    let offset = 0;
    for (let py = 0; py < GRID_H; py++) {
      const yNorm = ((py + 0.5) / GRID_H) * 1000;
      for (let px = 0; px < GRID_W; px++) {
        const xNorm = ((px + 0.5) / GRID_W) * 1000;
        let accumulatedRise = 0;

        for (let i = 0; i < emitters.length; i++) {
          const em = emitters[i];
          const dx = (xNorm - em.cx) * em.invHalfW;
          const dy = (yNorm - em.cy) * em.invHalfH;
          const distSq = dx * dx + dy * dy;
          if (distSq > 28) continue;
          const coreWeight = Math.exp(-0.72 * distSq);
          const spreadWeight = 0.22 * Math.exp(-0.14 * distSq);
          accumulatedRise += em.rise * Math.min(1, coreWeight + spreadWeight);
        }

        const tNorm = Math.min(1, Math.max(0, accumulatedRise / span));
        const [r, g, b] = mapNormalizedTempToRgb(tNorm, palette);

        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
        // Make ambient background slightly translucent so silkscreen/traces stay readable
        const alpha = Math.round((0.46 + Math.pow(tNorm, 0.72) * 0.52) * 255);
        data[offset + 3] = alpha;
        offset += 4;
      }
    }

    ctx.putImageData(imageData, 0, 0);
  }, [components, thermalMap, ambientTempC, palette, scaleMaxC]);

  // Identify hottest emitter for peak FLIR crosshair marker
  const peakEmitter = useMemo(() => {
    let best: { refDes: string; tempC: number; cx: number; cy: number } | null = null;
    for (const comp of components) {
      const th = thermalMap[comp.refDes];
      if (!th) continue;
      if (!best || th.tempC > best.tempC) {
        const c = getBoxCenter(comp.bbox);
        best = { refDes: comp.refDes, tempC: th.tempC, cx: c.x, cy: c.y };
      }
    }
    return best;
  }, [components, thermalMap]);

  // Live cursor Spot Pyrometer temperature
  const spotReading = useMemo(() => {
    if (!pointerPos) return null;
    return samplePcbThermalFieldAtPoint({
      xNorm: pointerPos.xNorm,
      yNorm: pointerPos.yNorm,
      components,
      thermalMap,
      ambientTempC,
    });
  }, [pointerPos, components, thermalMap, ambientTempC]);

  // Build vertical CSS gradient for calibrated FLIR right-edge scale bar
  const scaleBarGradient = useMemo(() => {
    const samples = [1.0, 0.8, 0.6, 0.4, 0.2, 0.0].map((t) => {
      const [r, g, b] = mapNormalizedTempToRgb(t, palette);
      return `rgb(${r}, ${g}, ${b})`;
    });
    return `linear-gradient(to bottom, ${samples.join(', ')})`;
  }, [palette]);

  const clipStyle: React.CSSProperties =
    splitCurtainPct !== null
      ? { clipPath: `inset(0 0 0 ${Math.max(0, Math.min(100, splitCurtainPct))}%)` }
      : {};

  return (
    <div
      style={clipStyle}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
      aria-label="FLIR Electro-Thermal IR Camera Overlay"
    >
      {/* Smooth Upscaled FLIR 2D Thermal Field Canvas */}
      <canvas
        ref={canvasRef}
        width={GRID_W}
        height={GRID_H}
        style={{ opacity }}
        className="w-full h-full block"
      />

      {/* Isotherm Contour Halos & Peak Junction Crosshair (0..1000 SVG) */}
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
      >
        {components.map((comp) => {
          const th = thermalMap[comp.refDes];
          if (!th || th.tempC < 80) return null;
          const c = getBoxCenter(comp.bbox);
          const rx = Math.max(52, (comp.bbox.xmax - comp.bbox.xmin) * 0.72);
          const ry = Math.max(52, (comp.bbox.ymax - comp.bbox.ymin) * 0.72);
          const isCritical = th.tempC >= 115;

          return (
            <g key={`iso-${comp.refDes}`}>
              {/* Outer 80°C warning isotherm */}
              <ellipse
                cx={c.x}
                cy={c.y}
                rx={rx * 1.24}
                ry={ry * 1.24}
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2"
                strokeDasharray="8,6"
                opacity="0.72"
              />
              {/* Inner 115°C runaway isotherm */}
              {isCritical && (
                <ellipse
                  cx={c.x}
                  cy={c.y}
                  rx={rx * 0.85}
                  ry={ry * 0.85}
                  fill="none"
                  stroke="#fff1f2"
                  strokeWidth="2.4"
                  strokeDasharray="4,4"
                  opacity="0.92"
                />
              )}
            </g>
          );
        })}

        {/* Peak Hotspot FLIR Marker */}
        {peakEmitter && peakEmitter.tempC > ambientTempC + 6 && (
          <g>
            <line
              x1={peakEmitter.cx - 18}
              y1={peakEmitter.cy}
              x2={peakEmitter.cx - 6}
              y2={peakEmitter.cy}
              stroke="#ffffff"
              strokeWidth="2.2"
            />
            <line
              x1={peakEmitter.cx + 6}
              y1={peakEmitter.cy}
              x2={peakEmitter.cx + 18}
              y2={peakEmitter.cy}
              stroke="#ffffff"
              strokeWidth="2.2"
            />
            <line
              x1={peakEmitter.cx}
              y1={peakEmitter.cy - 18}
              x2={peakEmitter.cx}
              y2={peakEmitter.cy - 6}
              stroke="#ffffff"
              strokeWidth="2.2"
            />
            <line
              x1={peakEmitter.cx}
              y1={peakEmitter.cy + 6}
              x2={peakEmitter.cx}
              y2={peakEmitter.cy + 18}
              stroke="#ffffff"
              strokeWidth="2.2"
            />
            <circle
              cx={peakEmitter.cx}
              cy={peakEmitter.cy}
              r="3.2"
              fill="#f43f5e"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </g>
        )}
      </svg>

      {/* Calibrated Right-Edge Vertical FLIR Scale Bar */}
      <div className="absolute right-2 top-3 bottom-3 w-11 rounded-[3px] border border-white/20 bg-[#070b12]/82 px-1 py-1.5 flex flex-col items-center justify-between font-mono text-[8.5px] text-slate-100 tabular-nums shadow-lg">
        <span className="font-bold text-amber-200">{scaleMaxC}°</span>
        <div
          className="w-2.5 flex-1 my-1 rounded-[2px] border border-white/25"
          style={{ background: scaleBarGradient }}
        />
        <span className="text-sky-200">{Math.round(ambientTempC)}°</span>
      </div>

      {/* Live Cursor Spot Pyrometer Readout */}
      {pointerPos && spotReading && (
        <div
          style={{
            left: `${Math.min(78, Math.max(4, (pointerPos.xNorm / 1000) * 100 + 2))}%`,
            top: `${Math.min(82, Math.max(4, (pointerPos.yNorm / 1000) * 100 - 8))}%`,
          }}
          className="absolute z-20 rounded-[3px] border border-white/35 bg-[#070b12]/90 px-2 py-1 font-mono text-[9.5px] text-white shadow-xl tabular-nums whitespace-nowrap"
        >
          <span className="text-amber-300 font-bold">SPOT {spotReading.tempC.toFixed(1)}°C</span>
          {spotReading.dominantRefDes && spotReading.tempC > ambientTempC + 2 && (
            <span className="ml-1.5 text-slate-300">({spotReading.dominantRefDes})</span>
          )}
        </div>
      )}
    </div>
  );
};
