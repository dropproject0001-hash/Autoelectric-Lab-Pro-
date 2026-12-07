/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { BenchComponent, InjectedFault } from '../types/ecu';

export type CalibrationStageId =
  | 'PROFILE_LOAD'
  | 'PINOUT_MAP'
  | 'POWER_VREF'
  | 'SENSOR_HANDSHAKE'
  | 'COMPLETE';

export type SensorChannelId = 'CKP' | 'CMP' | 'MAP' | 'TPS' | 'ECT';

export type SensorHandshakeStatus = 'PENDING' | 'VERIFIED' | 'STANDBY' | 'FAULT';

export type CalibrationOverallStatus = 'RUNNING' | 'VERIFIED' | 'STANDBY' | 'WARNING';

export type CalibrationEventType =
  | 'STARTED'
  | 'STAGE_PROGRESS'
  | 'SENSOR_HANDSHAKE'
  | 'COMPLETED'
  | 'CANCELLED';

export type CalibrationBadgeTone = 'cyan' | 'emerald' | 'amber' | 'red';

export interface CalibrationFaultBadge {
  tone: CalibrationBadgeTone;
  label: string;
  detail: string;
}

export interface CalibrationStageDefinition {
  id: CalibrationStageId;
  label: string;
  targetPercent: number;
  durationMs: number;
}

export interface CalibrationEventStep {
  stepIndex: number;
  stageIndex: number;
  stageId: CalibrationStageId;
  eventType: Exclude<CalibrationEventType, 'CANCELLED'>;
  progressPercent: number;
  label: string;
  revealedCount: number;
  activeSensorId?: SensorChannelId;
  delayMs: number;
}

export interface SensorHandshakeCheck {
  id: SensorChannelId;
  label: string;
  status: SensorHandshakeStatus;
  detail: string;
}

export interface EcuCalibrationSnapshot {
  stageIndex: number;
  stageId: CalibrationStageId;
  stageLabel: string;
  progressPercent: number;
  overallStatus: CalibrationOverallStatus;
  statusText: string;
  profileLabel: string;
  ecuLabel: string;
  sensorChecks: SensorHandshakeCheck[];
  verifiedCount: number;
  faultCount: number;
  totalSensors: number;
  activeSensorId?: SensorChannelId;
  stepNumber?: number;
  totalSteps?: number;
}

export interface EcuCalibrationProgressEvent {
  runId: number;
  scopeKey: string;
  profileKey: string;
  eventType: CalibrationEventType;
  timestamp: number;
  snapshot: EcuCalibrationSnapshot;
  faultBadge: CalibrationFaultBadge;
}

export const ECU_CALIBRATION_STAGES: readonly CalibrationStageDefinition[] = [
  {
    id: 'PROFILE_LOAD',
    label: 'Loading Vehicle & ECU Profile Matrix',
    targetPercent: 22,
    durationMs: 200,
  },
  {
    id: 'PINOUT_MAP',
    label: 'Verifying Connector Pinout & CAN Bus Map',
    targetPercent: 48,
    durationMs: 220,
  },
  {
    id: 'POWER_VREF',
    label: 'Checking KL30 / KL15 & 5.0V VREF Rails',
    targetPercent: 72,
    durationMs: 240,
  },
  {
    id: 'SENSOR_HANDSHAKE',
    label: 'Running CKP · CMP · MAP · TPS · ECT Handshake',
    targetPercent: 92,
    durationMs: 260,
  },
  {
    id: 'COMPLETE',
    label: 'ECU Calibration & Sensor Handshake Ready',
    targetPercent: 100,
    durationMs: 0,
  },
] as const;

/**
 * Granular event-bus emission steps tracking profile loading, rail checks,
 * and sequential per-sensor handshakes smoothly from 0% to 100%.
 */
export const ECU_CALIBRATION_EVENT_STEPS: readonly CalibrationEventStep[] = [
  {
    stepIndex: 0,
    stageIndex: 0,
    stageId: 'PROFILE_LOAD',
    eventType: 'STARTED',
    progressPercent: 8,
    label: 'Initializing ECU Calibration Matrix',
    revealedCount: 0,
    delayMs: 0,
  },
  {
    stepIndex: 1,
    stageIndex: 0,
    stageId: 'PROFILE_LOAD',
    eventType: 'STAGE_PROGRESS',
    progressPercent: 22,
    label: 'Loading Vehicle & ECU Profile Matrix',
    revealedCount: 0,
    delayMs: 110,
  },
  {
    stepIndex: 2,
    stageIndex: 1,
    stageId: 'PINOUT_MAP',
    eventType: 'STAGE_PROGRESS',
    progressPercent: 38,
    label: 'Verifying Connector Pinout & CAN Bus Map',
    revealedCount: 0,
    delayMs: 130,
  },
  {
    stepIndex: 3,
    stageIndex: 2,
    stageId: 'POWER_VREF',
    eventType: 'STAGE_PROGRESS',
    progressPercent: 52,
    label: 'Checking KL30 / KL15 & 5.0V VREF Rails',
    revealedCount: 0,
    delayMs: 130,
  },
  {
    stepIndex: 4,
    stageIndex: 3,
    stageId: 'SENSOR_HANDSHAKE',
    eventType: 'SENSOR_HANDSHAKE',
    progressPercent: 62,
    label: 'Handshaking CKP 60-2 Crank Sensor',
    revealedCount: 1,
    activeSensorId: 'CKP',
    delayMs: 120,
  },
  {
    stepIndex: 5,
    stageIndex: 3,
    stageId: 'SENSOR_HANDSHAKE',
    eventType: 'SENSOR_HANDSHAKE',
    progressPercent: 72,
    label: 'Handshaking CMP Hall Cam Sensor',
    revealedCount: 2,
    activeSensorId: 'CMP',
    delayMs: 110,
  },
  {
    stepIndex: 6,
    stageIndex: 3,
    stageId: 'SENSOR_HANDSHAKE',
    eventType: 'SENSOR_HANDSHAKE',
    progressPercent: 82,
    label: 'Handshaking MAP / Baro Intake Sensor',
    revealedCount: 3,
    activeSensorId: 'MAP',
    delayMs: 110,
  },
  {
    stepIndex: 7,
    stageIndex: 3,
    stageId: 'SENSOR_HANDSHAKE',
    eventType: 'SENSOR_HANDSHAKE',
    progressPercent: 90,
    label: 'Handshaking TPS 5V Throttle Reference',
    revealedCount: 4,
    activeSensorId: 'TPS',
    delayMs: 110,
  },
  {
    stepIndex: 8,
    stageIndex: 3,
    stageId: 'SENSOR_HANDSHAKE',
    eventType: 'SENSOR_HANDSHAKE',
    progressPercent: 96,
    label: 'Handshaking ECT NTC Coolant Thermistor',
    revealedCount: 5,
    activeSensorId: 'ECT',
    delayMs: 110,
  },
  {
    stepIndex: 9,
    stageIndex: 4,
    stageId: 'COMPLETE',
    eventType: 'COMPLETED',
    progressPercent: 100,
    label: 'ECU Calibration & Sensor Handshake Ready',
    revealedCount: 5,
    delayMs: 90,
  },
] as const;

const SENSOR_MATCHERS: readonly {
  id: SensorChannelId;
  label: string;
  pinPattern: RegExp;
  componentId: string;
}[] = [
  { id: 'CKP', label: 'CKP 60-2', pinPattern: /ckp|crank/i, componentId: 'comp-ckp' },
  { id: 'CMP', label: 'CMP Hall', pinPattern: /cmp|cam/i, componentId: 'comp-cmp' },
  { id: 'MAP', label: 'MAP Baro', pinPattern: /map|maf/i, componentId: 'comp-map' },
  { id: 'TPS', label: 'TPS 5V', pinPattern: /tps|throttle/i, componentId: 'comp-tps' },
  { id: 'ECT', label: 'ECT NTC', pinPattern: /ect|coolant|temp/i, componentId: 'comp-ect' },
];

export interface EvaluateHandshakeParams {
  isPowerOn: boolean;
  ckpSignalLost?: boolean;
  faults?: InjectedFault[];
  components?: BenchComponent[];
  revealedCount?: number;
}

export function evaluateSensorHandshakeChecks({
  isPowerOn,
  ckpSignalLost = false,
  faults = [],
  components = [],
  revealedCount = SENSOR_MATCHERS.length,
}: EvaluateHandshakeParams): SensorHandshakeCheck[] {
  const activeFaults = faults.filter((f) => f.faultType !== 'NONE');

  return SENSOR_MATCHERS.map((sensor, idx) => {
    if (idx >= revealedCount) {
      return {
        id: sensor.id,
        label: sensor.label,
        status: 'PENDING',
        detail: 'Queued',
      };
    }

    const matchingFault = activeFaults.find(
      (f) => sensor.pinPattern.test(f.pinId) || sensor.pinPattern.test(f.description || '')
    );

    if (sensor.id === 'CKP' && ckpSignalLost) {
      return {
        id: sensor.id,
        label: sensor.label,
        status: 'FAULT',
        detail: 'CKP signal lost',
      };
    }

    if (matchingFault) {
      return {
        id: sensor.id,
        label: sensor.label,
        status: 'FAULT',
        detail: matchingFault.faultType.replace(/_/g, ' '),
      };
    }

    if (!isPowerOn) {
      return {
        id: sensor.id,
        label: sensor.label,
        status: 'STANDBY',
        detail: 'PSU standby',
      };
    }

    const comp = components.find((c) => c.id === sensor.componentId);
    const compDetail =
      sensor.id === 'TPS' && comp?.state?.throttleAnglePercent !== undefined
        ? `${Number(comp.state.throttleAnglePercent).toFixed(0)}%`
        : sensor.id === 'MAP' && comp?.state?.pressureKpa !== undefined
          ? `${Number(comp.state.pressureKpa).toFixed(0)} kPa`
          : sensor.id === 'ECT' && comp?.state?.tempCelsius !== undefined
            ? `${Number(comp.state.tempCelsius).toFixed(0)}°C`
            : 'Handshake OK';

    return {
      id: sensor.id,
      label: sensor.label,
      status: 'VERIFIED',
      detail: compDetail,
    };
  });
}

export function computeCalibrationFaultBadge(
  snapshot: Pick<
    EcuCalibrationSnapshot,
    'overallStatus' | 'faultCount' | 'verifiedCount' | 'totalSensors'
  >
): CalibrationFaultBadge {
  if (snapshot.overallStatus === 'RUNNING') {
    return {
      tone: 'cyan',
      label: 'Syncing',
      detail: 'Live ECU calibration & sensor handshake running',
    };
  }
  if (snapshot.overallStatus === 'WARNING') {
    const count = Math.max(1, snapshot.faultCount);
    return {
      tone: 'red',
      label: `${count} Fault${count > 1 ? 's' : ''}`,
      detail: `${count} sensor handshake fault${count > 1 ? 's' : ''} detected at 100% completion`,
    };
  }
  if (snapshot.overallStatus === 'STANDBY') {
    return {
      tone: 'amber',
      label: 'PSU Standby',
      detail: 'Profile loaded to 100%; energize bench PSU for live sensor handshake',
    };
  }
  return {
    tone: 'emerald',
    label: `${snapshot.verifiedCount}/${snapshot.totalSensors} Synced`,
    detail: 'All bench sensor channels verified',
  };
}

export interface BuildCalibrationSnapshotParams {
  stageIndex: number;
  profileLabel: string;
  ecuLabel: string;
  isPowerOn: boolean;
  ckpSignalLost?: boolean;
  faults?: InjectedFault[];
  components?: BenchComponent[];
  progressPercentOverride?: number;
  revealedCountOverride?: number;
  stageLabelOverride?: string;
  activeSensorId?: SensorChannelId;
  stepNumber?: number;
  totalSteps?: number;
}

export function buildCalibrationSnapshot({
  stageIndex,
  profileLabel,
  ecuLabel,
  isPowerOn,
  ckpSignalLost = false,
  faults = [],
  components = [],
  progressPercentOverride,
  revealedCountOverride,
  stageLabelOverride,
  activeSensorId,
  stepNumber,
  totalSteps,
}: BuildCalibrationSnapshotParams): EcuCalibrationSnapshot {
  const clampedIndex = Math.max(
    0,
    Math.min(ECU_CALIBRATION_STAGES.length - 1, Math.floor(stageIndex))
  );
  const stage = ECU_CALIBRATION_STAGES[clampedIndex];
  const isComplete = stage.id === 'COMPLETE';

  const defaultRevealedCount =
    clampedIndex <= 1
      ? 0
      : clampedIndex === 2
        ? 2
        : clampedIndex === 3
          ? 4
          : SENSOR_MATCHERS.length;

  const revealedCount =
    revealedCountOverride !== undefined
      ? Math.max(0, Math.min(SENSOR_MATCHERS.length, Math.floor(revealedCountOverride)))
      : defaultRevealedCount;

  const sensorChecks = evaluateSensorHandshakeChecks({
    isPowerOn,
    ckpSignalLost,
    faults,
    components,
    revealedCount,
  });

  const verifiedCount = sensorChecks.filter((s) => s.status === 'VERIFIED').length;
  const faultCount = sensorChecks.filter((s) => s.status === 'FAULT').length;

  const resolvedLabel = stageLabelOverride ?? stage.label;
  const progressPercent =
    progressPercentOverride !== undefined
      ? Math.max(0, Math.min(100, Math.round(progressPercentOverride)))
      : stage.targetPercent;

  let overallStatus: CalibrationOverallStatus = 'RUNNING';
  let statusText = resolvedLabel;

  if (isComplete) {
    if (faultCount > 0) {
      overallStatus = 'WARNING';
      statusText = `Handshake warning · ${faultCount} sensor fault${faultCount > 1 ? 's' : ''}`;
    } else if (!isPowerOn) {
      overallStatus = 'STANDBY';
      statusText = 'Profile calibrated · PSU standby';
    } else {
      overallStatus = 'VERIFIED';
      statusText = `Calibrated · ${verifiedCount}/${SENSOR_MATCHERS.length} sensors synced`;
    }
  }

  return {
    stageIndex: clampedIndex,
    stageId: stage.id,
    stageLabel: resolvedLabel,
    progressPercent,
    overallStatus,
    statusText,
    profileLabel,
    ecuLabel,
    sensorChecks,
    verifiedCount,
    faultCount,
    totalSensors: SENSOR_MATCHERS.length,
    activeSensorId: isComplete ? undefined : activeSensorId,
    stepNumber: stepNumber ?? clampedIndex + 1,
    totalSteps: totalSteps ?? ECU_CALIBRATION_STAGES.length,
  };
}

export interface CalibrationBenchState {
  isPowerOn: boolean;
  ckpSignalLost?: boolean;
  faults?: InjectedFault[];
  components?: BenchComponent[];
}

export interface StartCalibrationRunParams {
  scopeKey?: string;
  profileKey: string;
  profileLabel: string;
  ecuLabel: string;
  getBenchState: () => CalibrationBenchState;
  instant?: boolean;
}

export interface CalibrationScheduler {
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
  now: () => number;
}

const DEFAULT_SCHEDULER: CalibrationScheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
  now: () => Date.now(),
};

export type CalibrationEventListener = (event: EcuCalibrationProgressEvent) => void;

export class EcuCalibrationEventBus {
  private nextRunId = 1;
  private listeners = new Set<CalibrationEventListener>();
  private activeRunByScope = new Map<string, number>();
  private timersByScope = new Map<string, ReturnType<typeof setTimeout>[]>();
  private latestEventByScope = new Map<string, EcuCalibrationProgressEvent>();
  private scheduler: CalibrationScheduler;

  constructor(scheduler: CalibrationScheduler = DEFAULT_SCHEDULER) {
    this.scheduler = scheduler;
  }

  public subscribe(listener: CalibrationEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getLatestEvent(scopeKey = 'default'): EcuCalibrationProgressEvent | null {
    return this.latestEventByScope.get(scopeKey) ?? null;
  }

  private emit(event: EcuCalibrationProgressEvent): void {
    this.latestEventByScope.set(event.scopeKey, event);
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch {
        // Isolate subscriber exceptions so simulation bus remains reliable
      }
    });
  }

  public cancelScope(scopeKey = 'default'): boolean {
    const existingTimers = this.timersByScope.get(scopeKey);
    if (existingTimers && existingTimers.length > 0) {
      existingTimers.forEach((t) => this.scheduler.clearTimeout(t));
      this.timersByScope.delete(scopeKey);
    }
    const activeRunId = this.activeRunByScope.get(scopeKey);
    if (activeRunId === undefined) {
      return false;
    }
    this.activeRunByScope.delete(scopeKey);

    const prev = this.latestEventByScope.get(scopeKey);
    if (prev && prev.eventType !== 'COMPLETED' && prev.eventType !== 'CANCELLED') {
      this.emit({
        ...prev,
        eventType: 'CANCELLED',
        timestamp: this.scheduler.now(),
      });
    }
    return true;
  }

  public startCalibrationRun({
    scopeKey = 'default',
    profileKey,
    profileLabel,
    ecuLabel,
    getBenchState,
    instant = false,
  }: StartCalibrationRunParams): number {
    this.cancelScope(scopeKey);

    const runId = this.nextRunId;
    this.nextRunId += 1;
    this.activeRunByScope.set(scopeKey, runId);

    const emitStep = (step: CalibrationEventStep) => {
      if (this.activeRunByScope.get(scopeKey) !== runId) {
        return;
      }
      const bench = getBenchState();
      const snapshot = buildCalibrationSnapshot({
        stageIndex: step.stageIndex,
        profileLabel,
        ecuLabel,
        isPowerOn: bench.isPowerOn,
        ckpSignalLost: bench.ckpSignalLost,
        faults: bench.faults,
        components: bench.components,
        progressPercentOverride: step.progressPercent,
        revealedCountOverride: step.revealedCount,
        stageLabelOverride: step.label,
        activeSensorId: step.activeSensorId,
        stepNumber: step.stepIndex + 1,
        totalSteps: ECU_CALIBRATION_EVENT_STEPS.length,
      });

      const faultBadge = computeCalibrationFaultBadge(snapshot);

      this.emit({
        runId,
        scopeKey,
        profileKey,
        eventType: step.eventType,
        timestamp: this.scheduler.now(),
        snapshot,
        faultBadge,
      });

      if (step.eventType === 'COMPLETED') {
        this.activeRunByScope.delete(scopeKey);
        this.timersByScope.delete(scopeKey);
      }
    };

    if (instant) {
      const finalStep = ECU_CALIBRATION_EVENT_STEPS[ECU_CALIBRATION_EVENT_STEPS.length - 1];
      emitStep(finalStep);
      return runId;
    }

    // Emit initial STARTED step immediately
    emitStep(ECU_CALIBRATION_EVENT_STEPS[0]);

    const timers: ReturnType<typeof setTimeout>[] = [];
    let cumulativeMs = 0;

    for (let idx = 1; idx < ECU_CALIBRATION_EVENT_STEPS.length; idx += 1) {
      const step = ECU_CALIBRATION_EVENT_STEPS[idx];
      cumulativeMs += step.delayMs;
      const handle = this.scheduler.setTimeout(() => {
        emitStep(step);
      }, cumulativeMs);
      timers.push(handle);
    }

    this.timersByScope.set(scopeKey, timers);
    return runId;
  }

  public reset(): void {
    for (const timers of this.timersByScope.values()) {
      timers.forEach((t) => this.scheduler.clearTimeout(t));
    }
    this.timersByScope.clear();
    this.activeRunByScope.clear();
    this.latestEventByScope.clear();
    this.listeners.clear();
    this.nextRunId = 1;
  }
}

export function createEcuCalibrationEventBus(
  scheduler?: CalibrationScheduler
): EcuCalibrationEventBus {
  return new EcuCalibrationEventBus(scheduler);
}

export const ecuCalibrationBus = new EcuCalibrationEventBus();
