/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  WifiOff,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiDiagnosticResult,
  BenchTelemetry,
  BilingualLang,
  DiagnosticSkillId,
  DiagnosticStepCard,
  LocalDiagnosticContextState,
} from '../../types/aiAssistant';
import type { LabTab } from '../LabTopNav';
import { queryAiDiagnosticRouter } from '../../services/ai/aiRouter';
import { selectAndEvaluateDiagnosticSkill } from '../../services/ai/diagnosticAgentSkills';
import {
  createLocalConversationState,
  resetLocalConversationState,
} from '../../services/ai/localConversationEngine';
import { runOfflineDiagnosticEngine } from '../../services/ai/offlineEngine';
import { isLiveTelemetryQuery } from '../../services/ai/voiceInteractionCache';
import { ActiveSkillChecklistCard } from './DiagnosticSkillInspector';

interface AiDiagnosticAssistantPanelProps {
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
  lang: BilingualLang;
  telemetry: BenchTelemetry;
  benchSummaryText: string;
  quickFillPrompt: string;
  incomingVoiceTranscript?: string | null;
  onConsumedVoiceTranscript?: () => void;
  pinnedSkillId?: DiagnosticSkillId | null;
  manualCompletedStepIds?: Set<string>;
  onToggleManualStep?: (stepId: string) => void;
  onOpenSkillInspector?: (skillId?: DiagnosticSkillId) => void;
  onNavigateTab?: (tab: LabTab) => void;
}

function getCardStyles(card: DiagnosticStepCard): {
  container: string;
  badge: string;
  icon: React.ReactNode;
} {
  if (card.kind === 'SAFETY_WARNING') {
    return {
      container: 'border-rose-500/60 bg-rose-950/40',
      badge: 'text-rose-300',
      icon: <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />,
    };
  }
  if (card.kind === 'ROOT_CAUSE_ASSESSMENT') {
    return {
      container: 'border-cyan-500/50 bg-cyan-950/30',
      badge: 'text-cyan-300',
      icon: <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />,
    };
  }
  return {
    container: 'border-emerald-500/50 bg-emerald-950/30',
    badge: 'text-emerald-300',
    icon: <Wrench className="w-4 h-4 text-emerald-400 shrink-0" />,
  };
}

export const AiDiagnosticAssistantPanel: React.FC<AiDiagnosticAssistantPanelProps> = ({
  isOpen,
  onClose,
  embedded = false,
  lang,
  telemetry,
  benchSummaryText,
  quickFillPrompt,
  incomingVoiceTranscript,
  onConsumedVoiceTranscript,
  pinnedSkillId = null,
  manualCompletedStepIds,
  onToggleManualStep,
  onOpenSkillInspector,
  onNavigateTab,
}) => {
  const [query, setQuery] = useState('');
  const [preferOfflineMode, setPreferOfflineMode] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<AiDiagnosticResult | null>(null);
  const [conversationState, setConversationState] = useState<LocalDiagnosticContextState>(() =>
    createLocalConversationState('DIAGNOSTIC_ASSISTANT', telemetry)
  );
  const [isThreadExpanded, setIsThreadExpanded] = useState(false);
  const [ecuVehicleInput, setEcuVehicleInput] = useState('');
  const [ecuPartInput, setEcuPartInput] = useState('');

  const lastAnalyzedQueryRef = useRef('');
  const autoSyncSeqRef = useRef(0);
  const conversationStateRef = useRef(conversationState);
  conversationStateRef.current = conversationState;

  const runDiagnosis = useCallback(
    async (textToRun: string, overrideState?: LocalDiagnosticContextState) => {
      const cleaned = textToRun.trim();
      if (!cleaned) return;
      lastAnalyzedQueryRef.current = cleaned;
      setIsRunning(true);
      try {
        const res = await queryAiDiagnosticRouter({
          query: cleaned,
          lang,
          telemetry,
          forceOffline: preferOfflineMode,
          conversationState: overrideState ?? conversationStateRef.current,
          includeUnverifiedDb: false,
          pinnedSkillId,
        });
        setResult(res);
        if (res.updatedConversationState) {
          conversationStateRef.current = res.updatedConversationState;
          setConversationState(res.updatedConversationState);
        }
      } finally {
        setIsRunning(false);
      }
    },
    [lang, telemetry, preferOfflineMode, pinnedSkillId]
  );

  useEffect(() => {
    if (isOpen && incomingVoiceTranscript && incomingVoiceTranscript.trim()) {
      const spoken = incomingVoiceTranscript.trim();
      setQuery(spoken);
      onConsumedVoiceTranscript?.();
      void runDiagnosis(spoken);
    }
  }, [isOpen, incomingVoiceTranscript, onConsumedVoiceTranscript, runDiagnosis]);

  // Automatically reconcile offline live-telemetry diagnoses when bench state changes while open
  useEffect(() => {
    if (!isOpen || !result || isRunning) return;
    if (result.benchSnapshotSummary === benchSummaryText) return;
    if (result.tierUsed !== 'OFFLINE_AI') return;

    const lastQuery = lastAnalyzedQueryRef.current.trim();
    if (!lastQuery || !isLiveTelemetryQuery(lastQuery)) return;

    const seq = ++autoSyncSeqRef.current;
    void runOfflineDiagnosticEngine({
      query: lastQuery,
      lang,
      telemetry,
      conversationState: conversationStateRef.current,
      includeUnverifiedDb: false,
      pinnedSkillId,
    })
      .then((refreshed) => {
        if (seq !== autoSyncSeqRef.current) return;
        setResult((prev) =>
          prev && prev.id === result.id
            ? {
                ...refreshed,
                attemptTrail: prev.attemptTrail,
              }
            : refreshed
        );
      })
      .catch(() => {
        // Non-blocking fallback: live drift banner remains visible for manual re-sync
      });
  }, [isOpen, result, isRunning, benchSummaryText, lang, telemetry, pinnedSkillId]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runDiagnosis(query);
  };

  const handleQuickFill = () => {
    setQuery(quickFillPrompt);
    void runDiagnosis(quickFillPrompt);
  };

  const handleResetContext = () => {
    const fresh = resetLocalConversationState(conversationStateRef.current, telemetry);
    conversationStateRef.current = fresh;
    setConversationState(fresh);
    setResult(null);
    setQuery('');
    setEcuVehicleInput('');
    setEcuPartInput('');
    setIsThreadExpanded(false);
    lastAnalyzedQueryRef.current = '';
  };

  const handleSubmitEcuId = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = [ecuVehicleInput.trim(), ecuPartInput.trim()].filter(Boolean);
    if (parts.length === 0) return;
    const identityQuery = parts.join(' ');
    setQuery(identityQuery);
    setEcuVehicleInput('');
    setEcuPartInput('');
    void runDiagnosis(identityQuery);
  };

  const turnPairCount = Math.floor(conversationState.turns.length / 2);
  const trackedVehicleLabel = [
    conversationState.activeVehicle.make,
    conversationState.activeVehicle.model,
    conversationState.activeVehicle.year,
    conversationState.activeVehicle.engineCode,
  ]
    .filter(Boolean)
    .join(' ');

  const liveActiveSkillEvaluation = selectAndEvaluateDiagnosticSkill({
    query:
      lastAnalyzedQueryRef.current ||
      query ||
      result?.subject ||
      quickFillPrompt ||
      '',
    telemetry,
    lang,
    pinnedSkillId: pinnedSkillId ?? result?.activeSkill?.skillId ?? null,
    requiresEcuId:
      result?.requiresEcuId ||
      conversationState.pendingResolution.waitingFor === 'ECU_ID',
  });

  return (
    <div
      data-testid="ai-diagnostic-assistant-panel"
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden text-slate-100'
          : 'fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-[#070E1B] border-l border-slate-700/90 shadow-2xl flex flex-col text-slate-100'
      }
      role={embedded ? 'region' : 'dialog'}
      aria-modal="false"
      aria-label="AutoElectric Lab Pro AI Diagnostic Assistant"
    >
      {/* Header (omitted when hosted inside UnifiedAiAssistantDrawer) */}
      {!embedded && (
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#0B1528] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[3px] border border-cyan-500/50 bg-cyan-950/60 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h2 className="font-hud text-sm font-bold tracking-wide text-slate-100 truncate">
                {lang === 'TL'
                  ? 'AI Bench Diagnostic Assistant (TL/EN)'
                  : 'AI Bench Diagnostic Assistant (EN/TL)'}
              </h2>
              <p className="font-mono text-[10px] text-slate-400 truncate">
                Zero-Fabrication · 70% Score Gate · Multi-Store Memory
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[3px] border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
            aria-label="Close AI Diagnostic Assistant"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Live Simulated Bench Context Strip */}
      {!embedded && (
        <div className="px-4 py-2 border-b border-slate-800/80 bg-slate-950/80 shrink-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
              Simulated Bench Telemetry (Live Injected)
            </span>
            {telemetry.isOcpTripped && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-rose-500/70 bg-rose-950/80 font-mono text-[10px] font-bold text-rose-200">
                <AlertTriangle className="w-3 h-3" />
                OCP TRIPPED
              </span>
            )}
          </div>
          <p className="font-mono text-[11px] text-slate-300 break-words">
            {benchSummaryText}
          </p>
        </div>
      )}

      {/* Compact Diagnostic Input Form */}
      <form
        onSubmit={handleSubmit}
        className="ai-drawer-cascade-item ai-drawer-stagger-0 px-4 py-3 border-b border-slate-800 bg-[#0A1324] shrink-0 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleQuickFill}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border border-amber-500/50 bg-amber-950/40 hover:bg-amber-900/50 text-amber-200 font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {lang === 'TL'
                ? 'Quick-Fill mula Active Bench'
                : 'Quick-Fill from Active Bench'}
            </span>
          </button>

          <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={preferOfflineMode}
              onChange={(e) => setPreferOfflineMode(e.target.checked)}
              className="accent-cyan-400"
            />
            <WifiOff className="w-3.5 h-3.5 text-amber-300" />
            <span>{lang === 'TL' ? 'Offline AI Muna' : 'Offline AI Only'}</span>
          </label>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              conversationState.pendingResolution.waitingFor === 'ECU_ID'
                ? lang === 'TL'
                  ? 'Ilagay ang Make/Model/Year at ECU Part#...'
                  : 'Enter Vehicle Make/Model/Year & ECU Part#...'
                : lang === 'TL'
                  ? 'Hal. "Boss ano ang P0122 sa TPS Pin 7?" o "What about its ground?"'
                  : 'e.g. "P0122 on TPS Pin 7" or follow-up "What about its ground?"'
            }
            className="flex-1 min-w-0 rounded-[3px] border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isRunning || !query.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[3px] border border-cyan-500/70 bg-cyan-600/30 hover:bg-cyan-500/40 disabled:opacity-50 text-cyan-100 font-mono text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isRunning ? '...' : lang === 'TL' ? 'Suriin' : 'Analyze'}</span>
          </button>
        </div>
      </form>

      {/* Active Multi-Turn Tracked Context Strip */}
      <div
        data-testid="diagnostic-context-strip"
        className="px-4 py-1.5 border-b border-slate-800/80 bg-[#070E1B] flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10.5px] text-slate-400 tabular-nums truncate">
          <span className="text-cyan-300 font-semibold shrink-0">
            {lang === 'TL' ? `Turn ${turnPairCount}` : `Turn ${turnPairCount}`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate text-slate-300">
            {trackedVehicleLabel || (lang === 'TL' ? 'Universal Bench' : 'Universal Bench')}
          </span>
          {conversationState.activeEcu.ecuPartNumber && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-300 shrink-0">
                ECU {conversationState.activeEcu.ecuPartNumber}
              </span>
            </>
          )}
          {conversationState.activeTopic.dtcCode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 shrink-0">
                {conversationState.activeTopic.dtcCode}
              </span>
            </>
          )}
          {conversationState.pendingResolution.waitingFor === 'ECU_ID' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 font-semibold shrink-0">
                {lang === 'TL' ? 'Hinihingi ang ECU ID' : 'Awaiting ECU ID'}
              </span>
            </>
          )}
        </div>

        {(turnPairCount > 0 || result !== null) && (
          <button
            type="button"
            data-testid="diagnostic-reset-context-btn"
            onClick={handleResetContext}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border border-slate-700/80 bg-slate-900/90 hover:border-cyan-500/50 hover:text-cyan-200 font-mono text-[10px] text-slate-300 cursor-pointer shrink-0 whitespace-nowrap"
            title={lang === 'TL' ? 'Simulan ang bagong diagnostic session' : 'Reset tracked diagnostic context'}
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>{lang === 'TL' ? 'Bagong Topic' : 'Reset Context'}</span>
          </button>
        )}
      </div>

      {/* Scrollable Results Area: Active Agent Skill Checklist, Multi-Turn Thread, ECU Prompt & 3 Structured Repair Step Cards */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* Live Reactive Agent Skill Badge & Verified Checklist */}
        <ActiveSkillChecklistCard
          skillEvaluation={liveActiveSkillEvaluation}
          lang={lang}
          telemetry={telemetry}
          manualCompletedStepIds={manualCompletedStepIds}
          onToggleManualStep={onToggleManualStep}
          onOpenInspector={onOpenSkillInspector}
          onRunPrompt={(promptText) => {
            setQuery(promptText);
            void runDiagnosis(promptText);
          }}
          onNavigateTab={onNavigateTab}
        />

        {/* Collapsible Multi-Turn Conversation Thread (shown once >= 2 user turns exist) */}
        {conversationState.turns.length > 2 && (
          <section
            data-testid="diagnostic-multi-turn-thread"
            className="rounded-[4px] border border-slate-800 bg-[#091222]/90 overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setIsThreadExpanded((prev) => !prev)}
              aria-expanded={isThreadExpanded}
              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-900/50 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0 font-mono text-[11px] text-slate-300">
                <MessageSquare className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="font-semibold whitespace-nowrap">
                  {lang === 'TL' ? 'Takbo ng Usapan' : 'Diagnostic Thread'}
                </span>
                <span className="text-slate-400 tabular-nums">
                  · {turnPairCount} {lang === 'TL' ? 'tanong' : 'turns'}
                </span>
              </div>
              {isThreadExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
            </button>
            {isThreadExpanded && (
              <div className="border-t border-slate-800 px-3 py-2 space-y-2 max-h-44 overflow-y-auto">
                {conversationState.turns.map((turn) => (
                  <div
                    key={turn.id}
                    className="ai-drawer-cascade-item text-[11px] border-b border-slate-800/60 last:border-b-0 pb-1.5 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
                      <span className={turn.role === 'user' ? 'text-cyan-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                        {turn.role === 'user' ? (lang === 'TL' ? 'Ikaw' : 'You') : 'Local AI'}
                      </span>
                      {turn.confidence !== undefined && (
                        <span>
                          {turn.provenance ? `${turn.provenance} · ` : ''}
                          {Math.round(turn.confidence * 100)}%
                        </span>
                      )}
                    </div>
                    <p className="text-slate-200 leading-snug mt-0.5 break-words">
                      {turn.role === 'user' ? turn.rawInput : turn.subject || turn.resolvedQuery}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {!result ? (
          <div className="ai-drawer-cascade-item ai-drawer-stagger-1 rounded-[4px] border border-slate-800 bg-slate-900/50 p-4 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-hud font-semibold text-cyan-300">
              <Sparkles className="w-4 h-4" />
              <span>
                {lang === 'TL'
                  ? 'Handa na ang Verified ECU Bench Assistant'
                  : 'Verified ECU Bench Assistant Ready'}
              </span>
            </div>
            <p className="leading-relaxed text-slate-400">
              {lang === 'TL'
                ? 'Mag-type ng DTC (hal. P0122, U0001), symptom (hal. OCP Trip), o pindutin ang Quick-Fill sa itaas. Naaalala nito ang sasakyan, ECU, at sukat mo sa bawat follow-up question.'
                : 'Enter a DTC (e.g. P0122, U0001), bench fault (e.g. OCP Trip), or click Quick-Fill above. Tracks your active vehicle, ECU, pin, and multimeter readings across follow-up turns.'}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                lang === 'TL' ? 'P0122 TPS Pin 7 check' : 'P0122 TPS Pin 7 check',
                lang === 'TL' ? 'U0001 CAN 60 ohms test' : 'U0001 CAN 60 ohm test',
                lang === 'TL' ? 'Nag-OCP Trip ang PSU' : 'Power supply OCP trip recovery',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setQuery(sample);
                    void runDiagnosis(sample);
                  }}
                  className="px-2 py-1 rounded-[3px] border border-slate-700 bg-slate-950 hover:border-cyan-500/60 text-[11px] font-mono text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div key={result.id} className="space-y-3">
            {/* Provenance & Confidence Meta Bar (Unboxed Clean Telemetry Strip) */}
            <div className="ai-drawer-cascade-item ai-drawer-stagger-1 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-slate-800 bg-slate-900/80 px-3 py-2 font-mono text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    result.requiresEcuId || result.blockedByScoreGate
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                />
                <span className="font-semibold text-slate-100">{result.tierLabel}</span>
                <span className="text-slate-400 tabular-nums">
                  · {Math.round(result.confidence * 100)}% conf
                </span>
                {result.servedFromInteractionCache && (
                  <span
                    data-testid="diagnostic-cache-hit-meta"
                    className="text-[10px] text-emerald-300 tabular-nums"
                  >
                    ·{' '}
                    {lang === 'TL'
                      ? `Cached sa IndexedDB · 0 API calls${
                          result.cacheHitCount ? ` · ${result.cacheHitCount}×` : ''
                        }`
                      : `Cached in IndexedDB · 0 API calls${
                          result.cacheHitCount ? ` · ${result.cacheHitCount}×` : ''
                        }`}
                  </span>
                )}
                {result.attemptTrail.some((a) => a.outcome === 'PRE_QUOTA_REROUTED') &&
                  result.tierUsed !== 'OFFLINE_AI' && (
                    <span className="text-[10px] text-cyan-300">
                      ·{' '}
                      {lang === 'TL'
                        ? 'Auto-rerouted bago mag-quota'
                        : 'Auto-rerouted before quota'}
                    </span>
                  )}
                {result.tierUsed === 'OFFLINE_AI' &&
                  result.attemptTrail.some(
                    (a) => a.outcome === 'SKIPPED_COOLDOWN' || a.outcome === 'QUOTA_429'
                  ) && (
                    <span className="text-[10px] text-amber-300">
                      ·{' '}
                      {lang === 'TL'
                        ? 'Cloud quota cooldown · Offline AI aktibo'
                        : 'Cloud quota cooling down · Offline AI active'}
                    </span>
                  )}
              </div>
              {result.cachedLocally && (
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
                  <Database className="w-3 h-3" />
                  AutoLabPro_VerifiedKnowledge
                </span>
              )}
            </div>

            {/* Resolved Multi-Turn Context Confirmation Line */}
            {result.resolvedContextSummary && (
              <div
                data-testid="diagnostic-resolved-context-banner"
                className="rounded-[3px] border border-cyan-500/35 bg-cyan-950/25 px-3 py-1.5 font-mono text-[10.5px] text-cyan-200"
              >
                {result.resolvedContextSummary}
              </div>
            )}

            {/* Refuse-to-Guess Missing ECU Identification Prompt Card */}
            {result.requiresEcuId && (
              <form
                onSubmit={handleSubmitEcuId}
                data-testid="diagnostic-ecu-id-prompt"
                className="ai-drawer-cascade-item ai-drawer-stagger-1 rounded-[4px] border border-amber-500/60 bg-amber-950/25 p-3 space-y-2.5"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <div className="font-hud text-xs font-bold text-amber-200">
                      {lang === 'TL'
                        ? 'Kailangan ng Verified Vehicle at ECU Identification'
                        : 'Verified Vehicle & ECU Identification Required'}
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug">
                      {lang === 'TL'
                        ? 'Walang panghuhula ng OEM pinout o boltahe. Ilagay ang eksaktong sasakyan o ECU part number para ituloy ang tanong.'
                        : 'Zero-fabrication policy active: OEM pinouts and voltages are withheld until exact vehicle or ECU details are confirmed.'}
                    </p>
                    {result.missingIdentityFields && result.missingIdentityFields.length > 0 && (
                      <div className="font-mono text-[10px] text-amber-300">
                        {lang === 'TL' ? 'Kulang: ' : 'Missing: '}
                        {result.missingIdentityFields.join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={ecuVehicleInput}
                    onChange={(e) => setEcuVehicleInput(e.target.value)}
                    placeholder={
                      lang === 'TL'
                        ? 'Sasakyan / Taon / Makina (hal. Hilux 2018 1GD)'
                        : 'Make / Model / Year / Engine (e.g. Hilux 2018 1GD)'
                    }
                    className="rounded-[3px] border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={ecuPartInput}
                    onChange={(e) => setEcuPartInput(e.target.value)}
                    placeholder={
                      lang === 'TL'
                        ? 'ECU Part# / Connector (hal. 89661-0KD80)'
                        : 'ECU Part# / Connector ID (e.g. 89661-0KD80)'
                    }
                    className="rounded-[3px] border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isRunning || (!ecuVehicleInput.trim() && !ecuPartInput.trim())}
                    data-testid="diagnostic-submit-ecu-id-btn"
                    className="px-3 py-1.5 rounded-[3px] border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 font-mono text-[11px] font-semibold text-amber-100 cursor-pointer whitespace-nowrap"
                  >
                    {lang === 'TL' ? 'I-submit ang ECU ID at Ituloy' : 'Submit ECU ID & Resume'}
                  </button>
                </div>
              </form>
            )}

            {/* Live Telemetry Drift Sync Bar when bench changed after last AI run */}
            {result.benchSnapshotSummary !== benchSummaryText && (
              <div
                data-testid="diagnostic-live-drift-banner"
                className="flex items-center justify-between gap-2 rounded-[3px] border border-amber-500/50 bg-amber-950/35 px-3 py-2 font-mono text-[10.5px] text-amber-200"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold uppercase tracking-wider text-[9.5px] text-amber-300">
                    {lang === 'TL'
                      ? 'Nagbago ang Live Bench Mula sa Huling Pagsusuri'
                      : 'Live Bench Changed Since Last Analysis'}
                  </div>
                  <div className="text-[10px] text-slate-300 truncate" title={benchSummaryText}>
                    {benchSummaryText}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetQuery = (lastAnalyzedQueryRef.current || query).trim();
                    if (targetQuery) {
                      void runDiagnosis(targetQuery);
                    }
                  }}
                  disabled={isRunning || !(lastAnalyzedQueryRef.current || query).trim()}
                  data-testid="diagnostic-resync-live-btn"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 text-[10px] font-semibold text-amber-100 shrink-0 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3 h-3 ${isRunning ? 'animate-spin' : ''}`} />
                  <span>{lang === 'TL' ? 'I-sync Live' : 'Sync Live'}</span>
                </button>
              </div>
            )}

            {/* Conversational Summary */}
            <div className="ai-drawer-cascade-item ai-drawer-stagger-2 rounded-[4px] border border-slate-700/80 bg-slate-900/60 p-3 text-xs leading-relaxed text-slate-200">
              {result.conversationalSummary}
            </div>

            {/* 3 Structured Repair Step Cards */}
            <div className="space-y-2.5" data-testid="repair-step-cards-list">
              {result.cards.map((card, cardIndex) => {
                const tone = getCardStyles(card);
                const staggerClass =
                  cardIndex === 0
                    ? 'ai-drawer-stagger-1'
                    : cardIndex === 1
                      ? 'ai-drawer-stagger-2'
                      : 'ai-drawer-stagger-3';
                return (
                  <article
                    key={card.id}
                    data-card-kind={card.kind}
                    className={`ai-drawer-cascade-item ${staggerClass} rounded-[4px] border p-3.5 space-y-2 ${tone.container}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {tone.icon}
                        <h3 className="font-hud text-xs font-bold tracking-wide text-slate-100 truncate">
                          {card.title}
                        </h3>
                      </div>
                      <span
                        className={`font-mono text-[10px] font-bold shrink-0 ${tone.badge}`}
                      >
                        {card.badge}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-200 whitespace-pre-line">
                      {card.body}
                    </p>

                    {card.bulletPoints && card.bulletPoints.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                        {card.bulletPoints.map((bp, idx) => (
                          <li key={idx}>{bp}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Fused Multi-Store Verified Sources Provenance Section */}
            {result.fusedSources && result.fusedSources.length > 0 && (
              <div
                data-testid="diagnostic-fused-sources"
                className="rounded-[4px] border border-slate-800 bg-slate-950/70 px-3 py-2.5 space-y-1.5"
              >
                <div className="font-mono text-[10px] font-semibold text-cyan-300">
                  {lang === 'TL'
                    ? `Verified Sources (${result.fusedSources.length})`
                    : `Verified Sources (${result.fusedSources.length})`}
                </div>
                <div className="space-y-1">
                  {result.fusedSources.slice(0, 4).map((src) => (
                    <div
                      key={src.id}
                      className="font-mono text-[10px] text-slate-300 border-b border-slate-800/60 last:border-b-0 pb-1 last:pb-0 flex flex-wrap items-center gap-x-1.5"
                    >
                      <span className="text-emerald-300 font-semibold">{src.store}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-100">{src.title}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-400">
                        {src.evidenceLevel} ({src.pageOrSection})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Context-Aware Interactive Follow-Up Prompts */}
            {result.suggestedFollowUps && result.suggestedFollowUps.length > 0 && (
              <div
                data-testid="diagnostic-follow-up-chips"
                className="space-y-1.5 pt-1"
              >
                <div className="font-mono text-[10px] text-slate-400">
                  {lang === 'TL' ? 'Susunod na puwedeng itanong:' : 'Follow-up checks:'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {result.suggestedFollowUps.map((followUp) => (
                    <button
                      key={followUp}
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        setQuery(followUp);
                        void runDiagnosis(followUp);
                      }}
                      className="px-2.5 py-1 rounded-[3px] border border-slate-700/90 bg-slate-900/90 hover:border-cyan-500/60 hover:text-cyan-200 disabled:opacity-50 font-mono text-[10.5px] text-slate-200 cursor-pointer transition-colors"
                    >
                      {followUp}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

