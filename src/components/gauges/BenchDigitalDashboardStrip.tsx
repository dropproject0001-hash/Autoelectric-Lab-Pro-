/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  RotateCcw,
  Zap,
} from 'lucide-react';
import type { InjectedFault, PowerSupplyState } from '../../types/ecu';
import type { CircuitSolution } from '../../utils/circuitSolver';
import type { RpmEmulatorState } from '../../utils/vehicleEcuRegistry';
import type { GaugeTelemetrySnapshot } from '../../simulation/telemetry/telemetryTypes';
import { SignalGenerator } from '../../simulation/signals/SignalGenerator';

export interface BenchMeasurementHistoryEntry {
  id: string;
  timestamp: string;
  supplyV: string;
  currentA: string;
  freqHz: string;
  tempC: string;
  verdict: 'PASS' | 'WARN' | 'FAULT' | 'IDLE';
  note: string;
}

export interface BenchDigitalDashboardStripProps {
  powerSupply: PowerSupplyState;
  circuitSolution: CircuitSolution;
  telemetry: GaugeTelemetrySnapshot;
  rpmEmulator: RpmEmulatorState;
  faults: InjectedFault[];
}

export const BenchDigitalDashboardStrip: React.FC<BenchDigitalDashboardStripProps> = ({
  powerSupply,
  circuitSolution,
  telemetry,
  rpmEmulator,
  faults,
}) => {
  const [waveChannel, setWaveChannel] = useState<'CKP' | 'INJ' | 'CAN'>('CKP');
  const [history, setHistory] = useState<BenchMeasurementHistoryEntry[]>([]);

  const isEnergized = powerSupply.isOutputEnabled;
  const activeDtcs = circuitSolution.activeDTCs || [];
  const activeFaultCount = faults.filter((f) => f.faultType !== 'NONE').length;

  // Deterministic CKP 60-2 signal frequency (58 active teeth per crank revolution)
  const signalFreqHz = useMemo(() => {
    if (!isEnergized || !rpmEmulator.isActive || rpmEmulator.ckpSignalLost) return 0;
    return Math.round((rpmEmulator.rpm / 60) * 58);
  }, [isEnergized, rpmEmulator.isActive, rpmEmulator.ckpSignalLost, rpmEmulator.rpm]);

  // Overall Bench Test Status Evaluation
  const testResultSummary = useMemo(() => {
    if (!isEnergized) {
      return {
        verdict: 'IDLE' as const,
        label: 'IDLE · NO ACTIVE TEST',
        detail: 'Enable KL30 bench supply to begin simulated electrical & signal verification.',
        badgeClass: 'border-[#334663] bg-[#0B1220] text-[#91A4BD]',
      };
    }
    if (circuitSolution.isSupplyCurrentTripped || rpmEmulator.ckpSignalLost) {
      return {
        verdict: 'FAULT' as const,
        label: circuitSolution.isSupplyCurrentTripped ? 'FAULT · PSU OCP TRIPPED' : 'FAULT · CKP SYNC LOST',
        detail: circuitSolution.isSupplyCurrentTripped
          ? 'Bench load exceeded current limit — inspect shorted rail or TVS diode.'
          : 'Crankshaft VR 60-2 sync pulse missing (DTC P0335).',
        badgeClass: 'border-[#F05252]/65 bg-[#260D14] text-[#FFA8B2]',
      };
    }
    if (activeDtcs.length > 0 || activeFaultCount > 0) {
      return {
        verdict: 'WARN' as const,
        label: `DIAGNOSTIC EVENT · ${activeDtcs.length} DTC / ${activeFaultCount} FAULT`,
        detail:
          activeDtcs.length > 0
            ? `Active ECU trouble codes: ${activeDtcs.map((d) => d.code).join(', ')}`
            : `${activeFaultCount} injected circuit fault(s) active on harness.`,
        badgeClass: 'border-[#F59E0B]/60 bg-[#261B09] text-[#FCD34D]',
      };
    }
    return {
      verdict: 'PASS' as const,
      label: 'PASS · RAILS & SIGNALS NOMINAL',
      detail: 'KL30, 5.0V VREF, SGND, and simulated sensor channels within OEM tolerance.',
      badgeClass: 'border-[#20D889]/55 bg-[#0A2319] text-[#86EFAC]',
    };
  }, [isEnergized, circuitSolution.isSupplyCurrentTripped, rpmEmulator.ckpSignalLost, activeDtcs, activeFaultCount]);

  // Live Simulated Mini Waveform SVG Path (driven strictly by real SignalGenerator)
  const miniWaveformPath = useMemo(() => {
    const w = 240;
    const h = 48;
    if (!isEnergized) {
      return `M 0 ${(h / 2).toFixed(1)} L ${w} ${(h / 2).toFixed(1)}`;
    }
    const pts: string[] = [];
    const samples = 80;
    const rpm = Math.max(600, rpmEmulator.rpm || 850);
    for (let i = 0; i <= samples; i++) {
      const x = (i / samples) * w;
      const tSec = (i / samples) * 0.025;
      let yNorm = 0.5;
      if (waveChannel === 'CKP') {
        const v = SignalGenerator.getCrankshaftVrSignal(
          tSec,
          rpm,
          Boolean(rpmEmulator.ckpSignalLost || !rpmEmulator.isActive)
        );
        yNorm = 0.5 - Math.max(-0.44, Math.min(0.44, v / 14));
      } else if (waveChannel === 'INJ') {
        const v = rpmEmulator.isActive
          ? SignalGenerator.getInjectorWaveform(tSec, false, powerSupply.voltageSetting, rpm)
          : powerSupply.voltageSetting;
        yNorm = 0.85 - Math.max(0, Math.min(0.78, (v / 65) * 0.78));
      } else {
        const canSig = SignalGenerator.getCanBusSignals(tSec, false);
        yNorm = 0.5 - (canSig.canHigh - 2.5) * 0.28;
      }
      const y = Math.max(4, Math.min(h - 4, yNorm * h));
      pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [
    isEnergized,
    waveChannel,
    rpmEmulator.rpm,
    rpmEmulator.ckpSignalLost,
    rpmEmulator.isActive,
    powerSupply.voltageSetting,
  ]);

  const handleLogMeasurementSnapshot = () => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const vStr = isEnergized && telemetry.supplyVoltageV !== null
      ? `${telemetry.supplyVoltageV.toFixed(2)}V`
      : '0.00V';
    const iStr = isEnergized
      ? `${circuitSolution.supplyCurrentDrawAmps.toFixed(2)}A`
      : '0.00A';
    const fStr = `${signalFreqHz}Hz`;
    const tStr = isEnergized && telemetry.coolantTempC !== null
      ? `${telemetry.coolantTempC.toFixed(0)}°C`
      : '—';
    const dmmSummary = `${circuitSolution.multimeterReading.display} ${circuitSolution.multimeterReading.unit}`.trim();

    const entry: BenchMeasurementHistoryEntry = {
      id: `snap-${Date.now()}`,
      timestamp: timeStr,
      supplyV: vStr,
      currentA: iStr,
      freqHz: fStr,
      tempC: tStr,
      verdict: testResultSummary.verdict,
      note: `DMM: ${dmmSummary}`,
    };
    setHistory((prev) => [entry, ...prev.slice(0, 5)]);
  };

  return (
    <div className="space-y-2 font-mono text-[10.5px]" data-testid="bench-digital-dashboard-strip">
      {/* 1. Test Result & Diagnostic Event Indicator Banner */}
      <div className={`rounded-lg border px-2.5 py-2 ${testResultSummary.badgeClass}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 font-bold uppercase tracking-wider text-[10px]">
            {testResultSummary.verdict === 'PASS' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#20D889]" />
            ) : testResultSummary.verdict === 'IDLE' ? (
              <Zap className="h-3.5 w-3.5 shrink-0 text-[#91A4BD]" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{testResultSummary.label}</span>
          </div>
          <span className="shrink-0 rounded border border-current/30 px-1.5 py-0.5 text-[8.5px] font-bold uppercase">
            {isEnergized ? 'SIMULATED' : 'IDLE'}
          </span>
        </div>
        <div className="mt-1 text-[9.5px] opacity-90 leading-snug">{testResultSummary.detail}</div>
      </div>

      {/* 2. Live Signal Frequency & Waveform Preview Strip */}
      <div className="aelp-alloy-subpanel rounded-lg p-2">
        <div className="flex items-center justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Activity className="h-3.5 w-3.5 text-[#19C8F5] shrink-0" />
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#EAF3FF] truncate">
              Signal Monitor · {signalFreqHz} Hz
            </span>
          </div>
          <div className="inline-flex rounded border border-[#203653] bg-[#050A12] overflow-hidden">
            {(['CKP', 'INJ', 'CAN'] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setWaveChannel(ch)}
                className={`px-1.5 py-0.5 text-[8.5px] font-bold uppercase cursor-pointer ${
                  waveChannel === ch
                    ? 'bg-[#19C8F5]/20 text-[#19C8F5]'
                    : 'text-[#8899B0] hover:text-white'
                }`}
              >
                {ch}
              </button>
            ))}
          </div>
        </div>

        <div className="relative h-[48px] w-full overflow-hidden rounded border border-[#1E2F47] bg-[#04070D]">
          <svg viewBox="0 0 240 48" preserveAspectRatio="none" className="h-full w-full block">
            <line x1="0" y1="24" x2="240" y2="24" stroke="#132236" strokeWidth="1" strokeDasharray="3 3" />
            <path
              d={miniWaveformPath}
              fill="none"
              stroke={!isEnergized ? '#475569' : testResultSummary.verdict === 'FAULT' ? '#F05252' : '#20D889'}
              strokeWidth="1.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {!isEnergized && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[8.5px] uppercase tracking-wider text-[#64748B]">
              Bench Idle · 0.00V
            </span>
          )}
        </div>
      </div>

      {/* 3. Rolling Measurement History & Test Result Log */}
      <div className="aelp-alloy-subpanel rounded-lg p-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ClipboardList className="h-3.5 w-3.5 text-[#19C8F5]" />
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#EAF3FF]">
              Measurement History ({history.length})
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleLogMeasurementSnapshot}
              className="inline-flex items-center gap-1 rounded border border-[#19C8F5]/45 bg-[#0D2036] px-2 py-0.5 text-[9px] font-bold text-[#EAF3FF] hover:border-[#19C8F5] cursor-pointer"
            >
              <Plus className="h-2.5 w-2.5 text-[#19C8F5]" />
              <span>Log Reading</span>
            </button>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                title="Clear measurement history"
                className="rounded border border-[#203653] bg-[#08101C] p-1 text-[#91A4BD] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>

        {history.length === 0 ? (
          <div className="mt-1.5 text-[9.5px] text-[#7D90AA]">
            Click <strong>Log Reading</strong> to record timestamped simulated voltage, current, frequency, and DMM test results.
          </div>
        ) : (
          <div className="mt-1.5 max-h-[112px] space-y-1 overflow-y-auto pr-0.5 tabular-nums">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-1.5 rounded border border-[#1A2940] bg-[#060B14] px-2 py-1 text-[9px]"
              >
                <span className="text-[#8899B0] shrink-0">{item.timestamp}</span>
                <span className="text-[#EAF3FF] font-semibold truncate">
                  {item.supplyV} · {item.currentA} · {item.freqHz} · {item.note}
                </span>
                <span
                  className={`shrink-0 font-bold ${
                    item.verdict === 'PASS'
                      ? 'text-[#20D889]'
                      : item.verdict === 'FAULT'
                      ? 'text-[#F05252]'
                      : item.verdict === 'WARN'
                      ? 'text-[#F59E0B]'
                      : 'text-[#91A4BD]'
                  }`}
                >
                  {item.verdict}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
