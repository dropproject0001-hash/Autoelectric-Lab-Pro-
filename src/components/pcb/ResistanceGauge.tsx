/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState, useEffect } from 'react';
import type { SmdResistanceWindow } from '../../services/pcb/smdComponentDecoder';

interface ResistanceGaugeProps {
  window: SmdResistanceWindow;
}

function getDisplayScale(nominalOhms: number): { unit: string; factor: number } {
  if (nominalOhms < 1) return { unit: 'mΩ', factor: 1e-3 };
  if (nominalOhms < 1000) return { unit: 'Ω', factor: 1 };
  if (nominalOhms < 1_000_000) return { unit: 'kΩ', factor: 1e3 };
  return { unit: 'MΩ', factor: 1e6 };
}

function getToleranceColorStyle(tolerancePercent: number): {
  badgeBg: string;
  badgeText: string;
  barColor: string;
  label: string;
} {
  if (tolerancePercent <= 1) {
    return {
      badgeBg: 'bg-[#22c55e]/20 border-[#22c55e]/50',
      badgeText: 'text-[#4ade80]',
      barColor: '#22c55e',
      label: '±1% (Precision / Green)',
    };
  }
  if (tolerancePercent <= 2) {
    return {
      badgeBg: 'bg-[#3b82f6]/20 border-[#3b82f6]/50',
      badgeText: 'text-[#60a5fa]',
      barColor: '#3b82f6',
      label: '±2% (Blue)',
    };
  }
  if (tolerancePercent <= 5) {
    return {
      badgeBg: 'bg-[#f59e0b]/20 border-[#f59e0b]/50',
      badgeText: 'text-[#fbbf24]',
      barColor: '#f59e0b',
      label: '±5% (Standard Amber)',
    };
  }
  return {
    badgeBg: 'bg-[#64748b]/20 border-[#64748b]/50',
    badgeText: 'text-[#94a3b8]',
    barColor: '#64748b',
    label: `±${tolerancePercent}% (Slate)`,
  };
}

/**
 * ResistanceGauge component rendering a visual bar showing the decoded resistance value
 * with color-coded tolerance ranges (±1% Green, ±2% Blue, ±5% Amber, ±10% Slate)
 * and interactive DMM verification input.
 */
export const ResistanceGauge: React.FC<ResistanceGaugeProps> = ({ window }) => {
  const scale = useMemo(() => getDisplayScale(window.nominalOhms), [window.nominalOhms]);
  const [measuredInput, setMeasuredInput] = useState('');
  const tolStyle = useMemo(() => getToleranceColorStyle(window.tolerancePercent), [window.tolerancePercent]);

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

    const halfBand = window.maxOhms - window.nominalOhms;
    const normalized = halfBand > 0 ? (measuredOhms - window.nominalOhms) / halfBand : 0;
    const clampedPos = Math.max(2, Math.min(98, 50 + normalized * 25));

    let status: 'PASS' | 'FAIL_LOW' | 'FAIL_HIGH' = 'PASS';
    let label = `PASS (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(2)}%)`;
    if (measuredOhms < window.minOhms) {
      status = 'FAIL_LOW';
      label = `LOW (${deltaPct.toFixed(1)}% · parallel path / short)`;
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
          <span className="font-semibold text-[#eef2f6]">Resistance DMM Gauge</span>
          <span aria-hidden="true" className="text-[#566070]">·</span>
          <span className={`rounded px-1 py-0.2 font-mono text-[9.5px] border ${tolStyle.badgeBg} ${tolStyle.badgeText}`}>
            {tolStyle.label}
          </span>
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

      {/* Visual Bar */}
      <div className="relative mt-2 h-2.5 w-full overflow-hidden rounded-[3px] border border-[#2a3340] bg-[#0a0e14]">
        <div className="absolute inset-y-0 left-0 w-1/4 bg-[#f43f5e]/20" title="Below minimum tolerance" />
        <div
          className="absolute inset-y-0 left-1/4 w-1/2 border-x border-white/30 bg-opacity-30"
          style={{ backgroundColor: `${tolStyle.barColor}33` }}
          title={`Pass band: ${window.formattedRange}`}
        />
        <div className="absolute inset-y-0 right-0 w-1/4 bg-[#f59e0b]/20" title="Above maximum tolerance" />
        <div className="absolute inset-y-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-[#e2e8f0]/80" title={`Nominal: ${window.formattedNominal}`} />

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
