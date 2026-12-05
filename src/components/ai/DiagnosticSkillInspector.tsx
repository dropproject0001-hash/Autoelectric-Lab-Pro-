/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  Pin,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type { LabTab } from '../LabTopNav';
import type {
  BenchTelemetry,
  BilingualLang,
  DiagnosticSkillChecklistItem,
  DiagnosticSkillEvaluation,
  DiagnosticSkillId,
  DiagnosticSkillStepStatus,
} from '../../types/aiAssistant';
import {
  AUTOMOTIVE_DIAGNOSTIC_SKILLS,
  evaluateSkillChecklistWithTelemetry,
  proposeSkillBenchActionCheck,
} from '../../services/ai/diagnosticAgentSkills';

function getStepStatusMeta(
  status: DiagnosticSkillStepStatus,
  lang: BilingualLang
): { glyph: string; label: string; textClass: string } {
  if (status === 'VERIFIED') {
    return {
      glyph: '●',
      label: lang === 'TL' ? 'Verified' : 'Verified',
      textClass: 'text-emerald-400',
    };
  }
  if (status === 'BLOCKED') {
    return {
      glyph: '▲',
      label: lang === 'TL' ? 'Safety Block' : 'Blocked',
      textClass: 'text-rose-400',
    };
  }
  if (status === 'CAUTION') {
    return {
      glyph: '▲',
      label: lang === 'TL' ? 'Caution' : 'Caution',
      textClass: 'text-amber-400',
    };
  }
  return {
    glyph: '○',
    label: lang === 'TL' ? 'Pending' : 'Pending',
    textClass: 'text-slate-400',
  };
}

function mapActionTabToLabTab(actionTab?: string): LabTab | null {
  if (!actionTab) return null;
  const upper = actionTab.toUpperCase();
  if (upper === 'BENCH_LAB') return 'BENCH_LAB';
  if (upper === 'PINOUTS' || upper === 'ECU_PINOUT') return 'ECU_PINOUT';
  if (upper === 'OSCILLOSCOPE') return 'OSCILLOSCOPE';
  if (upper === 'PCB_SCANNER') return 'PCB_SCANNER';
  if (upper === 'REPAIR_GUIDE') return 'REPAIR_GUIDE';
  if (upper === 'WIRING_DIAGRAM') return 'WIRING_DIAGRAM';
  if (upper === 'THREE_D_TWIN') return 'THREE_D_TWIN';
  return null;
}

export interface ActiveSkillChecklistCardProps {
  skillEvaluation: DiagnosticSkillEvaluation;
  telemetry?: Partial<BenchTelemetry>;
  lang: BilingualLang;
  manualCompletedStepIds?: Set<string>;
  onToggleManualStep?: (stepId: string) => void;
  onOpenInspector?: (skillId: DiagnosticSkillId) => void;
  onRunPrompt?: (prompt: string) => void;
  onNavigateTab?: (tab: LabTab) => void;
  compact?: boolean;
}

export const ActiveSkillChecklistCard: React.FC<ActiveSkillChecklistCardProps> = ({
  skillEvaluation,
  telemetry,
  lang,
  manualCompletedStepIds,
  onToggleManualStep,
  onOpenInspector,
  onRunPrompt,
  onNavigateTab,
  compact = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(!compact);
  const [authFeedback, setAuthFeedback] = useState<{
    stepId: string;
    decision: 'ALLOW' | 'CONFIRM' | 'BLOCK';
    message: string;
  } | null>(null);

  // Reactively re-evaluate checklist against live bench telemetry + manual check-offs
  const liveEval = useMemo(
    () =>
      evaluateSkillChecklistWithTelemetry({
        skillId: skillEvaluation.skillId,
        telemetry,
        lang,
        requiresEcuId: skillEvaluation.safetyInterlocks.some(
          (i) => i.reasonCode === 'BLOCKED_UNVERIFIED_OEM_ENERGIZE' && i.triggered
        ),
        manualCompletedStepIds,
        isManualPinned: skillEvaluation.isManualPinned,
        matchConfidence: skillEvaluation.matchConfidence,
        matchReason: skillEvaluation.matchReason,
      }),
    [
      skillEvaluation.skillId,
      skillEvaluation.safetyInterlocks,
      skillEvaluation.isManualPinned,
      skillEvaluation.matchConfidence,
      skillEvaluation.matchReason,
      telemetry,
      lang,
      manualCompletedStepIds,
    ]
  );

  const handleStepAction = (item: DiagnosticSkillChecklistItem) => {
    if (item.benchActionCommand) {
      const auth = proposeSkillBenchActionCheck({
        commandText: item.benchActionCommand,
        telemetry,
        originChannel: 'TEXT_ASSISTANT',
      });
      const msg =
        lang === 'TL'
          ? auth.safetyReasonTL || auth.summaryTL
          : auth.safetyReasonEN || auth.summaryEN;
      setAuthFeedback({
        stepId: item.id,
        decision: auth.decision,
        message: `[${auth.decision}:${auth.reasonCode}] ${msg}`,
      });
      if (auth.decision === 'BLOCK') {
        return;
      }
    }

    if (item.actionPrompt && onRunPrompt) {
      onRunPrompt(item.actionPrompt);
      return;
    }

    const targetTab = mapActionTabToLabTab(item.actionTab);
    if (targetTab && onNavigateTab) {
      onNavigateTab(targetTab);
    }
  };

  return (
    <section
      data-testid="active-diagnostic-skill-card"
      data-skill-id={liveEval.skillId}
      className="rounded-[4px] border border-slate-800 bg-[#081120] overflow-hidden"
    >
      {/* Active Skill Header Bar */}
      <div className="px-3 py-2 border-b border-slate-800/90 bg-[#0B1629] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 font-mono text-[11px]">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span
            data-testid="active-diagnostic-skill-badge"
            className="font-semibold text-cyan-200 truncate"
          >
            {liveEval.shortBadge}
          </span>
          <span aria-hidden="true" className="text-slate-500">
            ·
          </span>
          <span className="text-slate-300 tabular-nums" data-testid="active-skill-progress-count">
            {liveEval.verifiedCount}/{liveEval.totalSteps}{' '}
            {lang === 'TL' ? 'verified' : 'verified'}
          </span>
          {liveEval.isManualPinned && (
            <>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="text-amber-300 font-semibold">Pinned</span>
            </>
          )}
          {liveEval.hasBlockingInterlock && (
            <>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span
                data-testid="active-skill-block-indicator"
                className="text-rose-400 font-semibold"
              >
                ▲ Safety Interlock
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenInspector && (
            <button
              type="button"
              data-testid="open-skill-inspector-btn"
              onClick={() => onOpenInspector(liveEval.skillId)}
              className="px-2 py-0.5 rounded-[3px] border border-slate-700 bg-slate-900 hover:border-cyan-500/60 hover:text-cyan-200 font-mono text-[10px] text-slate-200 cursor-pointer transition-colors"
            >
              {lang === 'TL' ? 'Skill Inspector' : 'Inspect Skill'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            className="p-1 rounded-[3px] border border-slate-700/80 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
            aria-label={isExpanded ? 'Collapse skill checklist' : 'Expand skill checklist'}
          >
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Active Safety Interlocks Strip */}
      {liveEval.safetyInterlocks.length > 0 && (
        <div
          data-testid="active-skill-safety-interlocks"
          className="px-3 py-2 border-b border-slate-800/80 bg-slate-950/90 space-y-1.5"
        >
          {liveEval.safetyInterlocks.map((interlock) => (
            <div
              key={interlock.id}
              data-interlock-code={interlock.reasonCode}
              className={`flex items-start gap-2 font-mono text-[10.5px] leading-snug ${
                interlock.severity === 'BLOCK' ? 'text-rose-300' : 'text-amber-300'
              }`}
            >
              {interlock.severity === 'BLOCK' ? (
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <span className="font-semibold">
                  ▲ {interlock.severity} · {interlock.reasonCode}:
                </span>{' '}
                <span>{lang === 'TL' ? interlock.messageTL : interlock.messageEN}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Checklist Steps */}
      {isExpanded && (
        <div data-testid="active-skill-checklist" className="divide-y divide-slate-800/70">
          {liveEval.checklist.map((step) => {
            const meta = getStepStatusMeta(step.status, lang);
            const isManualChecked = manualCompletedStepIds?.has(step.id) ?? false;
            return (
              <div
                key={step.id}
                data-testid={`skill-checklist-step-${step.stepNumber}`}
                data-step-status={step.status}
                className="px-3 py-2 flex items-start justify-between gap-2.5 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onToggleManualStep?.(step.id)}
                    disabled={step.status === 'BLOCKED'}
                    title={
                      lang === 'TL'
                        ? 'Markahan bilang tapos na step'
                        : 'Toggle verified checklist step'
                    }
                    className={`mt-0.5 w-4 h-4 rounded-[2px] border flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 ${
                      step.status === 'VERIFIED' || isManualChecked
                        ? 'border-emerald-500/80 bg-emerald-950/70 text-emerald-300'
                        : step.status === 'BLOCKED'
                          ? 'border-rose-500/70 bg-rose-950/60 text-rose-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-cyan-400'
                    }`}
                  >
                    {step.status === 'VERIFIED' || isManualChecked ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <span className="font-mono text-[9px] tabular-nums">{step.stepNumber}</span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium text-slate-100">
                        {lang === 'TL' ? step.titleTL : step.titleEN}
                      </span>
                      <span className={`font-mono text-[10px] font-semibold ${meta.textClass}`}>
                        {meta.glyph} {meta.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      {lang === 'TL' ? step.detailTL : step.detailEN}
                    </p>
                    {step.telemetryEvidence && (
                      <div className="font-mono text-[10px] text-slate-300 tabular-nums">
                        {step.telemetryEvidence}
                      </div>
                    )}
                    {authFeedback?.stepId === step.id && (
                      <div
                        data-testid="skill-step-auth-feedback"
                        className={`font-mono text-[10px] pt-0.5 ${
                          authFeedback.decision === 'BLOCK'
                            ? 'text-rose-300'
                            : authFeedback.decision === 'CONFIRM'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {authFeedback.message}
                      </div>
                    )}
                  </div>
                </div>

                {(step.actionPrompt || step.actionTab || step.benchActionCommand) && (
                  <button
                    type="button"
                    onClick={() => handleStepAction(step)}
                    className="px-2 py-1 rounded-[3px] border border-slate-700/90 bg-slate-900/90 hover:border-cyan-500/60 hover:text-cyan-200 font-mono text-[10px] text-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>{lang === 'TL' ? 'Suriin' : 'Verify'}</span>
                    <ArrowRight className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export interface DiagnosticSkillInspectorPanelProps {
  lang: BilingualLang;
  telemetry: BenchTelemetry;
  activeTab: LabTab;
  selectedSkillId: DiagnosticSkillId;
  pinnedSkillId: DiagnosticSkillId | null;
  manualCompletedStepIds: Set<string>;
  onSelectSkill: (skillId: DiagnosticSkillId) => void;
  onChangePinnedSkill: (skillId: DiagnosticSkillId | null) => void;
  onToggleManualStep: (stepId: string) => void;
  onRunSkillPrompt?: (prompt: string) => void;
  onNavigateTab?: (tab: LabTab) => void;
  onClose: () => void;
}

export const DiagnosticSkillInspectorPanel: React.FC<DiagnosticSkillInspectorPanelProps> = ({
  lang,
  telemetry,
  selectedSkillId,
  pinnedSkillId,
  manualCompletedStepIds,
  onSelectSkill,
  onChangePinnedSkill,
  onToggleManualStep,
  onRunSkillPrompt,
  onNavigateTab,
  onClose,
}) => {
  const [showMarkdownSource, setShowMarkdownSource] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const selectedSkillDef =
    AUTOMOTIVE_DIAGNOSTIC_SKILLS.find((s) => s.id === selectedSkillId) ||
    AUTOMOTIVE_DIAGNOSTIC_SKILLS[0];

  const evaluatedSelectedSkill = useMemo(
    () =>
      evaluateSkillChecklistWithTelemetry({
        skillId: selectedSkillDef.id,
        telemetry,
        lang,
        manualCompletedStepIds,
        isManualPinned: pinnedSkillId === selectedSkillDef.id,
        matchConfidence: pinnedSkillId === selectedSkillDef.id ? 1.0 : 0.92,
        matchReason:
          pinnedSkillId === selectedSkillDef.id
            ? 'Manually pinned by technician'
            : 'Inspected against live bench telemetry',
      }),
    [selectedSkillDef.id, telemetry, lang, manualCompletedStepIds, pinnedSkillId]
  );

  const handleCopyMarkdown = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(selectedSkillDef.skillMarkdown).catch(() => {});
    }
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 1800);
  };

  return (
    <div
      data-testid="diagnostic-skill-inspector-panel"
      className="flex flex-col flex-1 min-h-0 overflow-hidden bg-[#060C16] text-slate-100"
    >
      {/* Inspector Sub-Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#0A1324] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-hud text-xs font-bold text-slate-100">
            <Wrench className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>
              {lang === 'TL'
                ? 'Modular Diagnostic Agent Skills (5 Packs)'
                : 'Modular Diagnostic Agent Skills (5 Packs)'}
            </span>
          </div>
          <p className="font-mono text-[10px] text-slate-400 truncate">
            Agent Skills v1 · SKILL.md · Live MNA Telemetry & Safety Interlocks
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pinnedSkillId && (
            <button
              type="button"
              data-testid="skill-inspector-autoroute-btn"
              onClick={() => onChangePinnedSkill(null)}
              className="px-2 py-1 rounded-[3px] border border-amber-500/60 bg-amber-950/40 hover:bg-amber-900/50 font-mono text-[10px] font-semibold text-amber-200 cursor-pointer whitespace-nowrap"
            >
              {lang === 'TL' ? 'Auto-Route' : 'Auto-Route'}
            </button>
          )}
          <button
            type="button"
            data-testid="close-skill-inspector-btn"
            onClick={onClose}
            className="p-1.5 rounded-[3px] border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
            aria-label="Close Skill Inspector"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* 5 Skill Pack Selector Grid */}
        <div className="space-y-1.5" role="listbox" aria-label="Diagnostic Skill Packs">
          {AUTOMOTIVE_DIAGNOSTIC_SKILLS.map((skill) => {
            const isSelected = skill.id === selectedSkillDef.id;
            const isPinned = skill.id === pinnedSkillId;
            return (
              <button
                key={skill.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`skill-inspector-card-${skill.id}`}
                onClick={() => onSelectSkill(skill.id)}
                className={`w-full text-left px-3 py-2 rounded-[4px] border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-cyan-500/70 bg-cyan-950/35'
                    : 'border-slate-800 bg-[#091220] hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-100 truncate">{skill.name}</span>
                  <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                    {isPinned ? '● Pinned · ' : ''}
                    {skill.domain} · v{skill.version}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                  {lang === 'TL' ? skill.summaryTL : skill.summaryEN}
                </p>
              </button>
            );
          })}
        </div>

        {/* Selected Skill Control Bar (Pin / Auto-Route + SKILL.md toggle) */}
        <div className="rounded-[4px] border border-slate-800 bg-[#0A1426] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[11px] text-slate-300">
              <strong className="text-cyan-300">{selectedSkillDef.id}</strong> · v
              {selectedSkillDef.version}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="skill-inspector-pin-btn"
                onClick={() =>
                  onChangePinnedSkill(
                    pinnedSkillId === selectedSkillDef.id ? null : selectedSkillDef.id
                  )
                }
                className={`px-2.5 py-1 rounded-[3px] border font-mono text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  pinnedSkillId === selectedSkillDef.id
                    ? 'border-amber-500/70 bg-amber-950/50 text-amber-200'
                    : 'border-cyan-500/60 bg-cyan-950/40 hover:bg-cyan-900/50 text-cyan-200'
                }`}
              >
                <Pin className="w-3 h-3" />
                <span>
                  {pinnedSkillId === selectedSkillDef.id
                    ? lang === 'TL'
                      ? 'Unpin Skill'
                      : 'Unpin Skill'
                    : lang === 'TL'
                      ? 'I-pin ang Skill'
                      : 'Pin Active Skill'}
                </span>
              </button>

              <button
                type="button"
                data-testid="skill-inspector-markdown-toggle"
                onClick={() => setShowMarkdownSource((prev) => !prev)}
                className="px-2.5 py-1 rounded-[3px] border border-slate-700 bg-slate-900 hover:border-cyan-500/50 font-mono text-[10.5px] text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <FileCode2 className="w-3 h-3 text-cyan-400" />
                <span>SKILL.md</span>
              </button>
            </div>
          </div>

          {/* Required Instruments & Authoritative Stores */}
          <div className="space-y-1 font-mono text-[10px] text-slate-300 border-t border-slate-800/80 pt-2">
            <div>
              <span className="text-slate-400">
                {lang === 'TL' ? 'Instruments:' : 'Instruments:'}
              </span>{' '}
              {selectedSkillDef.requiredInstruments.join(' · ')}
            </div>
            <div>
              <span className="text-slate-400">
                {lang === 'TL' ? 'Verified Stores:' : 'Verified Stores:'}
              </span>{' '}
              {selectedSkillDef.authoritativeStores.join(' · ')}
            </div>
          </div>

          {/* Inspectable SKILL.md Document */}
          {showMarkdownSource && (
            <div className="rounded-[3px] border border-slate-800 bg-slate-950 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                <span>skills/{selectedSkillDef.id}/SKILL.md</span>
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedNotice ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre
                data-testid="skill-inspector-markdown-source"
                className="font-mono text-[10.5px] text-slate-200 whitespace-pre-wrap overflow-x-auto max-h-52 leading-relaxed"
              >
                {selectedSkillDef.skillMarkdown}
              </pre>
            </div>
          )}
        </div>

        {/* Live Telemetry Evaluated Checklist + Safety Interlocks */}
        <ActiveSkillChecklistCard
          skillEvaluation={evaluatedSelectedSkill}
          telemetry={telemetry}
          lang={lang}
          manualCompletedStepIds={manualCompletedStepIds}
          onToggleManualStep={onToggleManualStep}
          onRunPrompt={(prompt) => {
            onRunSkillPrompt?.(prompt);
            onClose();
          }}
          onNavigateTab={onNavigateTab}
        />

        {/* Procedural Guidelines */}
        <div className="rounded-[4px] border border-slate-800 bg-[#091220] p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {lang === 'TL'
                ? 'Mga Patakaran sa Ligtas na Pagsusuri'
                : 'Procedural & Electrical Safety Rules'}
            </span>
          </div>
          <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
            {(lang === 'TL'
              ? selectedSkillDef.procedureGuidelinesTL
              : selectedSkillDef.procedureGuidelinesEN
            ).map((rule, idx) => (
              <li key={idx} className="leading-snug">
                {rule}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
