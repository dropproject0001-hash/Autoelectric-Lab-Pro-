/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { InjectedFault, PowerSupplyState } from '../../types/ecu';
import type { CircuitSolution } from '../../utils/circuitSolver';
import {
  BATTERY_OVERVOLTAGE_THRESHOLD_V,
  BATTERY_SAG_THRESHOLD_V,
  DEFAULT_MAX_SESSION_POINTS,
  appendTelemetrySample,
  summarizeBatterySession,
  type BenchTelemetryPoint,
} from '../../utils/benchBatteryTelemetry';
import { RackCornerScrews } from '../HardwareControls';

export interface BatteryHealthTrendCardProps {
  powerSupply: PowerSupplyState;
  circuitSolution: CircuitSolution;
  faults: InjectedFault[];
  defaultExpanded?: boolean;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: BenchTelemetryPoint }>;
}

const SessionTelemetryTooltip: React.FC<ChartTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-lg border border-[#243C5E] bg-[#060C18]/95 px-2.5 py-2 font-mono text-[10px] text-[#EAF3FF] shadow-lg space-y-1">
      <div className="flex items-center justify-between gap-3 border-b border-[#1A2D48] pb-1 text-[#91A4BD]">
        <span>T+{pt.elapsedLabel}</span>
        <span className="tabular-nums">Health {pt.batteryHealthPct}%</span>
      </div>
      <div className="flex items-center justify-between gap-3 tabular-nums">
        <span className="text-[#7EE2FF]">Battery Bus</span>
        <span className="font-bold text-[#EAF3FF]">{pt.batteryVoltageV.toFixed(2)} V</span>
      </div>
      <div className="flex items-center justify-between gap-3 tabular-nums">
        <span className="text-[#FCD34D]">Current Draw</span>
        <span className="font-bold text-[#EAF3FF]">{pt.currentDrawA.toFixed(2)} A</span>
      </div>
      {pt.anomalyLabel && (
        <div className="pt-1 border-t border-[#1A2D48] text-[#FFA8B2] font-semibold">
          ▲ {pt.anomalyLabel}
        </div>
      )}
    </div>
  );
};

export const BatteryHealthTrendCard: React.FC<BatteryHealthTrendCardProps> = ({
  powerSupply,
  circuitSolution,
  faults,
  defaultExpanded = true,
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [isPaused, setIsPaused] = useState(false);

  const sessionStartRef = useRef<number>(Date.now());
  const latestInputsRef = useRef({
    voltageV: powerSupply.isOutputEnabled
      ? (circuitSolution.nodeVoltages['bench-vbat'] ?? powerSupply.voltageSetting)
      : 0,
    currentDrawA: powerSupply.isOutputEnabled ? circuitSolution.supplyCurrentDrawAmps : 0,
    currentLimitA: powerSupply.currentLimit,
    isCurrentTripped: circuitSolution.isSupplyCurrentTripped,
    psuEnabled: powerSupply.isOutputEnabled,
    activeFaultCount: faults.filter((f) => f.faultType !== 'NONE').length,
  });

  const liveVoltageV = powerSupply.isOutputEnabled
    ? (circuitSolution.nodeVoltages['bench-vbat'] ?? powerSupply.voltageSetting)
    : 0;
  const liveCurrentA = powerSupply.isOutputEnabled ? circuitSolution.supplyCurrentDrawAmps : 0;
  const activeFaultCount = faults.filter((f) => f.faultType !== 'NONE').length;

  latestInputsRef.current = {
    voltageV: liveVoltageV,
    currentDrawA: liveCurrentA,
    currentLimitA: powerSupply.currentLimit,
    isCurrentTripped: circuitSolution.isSupplyCurrentTripped,
    psuEnabled: powerSupply.isOutputEnabled,
    activeFaultCount,
  };

  const [samples, setSamples] = useState<BenchTelemetryPoint[]>(() =>
    appendTelemetrySample([], {
      timestampMs: sessionStartRef.current,
      sessionStartMs: sessionStartRef.current,
      voltageV: liveVoltageV,
      currentDrawA: liveCurrentA,
      currentLimitA: powerSupply.currentLimit,
      isCurrentTripped: circuitSolution.isSupplyCurrentTripped,
      psuEnabled: powerSupply.isOutputEnabled,
      activeFaultCount,
    })
  );

  // Record immediately when electrical state changes significantly (PSU toggle, voltage dial, load/fault event)
  const stateSignature = `${powerSupply.isOutputEnabled}|${liveVoltageV.toFixed(2)}|${liveCurrentA.toFixed(2)}|${powerSupply.currentLimit.toFixed(2)}|${circuitSolution.isSupplyCurrentTripped}|${activeFaultCount}`;
  const lastSignatureRef = useRef(stateSignature);

  useEffect(() => {
    if (isPaused) return;
    if (stateSignature === lastSignatureRef.current) return;
    lastSignatureRef.current = stateSignature;

    const current = latestInputsRef.current;
    setSamples((prev) =>
      appendTelemetrySample(
        prev,
        {
          timestampMs: Date.now(),
          sessionStartMs: sessionStartRef.current,
          ...current,
        },
        DEFAULT_MAX_SESSION_POINTS
      )
    );
  }, [stateSignature, isPaused]);

  // Steady session heartbeat (every 2s while active) so trends evolve smoothly across the bench session
  useEffect(() => {
    if (isPaused) return;
    const intervalId = window.setInterval(() => {
      const current = latestInputsRef.current;
      setSamples((prev) =>
        appendTelemetrySample(
          prev,
          {
            timestampMs: Date.now(),
            sessionStartMs: sessionStartRef.current,
            ...current,
          },
          DEFAULT_MAX_SESSION_POINTS
        )
      );
    }, 2000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isPaused]);

  const handleResetSession = useCallback(() => {
    const now = Date.now();
    sessionStartRef.current = now;
    const current = latestInputsRef.current;
    setSamples(
      appendTelemetrySample([], {
        timestampMs: now,
        sessionStartMs: now,
        ...current,
      })
    );
  }, []);

  const summary = useMemo(() => summarizeBatterySession(samples), [samples]);

  const anomalyPoints = useMemo(
    () => samples.filter((pt) => pt.anomalyType !== 'NONE'),
    [samples]
  );

  const currentYAxisMax = useMemo(() => {
    const maxObserved = Math.max(summary.peakCurrentA, powerSupply.currentLimit);
    return Math.max(4, Math.ceil(maxObserved + 1));
  }, [summary.peakCurrentA, powerSupply.currentLimit]);

  const latest = summary.latest;
  const healthStatusMeta = useMemo(() => {
    if (!latest || !latest.psuEnabled) {
      return {
        label: 'PSU Standby',
        toneClass: 'text-[#91A4BD]',
        glyph: '○',
      };
    }
    if (latest.anomalyType === 'OCP_TRIP') {
      return {
        label: 'OCP Trip',
        toneClass: 'text-[#FFA8B2]',
        glyph: '✖',
      };
    }
    if (latest.batteryState === 'VOLTAGE_SAG') {
      return {
        label: `Voltage Sag · ${latest.batteryHealthPct}%`,
        toneClass: 'text-[#FFA8B2]',
        glyph: '▲',
      };
    }
    if (latest.batteryState === 'OVERVOLTAGE') {
      return {
        label: `Overvoltage · ${latest.batteryHealthPct}%`,
        toneClass: 'text-[#FFA8B2]',
        glyph: '▲',
      };
    }
    if (latest.anomalyType === 'CURRENT_SURGE' || latest.anomalyType === 'CURRENT_SPIKE') {
      return {
        label: `Draw Anomaly · ${latest.batteryHealthPct}%`,
        toneClass: 'text-[#FCD34D]',
        glyph: '▲',
      };
    }
    if (latest.batteryState === 'CHARGING') {
      return {
        label: `Charging · ${latest.batteryHealthPct}%`,
        toneClass: 'text-[#20D889]',
        glyph: '●',
      };
    }
    return {
      label: `Nominal · ${latest.batteryHealthPct}%`,
      toneClass: 'text-[#20D889]',
      glyph: '●',
    };
  }, [latest]);

  return (
    <section
      data-testid="battery-health-trend-card"
      aria-label="Session Battery Health and Current Draw Trend"
      className={`relative hud-panel oem-instrument-card rounded-xl border-[#203653] p-3 text-[#EAF3FF] flex flex-col gap-2.5 shrink-0 overflow-hidden ${
        summary.anomalyCount > 0 && latest?.anomalyType !== 'NONE'
          ? 'border-[#F05252]/65'
          : ''
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[#19C8F5]/45 to-transparent"
      />
      <RackCornerScrews />

      {/* Collapsible Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#203653]/80 pb-2 px-1">
        <button
          type="button"
          data-testid="battery-trend-collapse-btn"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer min-h-[34px]"
        >
          <div className="w-7 h-7 rounded-lg bg-[#0D1C33] border border-[#19C8F5]/35 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4 text-[#19C8F5]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-hud font-bold tracking-wider uppercase text-[#EAF3FF] block truncate leading-tight">
              Session Battery &amp; Draw
            </span>
            <span className="text-[9.5px] font-mono text-[#91A4BD] flex items-center gap-1.5 truncate">
              <span className={`font-semibold tabular-nums ${healthStatusMeta.toneClass}`}>
                {healthStatusMeta.glyph} {healthStatusMeta.label}
              </span>
              <span aria-hidden="true">·</span>
              <span
                data-testid="battery-trend-anomaly-count"
                className={`tabular-nums ${
                  summary.anomalyCount > 0 ? 'text-[#FFA8B2] font-semibold' : 'text-[#91A4BD]'
                }`}
              >
                {summary.anomalyCount} {summary.anomalyCount === 1 ? 'anomaly' : 'anomalies'}
              </span>
            </span>
          </div>
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#91A4BD] shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#91A4BD] shrink-0" aria-hidden="true" />
          )}
        </button>

        {isExpanded && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="battery-trend-pause-btn"
              onClick={() => setIsPaused((prev) => !prev)}
              aria-label={isPaused ? 'Resume session telemetry recording' : 'Pause session telemetry recording'}
              title={isPaused ? 'Resume recording' : 'Pause recording'}
              className="hw-btn h-7 px-2 rounded-lg font-mono text-[9.5px] font-semibold inline-flex items-center gap-1 text-[#CFE0F5] cursor-pointer"
            >
              {isPaused ? (
                <>
                  <Play className="w-3 h-3 text-[#20D889]" aria-hidden="true" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3 text-[#FFB020]" aria-hidden="true" />
                  <span>Pause</span>
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="battery-trend-reset-btn"
              onClick={handleResetSession}
              aria-label="Clear session battery trend history"
              title="Reset session history"
              className="hw-btn h-7 w-7 rounded-lg inline-flex items-center justify-center text-[#91A4BD] hover:text-[#EAF3FF] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {isExpanded && (
        <div className="flex flex-col gap-2 font-mono">
          {/* Quiet Inline Session Telemetry Metrics Strip (Zero-Pill) */}
          <div className="grid grid-cols-3 divide-x divide-[#1C2F4C] rounded-lg border border-[#1E3250] bg-[#07101E] py-1.5 text-center">
            <div className="px-1.5">
              <div className="text-[8.5px] uppercase tracking-wider text-[#7D92AE]">Bus Range</div>
              <div className="text-[10.5px] font-bold text-[#7EE2FF] tabular-nums">
                {summary.minVoltageV !== null && summary.maxVoltageV !== null
                  ? `${summary.minVoltageV.toFixed(1)}–${summary.maxVoltageV.toFixed(1)}V`
                  : '0.0V'}
              </div>
            </div>
            <div className="px-1.5">
              <div className="text-[8.5px] uppercase tracking-wider text-[#7D92AE]">Peak Draw</div>
              <div className="text-[10.5px] font-bold text-[#FCD34D] tabular-nums">
                {summary.peakCurrentA.toFixed(2)} A
              </div>
            </div>
            <div className="px-1.5">
              <div className="text-[8.5px] uppercase tracking-wider text-[#7D92AE]">Samples</div>
              <div className="text-[10.5px] font-bold text-[#EAF3FF] tabular-nums">
                {summary.sampleCount}/{DEFAULT_MAX_SESSION_POINTS}
              </div>
            </div>
          </div>

          {/* Dual-Axis Recharts Battery Health & Current Draw Chart */}
          <div
            data-testid="battery-trend-recharts-container"
            className="h-[172px] w-full min-w-0 rounded-lg border border-[#1D314E] bg-[#050B16] px-1 pt-2 pb-1"
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={samples}
                margin={{ top: 6, right: 6, left: -16, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="aelpBatteryVoltGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#19C8F5" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#19C8F5" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#172842" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="elapsedLabel"
                  tick={{ fill: '#7D92AE', fontSize: 9 }}
                  axisLine={{ stroke: '#1E3350' }}
                  tickLine={false}
                  minTickGap={22}
                />
                <YAxis
                  yAxisId="volt"
                  domain={[0, 20]}
                  ticks={[0, 5, 10, 15, 20]}
                  tick={{ fill: '#7EE2FF', fontSize: 9 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${v}V`}
                />
                <YAxis
                  yAxisId="amp"
                  orientation="right"
                  domain={[0, currentYAxisMax]}
                  tick={{ fill: '#FCD34D', fontSize: 9 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${v}A`}
                />
                <Tooltip content={<SessionTelemetryTooltip />} />

                {/* Automotive Battery Threshold Guides */}
                <ReferenceLine
                  yAxisId="volt"
                  y={BATTERY_SAG_THRESHOLD_V}
                  stroke="#F05252"
                  strokeOpacity={0.45}
                  strokeDasharray="3 3"
                />
                <ReferenceLine
                  yAxisId="volt"
                  y={BATTERY_OVERVOLTAGE_THRESHOLD_V}
                  stroke="#F05252"
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                />
                <ReferenceLine
                  yAxisId="amp"
                  y={powerSupply.currentLimit}
                  stroke="#FFB020"
                  strokeOpacity={0.55}
                  strokeDasharray="2 2"
                />

                <Area
                  yAxisId="volt"
                  type="monotone"
                  dataKey="batteryVoltageV"
                  name="Battery Voltage (V)"
                  stroke="#19C8F5"
                  strokeWidth={1.75}
                  fill="url(#aelpBatteryVoltGrad)"
                  isAnimationActive={false}
                  dot={false}
                  activeDot={{ r: 3.5, fill: '#19C8F5', stroke: '#050B16', strokeWidth: 1.5 }}
                />
                <Line
                  yAxisId="amp"
                  type="monotone"
                  dataKey="currentDrawA"
                  name="Current Draw (A)"
                  stroke="#FFB020"
                  strokeWidth={1.8}
                  isAnimationActive={false}
                  dot={false}
                  activeDot={{ r: 3.5, fill: '#FFB020', stroke: '#050B16', strokeWidth: 1.5 }}
                />

                {/* Highlighted Current & Voltage Anomaly Markers */}
                {anomalyPoints.map((pt) => {
                  const isVoltageAnomaly =
                    pt.anomalyType === 'VOLTAGE_SAG' || pt.anomalyType === 'OVERVOLTAGE';
                  return (
                    <ReferenceDot
                      key={pt.id}
                      yAxisId={isVoltageAnomaly ? 'volt' : 'amp'}
                      x={pt.elapsedLabel}
                      y={isVoltageAnomaly ? pt.batteryVoltageV : pt.currentDrawA}
                      r={4}
                      fill={
                        pt.anomalyType === 'OCP_TRIP' || isVoltageAnomaly ? '#F05252' : '#FFB020'
                      }
                      stroke="#FFFFFF"
                      strokeWidth={1}
                    />
                  );
                })}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Series Key + Anomaly Feed */}
          <div className="flex items-center justify-between gap-2 px-0.5 text-[9px] text-[#8DA2BF]">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-2.5 bg-[#19C8F5]" aria-hidden="true" />
                <span>Bus V</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-2.5 bg-[#FFB020]" aria-hidden="true" />
                <span>Draw A</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#F05252]" aria-hidden="true" />
                <span>Anomaly</span>
              </span>
            </div>
            <span className="tabular-nums text-[#7D92AE]">
              OCP {powerSupply.currentLimit.toFixed(1)}A · Sag &lt;{BATTERY_SAG_THRESHOLD_V}V
            </span>
          </div>

          {summary.recentAnomalies.length > 0 ? (
            <div
              data-testid="battery-trend-anomaly-list"
              className="rounded-lg border border-[#F05252]/40 bg-[#1B0C14]/75 px-2 py-1.5 space-y-1 text-[9.5px]"
            >
              {summary.recentAnomalies.slice(0, 2).map((evt) => (
                <div
                  key={evt.id}
                  className="flex items-center justify-between gap-2 text-[#FFC1C8]"
                >
                  <span className="inline-flex items-center gap-1 truncate font-semibold">
                    <AlertTriangle className="w-3 h-3 text-[#F05252] shrink-0" aria-hidden="true" />
                    <span className="truncate">{evt.anomalyLabel}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[#91A4BD]">
                    T+{evt.elapsedLabel}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[9.5px] text-[#7D92AE] px-0.5">
              {isPaused
                ? 'Session recording paused — click Resume to continue logging.'
                : 'No battery sag or current draw anomalies detected in this session.'}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
