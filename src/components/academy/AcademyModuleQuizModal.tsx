/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpenCheck,
  CheckCircle2,
  Cloud,
  CloudOff,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { LabModule } from '../../data/academy/universityCurriculum';
import {
  getModuleAcademicMeta,
  getModuleQuizQuestions,
} from '../../data/academy/academyStandardsAndQuizzes';
import {
  QUIZ_PASSING_SCORE_PCT,
  type QuizSubmissionResult,
} from '../../utils/academy/academyJourneyEngine';
import {
  getAcademyProgressSnapshot,
  submitModuleKnowledgeQuiz,
  subscribeAcademyProgress,
  syncAcademyProgressWithCloud,
  type AcademyProgressSnapshot,
} from '../../services/academyProgressService';
import { useAuth } from '../../context/AuthContext';
import type { BilingualLang } from '../../types/aiAssistant';

interface AcademyModuleQuizModalProps {
  module: LabModule | null;
  lang: BilingualLang;
  onClose: () => void;
  onLaunchLab?: (module: LabModule) => void;
}

export const AcademyModuleQuizModal: React.FC<AcademyModuleQuizModalProps> = ({
  module,
  lang,
  onClose,
  onLaunchLab,
}) => {
  const { user } = useAuth();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizSubmissionResult | null>(null);
  const [progressSnapshot, setProgressSnapshot] = useState<AcademyProgressSnapshot>(() =>
    getAcademyProgressSnapshot()
  );

  useEffect(() => {
    const unsub = subscribeAcademyProgress(setProgressSnapshot);
    return unsub;
  }, []);

  const questions = useMemo(
    () => (module ? getModuleQuizQuestions(module.id) : []),
    [module]
  );

  const isSignedInVerified = Boolean(user?.uid && user?.emailVerified);

  if (!module) return null;

  const meta = getModuleAcademicMeta(module.id);
  const answeredCount = questions.filter((q) => typeof answers[q.id] === 'number').length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  const handleSubmit = () => {
    if (!allAnswered) return;
    const graded = submitModuleKnowledgeQuiz(module.id, answers);
    setResult(graded);
  };

  const handleRetake = () => {
    setAnswers({});
    setResult(null);
  };

  return (
    <div
      data-testid="academy-module-quiz-modal"
      className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${module.exerciseCode} Knowledge Check Quiz`}
    >
      <div className="w-full max-w-2xl max-h-[90dvh] rounded-xl border border-cyan-500/45 bg-[#08101E] shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 bg-[#060C18] px-4 py-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-mono text-[10.5px] text-cyan-300">
              <BookOpenCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{module.exerciseCode} Knowledge Check</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-amber-300">{meta.standards.tesdaCode}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-400">{meta.standards.aseCode}</span>
            </div>
            <h3 className="mt-0.5 font-hud text-sm sm:text-base font-bold text-slate-100 leading-snug">
              {module.titleTaglish}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Knowledge Check Quiz"
            className="p-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pinned Graded Result + Local/Firestore Sync Banner */}
        {result && (
          <div className="shrink-0 border-b border-slate-800 bg-[#071120] px-4 py-3">
            <div
              data-testid="academy-quiz-result-banner"
              className={`rounded-lg border p-3 space-y-2 ${
                result.passed
                  ? 'border-emerald-500/50 bg-emerald-950/35'
                  : 'border-amber-500/50 bg-amber-950/30'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Award
                    className={`w-5 h-5 shrink-0 ${
                      result.passed ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="font-mono text-xs font-bold tabular-nums text-slate-100">
                      Score: {result.correctCount}/{result.totalQuestions} ({result.scorePct}%) —{' '}
                      <span className={result.passed ? 'text-emerald-300' : 'text-amber-300'}>
                        {result.passed ? 'CONCEPT MASTERED' : 'REVIEW & RETRY'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      {result.passed
                        ? 'Knowledge check credit recorded (30% domain mastery weight). Complete the live MNA bench steps for full 100% hands-on verification.'
                        : `Target ${QUIZ_PASSING_SCORE_PCT}% or higher. Review the electrical explanations below and retake anytime.`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRetake}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-600 bg-slate-900 hover:bg-slate-800 font-mono text-[11px] text-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retake</span>
                  </button>
                  {onLaunchLab && (
                    <button
                      type="button"
                      onClick={() => {
                        onLaunchLab(module);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-cyan-500/70 bg-cyan-600/25 hover:bg-cyan-500/35 font-mono text-[11px] font-semibold text-cyan-100 cursor-pointer"
                    >
                      <span>Open Bench Lab</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Honest Local + Firestore Cloud Persistence Status */}
              <div
                data-testid="academy-quiz-sync-status"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 font-mono text-[10.5px]"
              >
                <div className="flex items-center gap-1.5 text-slate-300">
                  {progressSnapshot.syncStatus === 'CLOUD_SYNCED' ? (
                    <>
                      <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span className="text-emerald-200">
                        Saved locally &amp; synced to Firestore cloud
                        {progressSnapshot.lastSyncedAtMs
                          ? ` · ${new Date(progressSnapshot.lastSyncedAtMs).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : ''}
                      </span>
                    </>
                  ) : progressSnapshot.syncStatus === 'SYNCING' ? (
                    <>
                      <RefreshCw
                        className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-cyan-200">
                        Saved locally · Syncing to Firestore...
                      </span>
                    </>
                  ) : progressSnapshot.syncStatus === 'SYNC_ATTENTION' ? (
                    <>
                      <CloudOff className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                      <span className="text-amber-200">
                        Saved locally · Cloud sync needs retry
                      </span>
                    </>
                  ) : isSignedInVerified ? (
                    <>
                      <ShieldCheck
                        className="w-3.5 h-3.5 text-cyan-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-slate-200">
                        Saved locally · Ready for Firestore cloud sync
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck
                        className="w-3.5 h-3.5 text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-slate-300">
                        Saved locally offline · Sign in with verified Google account for Firestore sync
                      </span>
                    </>
                  )}
                </div>

                {isSignedInVerified && progressSnapshot.syncStatus !== 'SYNCING' && (
                  <button
                    type="button"
                    data-testid="academy-quiz-sync-retry-btn"
                    onClick={() => void syncAcademyProgressWithCloud()}
                    className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-cyan-950/50 hover:bg-cyan-900/50 px-2 py-0.5 text-[10px] text-cyan-200 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {progressSnapshot.syncStatus === 'SYNC_ATTENTION' ? 'Retry Sync' : 'Sync Now'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Scrollable Questions Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">

          {questions.map((q, qIndex) => {
            const selected = answers[q.id];
            const fb = result?.feedback.find((f) => f.questionId === q.id);
            const promptText = lang === 'TL' ? q.promptTl : q.promptEn;
            const secondaryPrompt = lang === 'TL' ? q.promptEn : q.promptTl;

            return (
              <fieldset
                key={q.id}
                className="rounded-lg border border-slate-800 bg-[#0B1526] p-3.5 space-y-2.5"
              >
                <legend className="sr-only">Question {qIndex + 1}</legend>
                <div className="space-y-0.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                    Question {qIndex + 1} of {questions.length}
                  </div>
                  <p className="text-xs sm:text-[13px] font-semibold text-slate-100 leading-snug">
                    {promptText}
                  </p>
                  <p className="text-[11px] text-slate-400 leading-snug">{secondaryPrompt}</p>
                </div>

                <div className="space-y-1.5">
                  {q.options.map((opt, optIdx) => {
                    const isSelected = selected === optIdx;
                    const isCorrectOpt = Boolean(fb && q.correctIndex === optIdx);
                    const isWrongSelected = Boolean(fb && isSelected && !fb.isCorrect);

                    const optionTone = fb
                      ? isCorrectOpt
                        ? 'border-emerald-500/70 bg-emerald-950/40 text-emerald-100'
                        : isWrongSelected
                          ? 'border-rose-500/70 bg-rose-950/35 text-rose-100'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400'
                      : isSelected
                        ? 'border-cyan-400 bg-cyan-950/45 text-cyan-50'
                        : 'border-slate-800 bg-slate-950/70 text-slate-200 hover:border-slate-600';

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        data-testid={`quiz-q${qIndex}-opt${optIdx}`}
                        disabled={Boolean(result)}
                        onClick={() =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: optIdx,
                          }))
                        }
                        className={`w-full text-left rounded-md border px-3 py-2 text-xs transition-colors flex items-start gap-2.5 ${optionTone} ${
                          result ? 'cursor-default' : 'cursor-pointer'
                        }`}
                      >
                        <span className="font-mono text-[10.5px] font-bold opacity-80 shrink-0 mt-0.5">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        <span className="flex-1 leading-snug">{opt}</span>
                        {fb && isCorrectOpt && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        )}
                        {fb && isWrongSelected && (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {fb && (
                  <div className="rounded-md border border-slate-700/80 bg-[#060C17] px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
                    <span className="font-mono text-[10px] font-bold uppercase text-cyan-300 mr-1.5">
                      Engineering Note:
                    </span>
                    {lang === 'TL' ? fb.explanationTl : fb.explanationEn}
                  </div>
                )}
              </fieldset>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-800 bg-[#060C18] px-4 py-2.5 shrink-0">
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {answeredCount} / {questions.length} answered · Passing ≥ {QUIZ_PASSING_SCORE_PCT}%
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 font-mono text-[11px] text-slate-300 cursor-pointer"
            >
              Close
            </button>
            {!result && (
              <button
                type="button"
                data-testid="academy-quiz-submit-btn"
                disabled={!allAnswered}
                onClick={handleSubmit}
                className="px-3.5 py-1.5 rounded-md border border-cyan-500/75 bg-cyan-600/30 hover:bg-cyan-500/40 disabled:opacity-40 disabled:cursor-not-allowed font-mono text-[11px] font-bold text-cyan-50 cursor-pointer"
              >
                Grade Knowledge Check
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
