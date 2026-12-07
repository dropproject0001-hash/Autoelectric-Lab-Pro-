/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendTelemetrySample,
  classifyTelemetryAnomaly,
  evaluateBatteryHealth,
  summarizeBatterySession,
  type BenchTelemetryPoint,
} from './benchBatteryTelemetry';

test('evaluateBatteryHealth distinguishes standby, nominal, charging, sag, and overvoltage', () => {
  assert.equal(evaluateBatteryHealth(0, false).state, 'STANDBY');
  assert.equal(evaluateBatteryHealth(12.6, true).state, 'NOMINAL');
  assert.equal(evaluateBatteryHealth(14.2, true).state, 'CHARGING');
  assert.equal(evaluateBatteryHealth(10.6, true).state, 'VOLTAGE_SAG');
  assert.equal(evaluateBatteryHealth(16.4, true).state, 'OVERVOLTAGE');
});

test('classifyTelemetryAnomaly prioritizes OCP trip, overvoltage, sag, surge, and draw spikes', () => {
  const ocp = classifyTelemetryAnomaly({
    voltageV: 12.6,
    currentDrawA: 3.2,
    currentLimitA: 3.0,
    isCurrentTripped: true,
    psuEnabled: true,
    previousCurrentA: 0.4,
  });
  assert.equal(ocp.type, 'OCP_TRIP');

  const surge = classifyTelemetryAnomaly({
    voltageV: 12.6,
    currentDrawA: 2.7,
    currentLimitA: 3.0,
    isCurrentTripped: false,
    psuEnabled: true,
    previousCurrentA: 2.5,
  });
  assert.equal(surge.type, 'CURRENT_SURGE');

  const spike = classifyTelemetryAnomaly({
    voltageV: 12.6,
    currentDrawA: 1.4,
    currentLimitA: 3.0,
    isCurrentTripped: false,
    psuEnabled: true,
    previousCurrentA: 0.5,
  });
  assert.equal(spike.type, 'CURRENT_SPIKE');

  const normal = classifyTelemetryAnomaly({
    voltageV: 12.6,
    currentDrawA: 0.55,
    currentLimitA: 3.0,
    isCurrentTripped: false,
    psuEnabled: true,
    previousCurrentA: 0.5,
  });
  assert.equal(normal.type, 'NONE');
});

test('appendTelemetrySample enforces bounded ring buffer and summarizes session anomalies', () => {
  let buffer: BenchTelemetryPoint[] = [];
  const startMs = 1_700_000_000_000;

  for (let i = 0; i < 12; i += 1) {
    buffer = appendTelemetrySample(
      buffer,
      {
        timestampMs: startMs + i * 1000,
        sessionStartMs: startMs,
        voltageV: i === 6 ? 10.8 : 12.6,
        currentDrawA: i === 9 ? 2.8 : 0.45,
        currentLimitA: 3.0,
        isCurrentTripped: i === 10,
        psuEnabled: true,
        activeFaultCount: i >= 9 ? 1 : 0,
      },
      10
    );
  }

  assert.equal(buffer.length, 10);
  const summary = summarizeBatterySession(buffer);
  assert.equal(summary.sampleCount, 10);
  assert.equal(summary.minVoltageV, 10.8);
  assert.equal(summary.maxVoltageV, 12.6);
  assert.equal(summary.peakCurrentA, 2.8);
  assert.equal(summary.anomalyCount, 3);
  assert.equal(summary.recentAnomalies[0].anomalyType, 'OCP_TRIP');
});
