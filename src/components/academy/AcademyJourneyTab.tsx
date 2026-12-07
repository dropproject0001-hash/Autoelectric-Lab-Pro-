/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Compass,
  Play,
  Sparkles,
} from 'lucide-react';
import type { LabModule } from '../../data/academy/universityCurriculum';
import {
  ACADEMY_INDUSTRY_TRACKS,
  getModuleAcademicMeta,
  getModulesForIndustryTrack,
  type IndustryCareerTrackId,
} from '../../data/academy/academyStandardsAndQuizzes';
import {
  getModuleMasteryPct,
  isModuleLabCompleted,
  type AdaptiveRecommendation,
  type DomainMasterySummary,
  type StudentAcademicProfile,
} from '../../utils/academy/academyJourneyEngine';
import type { BilingualLang } from '../../types/aiAssistant';

interface AcademyJourneyTabProps {
  lang: BilingualLang;
  profile: StudentAcademicProfile;
  completedExerciseCodes: readonly string[];
  activeModuleId: string | null;
  recommendation: AdaptiveRecommendation;
  domainMastery: readonly DomainMasterySummary[];
  onSelectTrack: (trackId: IndustryCareerTrackId) => void;
  onStartLabExercise: (module: LabModule) => void;
  onOpenModuleQuiz: (module: LabModule) => void;
  onJumpToMastery: () => void;
}

export const AcademyJourneyTab: React.FC<AcademyJourneyTabProps> = ({
  lang,
  profile,
  completedExerciseCodes,
  activeModuleId,
  recommendation,
  domainMastery,
  onSelectTrack,
  onStartLabExercise,
  onOpenModuleQuiz,
  onJumpToMastery,
}) => {
  const trackModules = getModulesForIndustryTrack(profile.selectedTrackId);
  const trackMeta =
    ACADEMY_INDUSTRY_TRACKS.find((t) => t.id === profile.selectedTrackId) ??
    ACADEMY_INDUSTRY_TRACKS[0];

  const completedInTrack = trackModules.filter((m) =>
    isModuleLabCompleted(m, profile, completedExerciseCodes)
  ).length;
  const quizzesPassedInTrack = trackModules.filter(
    (m) => profile.modules[m.id]?.quizPassed
  ).length;
  const overallMasteryPct =
    domainMastery.length > 0
      ? Math.round(
          domainMastery.reduce((sum, d) => sum + d.masteryPct, 0) / domainMastery.length
        )
      : 0;

  const recMeta = getModuleAcademicMeta(recommendation.module.id);

  return (
    <div data-testid="academy-journey-tab" className="p-4 space-y-4">
      {/* Industry Career Track Switcher */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-cyan-300">
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Academic Industry Track</span>
          </div>
          <span className="font-mono text-[10.5px] text-slate-400">
            {trackMeta.benchmarkCode} · {trackModules.length} Modules
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {ACADEMY_INDUSTRY_TRACKS.map((track) => {
            const selected = track.id === profile.selectedTrackId;
            return (
              <button
                key={track.id}
                type="button"
                data-testid={`academy-track-btn-${track.id}`}
                aria-pressed={selected}
                onClick={() => onSelectTrack(track.id)}
                className={`text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                  selected
                    ? 'border-cyan-400/80 bg-cyan-950/40 text-slate-100'
                    : 'border-slate-800 bg-[#0A1323] text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 font-mono text-[10px]">
                  <span className={selected ? 'font-bold text-cyan-300' : 'text-slate-400'}>
                    {track.benchmarkCode}
                  </span>
                  <span className="text-slate-500 tabular-nums">{track.moduleIds.length} labs</span>
                </div>
                <div className="mt-0.5 font-hud text-xs font-bold leading-snug">
                  {track.shortLabel}
                </div>
              </button>
            );
          })}
        </div>
        <p className="text-[11.5px] text-slate-400 leading-relaxed">{trackMeta.summary}</p>
      </section>

      {/* Adaptive Next-Module Recommendation Hero + Academic KPI Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section
          data-testid="academy-adaptive-recommendation"
          className="lg:col-span-8 rounded-xl border border-cyan-500/45 bg-gradient-to-br from-[#0B1C31] via-[#091527] to-[#07101E] p-4 flex flex-col justify-between gap-3"
        >
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {recommendation.suggestedAction === 'RESUME_LAB'
                    ? 'Continue Active Lab'
                    : recommendation.suggestedAction === 'TAKE_QUIZ'
                      ? 'Recommended Knowledge Check'
                      : recommendation.suggestedAction === 'REVIEW_MASTERY'
                        ? 'Track Mastery Complete'
                        : 'Adaptive Recommended Next Module'}
                </span>
              </span>
              <span className="text-amber-300">
                {recMeta.standards.tesdaCode} · {recMeta.standards.aseCode} · {recMeta.standards.oemTier}
              </span>
            </div>

            <div>
              <h3 className="font-hud text-base font-bold text-slate-100 leading-snug">
                {recommendation.module.exerciseCode}: {recommendation.module.titleTaglish}
              </h3>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                {lang === 'TL' ? recommendation.reasonTl : recommendation.reasonEn}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] text-slate-400 tabular-nums border-t border-white/10 pt-2">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-cyan-400" />
                ~{recMeta.estimatedMinutes} min
              </span>
              <span>·</span>
              <span>{recommendation.module.steps.length} MNA Bench Steps</span>
              <span>·</span>
              <span>Domain: {recommendation.targetDomainTitle}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {recommendation.suggestedAction === 'REVIEW_MASTERY' ? (
              <button
                type="button"
                onClick={onJumpToMastery}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-emerald-500/70 bg-emerald-600/25 hover:bg-emerald-500/35 font-mono text-xs font-bold text-emerald-100 cursor-pointer"
              >
                <span>Inspect Mastery Transcript</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="academy-rec-start-btn"
                  onClick={() => onStartLabExercise(recommendation.module)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-cyan-400/80 bg-cyan-600/30 hover:bg-cyan-500/40 font-mono text-xs font-bold text-cyan-50 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {recommendation.suggestedAction === 'RESUME_LAB'
                      ? 'Resume Bench Lab'
                      : 'Start Recommended Lab'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="academy-rec-quiz-btn"
                  onClick={() => onOpenModuleQuiz(recommendation.module)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-400/55 bg-amber-950/35 hover:bg-amber-900/45 font-mono text-xs font-semibold text-amber-100 cursor-pointer"
                >
                  <BookOpenCheck className="w-3.5 h-3.5 text-amber-300" />
                  <span>Take Knowledge Check</span>
                </button>
              </>
            )}
          </div>
        </section>

        {/* Compact Academic Progress Stats */}
        <section className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#0A1323] p-4 grid grid-cols-2 gap-3 content-between">
          <div className="rounded-lg border border-slate-800/90 bg-[#060D1A] p-2.5">
            <span className="font-mono text-[9.5px] uppercase text-slate-400 block">
              Track Labs Assessed
            </span>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-300 tabular-nums">
              {completedInTrack}/{trackModules.length}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#060D1A] p-2.5">
            <span className="font-mono text-[9.5px] uppercase text-slate-400 block">
              Quizzes Mastered
            </span>
            <div className="mt-1 font-mono text-lg font-bold text-amber-300 tabular-nums">
              {quizzesPassedInTrack}/{trackModules.length}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#060D1A] p-2.5">
            <span className="font-mono text-[9.5px] uppercase text-slate-400 block">
              Composite Mastery
            </span>
            <div className="mt-1 font-mono text-lg font-bold text-cyan-300 tabular-nums">
              {overallMasteryPct}%
            </div>
          </div>

          <button
            type="button"
            onClick={onJumpToMastery}
            className="rounded-lg border border-cyan-500/40 bg-cyan-950/30 hover:bg-cyan-900/40 p-2.5 text-left transition-colors cursor-pointer"
          >
            <span className="font-mono text-[9.5px] uppercase text-cyan-300 block">
              Skill Radar
            </span>
            <div className="mt-1 font-mono text-xs font-bold text-slate-100 inline-flex items-center gap-1">
              <span>View Chart</span>
              <ArrowRight className="w-3 h-3 text-cyan-300" />
            </div>
          </button>
        </section>
      </div>

      {/* Ordered Track Roadmap */}
      <section className="rounded-xl border border-slate-800 bg-[#0A1323] p-4 space-y-2.5">
        <div className="flex items-center justify-between border-b border-slate-800/90 pb-2">
          <h4 className="font-hud text-xs font-bold uppercase tracking-wider text-slate-200">
            {trackMeta.shortLabel} Progression Sequence
          </h4>
          <span className="font-mono text-[10px] text-slate-400">
            Click any step to launch Bench Lab or Knowledge Check
          </span>
        </div>

        <div className="divide-y divide-slate-800/80">
          {trackModules.map((mod) => {
            const meta = getModuleAcademicMeta(mod.id);
            const completed = isModuleLabCompleted(mod, profile, completedExerciseCodes);
            const rec = profile.modules[mod.id];
            const mastery = getModuleMasteryPct(mod, profile, completedExerciseCodes);
            const isActive = activeModuleId === mod.id;

            return (
              <div
                key={mod.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
                    {completed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-cyan-400/70 shrink-0 ml-0.5" />
                    )}
                    <span className="font-bold text-cyan-300">{mod.exerciseCode}</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{meta.standards.tesdaCode}</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{meta.standards.aseCode}</span>
                    {isActive && (
                      <span className="text-emerald-300 font-bold">· ACTIVE ON BENCH</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-100 truncate">
                    {mod.titleTaglish}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 font-mono text-[10.5px] tabular-nums">
                  <div className="text-right hidden sm:block">
                    <div className="text-slate-300 font-bold">{mastery.masteryPct}% mastery</div>
                    <div className="text-[9.5px] text-slate-500">
                      Quiz: {rec?.quizAttempts ? `${rec.bestQuizScorePct}%` : 'Not taken'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenModuleQuiz(mod)}
                    className="px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 hover:border-amber-400/60 hover:text-amber-200 text-slate-300 cursor-pointer"
                  >
                    Quiz
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartLabExercise(mod)}
                    className="px-2.5 py-1 rounded-md border border-cyan-500/65 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-100 font-semibold cursor-pointer"
                  >
                    {completed ? 'Review' : rec?.capturedStepCount ? 'Resume' : 'Start'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
