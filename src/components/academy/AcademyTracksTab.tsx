/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Cpu,
  Play,
  Search,
} from 'lucide-react';
import {
  ACADEMY_CURRICULUM_MODULES,
  ACADEMY_TRAINING_LEVELS,
  type LabModule,
} from '../../data/academy/universityCurriculum';
import {
  ACADEMY_COMPETENCY_DOMAINS,
  getModuleAcademicMeta,
  type CompetencyDomainId,
  type IndustryCareerTrackId,
} from '../../data/academy/academyStandardsAndQuizzes';
import {
  getModuleMasteryPct,
  getPrerequisiteStatus,
  isModuleLabCompleted,
  type StudentAcademicProfile,
} from '../../utils/academy/academyJourneyEngine';
import type { BilingualLang } from '../../types/aiAssistant';

interface AcademyTracksTabProps {
  lang: BilingualLang;
  profile: StudentAcademicProfile;
  activeModuleId: string | null;
  completedExerciseCodes: readonly string[];
  onStartLabExercise: (module: LabModule) => void;
  onOpenModuleQuiz: (module: LabModule) => void;
}

export const AcademyTracksTab: React.FC<AcademyTracksTabProps> = ({
  lang,
  profile,
  activeModuleId,
  completedExerciseCodes,
  onStartLabExercise,
  onOpenModuleQuiz,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<'ALL' | CompetencyDomainId>('ALL');
  const [trackFilter, setTrackFilter] = useState<'ALL' | IndustryCareerTrackId>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'TODO' | 'COMPLETED'>('ALL');

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ACADEMY_CURRICULUM_MODULES.filter((mod) => {
      const meta = getModuleAcademicMeta(mod.id);
      const completed = isModuleLabCompleted(mod, profile, completedExerciseCodes);

      if (domainFilter !== 'ALL' && meta.domainId !== domainFilter) return false;
      if (trackFilter !== 'ALL' && !meta.careerTracks.includes(trackFilter)) return false;
      if (statusFilter === 'TODO' && completed) return false;
      if (statusFilter === 'COMPLETED' && !completed) return false;

      if (!q) return true;
      const haystack = [
        mod.exerciseCode,
        mod.titleTaglish,
        mod.objectiveTaglish,
        mod.targetUnit,
        mod.dtcCodes.join(' '),
        meta.standards.tesdaCode,
        meta.standards.aseCode,
        meta.standards.oemTier,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, domainFilter, trackFilter, statusFilter, profile, completedExerciseCodes]);

  return (
    <div data-testid="academy-tracks-tab" className="p-4 space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-800 bg-[#0A1323] p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search LAB code, DTC (P0642, U0100), TESDA, ASE..."
            aria-label="Search curriculum modules"
            className="w-full rounded-md border border-slate-700 bg-[#060C18] pl-8 pr-3 py-1.5 font-mono text-[11px] text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by industry standard track"
          value={trackFilter}
          onChange={(e) => setTrackFilter(e.target.value as 'ALL' | IndustryCareerTrackId)}
          className="rounded-md border border-slate-700 bg-[#060C18] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
        >
          <option value="ALL">All Industry Tracks</option>
          <option value="TESDA_NC_II_III">TESDA NC II–III</option>
          <option value="ASE_A6_L1">ASE A6 / L1</option>
          <option value="OEM_DIAGNOSTIC">OEM Tech L1–L3</option>
        </select>

        <select
          aria-label="Filter by competency domain"
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value as 'ALL' | CompetencyDomainId)}
          className="rounded-md border border-slate-700 bg-[#060C18] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
        >
          <option value="ALL">All 5 Domains</option>
          {ACADEMY_COMPETENCY_DOMAINS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.axisLabel}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by completion status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'TODO' | 'COMPLETED')}
          className="rounded-md border border-slate-700 bg-[#060C18] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
        >
          <option value="ALL">All Status ({filteredModules.length})</option>
          <option value="TODO">Remaining</option>
          <option value="COMPLETED">Assessed</option>
        </select>
      </div>

      {/* 3-Column Difficulty Matrix (preserves data-tier-column contract) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {ACADEMY_TRAINING_LEVELS.map((tier) => {
          const tierModules = filteredModules.filter((m) => m.level === tier.id);
          const accentBorder =
            tier.accentTone === 'emerald'
              ? 'border-emerald-500/45 bg-emerald-950/15'
              : tier.accentTone === 'amber'
                ? 'border-amber-500/45 bg-amber-950/15'
                : 'border-rose-500/45 bg-rose-950/15';
          const badgeClass =
            tier.accentTone === 'emerald'
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
              : tier.accentTone === 'amber'
                ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                : 'bg-rose-500/20 text-rose-200 border-rose-500/50';

          return (
            <section
              key={tier.id}
              data-tier-column={tier.id}
              className={`rounded-xl border p-3 flex flex-col gap-3 ${accentBorder}`}
            >
              <div className="space-y-1 border-b border-slate-800/80 pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold uppercase ${badgeClass}`}
                  >
                    {tier.shortLabel}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {tierModules.length} Modules
                  </span>
                </div>
                <h3 className="font-hud text-sm font-bold text-slate-100">
                  {tier.titleTaglish}
                </h3>
                <p className="text-[11px] text-slate-400 leading-snug">
                  {tier.subtitleTaglish}
                </p>
              </div>

              {tierModules.length === 0 ? (
                <p className="text-[11px] font-mono text-slate-500 py-4 text-center">
                  No modules match current filters.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {tierModules.map((mod) => {
                    const meta = getModuleAcademicMeta(mod.id);
                    const isActive = activeModuleId === mod.id;
                    const isCompleted = isModuleLabCompleted(mod, profile, completedExerciseCodes);
                    const prereq = getPrerequisiteStatus(mod.id, profile, completedExerciseCodes);
                    const rec = profile.modules[mod.id];
                    const mastery = getModuleMasteryPct(mod, profile, completedExerciseCodes);

                    return (
                      <article
                        key={mod.id}
                        className={`rounded-lg border p-3 space-y-2 transition-colors ${
                          isActive
                            ? 'border-cyan-400 bg-cyan-950/35'
                            : 'border-slate-800 bg-slate-900/75 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-cyan-300">
                            {isCompleted && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                            <span>{mod.exerciseCode}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[9.5px] text-slate-400 truncate max-w-[175px]">
                            <Cpu className="w-3 h-3 text-cyan-400 shrink-0" />
                            <span className="truncate">{mod.targetUnit}</span>
                          </span>
                        </div>

                        <h4 className="font-hud text-xs font-bold text-slate-100 leading-snug">
                          {mod.titleTaglish}
                        </h4>

                        {/* Clean Unboxed Standards Metadata */}
                        <div className="font-mono text-[9.5px] text-amber-300/90 leading-snug">
                          {meta.standards.tesdaCode} · {meta.standards.aseCode} ·{' '}
                          {meta.standards.oemTier}
                        </div>

                        <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                          {mod.objectiveTaglish}
                        </p>

                        {!prereq.met && (
                          <div className="font-mono text-[9.5px] text-slate-400">
                            Suggested prior: {prereq.missingExerciseCodes.join(', ')}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 border-t border-slate-800/90 pt-2 font-mono text-[10px] text-slate-400 tabular-nums">
                          <span className="inline-flex items-center gap-2">
                            <span className="inline-flex items-center gap-1">
                              <BookOpen className="w-3 h-3" />
                              {mod.steps.length} steps
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {meta.estimatedMinutes}m
                            </span>
                          </span>
                          <span className="text-cyan-300 font-semibold">
                            {mastery.masteryPct}% ·{' '}
                            {rec?.quizAttempts ? `Quiz ${rec.bestQuizScorePct}%` : 'Quiz —'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1.5 pt-0.5">
                          <button
                            type="button"
                            data-testid={`tracks-quiz-btn-${mod.exerciseCode}`}
                            onClick={() => onOpenModuleQuiz(mod)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-950/80 hover:border-amber-400/65 hover:text-amber-200 text-slate-300 font-mono text-[10px] cursor-pointer"
                          >
                            <BookOpenCheck className="w-3 h-3 text-amber-300" />
                            <span>Quiz</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onStartLabExercise(mod)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-cyan-500/70 bg-cyan-600/25 hover:bg-cyan-500/35 text-cyan-100 font-mono text-[10.5px] font-semibold cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>
                              {lang === 'TL'
                                ? isCompleted
                                  ? 'Ulitin ang Lab'
                                  : 'Simulan ang Lab'
                                : isCompleted
                                  ? 'Review Lab'
                                  : 'Start Lab Exercise'}
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
