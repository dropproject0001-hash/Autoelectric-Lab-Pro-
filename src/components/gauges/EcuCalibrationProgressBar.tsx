/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import type { BenchComponent, InjectedFault } from '../../types/ecu';
import {
  ECU_CALIBRATION_EVENT_STEPS,
  buildCalibrationSnapshot,
  computeCalibrationFaultBadge,
  ecuCalibrationBus,
  type EcuCalibrationProgressEvent,
  type SensorHandshakeStatus,
} from '../../utils/ecuCalibrationSequence';
import { playModuleActivationSound } from '../../utils/audioFeedback';

export interface EcuCalibrationProgressBarProps {
  profileKey: string;
  profileLabel: string;
  ecuLabel: string;
  isPowerOn: boolean;
  ckpSignalLost?: boolean;
  faults?: InjectedFault[];
  components?: BenchComponent[];
  soundEnabled?: boolean;
  scopeKey?: string;
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getSensorStatusGlyph(status: SensorHandshakeStatus): {
  glyph: string;
  textClass: string;
  shortLabel: string;
} {
  if (status === 'VERIFIED') {
    return { glyph: '✓', textClass: 'text-[#20D889]', shortLabel: 'OK' };
  }
  if (status === 'FAULT') {
    return { glyph: '▲', textClass: 'text-[#F05252]', shortLabel: 'ERR' };
  }
  if (status === 'STANDBY') {
    return { glyph: '○', textClass: 'text-[#FFB020]', shortLabel: 'STBY' };
  }
  return { glyph: '·', textClass: 'text-[#7D92AE]', shortLabel: '...' };
}

export const EcuCalibrationProgressBar: React.FC<EcuCalibrationProgressBarProps> = ({
  profileKey,
  profileLabel,
  ecuLabel,
  isPowerOn,
  ckpSignalLost = false,
  faults = [],
  components = [],
  soundEnabled = false,
  scopeKey,
}) => {
  const autoScopeId = useId();
  const resolvedScopeKey = scopeKey || `ecu-cal-${autoScopeId}`;

  const [latestEvent, setLatestEvent] = useState<EcuCalibrationProgressEvent | null>(null);
  const [resyncNonce, setResyncNonce] = useState<number>(0);

  // Keep live bench telemetry in a ref so each emitted simulation event inspects real-time state
  const liveBenchRef = useRef({
    isPowerOn,
    ckpSignalLost,
    faults,
    components,
  });
  liveBenchRef.current = {
    isPowerOn,
    ckpSignalLost,
    faults,
    components,
  };

  const profileMetaRef = useRef({ profileLabel, ecuLabel });
  profileMetaRef.current = { profileLabel, ecuLabel };

  // Subscribe to real-time simulation progress events for this emulator panel scope
  useEffect(() => {
    const unsubscribe = ecuCalibrationBus.subscribe((event) => {
      if (event.scopeKey !== resolvedScopeKey) return;
      if (event.eventType === 'CANCELLED') return;
      setLatestEvent(event);
    });
    return () => {
      unsubscribe();
      ecuCalibrationBus.cancelScope(resolvedScopeKey);
    };
  }, [resolvedScopeKey]);

  // Automatically trigger event-driven calibration sequence on profile switch or manual Re-Sync
  useEffect(() => {
    const meta = profileMetaRef.current;
    ecuCalibrationBus.startCalibrationRun({
      scopeKey: resolvedScopeKey,
      profileKey,
      profileLabel: meta.profileLabel,
      ecuLabel: meta.ecuLabel,
      getBenchState: () => liveBenchRef.current,
      instant: getPrefersReducedMotion(),
    });
  }, [resolvedScopeKey, profileKey, resyncNonce]);

  // Keep completed calibration state synchronized if PSU power or injected faults change post-sync
  const activeSnapshot = useMemo(() => {
    if (!latestEvent) {
      return buildCalibrationSnapshot({
        stageIndex: 0,
        profileLabel,
        ecuLabel,
        isPowerOn,
        ckpSignalLost,
        faults,
        components,
        progressPercentOverride: 0,
        revealedCountOverride: 0,
        stepNumber: 1,
        totalSteps: ECU_CALIBRATION_EVENT_STEPS.length,
      });
    }

    if (latestEvent.eventType === 'COMPLETED') {
      return buildCalibrationSnapshot({
        stageIndex: 4,
        profileLabel,
        ecuLabel,
        isPowerOn,
        ckpSignalLost,
        faults,
        components,
        progressPercentOverride: 100,
        revealedCountOverride: 5,
        stepNumber: ECU_CALIBRATION_EVENT_STEPS.length,
        totalSteps: ECU_CALIBRATION_EVENT_STEPS.length,
      });
    }

    return latestEvent.snapshot;
  }, [latestEvent, profileLabel, ecuLabel, isPowerOn, ckpSignalLost, faults, components]);

  const faultBadge = useMemo(
    () => computeCalibrationFaultBadge(activeSnapshot),
    [activeSnapshot]
  );

  const handleManualResync = useCallback(() => {
    if (soundEnabled) {
      playModuleActivationSound(true, 'sensor');
    }
    setResyncNonce((n) => n + 1);
  }, [soundEnabled]);

  const isRunning = activeSnapshot.overallStatus === 'RUNNING';
  const showCompletionFaultBadge =
    activeSnapshot.progressPercent >= 100 &&
    (activeSnapshot.overallStatus === 'WARNING' || activeSnapshot.overallStatus === 'STANDBY');

  const barFillSvgClass =
    activeSnapshot.overallStatus === 'VERIFIED'
      ? 'fill-[#20D889]'
      : activeSnapshot.overallStatus === 'WARNING'
        ? 'fill-[#F05252]'
        : activeSnapshot.overallStatus === 'STANDBY'
          ? 'fill-[#FFB020]'
          : 'fill-[#19C8F5]';

  const statusToneClass =
    activeSnapshot.overallStatus === 'VERIFIED'
      ? 'text-[#20D889]'
      : activeSnapshot.overallStatus === 'WARNING'
        ? 'text-[#FFA8B2]'
        : activeSnapshot.overallStatus === 'STANDBY'
          ? 'text-[#FCD34D]'
          : 'text-[#7EE2FF]';

  const badgeToneClass =
    faultBadge.tone === 'red'
      ? 'border-[#F05252]/65 bg-[#2B0C12] text-[#FFA8B2]'
      : 'border-[#FFB020]/60 bg-[#261A08] text-[#FCD34D]';

  const totalSteps = activeSnapshot.totalSteps ?? ECU_CALIBRATION_EVENT_STEPS.length;
  const currentStep = activeSnapshot.stepNumber ?? activeSnapshot.stageIndex + 1;

  return (
    <div
      data-testid="ecu-calibration-progress"
      data-calibration-status={activeSnapshot.overallStatus}
      data-calibration-percent={activeSnapshot.progressPercent}
      data-calibration-run-id={latestEvent?.runId ?? 0}
      data-calibration-event-type={latestEvent?.eventType ?? 'IDLE'}
      data-calibration-badge-tone={faultBadge.tone}
      className="rounded-lg border border-[#203653]/90 bg-[#07101E] px-2.5 py-2 flex flex-col gap-1.5"
    >
      {/* Top Row: Calibration Title · Tabular % · Re-Sync (spacious single row, zero overlap) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {activeSnapshot.overallStatus === 'VERIFIED' ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#20D889] shrink-0" aria-hidden="true" />
          ) : activeSnapshot.overallStatus === 'WARNING' ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#F05252] shrink-0" aria-hidden="true" />
          ) : (
            <Clock
              className={`w-3.5 h-3.5 shrink-0 ${
                activeSnapshot.overallStatus === 'STANDBY' ? 'text-[#FFB020]' : 'text-[#19C8F5]'
              }`}
              aria-hidden="true"
            />
          )}
          <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#CFE0F5] whitespace-nowrap truncate">
            ECU Calibration
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            data-testid="ecu-calibration-percent-label"
            className={`font-mono text-[11px] font-bold tabular-nums whitespace-nowrap ${statusToneClass}`}
          >
            {activeSnapshot.progressPercent}%
          </span>
          <button
            type="button"
            data-testid="ecu-calibration-resync-btn"
            onClick={handleManualResync}
            aria-label="Re-run ECU calibration and sensor handshake"
            className="inline-flex items-center gap-1 rounded border border-[#243C5E] bg-[#0B1729] hover:border-[#19C8F5]/70 hover:text-[#7EE2FF] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#B8CAE2] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#19C8F5]"
          >
            <RefreshCw
              className={`w-2.5 h-2.5 shrink-0 ${isRunning ? 'animate-spin text-[#19C8F5]' : ''}`}
              aria-hidden="true"
            />
            <span>Re-Sync</span>
          </button>
        </div>
      </div>

      {/* Continuous Real-Time Event Progress Rail (0–100% smooth SVG fill + stage hairlines) */}
      <div
        role="progressbar"
        aria-label="ECU calibration and sensor handshake completion"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={activeSnapshot.progressPercent}
        aria-valuetext={`${activeSnapshot.progressPercent}% - ${activeSnapshot.statusText}`}
        className="relative h-2 w-full overflow-hidden rounded-sm border border-[#1E3350] bg-[#040912]"
      >
        <svg
          viewBox="0 0 100 8"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="block h-full w-full"
        >
          <rect
            x={0}
            y={0}
            width={activeSnapshot.progressPercent}
            height={8}
            className={`transition-all duration-150 ease-out ${barFillSvgClass}`}
          />
        </svg>
        {/* Stage divider hairlines */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 grid grid-cols-5 divide-x divide-[#07101E]/75"
        >
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>

      {/* Live Sequence Event Caption & Completion Fault Summary Badge */}
      <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono">
        <span
          data-testid="ecu-calibration-status-text"
          className={`truncate font-semibold min-w-0 ${statusToneClass}`}
        >
          {activeSnapshot.statusText}
        </span>
        {showCompletionFaultBadge ? (
          <span
            data-testid="ecu-calibration-fault-badge"
            title={faultBadge.detail}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[8.5px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 ${badgeToneClass}`}
          >
            <span aria-hidden="true">{faultBadge.tone === 'red' ? '▲' : '○'}</span>
            <span>{faultBadge.label}</span>
          </span>
        ) : (
          <span className="shrink-0 text-[#7D92AE] tabular-nums whitespace-nowrap">
            Event {currentStep}/{totalSteps}
          </span>
        )}
      </div>

      {/* Compact 5-Channel Sensor Handshake Grid */}
      <div
        aria-label="Sensor handshake verification channels"
        className="grid grid-cols-5 divide-x divide-[#1A2C47] border-t border-[#1A2C47] pt-1.5 text-center font-mono text-[9px]"
      >
        {activeSnapshot.sensorChecks.map((sensor) => {
          const meta = getSensorStatusGlyph(sensor.status);
          const isProbing = isRunning && activeSnapshot.activeSensorId === sensor.id;
          return (
            <div
              key={sensor.id}
              data-sensor-channel={sensor.id}
              data-sensor-status={sensor.status}
              title={`${sensor.label}: ${sensor.detail}`}
              className={`px-0.5 flex flex-col items-center leading-tight transition-colors ${
                isProbing ? 'bg-[#19C8F5]/10 rounded-sm' : ''
              }`}
            >
              <span
                className={`font-semibold ${
                  isProbing ? 'text-[#7EE2FF]' : 'text-[#91A4BD]'
                }`}
              >
                {sensor.id}
              </span>
              <span className={`font-bold tabular-nums ${meta.textClass}`}>
                {meta.glyph}{' '}
                <span className="hidden sm:inline text-[8.5px]">{meta.shortLabel}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
