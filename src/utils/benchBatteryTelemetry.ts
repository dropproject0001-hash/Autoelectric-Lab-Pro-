/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type BatteryHealthState =
  | 'STANDBY'
  | 'NOMINAL'
  | 'CHARGING'
  | 'VOLTAGE_SAG'
  | 'OVERVOLTAGE';

export type CurrentAnomalyType =
  | 'NONE'
  | 'OCP_TRIP'
  | 'CURRENT_SURGE'
  | 'CURRENT_SPIKE'
  | 'VOLTAGE_SAG'
  | 'OVERVOLTAGE';

export interface BenchTelemetryPoint {
  id: string;
  seq: number;
  timestampMs: number;
  elapsedSec: number;
  elapsedLabel: string;
  batteryVoltageV: number;
  currentDrawA: number;
  currentLimitA: number;
  psuEnabled: boolean;
  batteryHealthPct: number;
  batteryState: BatteryHealthState;
  anomalyType: CurrentAnomalyType;
  anomalyLabel: string | null;
  activeFaultCount: number;
}

export interface TelemetrySampleInput {
  timestampMs: number;
  sessionStartMs: number;
  voltageV: number;
  currentDrawA: number;
  currentLimitA: number;
  isCurrentTripped: boolean;
  psuEnabled: boolean;
  activeFaultCount: number;
}

export interface BatteryHealthAssessment {
  healthPct: number;
  state: BatteryHealthState;
  label: string;
}

export interface AnomalyClassification {
  type: CurrentAnomalyType;
  label: string | null;
}

export interface BatterySessionSummary {
  sampleCount: number;
  latest: BenchTelemetryPoint | null;
  minVoltageV: number | null;
  maxVoltageV: number | null;
  peakCurrentA: number;
  anomalyCount: number;
  recentAnomalies: BenchTelemetryPoint[];
}

export const BATTERY_SAG_THRESHOLD_V = 11.4;
export const BATTERY_OVERVOLTAGE_THRESHOLD_V = 15.2;
export const CURRENT_SURGE_RATIO = 0.85;
export const CURRENT_SPIKE_DELTA_A = 0.6;
export const DEFAULT_MAX_SESSION_POINTS = 90;

export function formatElapsedTime(elapsedSec: number): string {
  const safeSec = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Evaluates 12V automotive bench battery health state & percentage from live supply voltage.
 */
export function evaluateBatteryHealth(
  voltageV: number,
  psuEnabled: boolean
): BatteryHealthAssessment {
  const safeV = Number.isFinite(voltageV) ? Math.max(0, voltageV) : 0;

  if (!psuEnabled || safeV < 0.2) {
    return {
      healthPct: 0,
      state: 'STANDBY',
      label: 'PSU Standby',
    };
  }

  if (safeV > BATTERY_OVERVOLTAGE_THRESHOLD_V) {
    // Overcharging / regulator runaway degrades battery health rating
    const penalty = Math.min(60, Math.round((safeV - BATTERY_OVERVOLTAGE_THRESHOLD_V) * 18));
    return {
      healthPct: Math.max(20, 82 - penalty),
      state: 'OVERVOLTAGE',
      label: 'Overvoltage',
    };
  }

  if (safeV < BATTERY_SAG_THRESHOLD_V) {
    const sagPct = Math.round(Math.max(5, Math.min(58, ((safeV - 8.5) / (BATTERY_SAG_THRESHOLD_V - 8.5)) * 58)));
    return {
      healthPct: sagPct,
      state: 'VOLTAGE_SAG',
      label: 'Voltage Sag',
    };
  }

  if (safeV >= 13.5 && safeV <= 14.8) {
    return {
      healthPct: 98,
      state: 'CHARGING',
      label: 'Charging Band',
    };
  }

  // Healthy resting/running 11.4V..13.5V or 14.8V..15.2V
  const normalized = Math.min(1, Math.max(0, (safeV - BATTERY_SAG_THRESHOLD_V) / (12.6 - BATTERY_SAG_THRESHOLD_V)));
  const healthPct = Math.round(62 + normalized * 34);
  return {
    healthPct: Math.min(96, healthPct),
    state: 'NOMINAL',
    label: 'Nominal',
  };
}

/**
 * Deterministically classifies bench current draw & voltage anomalies in severity order.
 */
export function classifyTelemetryAnomaly(params: {
  voltageV: number;
  currentDrawA: number;
  currentLimitA: number;
  isCurrentTripped: boolean;
  psuEnabled: boolean;
  previousCurrentA: number | null;
}): AnomalyClassification {
  const {
    voltageV,
    currentDrawA,
    currentLimitA,
    isCurrentTripped,
    psuEnabled,
    previousCurrentA,
  } = params;

  if (!psuEnabled) {
    return { type: 'NONE', label: null };
  }

  if (isCurrentTripped) {
    return { type: 'OCP_TRIP', label: 'OCP Trip' };
  }

  if (voltageV > BATTERY_OVERVOLTAGE_THRESHOLD_V) {
    return { type: 'OVERVOLTAGE', label: `Overvoltage (${voltageV.toFixed(1)}V)` };
  }

  if (voltageV > 0.2 && voltageV < BATTERY_SAG_THRESHOLD_V) {
    return { type: 'VOLTAGE_SAG', label: `Voltage Sag (${voltageV.toFixed(1)}V)` };
  }

  if (currentLimitA > 0 && currentDrawA >= currentLimitA * CURRENT_SURGE_RATIO) {
    return {
      type: 'CURRENT_SURGE',
      label: `High Draw (${currentDrawA.toFixed(2)}A)`,
    };
  }

  if (
    previousCurrentA !== null &&
    Math.abs(currentDrawA - previousCurrentA) >= CURRENT_SPIKE_DELTA_A &&
    currentDrawA > previousCurrentA
  ) {
    return {
      type: 'CURRENT_SPIKE',
      label: `Draw Spike (+${(currentDrawA - previousCurrentA).toFixed(2)}A)`,
    };
  }

  return { type: 'NONE', label: null };
}

/**
 * Appends a live bench sample to a bounded session ring buffer.
 */
export function appendTelemetrySample(
  buffer: readonly BenchTelemetryPoint[],
  input: TelemetrySampleInput,
  maxPoints = DEFAULT_MAX_SESSION_POINTS
): BenchTelemetryPoint[] {
  const prevPoint = buffer.length > 0 ? buffer[buffer.length - 1] : null;
  const seq = prevPoint ? prevPoint.seq + 1 : 1;
  const elapsedSec = Math.max(0, (input.timestampMs - input.sessionStartMs) / 1000);

  const safeVoltage = input.psuEnabled ? Number(Math.max(0, input.voltageV).toFixed(2)) : 0;
  const safeCurrent = input.psuEnabled ? Number(Math.max(0, input.currentDrawA).toFixed(2)) : 0;
  const safeLimit = Number(Math.max(0.2, input.currentLimitA).toFixed(2));

  const health = evaluateBatteryHealth(safeVoltage, input.psuEnabled);
  const anomaly = classifyTelemetryAnomaly({
    voltageV: safeVoltage,
    currentDrawA: safeCurrent,
    currentLimitA: safeLimit,
    isCurrentTripped: input.isCurrentTripped,
    psuEnabled: input.psuEnabled,
    previousCurrentA: prevPoint && prevPoint.psuEnabled ? prevPoint.currentDrawA : null,
  });

  const nextPoint: BenchTelemetryPoint = {
    id: `bt-${seq}-${input.timestampMs}`,
    seq,
    timestampMs: input.timestampMs,
    elapsedSec: Number(elapsedSec.toFixed(1)),
    elapsedLabel: formatElapsedTime(elapsedSec),
    batteryVoltageV: safeVoltage,
    currentDrawA: safeCurrent,
    currentLimitA: safeLimit,
    psuEnabled: input.psuEnabled,
    batteryHealthPct: health.healthPct,
    batteryState: health.state,
    anomalyType: anomaly.type,
    anomalyLabel: anomaly.label,
    activeFaultCount: input.activeFaultCount,
  };

  const nextBuffer = [...buffer, nextPoint];
  if (nextBuffer.length > maxPoints) {
    return nextBuffer.slice(nextBuffer.length - maxPoints);
  }
  return nextBuffer;
}

export function summarizeBatterySession(
  points: readonly BenchTelemetryPoint[]
): BatterySessionSummary {
  if (points.length === 0) {
    return {
      sampleCount: 0,
      latest: null,
      minVoltageV: null,
      maxVoltageV: null,
      peakCurrentA: 0,
      anomalyCount: 0,
      recentAnomalies: [],
    };
  }

  let minVoltageV: number | null = null;
  let maxVoltageV: number | null = null;
  let peakCurrentA = 0;
  const anomalies: BenchTelemetryPoint[] = [];

  for (const pt of points) {
    if (pt.psuEnabled) {
      if (minVoltageV === null || pt.batteryVoltageV < minVoltageV) {
        minVoltageV = pt.batteryVoltageV;
      }
      if (maxVoltageV === null || pt.batteryVoltageV > maxVoltageV) {
        maxVoltageV = pt.batteryVoltageV;
      }
      if (pt.currentDrawA > peakCurrentA) {
        peakCurrentA = pt.currentDrawA;
      }
    }
    if (pt.anomalyType !== 'NONE') {
      anomalies.push(pt);
    }
  }

  return {
    sampleCount: points.length,
    latest: points[points.length - 1],
    minVoltageV,
    maxVoltageV,
    peakCurrentA: Number(peakCurrentA.toFixed(2)),
    anomalyCount: anomalies.length,
    recentAnomalies: anomalies.slice(-4).reverse(),
  };
}
