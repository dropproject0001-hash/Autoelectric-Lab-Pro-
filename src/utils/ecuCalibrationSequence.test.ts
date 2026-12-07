/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ECU_CALIBRATION_EVENT_STEPS,
  ECU_CALIBRATION_STAGES,
  buildCalibrationSnapshot,
  computeCalibrationFaultBadge,
  createEcuCalibrationEventBus,
  evaluateSensorHandshakeChecks,
  type CalibrationScheduler,
  type EcuCalibrationProgressEvent,
} from './ecuCalibrationSequence';

function createManualScheduler() {
  let nowMs = 1_760_000_000_000;
  let nextId = 1;
  const tasks = new Map<number, { dueAt: number; fn: () => void }>();

  const scheduler: CalibrationScheduler = {
    setTimeout: (fn, ms) => {
      const id = nextId++;
      tasks.set(id, { dueAt: nowMs + ms, fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (handle) => {
      tasks.delete(handle as unknown as number);
    },
    now: () => nowMs,
  };

  const flushAll = () => {
    while (tasks.size > 0) {
      let earliestId = -1;
      let earliestDue = Infinity;
      for (const [id, task] of tasks.entries()) {
        if (task.dueAt < earliestDue) {
          earliestDue = task.dueAt;
          earliestId = id;
        }
      }
      if (earliestId === -1) break;
      const nextTask = tasks.get(earliestId)!;
      tasks.delete(earliestId);
      nowMs = nextTask.dueAt;
      nextTask.fn();
    }
  };

  const advanceBy = (deltaMs: number) => {
    const target = nowMs + deltaMs;
    while (true) {
      let earliestId = -1;
      let earliestDue = Infinity;
      for (const [id, task] of tasks.entries()) {
        if (task.dueAt <= target && task.dueAt < earliestDue) {
          earliestDue = task.dueAt;
          earliestId = id;
        }
      }
      if (earliestId === -1) break;
      const nextTask = tasks.get(earliestId)!;
      tasks.delete(earliestId);
      nowMs = nextTask.dueAt;
      nextTask.fn();
    }
    nowMs = target;
  };

  return { scheduler, flushAll, advanceBy };
}

test('calibration stages and granular event steps progress monotonically to 100%', () => {
  assert.equal(ECU_CALIBRATION_STAGES.length, 5);
  let prev = 0;
  for (const stage of ECU_CALIBRATION_STAGES) {
    assert.ok(stage.targetPercent > prev, `Expected ${stage.targetPercent} > ${prev}`);
    prev = stage.targetPercent;
  }
  assert.equal(ECU_CALIBRATION_STAGES[ECU_CALIBRATION_STAGES.length - 1].targetPercent, 100);

  let prevStepPct = 0;
  for (const step of ECU_CALIBRATION_EVENT_STEPS) {
    assert.ok(step.progressPercent > prevStepPct, `Expected step ${step.progressPercent} > ${prevStepPct}`);
    prevStepPct = step.progressPercent;
  }
  assert.equal(
    ECU_CALIBRATION_EVENT_STEPS[ECU_CALIBRATION_EVENT_STEPS.length - 1].progressPercent,
    100
  );
});

test('event bus emits granular real-time progress events through all 5 sensor handshakes to 100%', () => {
  const { scheduler, flushAll } = createManualScheduler();
  const bus = createEcuCalibrationEventBus(scheduler);
  const events: EcuCalibrationProgressEvent[] = [];
  bus.subscribe((ev) => events.push(ev));

  const runId = bus.startCalibrationRun({
    scopeKey: 'bench-test',
    profileKey: 'toyota|Hilux|1gd',
    profileLabel: 'Toyota · Hilux Revo',
    ecuLabel: 'Denso 1GD-FTV',
    getBenchState: () => ({ isPowerOn: true, ckpSignalLost: false, faults: [] }),
  });

  // Initial STARTED event fires synchronously
  assert.equal(events.length, 1);
  assert.equal(events[0].runId, runId);
  assert.equal(events[0].eventType, 'STARTED');
  assert.equal(events[0].snapshot.progressPercent, ECU_CALIBRATION_EVENT_STEPS[0].progressPercent);

  flushAll();

  assert.equal(events.length, ECU_CALIBRATION_EVENT_STEPS.length);
  const sensorEvents = events.filter((e) => e.eventType === 'SENSOR_HANDSHAKE');
  assert.deepEqual(
    sensorEvents.map((e) => e.snapshot.activeSensorId),
    ['CKP', 'CMP', 'MAP', 'TPS', 'ECT']
  );

  const finalEvent = events[events.length - 1];
  assert.equal(finalEvent.eventType, 'COMPLETED');
  assert.equal(finalEvent.snapshot.progressPercent, 100);
  assert.equal(finalEvent.snapshot.overallStatus, 'VERIFIED');
  assert.equal(finalEvent.faultBadge.tone, 'emerald');
});

test('starting a new profile switch cancels in-flight run and prevents stale events', () => {
  const { scheduler, advanceBy, flushAll } = createManualScheduler();
  const bus = createEcuCalibrationEventBus(scheduler);
  const events: EcuCalibrationProgressEvent[] = [];
  bus.subscribe((ev) => events.push(ev));

  const run1 = bus.startCalibrationRun({
    scopeKey: 'bench-switch',
    profileKey: 'toyota|Vios|1nz',
    profileLabel: 'Toyota · Vios',
    ecuLabel: 'Denso 1NZ-FE',
    getBenchState: () => ({ isPowerOn: true }),
  });

  advanceBy(150);
  const run2 = bus.startCalibrationRun({
    scopeKey: 'bench-switch',
    profileKey: 'honda|Civic|r18',
    profileLabel: 'Honda · Civic FD',
    ecuLabel: 'Keihin R18A',
    getBenchState: () => ({ isPowerOn: true }),
  });

  assert.notEqual(run1, run2);
  flushAll();

  const cancelEv = events.find((e) => e.eventType === 'CANCELLED');
  assert.ok(cancelEv, 'Expected first run to emit CANCELLED upon superseding profile switch');
  assert.equal(cancelEv.runId, run1);

  const completedEvents = events.filter((e) => e.eventType === 'COMPLETED');
  assert.equal(completedEvents.length, 1);
  assert.equal(completedEvents[0].runId, run2);
  assert.equal(completedEvents[0].profileKey, 'honda|Civic|r18');
});

test('completes to 100% with amber PSU Standby badge when bench power is off', () => {
  const snap = buildCalibrationSnapshot({
    stageIndex: ECU_CALIBRATION_STAGES.length - 1,
    profileLabel: 'Toyota · Hilux Revo',
    ecuLabel: 'Denso 1GD-FTV',
    isPowerOn: false,
    faults: [],
  });
  const badge = computeCalibrationFaultBadge(snap);

  assert.equal(snap.progressPercent, 100);
  assert.equal(snap.overallStatus, 'STANDBY');
  assert.equal(badge.tone, 'amber');
  assert.match(badge.label, /standby/i);
  assert.equal(snap.verifiedCount, 0);
  assert.ok(snap.sensorChecks.every((s) => s.status === 'STANDBY'));
});

test('completes to 100% with red Fault badge when CKP signal loss or injected sensor fault exists', () => {
  const checks = evaluateSensorHandshakeChecks({
    isPowerOn: true,
    ckpSignalLost: true,
    faults: [
      {
        pinId: 'pin-tps-sig',
        faultType: 'OPEN_CIRCUIT',
        description: 'TPS 5V signal wire open',
        timestamp: 1700000000000,
      },
    ],
  });

  assert.equal(checks.find((c) => c.id === 'CKP')?.status, 'FAULT');
  assert.equal(checks.find((c) => c.id === 'TPS')?.status, 'FAULT');
  assert.equal(checks.find((c) => c.id === 'ECT')?.status, 'VERIFIED');

  const { scheduler, flushAll } = createManualScheduler();
  const bus = createEcuCalibrationEventBus(scheduler);
  const events: EcuCalibrationProgressEvent[] = [];
  bus.subscribe((ev) => events.push(ev));

  bus.startCalibrationRun({
    scopeKey: 'bench-fault',
    profileKey: 'toyota|Vios|1nz',
    profileLabel: 'Toyota · Vios',
    ecuLabel: 'Denso 1NZ-FE',
    getBenchState: () => ({
      isPowerOn: true,
      ckpSignalLost: true,
      faults: [
        {
          pinId: 'pin-tps-sig',
          faultType: 'OPEN_CIRCUIT',
          description: 'TPS 5V signal wire open',
          timestamp: 1700000000000,
        },
      ],
    }),
  });
  flushAll();

  const finalEvent = events[events.length - 1];
  assert.equal(finalEvent.snapshot.progressPercent, 100);
  assert.equal(finalEvent.snapshot.overallStatus, 'WARNING');
  assert.equal(finalEvent.snapshot.faultCount, 2);
  assert.equal(finalEvent.faultBadge.tone, 'red');
  assert.equal(finalEvent.faultBadge.label, '2 Faults');
});
