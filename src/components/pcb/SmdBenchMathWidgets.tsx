/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  calculateShuntCurrentFromMillivolts,
  formatOhmsCompact,
  type SmdResistanceWindow,
  type SmdShuntVoltageDropPoint,
} from '../../services/pcb/smdComponentDecoder';
import { ResistanceGauge } from './ResistanceGauge';

export { ResistanceGauge };

interface SmdResistanceRangeGaugeProps {
  window: SmdResistanceWindow;
}

function getDisplayScale(nominalOhms: number): { unit: string; factor: number } {
  if (nominalOhms < 1) return { unit: 'mΩ', factor: 1e-3 };
  if (nominalOhms < 1000) return { unit: 'Ω', factor: 1 };
  if (nominalOhms < 1_000_000) return { unit: 'kΩ', factor: 1e3 };
  return { unit: 'MΩ', factor: 1e6 };
}

/**
 * Visual DMM Resistance Range Bar showing nominal, min/max tolerance thresholds
 * (e.g. ±1%, ±5%), and an optional live measured-value check marker.
 */
export const SmdResistanceRangeGauge: React.FC<SmdResistanceRangeGaugeProps> = ({ window }) => {
  const scale = useMemo(() => getDisplayScale(window.nominalOhms), [window.nominalOhms]);
  const [measuredInput, setMeasuredInput] = useState('');

  // Reset probe input whenever the decoded resistor changes
  useEffect(() => {
    setMeasuredInput('');
  }, [window.nominalOhms, window.tolerancePercent]);

  const evaluation = useMemo(() => {
    const trimmed = measuredInput.trim();
    if (!trimmed) return null;
    const rawVal = Number(trimmed);
    if (!Number.isFinite(rawVal) || rawVal < 0) return null;

    const measuredOhms = rawVal * scale.factor;
    const deltaPct = ((measuredOhms - window.nominalOhms) / window.nominalOhms) * 100;

    // Map range onto [0%, 100%] bar where [25%, 75%] is the exact [minOhms, maxOhms] pass zone
    // and [0%, 25%) / (75%, 100%] represent fail-low / fail-high up to 2x tolerance excursion.
    const halfBand = window.maxOhms - window.nominalOhms;
    const normalized = halfBand > 0 ? (measuredOhms - window.nominalOhms) / halfBand : 0;
    const clampedPos = Math.max(2, Math.min(98, 50 + normalized * 25));

    let status: 'PASS' | 'FAIL_LOW' | 'FAIL_HIGH' = 'PASS';
    let label = `PASS (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(2)}%)`;
    if (measuredOhms < window.minOhms) {
      status = 'FAIL_LOW';
      label = `LOW (${deltaPct.toFixed(1)}% · check parallel path / short)`;
    } else if (measuredOhms > window.maxOhms) {
      status = 'FAIL_HIGH';
      label = `HIGH (+${deltaPct.toFixed(1)}% · drifted / cracked)`;
    }

    return { status, label, markerPct: clampedPos };
  }, [measuredInput, scale.factor, window]);

  return (
    <div className="mt-2 border-t border-white/10 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5 font-instrument-num text-[#cbd5e1]">
          <span className="font-semibold text-[#eef2f6]">DMM Resistance Range</span>
          <span aria-hidden="true" className="text-[#566070]">·</span>
          <span className="tabular-nums text-[#38bdf8]">±{window.tolerancePercent}% window</span>
        </div>
        <label className="flex items-center gap-1 text-[9.5px] text-[#9aa4b2]">
          <span className="whitespace-nowrap">Verify:</span>
          <input
            type="number"
            step="any"
            min="0"
            value={measuredInput}
            onChange={(e) => setMeasuredInput(e.target.value)}
            placeholder={(window.nominalOhms / scale.factor).toFixed(
              window.nominalOhms / scale.factor < 10 ? 2 : 1
            )}
            aria-label={`Measured resistance in ${scale.unit}`}
            className="w-16 rounded-[3px] border border-[#2f3846] bg-[#090c11] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#eef2f6] placeholder-[#525d6d] focus:border-[#38bdf8] focus:outline-none"
          />
          <span className="font-mono text-[9.5px] text-[#8d97a6]">{scale.unit}</span>
        </label>
      </div>

      {/* Calibrated 3-zone visual threshold bar: [Fail Low 0–25%] [Pass Band 25–75%] [Fail High 75–100%] */}
      <div className="relative mt-2 h-2.5 w-full overflow-hidden rounded-[3px] border border-[#2a3340] bg-[#0a0e14]">
        {/* Fail-Low zone */}
        <div
          className="absolute inset-y-0 left-0 w-1/4 bg-[#f43f5e]/20"
          title="Below minimum tolerance"
        />
        {/* Pass zone */}
        <div
          className="absolute inset-y-0 left-1/4 w-1/2 border-x border-[#4ade80]/70 bg-[#22c55e]/30"
          title={`Pass band: ${window.formattedRange}`}
        />
        {/* Fail-High zone */}
        <div
          className="absolute inset-y-0 right-0 w-1/4 bg-[#f59e0b]/20"
          title="Above maximum tolerance"
        />
        {/* Nominal center hairline */}
        <div
          className="absolute inset-y-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-[#e2e8f0]/80"
          title={`Nominal: ${window.formattedNominal}`}
        />
        {/* Live measured marker */}
        {evaluation && (
          <div
            className={`absolute top-0 bottom-0 w-1 -translate-x-1/2 transition-transform duration-150 ${
              evaluation.status === 'PASS'
                ? 'bg-[#4ade80] shadow-[0_0_6px_rgba(74,222,128,0.85)]'
                : evaluation.status === 'FAIL_LOW'
                ? 'bg-[#fb7185] shadow-[0_0_6px_rgba(251,113,133,0.85)]'
                : 'bg-[#fbbf24] shadow-[0_0_6px_rgba(251,191,36,0.85)]'
            }`}
            style={{ left: `${evaluation.markerPct}%` }}
          />
        )}
      </div>

      {/* Min / Nominal / Max aligned tabular labels */}
      <div className="mt-1 grid grid-cols-3 font-mono text-[9.5px] tabular-nums">
        <div className="text-left text-[#94a3b8]">
          Min <span className="text-[#cbd5e1]">{window.formattedMin}</span>
        </div>
        <div className="text-center text-[#94a3b8]">
          Nom <span className="font-semibold text-[#4ade80]">{window.formattedNominal}</span>
        </div>
        <div className="text-right text-[#94a3b8]">
          Max <span className="text-[#cbd5e1]">{window.formattedMax}</span>
        </div>
      </div>

      {/* Text-first pass/fail verdict when a measured value is typed */}
      {evaluation && (
        <div
          className={`mt-1.5 font-mono text-[9.5px] font-semibold tabular-nums ${
            evaluation.status === 'PASS'
              ? 'text-[#4ade80]'
              : evaluation.status === 'FAIL_LOW'
              ? 'text-[#fb7185]'
              : 'text-[#fbbf24]'
          }`}
        >
          {evaluation.status === 'PASS' ? '● ' : '▲ '}
          {evaluation.label}
        </div>
      )}
    </div>
  );
};

interface SmdShuntCurrentCalculatorProps {
  shuntOhms: number;
  code: string;
  dropPoints?: SmdShuntVoltageDropPoint[];
}

/**
 * Interactive Ohm's-law Shunt Current Calculator: converts measured mV drop across
 * a decoded current-sense shunt resistor into live Amps and power dissipation (Watts).
 */
export const SmdShuntCurrentCalculator: React.FC<SmdShuntCurrentCalculatorProps> = ({
  shuntOhms,
  code,
  dropPoints,
}) => {
  const defaultMv = useMemo(() => {
    const oneAmpMv = shuntOhms * 1000;
    return oneAmpMv < 10 ? oneAmpMv.toFixed(2) : oneAmpMv.toFixed(1);
  }, [shuntOhms]);

  const [mvInput, setMvInput] = useState(defaultMv);

  useEffect(() => {
    setMvInput(defaultMv);
  }, [defaultMv, code]);

  const calc = useMemo(() => {
    const mv = Number(mvInput);
    if (!mvInput.trim() || !Number.isFinite(mv) || mv < 0) return null;
    return calculateShuntCurrentFromMillivolts(mv, shuntOhms);
  }, [mvInput, shuntOhms]);

  const formattedCurrent = useMemo(() => {
    if (!calc) return '—';
    if (calc.amps < 1) return `${(calc.amps * 1000).toFixed(1)} mA`;
    return `${calc.amps.toFixed(2)} A`;
  }, [calc]);

  const formattedWatts = useMemo(() => {
    if (!calc) return '—';
    if (calc.watts < 0.1) return `${(calc.watts * 1000).toFixed(1)} mW`;
    return `${calc.watts.toFixed(2)} W`;
  }, [calc]);

  return (
    <div className="mt-2 border-t border-white/10 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5 font-instrument-num">
          <span className="font-semibold text-[#eef2f6]">Shunt Current Calculator</span>
          <span aria-hidden="true" className="text-[#566070]">·</span>
          <span className="font-mono tabular-nums text-[#38bdf8]">
            R = {formatOhmsCompact(shuntOhms)}
          </span>
        </div>
        <span className="font-mono text-[9px] text-[#8d97a6]">I = V(mV) / (1000 × R)</span>
      </div>

      <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="flex flex-col gap-0.5">
          <span className="text-[9px] font-medium text-[#8d97a6]">Measured Drop (mV)</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              step="any"
              min="0"
              value={mvInput}
              onChange={(e) => setMvInput(e.target.value)}
              aria-label={`Measured shunt voltage drop in millivolts for ${code}`}
              className="w-full rounded-[3px] border border-[#2f3846] bg-[#090c11] px-2 py-1 font-mono text-[11px] tabular-nums text-[#eef2f6] focus:border-[#38bdf8] focus:outline-none"
            />
            <span className="font-mono text-[9.5px] text-[#8d97a6]">mV</span>
          </div>
        </label>

        <div className="flex flex-col justify-center rounded-[3px] border border-[#26303d] bg-[#0a0e14] px-2 py-1">
          <span className="text-[9px] text-[#8d97a6]">Calculated Current</span>
          <span className="font-mono text-[13px] font-bold tabular-nums text-[#4ade80]">
            {formattedCurrent}
          </span>
        </div>

        <div className="flex flex-col justify-center rounded-[3px] border border-[#26303d] bg-[#0a0e14] px-2 py-1">
          <span className="text-[9px] text-[#8d97a6]">Shunt Power (I²R)</span>
          <span
            className={`font-mono text-[12px] font-semibold tabular-nums ${
              calc && calc.watts > 2 ? 'text-[#fbbf24]' : 'text-[#cbd5e1]'
            }`}
          >
            {formattedWatts}
          </span>
        </div>
      </div>

      {calc && calc.watts > 2 && (
        <div className="mt-1 font-mono text-[9.5px] text-[#fbbf24]">
          ▲ High thermal load ({calc.watts.toFixed(2)} W) — verify pulsed duty cycle vs. shunt wattage rating (typically 1W–3W)
        </div>
      )}

      {dropPoints && dropPoints.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="text-[9px] text-[#8d97a6] mr-0.5">Presets:</span>
          {dropPoints.map((pt) => {
            const mvStr = pt.millivolts < 10 ? pt.millivolts.toFixed(2) : pt.millivolts.toFixed(1);
            const active = mvInput.trim() === mvStr;
            return (
              <button
                key={pt.amps}
                type="button"
                onClick={() => setMvInput(mvStr)}
                className={`whitespace-nowrap shrink-0 rounded-[3px] border px-1.5 py-0.5 font-mono text-[9px] tabular-nums transition cursor-pointer ${
                  active
                    ? 'border-[#38bdf8]/70 bg-[#0c2233] text-[#7dd3fc]'
                    : 'border-[#2b3441] bg-[#0c1016] text-[#94a3b8] hover:text-[#eef2f6]'
                }`}
              >
                {pt.amps}A ({mvStr}mV)
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
