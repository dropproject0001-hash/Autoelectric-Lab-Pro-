/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  FileCheck2,
  Film,
  GraduationCap,
  Lock,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  evaluateUniversityLabModule,
  getUniversityTierMeta,
  type CapturedLabStepEvidence,
  type LabGuidanceStep,
  type LabStepLiveEvaluation,
  type LiveBenchEvaluationInput,
  type UniversityLabModule,
} from '../data/universityLabCurriculum';
import type { EcuPin } from '../types/ecu';
import { DEFAULT_ECU_PINS } from '../utils/circuitSolver';
import {
  DEFAULT_INSTRUCTOR_TUTORIAL_SETTINGS,
  isStepTutorialEligibleTier,
  type InstructorTutorialSettings,
  type TutorialDurationSec,
  type TutorialNarrationStyle,
} from '../utils/stepTutorialBuilder';
import {
  batchPregenerateModuleTutorials,
  clearStepTutorialCacheForModule,
  listCachedKeysForModule,
  subscribeStepTutorialCache,
  type CachedStepTutorialEntry,
} from '../services/stepTutorialCacheService';
import { StepTutorialVideoModal } from './academy/StepTutorialVideoModal';
import { StepCoachingDrawer } from './academy/StepCoachingDrawer';
import { AcademyModuleQuizModal } from './academy/AcademyModuleQuizModal';
import { getAcademyModuleById } from '../data/academy/universityCurriculum';
import { getModuleAcademicMeta } from '../data/academy/academyStandardsAndQuizzes';
import {
  getAcademyProgressSnapshot,
  subscribeAcademyProgress,
  syncCapturedLabProgress,
  type AcademyProgressSnapshot,
} from '../services/academyProgressService';
import { shouldPromptModuleCompletionQuiz } from '../utils/academy/academyJourneyEngine';

export interface UniversityLabGuidanceCardProps {
  module: UniversityLabModule;
  ecuPins?: readonly EcuPin[];
  liveBench: LiveBenchEvaluationInput;
  capturedByStepId: Record<string, CapturedLabStepEvidence>;
  onCaptureStep: (step: LabGuidanceStep, evaluation: LabStepLiveEvaluation) => void;
  onFocusProbePin: (pinId: string, label: string, openScope?: boolean) => void;
  onOpenVerifiedPdfExport: (tab?: 'EXPORT' | 'VERIFY') => void;
  onExitModule: () => void;
}

const NARRATION_STYLE_OPTIONS: ReadonlyArray<{
  value: TutorialNarrationStyle;
  label: string;
}> = [
  { value: 'TAGLISH_COACH', label: 'Taglish Coach' },
  { value: 'CONCISE_BENCH', label: 'Concise Bench' },
  { value: 'INSTRUCTOR_DETAILED', label: 'Instructor Detailed' },
];

const DURATION_OPTIONS: readonly TutorialDurationSec[] = [5, 6, 8];

export const UniversityLabGuidanceCard: React.FC<UniversityLabGuidanceCardProps> = ({
  module,
  ecuPins = DEFAULT_ECU_PINS,
  liveBench,
  capturedByStepId,
  onCaptureStep,
  onFocusProbePin,
  onOpenVerifiedPdfExport,
  onExitModule,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [showInstructorPanel, setShowInstructorPanel] = useState(false);
  const [tutorialSettings, setTutorialSettings] = useState<InstructorTutorialSettings>(
    DEFAULT_INSTRUCTOR_TUTORIAL_SETTINGS
  );
  const [activeTutorialStep, setActiveTutorialStep] = useState<LabGuidanceStep | null>(null);
  const [isQuizModalOpen, setIsQuizModalOpen] = useState(false);
  const [dismissedPromptModuleIds, setDismissedPromptModuleIds] = useState<Set<string>>(
    () => new Set()
  );
  const [progressSnapshot, setProgressSnapshot] = useState<AcademyProgressSnapshot>(() =>
    getAcademyProgressSnapshot()
  );
  const [cachedByStepId, setCachedByStepId] = useState<Record<string, CachedStepTutorialEntry>>(
    {}
  );
  const [batchProgress, setBatchProgress] = useState<{
    running: boolean;
    completed: number;
    total: number;
  }>({ running: false, completed: 0, total: 0 });
  const batchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsub = subscribeAcademyProgress(setProgressSnapshot);
    return unsub;
  }, []);

  const tutorialEligible = isStepTutorialEligibleTier(module.tier);
  const academicMeta = useMemo(() => getModuleAcademicMeta(module.id), [module.id]);
  const quizModule = useMemo(() => getAcademyModuleById(module.id), [module.id]);

  const refreshCachedMap = useCallback(async () => {
    if (!tutorialEligible) {
      setCachedByStepId({});
      return;
    }
    const map = await listCachedKeysForModule(
      module.id,
      tutorialSettings.narrationStyle,
      tutorialSettings.durationSec
    );
    setCachedByStepId(map);
  }, [
    tutorialEligible,
    module.id,
    tutorialSettings.narrationStyle,
    tutorialSettings.durationSec,
  ]);

  useEffect(() => {
    void refreshCachedMap();
    const unsub = subscribeStepTutorialCache(() => {
      void refreshCachedMap();
    });
    return () => {
      unsub();
    };
  }, [refreshCachedMap]);

  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
    };
  }, []);

  const handleBatchPregenerate = async () => {
    if (!tutorialEligible || batchProgress.running) return;
    batchAbortRef.current?.abort();
    const ctrl = new AbortController();
    batchAbortRef.current = ctrl;
    setBatchProgress({ running: true, completed: 0, total: module.steps.length });

    try {
      await batchPregenerateModuleTutorials({
        module,
        ecuPins,
        narrationStyle: tutorialSettings.narrationStyle,
        durationSec: tutorialSettings.durationSec,
        signal: ctrl.signal,
        onProgress: (completed, total) => {
          setBatchProgress({ running: true, completed, total });
        },
      });
    } finally {
      setBatchProgress((prev) => ({ ...prev, running: false }));
      void refreshCachedMap();
    }
  };

  const tierMeta = useMemo(() => getUniversityTierMeta(module.tier), [module.tier]);
  const evaluations = useMemo(
    () => evaluateUniversityLabModule(module, liveBench),
    [module, liveBench]
  );

  const capturedCount = useMemo(
    () => module.steps.filter((s) => Boolean(capturedByStepId[s.id])).length,
    [module.steps, capturedByStepId]
  );

  useEffect(() => {
    if (capturedCount > 0) {
      syncCapturedLabProgress(module.id, module.exerciseCode, capturedCount, module.steps.length);
    }
  }, [module.id, module.exerciseCode, module.steps.length, capturedCount]);

  const cachedTutorialCount = useMemo(
    () => module.steps.filter((s) => Boolean(cachedByStepId[s.id])).length,
    [module.steps, cachedByStepId]
  );

  const showCompletionQuizBanner = useMemo(
    () =>
      Boolean(quizModule) &&
      shouldPromptModuleCompletionQuiz({
        moduleId: module.id,
        capturedStepCount: capturedCount,
        totalSteps: module.steps.length,
        profile: progressSnapshot.profile,
        dismissedModuleIds: dismissedPromptModuleIds,
      }),
    [
      quizModule,
      module.id,
      capturedCount,
      module.steps.length,
      progressSnapshot.profile,
      dismissedPromptModuleIds,
    ]
  );

  const tierAccentClass =
    tierMeta.accentTone === 'emerald'
      ? 'text-emerald-400'
      : tierMeta.accentTone === 'amber'
        ? 'text-amber-400'
        : 'text-rose-400';

  return (
    <section
      aria-label="University Lab Step-by-Step Guidance Card"
      className="shrink-0 rounded-xl border border-[#203653] bg-[#0a1220] text-[#eaf3ff]"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#203653] bg-[#0e192a] px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#91a4bd]">
            <GraduationCap className={`h-3.5 w-3.5 shrink-0 ${tierAccentClass}`} aria-hidden="true" />
            <span className={`font-semibold ${tierAccentClass}`}>{tierMeta.titleTaglish}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-[#eaf3ff]">{module.exerciseCode}</span>
            {module.dtcCodes.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-amber-300">DTC {module.dtcCodes.join(', ')}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono text-amber-300/90">
              {academicMeta.standards.tesdaCode} · {academicMeta.standards.aseCode}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-cyan-300">
              {capturedCount}/{module.steps.length} Steps Captured
            </span>
          </div>
          <h3 className="mt-0.5 truncate text-sm font-semibold text-[#eaf3ff]">
            {module.titleTaglish}
          </h3>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {quizModule && (
            <button
              type="button"
              data-testid="bench-lab-knowledge-check-btn"
              onClick={() => setIsQuizModalOpen(true)}
              className="hw-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border-amber-400/50 px-2.5 py-1.5 font-mono text-[11px] text-amber-200 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpenCheck className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
              <span>Knowledge Check</span>
            </button>
          )}
          {tutorialEligible && (
            <button
              type="button"
              data-testid="instructor-tutorial-panel-toggle"
              aria-expanded={showInstructorPanel}
              onClick={() => {
                setIsCollapsed(false);
                setShowInstructorPanel((prev) => !prev);
              }}
              className={`hw-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                showInstructorPanel
                  ? 'border-[#19C8F5]/65 bg-[#0E2238] text-[#19C8F5]'
                  : 'text-cyan-200 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Tutorial Controls</span>
              <span className="rounded bg-[#050A12] px-1.5 py-0.5 text-[10px] text-[#91a4bd] tabular-nums">
                {cachedTutorialCount}/{module.steps.length}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenVerifiedPdfExport('EXPORT')}
            className="hw-btn hw-btn-amber inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[11px] font-bold text-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Export Verified Lab PDF</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenVerifiedPdfExport('VERIFY')}
            className="hw-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-cyan-200 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Offline Verifier</span>
          </button>
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Palawakin ang lab guidance' : 'Itupi ang lab guidance'}
            className="hw-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-[#91a4bd] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isCollapsed ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Steps</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onExitModule}
            aria-label="Isara ang University Lab module"
            className="hw-btn inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg text-[#91a4bd] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Module-Completion Knowledge-Check Auto-Prompt Banner */}
      {showCompletionQuizBanner && (
        <div
          data-testid="module-completion-quiz-banner"
          role="region"
          aria-label="Module Completion Knowledge Check Prompt"
          className="flex flex-wrap items-center justify-between gap-2.5 border-b border-emerald-500/40 bg-emerald-950/35 px-3.5 py-2.5"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-bold text-emerald-200 leading-snug">
                All {module.steps.length} bench measurements captured — test your{' '}
                {module.exerciseCode} mastery
              </div>
              <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                Lock in your 30% concept mastery score for{' '}
                <span className="font-mono text-amber-200">
                  {academicMeta.standards.tesdaCode}
                </span>{' '}
                ·{' '}
                <span className="font-mono text-cyan-200">
                  {academicMeta.standards.aseCode}
                </span>{' '}
                (saved locally &amp; synced to Firestore when signed in).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="module-completion-launch-quiz-btn"
              onClick={() => setIsQuizModalOpen(true)}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-emerald-400/75 bg-emerald-500/20 hover:bg-emerald-500/30 px-3 py-1 font-mono text-[11px] font-bold text-emerald-100 whitespace-nowrap cursor-pointer transition-colors"
            >
              <BookOpenCheck className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
              <span>Launch Knowledge Check Quiz</span>
            </button>
            <button
              type="button"
              data-testid="module-completion-dismiss-btn"
              onClick={() =>
                setDismissedPromptModuleIds((prev) => {
                  const next = new Set(prev);
                  next.add(module.id);
                  return next;
                })
              }
              aria-label="Dismiss knowledge check prompt for this module"
              className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-md border border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Step-by-Step Interactive Guidance Body */}
      {!isCollapsed && (
        <div className="max-h-[320px] overflow-y-auto p-3.5 space-y-2.5">
          {/* Collapsible Instructor Customization & Batch Pre-Generation Panel (Level 1 & Level 2) */}
          {tutorialEligible && showInstructorPanel && (
            <div
              data-testid="instructor-tutorial-panel"
              className="rounded-xl border border-[#19C8F5]/35 bg-[#060E1B] p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#203653] pb-2">
                <div className="flex items-center gap-2 font-mono text-[11px] font-bold text-[#19C8F5]">
                  <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Instructor Step Video &amp; Schematic Customization</span>
                </div>
                <span className="font-mono text-[10.5px] text-[#91A4BD] tabular-nums">
                  Step Cache: {cachedTutorialCount}/{module.steps.length} Ready
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                {/* Narration Style */}
                <label className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#91A4BD]">
                    Narration Style
                  </span>
                  <select
                    aria-label="Narration style"
                    value={tutorialSettings.narrationStyle}
                    onChange={(e) =>
                      setTutorialSettings((prev) => ({
                        ...prev,
                        narrationStyle: e.target.value as TutorialNarrationStyle,
                      }))
                    }
                    className="w-full rounded-md border border-[#203653] bg-[#0A1220] px-2.5 py-1.5 font-mono text-[11px] text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
                  >
                    {NARRATION_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Clip Duration (5s / 6s / 8s) */}
                <div className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#91A4BD]">
                    Clip Duration (16:9)
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {DURATION_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          setTutorialSettings((prev) => ({ ...prev, durationSec: sec }))
                        }
                        className={`min-h-[30px] rounded-md border font-mono text-[11px] tabular-nums cursor-pointer ${
                          tutorialSettings.durationSec === sec
                            ? 'border-[#19C8F5]/75 bg-[#0E2238] text-[#19C8F5] font-bold'
                            : 'border-[#203653] bg-[#0A1220] text-[#91A4BD] hover:text-white'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                {/* Voice Default & Batch Actions */}
                <div className="space-y-1">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-[#91A4BD]">
                    Voice &amp; Cache Actions
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setTutorialSettings((prev) => ({
                          ...prev,
                          voiceGuidanceEnabled: !prev.voiceGuidanceEnabled,
                        }))
                      }
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2 font-mono text-[11px] cursor-pointer ${
                        tutorialSettings.voiceGuidanceEnabled
                          ? 'border-[#20D889]/55 bg-[#0A261B] text-[#8DF0C1]'
                          : 'border-[#203653] bg-[#0A1220] text-[#91A4BD]'
                      }`}
                    >
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                      <span>Voice {tutorialSettings.voiceGuidanceEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="batch-pregenerate-tutorials-btn"
                      onClick={() => {
                        if (batchProgress.running) {
                          batchAbortRef.current?.abort();
                        } else {
                          void handleBatchPregenerate();
                        }
                      }}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#19C8F5]/60 bg-[#0E2238] px-2.5 font-mono text-[11px] font-semibold text-[#EAF3FF] hover:bg-[#14304E] cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3 text-[#19C8F5]" aria-hidden="true" />
                      <span>
                        {batchProgress.running
                          ? `Cancel (${batchProgress.completed}/${batchProgress.total})`
                          : 'Batch Pre-Generate'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void clearStepTutorialCacheForModule(module.id)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#203653] bg-[#0A1220] px-2 font-mono text-[11px] text-[#91A4BD] hover:border-rose-400/50 hover:text-rose-200 cursor-pointer"
                      title="Clear cached tutorials for this module"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Target Unit & Taglish Objective */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[#91a4bd]">
            <div>
              <span className="font-semibold text-[#eaf3ff]">Target Unit:</span> {module.targetUnit}
              <span className="mx-2" aria-hidden="true">·</span>
              <span className="font-semibold text-[#eaf3ff]">Layunin:</span> {module.objectiveTaglish}
            </div>
            <span className="font-mono text-[10.5px] text-slate-400">
              Simulated Bench MNA Auto-Grade
            </span>
          </div>

          {/* Interactive Step Rows */}
          <div className="grid grid-cols-1 gap-2 xl:grid-cols-3">
            {module.steps.map((step, idx) => {
              const evalResult = evaluations[idx];
              const captured = capturedByStepId[step.id];
              const cachedTutorial = cachedByStepId[step.id];

              const statusVisual =
                evalResult.status === 'PASSED'
                  ? {
                      text: 'PASSED',
                      color: 'text-emerald-300',
                      border: 'border-emerald-500/40 bg-[#082119]/45',
                      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />,
                    }
                  : evalResult.status === 'FAULT_CONFIRMED'
                    ? {
                        text: 'FAULT CONFIRMED',
                        color: 'text-amber-300',
                        border: 'border-amber-500/45 bg-[#261a08]/45',
                        icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />,
                      }
                    : evalResult.status === 'OUT_OF_RANGE'
                      ? {
                          text: 'OUT OF TOLERANCE',
                          color: 'text-rose-300',
                          border: 'border-rose-500/45 bg-[#290c16]/45',
                          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />,
                        }
                      : {
                          text: 'WAITING SETUP',
                          color: 'text-slate-300',
                          border: 'border-[#203653] bg-[#0e1726]',
                          icon: <Crosshair className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />,
                        };

              const canCapture =
                evalResult.setupReady &&
                !evalResult.hasDmmWarning &&
                (evalResult.status === 'PASSED' ||
                  evalResult.status === 'FAULT_CONFIRMED' ||
                  evalResult.status === 'OUT_OF_RANGE');

              return (
                <div
                  key={step.id}
                  className={`flex flex-col justify-between gap-2 rounded-lg border p-3 ${statusVisual.border}`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-mono text-[11.5px] font-bold text-[#eaf3ff] leading-snug">
                        {step.titleTaglish}
                      </h4>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] font-bold whitespace-nowrap ${statusVisual.color}`}
                      >
                        {statusVisual.icon}
                        <span>{statusVisual.text}</span>
                      </span>
                    </div>

                    <p className="text-[11.5px] leading-relaxed text-slate-300">
                      {step.instructionTaglish}
                    </p>

                    {/* Clean Unboxed Technical Metadata */}
                    <div className="space-y-0.5 border-t border-white/10 pt-1.5 font-mono text-[10.5px] text-slate-300 tabular-nums">
                      <div>
                        <span className="text-slate-400">DMM:</span> {step.dmmModeDisplay}
                        <span className="mx-1.5 text-slate-500" aria-hidden="true">·</span>
                        <span className="text-slate-400">PSU:</span>{' '}
                        <span className={evalResult.psuOk ? 'text-emerald-300' : 'text-amber-300'}>
                          {step.requiredPsuState} {evalResult.psuOk ? 'OK' : 'Check'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Probes:</span> Red (+) {step.redProbeLabel} → Black (-) {step.blackProbeLabel}
                      </div>
                      <div>
                        <span className="text-slate-400">Criteria:</span> {step.expectedReadingLabel}
                        <span className="mx-1.5 text-slate-500" aria-hidden="true">·</span>
                        <span className="text-slate-400">{step.toleranceLabel}</span>
                      </div>
                    </div>

                    {/* Live MNA Reading + Feedback */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/10 bg-[#070d17] px-2.5 py-1.5 font-mono tabular-nums">
                      <span className="text-[10.5px] text-slate-400">Live DMM:</span>
                      <span className={`text-xs font-bold ${statusVisual.color}`}>
                        {evalResult.setupReady
                          ? `${evalResult.liveDisplay} ${evalResult.liveUnit}`
                          : 'I-setup ang probes/DMM'}
                      </span>
                    </div>

                    <p className="text-[11px] leading-snug text-slate-300">
                      {evalResult.feedbackTaglish}
                    </p>

                    <StepCoachingDrawer
                      moduleId={module.id}
                      exerciseCode={module.exerciseCode}
                      totalSteps={module.steps.length}
                      step={step}
                      lang="EN"
                    />
                  </div>

                  {/* Step Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10 pt-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onFocusProbePin(step.focusPinId, step.focusPinLabel, false)}
                        className="hw-btn inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 py-1 font-mono text-[10.5px] text-cyan-200 hover:text-white whitespace-nowrap cursor-pointer"
                      >
                        <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Focus {step.focusPinLabel}</span>
                      </button>

                      {tutorialEligible && (
                        <button
                          type="button"
                          data-testid={`watch-step-tutorial-${step.id}`}
                          onClick={() => setActiveTutorialStep(step)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#19C8F5]/55 bg-[#0E2238] px-2 py-1 font-mono text-[10.5px] font-semibold text-[#EAF3FF] hover:bg-[#14304E] hover:border-[#19C8F5] whitespace-nowrap cursor-pointer transition-colors"
                        >
                          <PlayCircle className="h-3 w-3 shrink-0 text-[#19C8F5]" aria-hidden="true" />
                          <span>Watch Step Tutorial</span>
                          {cachedTutorial && (
                            <span
                              title="Cached locally"
                              className="rounded bg-[#060E1B] px-1 py-0.2 text-[9px] text-[#20D889]"
                            >
                              {cachedTutorial.mode === 'AI_VIDEO' ? 'HD' : 'SIM'}
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!canCapture}
                      onClick={() => onCaptureStep(step, evalResult)}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[10.5px] font-bold whitespace-nowrap transition-colors ${
                        captured
                          ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-200 cursor-pointer hover:bg-emerald-900/60'
                          : canCapture
                            ? 'border-amber-400/60 bg-amber-950/60 text-amber-100 cursor-pointer hover:bg-amber-900/60'
                            : 'border-slate-700 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {captured
                          ? `Locked (${captured.measuredDisplay} ${captured.measuredUnit})`
                          : 'Capture Reading'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTutorialStep && (
        <StepTutorialVideoModal
          isOpen={Boolean(activeTutorialStep)}
          onClose={() => setActiveTutorialStep(null)}
          module={module}
          step={activeTutorialStep}
          ecuPins={ecuPins}
          settings={tutorialSettings}
          onFocusProbePin={onFocusProbePin}
        />
      )}

      {isQuizModalOpen && quizModule && (
        <AcademyModuleQuizModal
          module={quizModule}
          lang="EN"
          onClose={() => setIsQuizModalOpen(false)}
        />
      )}
    </section>
  );
};

