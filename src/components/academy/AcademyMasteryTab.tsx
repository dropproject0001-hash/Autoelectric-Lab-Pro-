/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { Award, CheckCircle2, Cloud, CloudOff, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  computeStandardRadarData,
  type AcademySyncStatus,
  type DomainMasterySummary,
  type MasteryRadarMode,
  type StandardReadinessSummary,
  type StudentAcademicProfile,
} from '../../utils/academy/academyJourneyEngine';

interface AcademyMasteryTabProps {
  profile: StudentAcademicProfile;
  completedExerciseCodes: readonly string[];
  domainMastery: readonly DomainMasterySummary[];
  standardReadiness: readonly StandardReadinessSummary[];
  syncStatus: AcademySyncStatus;
  lastSyncedAtMs: number | null;
  isSignedInVerified: boolean;
  onTriggerCloudSync: () => void;
}

const RADAR_MODE_OPTIONS: ReadonlyArray<{
  id: MasteryRadarMode;
  label: string;
  heading: string;
  subtitle: string;
}> = [
  {
    id: 'COMBINED',
    label: 'Combined',
    heading: 'Combined 5-Domain Skill Mastery Radar',
    subtitle: '5 Hybrid Automotive Electrical Domains (TESDA + ASE A6)',
  },
  {
    id: 'TESDA',
    label: 'TESDA NC II–III',
    heading: 'TESDA NC II–III Competency Radar',
    subtitle: '5 TESDA Automotive Electrical Core & EMS Units',
  },
  {
    id: 'ASE_A6',
    label: 'ASE A6 / L1',
    heading: 'ASE A6 Electrical & L1 Radar',
    subtitle: '5 ASE A6 Electrical & L1 Engine Performance Task Areas',
  },
];

export const AcademyMasteryTab: React.FC<AcademyMasteryTabProps> = ({
  profile,
  completedExerciseCodes,
  standardReadiness,
  syncStatus,
  lastSyncedAtMs,
  isSignedInVerified,
  onTriggerCloudSync,
}) => {
  const [radarMode, setRadarMode] = useState<MasteryRadarMode>('COMBINED');

  const activeRadarAxes = useMemo(
    () => computeStandardRadarData(radarMode, profile, completedExerciseCodes),
    [radarMode, profile, completedExerciseCodes]
  );

  const activeModeMeta =
    RADAR_MODE_OPTIONS.find((opt) => opt.id === radarMode) ?? RADAR_MODE_OPTIONS[0];

  const radarData = useMemo(
    () =>
      activeRadarAxes.map((axis) => ({
        domain: axis.axisLabel,
        mastery: axis.masteryPct,
        handsOn: axis.handsOnPct,
        quiz: axis.quizPct,
        fullTitle: axis.title,
      })),
    [activeRadarAxes]
  );

  const overallMasteryPct =
    activeRadarAxes.length > 0
      ? Math.round(
          activeRadarAxes.reduce((sum, axis) => sum + axis.masteryPct, 0) /
            activeRadarAxes.length
        )
      : 0;

  return (
    <div data-testid="academy-mastery-tab" className="p-4 space-y-4">
      {/* Top Grid: Switchable Recharts Skill Mastery Radar + Synchronized Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Recharts Radar Panel */}
        <section className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0A1323] p-4 flex flex-col justify-between gap-2.5">
          <div className="space-y-2.5 border-b border-slate-800/90 pb-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                  Competency Telemetry
                </span>
                <h3 className="font-hud text-sm font-bold text-slate-100 leading-snug">
                  {activeModeMeta.heading}
                </h3>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-lg font-bold text-cyan-300 leading-none">
                  {overallMasteryPct}%
                </div>
                <span className="text-[9.5px] text-slate-400">Overall</span>
              </div>
            </div>

            {/* 3-Way Segmented Standard Switcher */}
            <div
              role="group"
              aria-label="Mastery Radar Standard View"
              className="grid grid-cols-3 gap-1 rounded-lg border border-slate-800 bg-[#060C18] p-1"
            >
              {RADAR_MODE_OPTIONS.map((opt) => {
                const isSelected = radarMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`mastery-radar-mode-${opt.id.toLowerCase()}`}
                    aria-pressed={isSelected}
                    onClick={() => setRadarMode(opt.id)}
                    className={`rounded-md px-2 py-1.5 font-mono text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'border border-cyan-400/75 bg-cyan-950/65 text-cyan-100'
                        : 'border border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900/70'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            data-testid="academy-mastery-radar-chart"
            data-radar-mode={radarMode}
            className="w-full h-[248px] sm:h-[268px]"
          >
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="50%" outerRadius="68%" data={radarData}>
                <PolarGrid stroke="#1E334D" />
                <PolarAngleAxis
                  dataKey="domain"
                  tick={{ fill: '#C8DAEE', fontSize: 10.5, fontFamily: 'monospace' }}
                />
                <PolarRadiusAxis
                  angle={54}
                  domain={[0, 100]}
                  tickCount={5}
                  tick={{ fill: '#6D829E', fontSize: 9, fontFamily: 'monospace' }}
                />
                <Radar
                  name="Composite Mastery"
                  dataKey="mastery"
                  stroke="#19C8F5"
                  fill="#19C8F5"
                  fillOpacity={0.28}
                  strokeWidth={2}
                />
                <Radar
                  name="Hands-On MNA"
                  dataKey="handsOn"
                  stroke="#20D889"
                  fill="#20D889"
                  fillOpacity={0.1}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
                <Radar
                  name="Quiz Score"
                  dataKey="quiz"
                  stroke="#F59E0B"
                  fill="#F59E0B"
                  fillOpacity={0.08}
                  strokeWidth={1.5}
                  strokeDasharray="2 3"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#070F1C',
                    borderColor: '#254266',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontFamily: 'monospace',
                    color: '#EAF3FF',
                  }}
                  formatter={(value: unknown, name: unknown) => [`${String(value)}%`, String(name)]}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>

          {/* Compact Legend + Formula Footer */}
          <div className="space-y-1.5 border-t border-slate-800/80 pt-2 font-mono text-[10px] text-slate-400">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-cyan-200">
                <span className="h-0.5 w-3 bg-[#19C8F5] inline-block" aria-hidden="true" />
                <span>Composite</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span
                  className="h-0.5 w-3 border-t border-dashed border-[#20D889] inline-block"
                  aria-hidden="true"
                />
                <span>Hands-On MNA (70%)</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <span
                  className="h-0.5 w-3 border-t border-dotted border-[#F59E0B] inline-block"
                  aria-hidden="true"
                />
                <span>Quiz Score (30%)</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Live MNA Lab Evidence + Knowledge Check Grading</span>
              <span className="text-emerald-300">SHA-256 Practical Integrity</span>
            </div>
          </div>
        </section>

        {/* Synchronized Domain Breakdown Rows */}
        <section className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0A1323] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Diagnostic Domain Breakdown
              </span>
              <h3 className="font-hud text-sm font-bold text-slate-100">
                Hands-On MNA vs. Concept Mastery
              </h3>
            </div>
            <span className="font-mono text-[10.5px] text-cyan-300">
              {activeModeMeta.subtitle}
            </span>
          </div>

          <div data-testid="mastery-domain-breakdown-list" className="space-y-3">
            {activeRadarAxes.map((axis) => (
              <div
                key={axis.id}
                className="rounded-lg border border-slate-800/90 bg-[#060D1A] p-3 space-y-1.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-hud text-xs font-bold text-slate-100">{axis.title}</h4>
                      <span className="font-mono text-[10px] text-amber-300/90">
                        {axis.standardCode}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{axis.description}</p>
                  </div>
                  <div className="font-mono text-xs font-bold text-cyan-300 tabular-nums shrink-0">
                    {axis.masteryPct}%
                  </div>
                </div>

                <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-800">
                  <div
                    className="h-full rounded-full transition-all duration-300 bg-gradient-to-r from-cyan-500 to-emerald-400"
                    style={{ width: `${Math.max(0, Math.min(100, axis.masteryPct))}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
                  <span>
                    Labs Verified:{' '}
                    <strong className="text-emerald-300">
                      {axis.completedModules}/{axis.totalModules}
                    </strong>{' '}
                    ({axis.handsOnPct}%)
                  </span>
                  <span>
                    Knowledge Check Avg:{' '}
                    <strong className="text-amber-300">{axis.quizPct}%</strong>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Industry Standards Readiness Matrix */}
      <section className="rounded-xl border border-slate-800 bg-[#0A1323] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <h3 className="font-hud text-sm font-bold text-slate-100">
              Industry Standards Readiness (TESDA NC II–III · ASE A6 · OEM L1–L3)
            </h3>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Educational Benchmark Alignment
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {standardReadiness.map((std) => (
            <article
              key={std.id}
              className="rounded-lg border border-slate-800 bg-[#060D1A] p-3 flex flex-col justify-between gap-2"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                  <span className="font-bold text-amber-300">{std.badge}</span>
                  <span className="font-bold text-cyan-300 tabular-nums">
                    {std.readinessPct}%
                  </span>
                </div>
                <h4 className="font-hud text-xs font-bold text-slate-100 leading-snug">
                  {std.label}
                </h4>
              </div>

              <div className="space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      std.readinessPct >= 80
                        ? 'bg-emerald-400'
                        : std.readinessPct >= 40
                          ? 'bg-cyan-400'
                          : 'bg-amber-400'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, std.readinessPct))}%` }}
                  />
                </div>
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {std.completedModules}/{std.totalModules} Labs Assessed
                  {std.remainingExerciseCodes.length > 0 ? (
                    <span className="block text-slate-500 truncate mt-0.5">
                      Next: {std.remainingExerciseCodes.slice(0, 3).join(', ')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-300 mt-0.5">
                      <CheckCircle2 className="w-3 h-3" /> All track labs verified
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Honest Persistence & Cloud Sync Bar */}
      <div className="rounded-lg border border-slate-800 bg-[#060B15] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]">
        <div className="flex items-center gap-2 text-slate-300">
          {syncStatus === 'CLOUD_SYNCED' ? (
            <Cloud className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : syncStatus === 'SYNCING' ? (
            <RefreshCw className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
          ) : syncStatus === 'SYNC_ATTENTION' ? (
            <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
          )}
          <span>
            {syncStatus === 'CLOUD_SYNCED'
              ? `Cloud Synced via Firestore${
                  lastSyncedAtMs
                    ? ` · ${new Date(lastSyncedAtMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''
                }`
              : syncStatus === 'SYNCING'
                ? 'Syncing academic progress with Firestore...'
                : syncStatus === 'SYNC_ATTENTION'
                  ? 'Saved locally offline · Cloud sync paused (retry when online)'
                  : isSignedInVerified
                    ? 'Saved locally · Ready to sync to Firestore'
                    : 'Saved locally offline · Sign in with verified account for Firestore cloud sync'}
          </span>
        </div>

        {isSignedInVerified && (
          <button
            type="button"
            onClick={onTriggerCloudSync}
            disabled={syncStatus === 'SYNCING'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-cyan-500/50 bg-cyan-950/50 hover:bg-cyan-900/50 text-cyan-200 text-[10.5px] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${syncStatus === 'SYNCING' ? 'animate-spin' : ''}`} />
            <span>Sync Now</span>
          </button>
        )}
      </div>
    </div>
  );
};
