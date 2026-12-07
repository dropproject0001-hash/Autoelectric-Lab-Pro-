/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, HelpCircle, Lightbulb } from 'lucide-react';
import type { LabGuidanceStep } from '../../data/universityLabCurriculum';
import { resolveStepCoachingGuide } from '../../data/academy/academyStandardsAndQuizzes';
import { trackCoachingHintRevealed } from '../../services/academyProgressService';
import type { BilingualLang } from '../../types/aiAssistant';

interface StepCoachingDrawerProps {
  moduleId: string;
  exerciseCode: string;
  totalSteps: number;
  step: LabGuidanceStep;
  lang?: BilingualLang;
  overrideWhyEn?: string;
  overrideWhyTl?: string;
}

export const StepCoachingDrawer: React.FC<StepCoachingDrawerProps> = ({
  moduleId,
  exerciseCode,
  totalSteps,
  step,
  lang = 'EN',
  overrideWhyEn,
  overrideWhyTl,
}) => {
  const [showTheory, setShowTheory] = useState(false);
  const [revealedHintTier, setRevealedHintTier] = useState<0 | 1 | 2 | 3>(0);

  const guide = useMemo(
    () => resolveStepCoachingGuide(moduleId, step),
    [moduleId, step]
  );

  const whyText =
    lang === 'TL'
      ? overrideWhyTl || guide.whyWeTestTl
      : overrideWhyEn || guide.whyWeTestEn;

  const handleAdvanceHint = () => {
    setRevealedHintTier((prev) => {
      if (prev >= 3) return 0;
      const next = (prev + 1) as 1 | 2 | 3;
      trackCoachingHintRevealed(moduleId, exerciseCode, totalSteps);
      return next;
    });
  };

  return (
    <div className="space-y-1.5 pt-1">
      {/* Compact Progressive Disclosure Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`why-we-test-btn-${step.id}`}
          aria-expanded={showTheory}
          onClick={() => setShowTheory((prev) => !prev)}
          className={`inline-flex min-h-[26px] items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
            showTheory
              ? 'border-cyan-400/70 bg-cyan-950/50 text-cyan-200'
              : 'border-slate-700/80 bg-[#070E1A] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200'
          }`}
        >
          <BookOpen className="w-3 h-3 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>Why We Test</span>
          {showTheory ? (
            <ChevronUp className="w-3 h-3 opacity-80" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3 h-3 opacity-80" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          data-testid={`progressive-hint-btn-${step.id}`}
          aria-expanded={revealedHintTier > 0}
          onClick={handleAdvanceHint}
          className={`inline-flex min-h-[26px] items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
            revealedHintTier > 0
              ? 'border-amber-400/65 bg-amber-950/45 text-amber-200'
              : 'border-slate-700/80 bg-[#070E1A] text-slate-300 hover:border-amber-400/50 hover:text-amber-200'
          }`}
        >
          <Lightbulb className="w-3 h-3 text-amber-400 shrink-0" aria-hidden="true" />
          <span>
            {revealedHintTier === 0
              ? 'Coach Hint (0/3)'
              : revealedHintTier < 3
                ? `Next Hint (${revealedHintTier}/3)`
                : 'Hide Hints (3/3)'}
          </span>
        </button>
      </div>

      {/* Expandable Why-We-Test Theory Card */}
      {showTheory && (
        <div
          data-testid={`why-we-test-panel-${step.id}`}
          className="rounded-md border border-cyan-500/35 bg-[#061322] px-2.5 py-2 text-[11px] text-slate-200 leading-relaxed space-y-1"
        >
          <div className="flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase tracking-wider text-cyan-300">
            <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Electrical Physics &amp; Diagnostic Rationale</span>
          </div>
          <p>{whyText}</p>
        </div>
      )}

      {/* Expandable 3-Tier Progressive Coaching Hints */}
      {revealedHintTier > 0 && (
        <div
          data-testid={`progressive-hint-panel-${step.id}`}
          className="rounded-md border border-amber-500/35 bg-[#1B1306] px-2.5 py-2 text-[11px] text-amber-100/95 leading-relaxed space-y-1.5"
        >
          <div>
            <span className="font-mono text-[9.5px] font-bold uppercase text-amber-300 mr-1.5">
              Hint 1 · Concept:
            </span>
            <span>{guide.level1Concept}</span>
          </div>

          {revealedHintTier >= 2 && (
            <div className="border-t border-amber-500/20 pt-1">
              <span className="font-mono text-[9.5px] font-bold uppercase text-amber-300 mr-1.5">
                Hint 2 · Setup:
              </span>
              <span>{guide.level2ProbeSetup}</span>
            </div>
          )}

          {revealedHintTier >= 3 && (
            <div className="border-t border-amber-500/20 pt-1">
              <span className="font-mono text-[9.5px] font-bold uppercase text-amber-300 mr-1.5">
                Hint 3 · Isolation:
              </span>
              <span>{guide.level3Isolation}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
