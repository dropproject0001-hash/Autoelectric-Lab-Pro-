/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Database,
  GraduationCap,
  Headphones,
  HelpCircle,
  History,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { ACADEMY_CURRICULUM_MODULES } from '../../data/academy/universityCurriculum';
import type { LabTab } from '../LabTopNav';
import {
  useHandsFreeVoice,
  type HandsFreeVoiceStatus,
} from '../../hooks/useHandsFreeVoice';
import type { VoiceModalAction } from '../../services/ai/systemVoiceKnowledgeBase';
import type { BenchVoiceSimulationAction } from '../../simulation/telemetry/efiHarnessStandard';
import type {
  BenchTelemetry,
  BilingualLang,
  DiagnosticSkillId,
} from '../../types/aiAssistant';
import type { EcuPin } from '../../types/ecu';
import { selectAndEvaluateDiagnosticSkill } from '../../services/ai/diagnosticAgentSkills';
import { ActiveSkillChecklistCard } from './DiagnosticSkillInspector';

interface HandsFreeVoiceCoachProps {
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
  activeModuleId?: string | null;
  activeTab?: LabTab;
  lang?: BilingualLang;
  telemetry?: Partial<BenchTelemetry>;
  pins?: EcuPin[];
  nodeVoltages?: Record<string, number>;
  incomingCommand?: string | null;
  onConsumedIncomingCommand?: () => void;
  onNavigateTab?: (tab: LabTab) => void;
  onOpenModal?: (modal: VoiceModalAction) => void;
  onBenchVoiceAction?: (action: BenchVoiceSimulationAction) => void;
  pinnedSkillId?: DiagnosticSkillId | null;
  manualCompletedStepIds?: Set<string>;
  onToggleManualStep?: (stepId: string) => void;
  onOpenSkillInspector?: (skillId?: DiagnosticSkillId) => void;
}

const STATUS_META: Record<
  HandsFreeVoiceStatus,
  { glyph: string; labelTL: string; labelEN: string; textClass: string }
> = {
  STANDBY: {
    glyph: '○',
    labelTL: 'Standby',
    labelEN: 'Standby',
    textClass: 'text-slate-400',
  },
  NAKIKINIG: {
    glyph: '●',
    labelTL: 'Nakikinig',
    labelEN: 'Listening',
    textClass: 'text-emerald-400',
  },
  CHINE_CHECK_SA_DB: {
    glyph: '●',
    labelTL: 'Chine-check sa DB',
    labelEN: 'Checking DB',
    textClass: 'text-amber-400',
  },
  NAGSASALITA: {
    glyph: '●',
    labelTL: 'Nagsasalita',
    labelEN: 'Speaking',
    textClass: 'text-cyan-400',
  },
};

const DEFAULT_SYSTEM_CHIPS_TL = [
  'Simulan ang guided tour',
  'Ipakita ang engine block',
  'Buksan ang tunog',
  'I-on ang ignition',
  'Ano reading ngayon?',
  'Bakit hiwalay ang SGND sa PGND?',
];

const DEFAULT_SYSTEM_CHIPS_EN = [
  'Start guided tour',
  'Show engine block',
  'Sound on',
  'Turn ignition on',
  'What is the bench status?',
  'Why isolate sensor ground SGND?',
];

export const HandsFreeVoiceCoach: React.FC<HandsFreeVoiceCoachProps> = ({
  isOpen,
  onClose,
  embedded = false,
  activeModuleId,
  activeTab = 'BENCH_LAB',
  lang = 'TL',
  telemetry,
  pins,
  nodeVoltages,
  incomingCommand,
  onConsumedIncomingCommand,
  onNavigateTab,
  onOpenModal,
  onBenchVoiceAction,
  pinnedSkillId = null,
  manualCompletedStepIds,
  onToggleManualStep,
  onOpenSkillInspector,
}) => {
  const [selectedModuleId, setSelectedModuleId] = useState(
    activeModuleId || ACADEMY_CURRICULUM_MODULES[0].id
  );
  const [isExpanded, setIsExpanded] = useState(true);
  const [dockMode, setDockMode] = useState<'SYSTEM' | 'ACADEMY'>('SYSTEM');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [ecuVehicleInput, setEcuVehicleInput] = useState('');
  const [ecuPartInput, setEcuPartInput] = useState('');

  const {
    isHandsFreeActive,
    status,
    memory,
    lastTranscript,
    interimTranscript,
    lastTurn,
    lastTurnCacheMeta,
    recentHistory,
    cacheStats,
    errorNotice,
    voicePriorityMode,
    setVoicePriorityMode,
    lastEngineSource,
    lastRotationNotice,
    startHandsFree,
    stopHandsFree,
    bargeInInterrupt,
    executeAction,
    replayHistoryEntry,
    clearHistory,
    resetConversationContext,
    triggerQuickCommand,
  } = useHandsFreeVoice({
    activeModuleId: activeModuleId || selectedModuleId,
    activeTab,
    lang,
    telemetry,
    pins,
    nodeVoltages,
    pinnedSkillId,
    onNavigateTab,
    onOpenModal,
    onBenchVoiceAction,
  });

  const formatRelativeTime = (timestampMs: number): string => {
    const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
    if (diffSec < 60) return lang === 'EN' ? 'Just now' : 'Ngayon lang';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    return `${Math.floor(diffHr / 24)}d`;
  };

  // Consume external spoken transcript forwarded from top Voice Mic button
  useEffect(() => {
    if (isOpen && incomingCommand && incomingCommand.trim()) {
      setIsExpanded(true);
      triggerQuickCommand(incomingCommand.trim());
      onConsumedIncomingCommand?.();
    }
  }, [incomingCommand, isOpen, onConsumedIncomingCommand, triggerQuickCommand]);

  if (!isOpen) return null;

  const activeModule =
    ACADEMY_CURRICULUM_MODULES.find((m) => m.id === memory.activeModuleId) ||
    ACADEMY_CURRICULUM_MODULES[0];
  const currentStep =
    activeModule.steps[memory.currentStepIndex] || activeModule.steps[0];
  const statusMeta = STATUS_META[status];
  const statusText = lang === 'EN' ? statusMeta.labelEN : statusMeta.labelTL;

  const quickChips =
    lastTurn?.followUpChips && lastTurn.followUpChips.length > 0
      ? lastTurn.followUpChips
      : lang === 'EN'
        ? DEFAULT_SYSTEM_CHIPS_EN
        : DEFAULT_SYSTEM_CHIPS_TL;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    triggerQuickCommand(manualText.trim());
    setManualText('');
  };

  const handleSubmitEcuId = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = [ecuVehicleInput.trim(), ecuPartInput.trim()].filter(Boolean);
    if (parts.length === 0) return;
    setEcuVehicleInput('');
    setEcuPartInput('');
    triggerQuickCommand(parts.join(' '));
  };

  const handleCloseDock = () => {
    stopHandsFree();
    onClose();
  };

  const convState = memory.conversationState;
  const trackedVehicleLabel =
    memory.activeVehicleLabel ||
    [
      convState?.activeVehicle.make,
      convState?.activeVehicle.model,
      convState?.activeVehicle.year,
      convState?.activeVehicle.engineCode,
    ]
      .filter(Boolean)
      .join(' ');
  const trackedEcuPart = memory.activeEcuPartNumber || convState?.activeEcu.ecuPartNumber;
  const trackedDtc = convState?.activeTopic.dtcCode;
  const trackedTurnPairs = Math.floor((convState?.turns.length ?? 0) / 2);

  const liveActiveSkillEvaluation = selectAndEvaluateDiagnosticSkill({
    query: lastTranscript || '',
    telemetry,
    lang,
    activeTab,
    pinnedSkillId: pinnedSkillId ?? lastTurn?.activeSkill?.skillId ?? null,
    requiresEcuId: lastTurn?.requiresEcuId ?? false,
  });

  // Compact Non-Blocking Floating Bar (keeps BenchLab, Pinouts, 3D Twin fully visible & interactive)
  if (!isExpanded && !embedded) {
    return (
      <div
        data-testid="hands-free-voice-coach"
        data-voice-dock-state="compact"
        className="fixed bottom-16 right-3 sm:right-4 z-40 max-w-[calc(100vw-1.5rem)] w-auto sm:w-[410px] rounded-lg border border-cyan-500/50 bg-[#070E1B]/95 shadow-xl text-slate-100"
        role="region"
        aria-label="Hands-Free Taglish Voice Dock"
      >
        <div className="h-11 px-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => (isHandsFreeActive ? stopHandsFree() : startHandsFree(true))}
              className={`h-7 px-2.5 rounded border font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                isHandsFreeActive
                  ? 'border-rose-500/75 bg-rose-950/70 text-rose-100 hover:bg-rose-900/70'
                  : 'border-cyan-500/70 bg-cyan-950/70 text-cyan-100 hover:bg-cyan-900/70'
              }`}
              title={isHandsFreeActive ? 'Stop Hands-Free' : 'Start Hands-Free'}
            >
              {isHandsFreeActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{isHandsFreeActive ? 'Stop' : 'Mic'}</span>
            </button>

            <span
              data-voice-status={status}
              className={`font-mono text-[11px] font-semibold shrink-0 whitespace-nowrap ${statusMeta.textClass}`}
            >
              {statusMeta.glyph} {statusText}
            </span>

            <span className="text-[11px] text-slate-300 truncate min-w-0">
              {interimTranscript
                ? `“${interimTranscript}”`
                : lastTurn?.displayText ||
                  (lang === 'EN'
                    ? 'Ask about BenchLab, Pinouts, or 3D Twin'
                    : 'Magtanong tungkol sa BenchLab, Pinouts, 3D Twin')}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {status === 'NAGSASALITA' && (
              <button
                type="button"
                onClick={bargeInInterrupt}
                className="h-7 px-2 rounded border border-amber-500/60 bg-amber-950/50 text-amber-200 font-mono text-[10px] font-semibold cursor-pointer whitespace-nowrap"
              >
                {lang === 'EN' ? 'Interrupt' : 'Magsalita'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="p-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 cursor-pointer"
              aria-label="Expand Hands-Free Voice Coach"
              title="Expand Voice Dock"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCloseDock}
              className="p-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
              aria-label="Close Hands-Free Voice Coach"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Expanded Non-Blocking Floating Voice Dock (No backdrop overlay — full workspace stays clickable!)
  return (
    <div
      data-testid="hands-free-voice-coach"
      data-voice-dock-state={embedded ? 'embedded' : 'expanded'}
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden text-slate-100'
          : 'fixed bottom-16 right-3 sm:right-4 z-40 w-[min(430px,calc(100vw-1.5rem))] max-h-[min(76dvh,590px)] rounded-xl border border-cyan-500/50 bg-[#070E1B] shadow-2xl flex flex-col overflow-hidden text-slate-100'
      }
      role={embedded ? 'region' : 'dialog'}
      aria-modal="false"
      aria-label="Hands-Free Local AI Voice Coach"
    >
      {/* Instrument Header (hidden when embedded inside Unified AI Drawer) */}
      {!embedded && (
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800 bg-[#0B1528] gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg border border-cyan-500/45 bg-cyan-950/50 flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h2 className="font-hud text-[13px] font-bold text-slate-100 truncate">
                {lang === 'EN' ? 'Hands-Free Voice Coach' : 'Taglish Voice Coach'}
              </h2>
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400 truncate">
                <span data-voice-status={status} className={`font-semibold ${statusMeta.textClass}`}>
                  {statusMeta.glyph} {statusText}
                </span>
                <span aria-hidden="true">·</span>
                <span>{lang === 'TL' ? 'Hybrid AI + Offline DB' : 'Hybrid AI + Offline DB'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activeTab.replace('_', ' ')}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="p-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
              aria-label="Minimize Hands-Free Voice Coach"
              title={lang === 'EN' ? 'Minimize to compact bar' : 'Paliitin sa compact bar'}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCloseDock}
              className="p-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
              aria-label="Close Hands-Free Voice Coach"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mode Switch + Primary Hands-Free Mic Trigger */}
      <div className="ai-drawer-cascade-item ai-drawer-stagger-0 px-3.5 py-2.5 border-b border-slate-800/80 bg-[#091222] flex items-center justify-between gap-2 shrink-0">
        <div
          className="inline-flex items-center rounded-md border border-slate-700/80 bg-slate-950/90 p-0.5"
          role="tablist"
          aria-label="Voice Coach Mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={dockMode === 'SYSTEM'}
            onClick={() => setDockMode('SYSTEM')}
            className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              dockMode === 'SYSTEM'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/45'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Compass className="w-3 h-3" />
            <span>{lang === 'EN' ? 'System Guide' : 'Gabay sa System'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dockMode === 'ACADEMY'}
            onClick={() => setDockMode('ACADEMY')}
            className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              dockMode === 'ACADEMY'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/45'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <GraduationCap className="w-3 h-3" />
            <span>{lang === 'EN' ? 'Academy' : 'Academy Lab'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => (isHandsFreeActive ? stopHandsFree() : startHandsFree(true))}
          className={`px-3 py-1.5 rounded-md border font-mono text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            isHandsFreeActive
              ? 'border-rose-500/75 bg-rose-950/70 text-rose-100 hover:bg-rose-900/70'
              : 'border-emerald-500/70 bg-emerald-600/25 text-emerald-100 hover:bg-emerald-500/35'
          }`}
        >
          {isHandsFreeActive ? (
            <>
              <MicOff className="w-3.5 h-3.5" />
              <span>{lang === 'EN' ? 'Stop Mic' : 'Ihinto ang Mic'}</span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              <span>{lang === 'EN' ? 'Start Hands-Free' : 'I-ON ang Mic'}</span>
            </>
          )}
        </button>
      </div>

      {/* Voice AI Priority Selector (Gemini API SDK First w/ Rotation vs Local-First) */}
      <div
        data-testid="voice-ai-priority-bar"
        className="px-3.5 py-1.5 border-b border-slate-800/70 bg-[#070E1B]/95 flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10px] text-slate-400 truncate">
          <Sparkles className="w-3 h-3 text-cyan-400 shrink-0" />
          <span className="truncate">
            {voicePriorityMode === 'GEMINI_SDK_FIRST'
              ? lang === 'EN'
                ? 'Priority: Gemini SDK → Rotation → Local DB'
                : 'Una: Gemini SDK → Rotation → Local DB'
              : lang === 'EN'
                ? 'Priority: Local WebLLM/DB → Gemini Fallback'
                : 'Una: Local WebLLM/DB → Gemini Fallback'}
          </span>
        </div>
        <div
          className="inline-flex items-center rounded border border-slate-700/80 bg-slate-950/90 p-0.5 shrink-0"
          role="group"
          aria-label="Voice AI Priority Option"
        >
          <button
            type="button"
            data-testid="voice-priority-gemini-btn"
            aria-pressed={voicePriorityMode === 'GEMINI_SDK_FIRST'}
            onClick={() => setVoicePriorityMode('GEMINI_SDK_FIRST')}
            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              voicePriorityMode === 'GEMINI_SDK_FIRST'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
            title={
              lang === 'EN'
                ? 'Always choose Gemini API Key SDK model first with grounded local knowledge, then rotate to fallback models & Local AI'
                : 'Laging unahin ang Gemini API Key SDK model na may kumpletong local knowledge, bago mag-rotate sa fallback models at Local AI'
            }
          >
            <Sparkles className="w-2.5 h-2.5" />
            <span>Gemini 1st</span>
          </button>
          <button
            type="button"
            data-testid="voice-priority-local-btn"
            aria-pressed={voicePriorityMode === 'LOCAL_FIRST'}
            onClick={() => setVoicePriorityMode('LOCAL_FIRST')}
            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
              voicePriorityMode === 'LOCAL_FIRST'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
            title={
              lang === 'EN'
                ? 'Use Local Voice Brain & WebGPU LLM first, calling Gemini only on evidence gaps'
                : 'Unahin ang Local Voice Brain at WebGPU LLM, tatawag lang sa Gemini kapag may kulang sa lokal na DB'
            }
          >
            <Cpu className="w-2.5 h-2.5" />
            <span>Local 1st</span>
          </button>
        </div>
      </div>

      {/* Active Tracked Voice Context Strip */}
      <div
        data-testid="voice-tracked-context-strip"
        className="px-3.5 py-1.5 border-b border-slate-800/70 bg-[#070E1B] flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10px] text-slate-400 tabular-nums truncate">
          <span className="text-cyan-300 font-semibold shrink-0">
            {lang === 'EN' ? 'Active:' : 'Aktibo:'}
          </span>
          <span className="truncate text-slate-200">
            {trackedVehicleLabel || (lang === 'EN' ? 'Universal Bench' : 'Universal Bench')}
          </span>
          {trackedEcuPart && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-300 shrink-0">ECU {trackedEcuPart}</span>
            </>
          )}
          {trackedDtc && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 shrink-0">{trackedDtc}</span>
            </>
          )}
          {trackedTurnPairs > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-400 shrink-0">T{trackedTurnPairs}</span>
            </>
          )}
          {lastTurn?.requiresEcuId && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 font-semibold shrink-0">
                {lang === 'EN' ? 'ECU ID Needed' : 'Kulang ECU ID'}
              </span>
            </>
          )}
        </div>

        {(trackedTurnPairs > 0 || Boolean(lastTurn)) && (
          <button
            type="button"
            data-testid="voice-reset-context-btn"
            onClick={() => {
              setEcuVehicleInput('');
              setEcuPartInput('');
              resetConversationContext();
            }}
            className="px-2 py-0.5 rounded border border-slate-700/90 bg-slate-900/90 hover:border-cyan-500/50 hover:text-cyan-200 font-mono text-[10px] text-slate-300 inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
            title={lang === 'EN' ? 'Start a fresh diagnostic topic' : 'Simulan ang bagong topic'}
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>{lang === 'EN' ? 'New Topic' : 'Bagong Topic'}</span>
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
        {errorNotice && (
          <div className="rounded-lg border border-amber-500/60 bg-amber-950/40 px-3 py-2 font-mono text-[11px] text-amber-200">
            {errorNotice}
          </div>
        )}

        {/* Live Interim Hearing Preview */}
        {interimTranscript && (
          <div className="rounded-lg border border-emerald-500/45 bg-emerald-950/30 px-3 py-1.5 font-mono text-[11px] text-emerald-200">
            {lang === 'EN' ? 'Hearing:' : 'Naririnig:'} &ldquo;{interimTranscript}&rdquo;
          </div>
        )}

        {/* Spoken Response & Active Context */}
        <div className="ai-drawer-cascade-item ai-drawer-stagger-1 rounded-lg border border-slate-800 bg-[#0B1528]/90 p-3 space-y-2.5">
          {(lastTranscript || lastTurnCacheMeta) && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-mono text-[10.5px] text-slate-400">
              {lastTranscript ? (
                <div className="min-w-0 truncate">
                  {lang === 'EN' ? 'You:' : 'Ikaw:'}{' '}
                  <span className="text-slate-200">&ldquo;{lastTranscript}&rdquo;</span>
                </div>
              ) : (
                <span />
              )}
              {lastTurnCacheMeta?.servedFromCache ? (
                <span
                  data-testid="voice-cache-hit-indicator"
                  className="inline-flex items-center gap-1 text-emerald-300 tabular-nums shrink-0 whitespace-nowrap"
                >
                  <Database className="w-3 h-3" />
                  <span>
                    {lang === 'EN' ? 'Cached' : 'Naka-cache'} · {lastTurnCacheMeta.cacheHitCount}× · 0 API
                  </span>
                </span>
              ) : lastTurnCacheMeta?.bypassedForLiveTelemetry ? (
                <span className="text-cyan-300/90 tabular-nums shrink-0 whitespace-nowrap">
                  {lang === 'EN' ? 'Live bench · Uncached' : 'Live bench · Real-time'}
                </span>
              ) : null}
            </div>
          )}

          <div className="flex items-start gap-2">
            <Volume2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <p className="text-[13px] text-slate-100 leading-relaxed">
              {lastTurn?.displayText ||
                (lang === 'EN'
                  ? 'Hands-Free AI Guide ready. Say "Start guided tour", "Show engine block", "Sound on", or ask any automotive electrical question — I will answer aloud and control the 3D EMS bench for you.'
                  : 'Handa na po ang Hands-Free AI Guide. Sabihin ang "Simulan ang guided tour", "Ipakita ang engine block", "Buksan ang tunog", o magtanong ng kahit anong automotive diagnostic question.')}
            </p>
          </div>

          {lastTurn?.resolvedContextSummary && (
            <div
              data-testid="voice-resolved-context-summary"
              className="font-mono text-[10px] text-cyan-300/95 border-t border-slate-800/80 pt-1.5"
            >
              {lastTurn.resolvedContextSummary}
            </div>
          )}

          {lastTurn?.requiresEcuId && (
            <form
              onSubmit={handleSubmitEcuId}
              data-testid="voice-ecu-id-prompt"
              className="rounded border border-amber-500/55 bg-amber-950/25 p-2.5 space-y-2"
            >
              <div className="flex items-start gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-mono text-[10.5px] font-semibold text-amber-200">
                    {lang === 'EN'
                      ? 'ECU Identification Required (No Guessing)'
                      : 'Kailangan ng ECU ID (Walang Hula)'}
                  </div>
                  {lastTurn.missingIdentityFields && lastTurn.missingIdentityFields.length > 0 && (
                    <div className="font-mono text-[9.5px] text-amber-300/90">
                      {lastTurn.missingIdentityFields.join(' · ')}
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={ecuVehicleInput}
                  onChange={(e) => setEcuVehicleInput(e.target.value)}
                  placeholder={lang === 'EN' ? 'Make/Model/Year (e.g. Hilux 2018 1GD)' : 'Sasakyan/Taon (hal. Hilux 2018 1GD)'}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
                <input
                  type="text"
                  value={ecuPartInput}
                  onChange={(e) => setEcuPartInput(e.target.value)}
                  placeholder={lang === 'EN' ? 'ECU Part# (e.g. 89661-0KD80)' : 'ECU Part# (hal. 89661-0KD80)'}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!ecuVehicleInput.trim() && !ecuPartInput.trim()}
                  data-testid="voice-submit-ecu-id-btn"
                  className="px-2.5 py-1 rounded border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-45 font-mono text-[10.5px] font-semibold text-amber-100 cursor-pointer whitespace-nowrap"
                >
                  {lang === 'EN' ? 'Submit & Resume' : 'I-submit at Ituloy'}
                </button>
              </div>
            </form>
          )}

          {lastTurn?.detailsBullets && lastTurn.detailsBullets.length > 0 && (
            <ul className="pt-2 border-t border-slate-800/90 space-y-1 text-xs text-slate-300 list-disc pl-4">
              {lastTurn.detailsBullets.map((item, idx) => (
                <li key={idx} className="leading-snug">
                  {item}
                </li>
              ))}
            </ul>
          )}

          {/* Provenance Badge + Optional One-Tap Action Button for Referenced Module */}
          {(lastTurn?.matchedSource || lastTurn?.suggestedAction) && (
            <div className="pt-1.5 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span
                  data-testid="voice-matched-source-badge"
                  className={`font-mono text-[10px] truncate ${
                    lastEngineSource === 'GEMINI_SDK_PRIMARY' ||
                    lastEngineSource === 'GEMINI_SDK_ROTATED'
                      ? 'text-emerald-300/95'
                      : 'text-slate-400'
                  }`}
                >
                  {lastTurn.matchedSource}
                </span>
                {lastTurn.matchedStores && lastTurn.matchedStores.length > 0 && (
                  <span
                    data-testid="voice-matched-stores-line"
                    className="font-mono text-[9.5px] text-cyan-300/85 truncate"
                  >
                    · {lastTurn.matchedStores.join(' · ')}
                  </span>
                )}
                {lastRotationNotice && (
                  <span
                    data-testid="voice-rotation-notice"
                    className="font-mono text-[9.5px] px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-950/40 text-amber-200 truncate"
                  >
                    {lastRotationNotice}
                  </span>
                )}
              </div>
              {lastTurn.suggestedAction && (
                <button
                  type="button"
                  onClick={() => executeAction(lastTurn.suggestedAction)}
                  className="px-2.5 py-1 rounded border border-cyan-500/65 bg-cyan-500/15 hover:bg-cyan-500/25 font-mono text-[11px] font-semibold text-cyan-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>{lastTurn.suggestedAction.label}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Active Diagnostic Agent Skill Badge & Live Verified Checklist */}
        <ActiveSkillChecklistCard
          skillEvaluation={liveActiveSkillEvaluation}
          lang={lang}
          telemetry={telemetry}
          compact={true}
          manualCompletedStepIds={manualCompletedStepIds}
          onToggleManualStep={onToggleManualStep}
          onOpenInspector={onOpenSkillInspector}
          onRunPrompt={(promptText) => triggerQuickCommand(promptText)}
          onNavigateTab={onNavigateTab}
        />

        {/* Collapsible IndexedDB Recent Voice History (with 1-Tap Replay & Clear) */}
        <section
          data-testid="voice-recent-history-section"
          className="ai-drawer-cascade-item ai-drawer-stagger-2 rounded-lg border border-slate-800 bg-[#091222]/90 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setIsHistoryOpen((prev) => !prev)}
              aria-expanded={isHistoryOpen}
              className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer group"
            >
              <History className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="font-mono text-[11px] font-semibold text-slate-200 group-hover:text-cyan-200 transition-colors whitespace-nowrap">
                {lang === 'EN' ? 'Recent History' : 'Nakaraang Tanong'}
              </span>
              <span className="font-mono text-[10px] text-slate-400 tabular-nums truncate">
                · {recentHistory.length} {lang === 'EN' ? 'saved' : 'naka-save'}
                {cacheStats.totalHits > 0
                  ? ` · ${cacheStats.totalHits}× ${lang === 'EN' ? 'hits' : 'reused'}`
                  : ''}
              </span>
              {isHistoryOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" />
              )}
            </button>

            {isHistoryOpen && recentHistory.length > 0 && (
              <button
                type="button"
                onClick={() => void clearHistory()}
                data-testid="voice-history-clear-btn"
                className="px-2 py-1 rounded border border-slate-700/90 bg-slate-900/90 hover:border-rose-500/60 hover:text-rose-200 font-mono text-[10px] font-semibold text-slate-300 inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                <span>{lang === 'EN' ? 'Clear' : 'Burahin'}</span>
              </button>
            )}
          </div>

          {isHistoryOpen && (
            <div className="border-t border-slate-800/90 px-3 py-2 space-y-1.5 max-h-48 overflow-y-auto">
              {recentHistory.length === 0 ? (
                <p className="font-mono text-[10.5px] text-slate-400 py-1">
                  {lang === 'EN'
                    ? 'No cached diagnostic questions yet. Live bench readings stay real-time and bypass cache.'
                    : 'Wala pang naka-save na diagnostic question. Ang live bench readings ay laging real-time at hindi naka-cache.'}
                </p>
              ) : (
                recentHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 py-1.5 border-b border-slate-800/70 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[11.5px] font-medium text-slate-200 truncate">
                        {item.query}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums truncate">
                        {item.lang} · {formatRelativeTime(item.lastAccessedAtMs)}
                        {item.hitCount > 0 ? ` · ${item.hitCount}×` : ''} · {item.matchedSource}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => replayHistoryEntry(item, true)}
                      className="px-2 py-1 rounded border border-cyan-500/50 bg-cyan-950/40 hover:bg-cyan-900/50 font-mono text-[10px] font-semibold text-cyan-200 inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                      title={lang === 'EN' ? 'Replay cached answer' : 'I-replay ang sagot mula cache'}
                    >
                      <Play className="w-2.5 h-2.5" />
                      <span>{lang === 'EN' ? 'Replay' : 'Ulitin'}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Academy Step Spec View (when Academy tab selected) */}
        {dockMode === 'ACADEMY' && (
          <div className="rounded-lg border border-slate-800 bg-[#0B1528]/80 p-3 space-y-2.5">
            <select
              value={activeModule.id}
              onChange={(e) => setSelectedModuleId(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
              aria-label="Select Coaching Lab Module"
            >
              {ACADEMY_CURRICULUM_MODULES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.exerciseCode} — {m.titleTaglish}
                </option>
              ))}
            </select>

            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-cyan-300">
              <span className="tabular-nums">
                Step {currentStep.stepNumber} / {activeModule.steps.length} ·{' '}
                {currentStep.dmmModeDisplay}
              </span>
              {currentStep.requiredPsuState === 'OFF' && (
                <span className="text-rose-300 font-bold">COLD CHECK · PSU OFF</span>
              )}
            </div>

            <div className="text-xs font-semibold text-slate-100">
              {currentStep.titleTaglish}
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums pt-1 border-t border-slate-800">
              <div>
                <span className="text-[10px] text-rose-300 block">Red (+)</span>
                <strong className="text-slate-100">{currentStep.redProbeLabel}</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Black (COM)</span>
                <strong className="text-slate-100">{currentStep.blackProbeLabel}</strong>
              </div>
              <div>
                <span className="text-[10px] text-emerald-300 block">Expected</span>
                <strong className="text-emerald-200">{currentStep.expectedReadingLabel}</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => triggerQuickCommand('Ulitin nang mas simple')}
                className="px-2.5 py-1.5 rounded border border-amber-500/55 bg-amber-950/35 hover:bg-amber-900/45 font-mono text-[10.5px] font-semibold text-amber-100 inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{lang === 'EN' ? 'Simpler' : 'Mas Simple pa'}</span>
              </button>
              <button
                type="button"
                onClick={() => triggerQuickCommand('Tapos na next step')}
                className="px-2.5 py-1.5 rounded border border-emerald-500/55 bg-emerald-950/35 hover:bg-emerald-900/45 font-mono text-[10.5px] font-semibold text-emerald-100 inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowRight className="w-3 h-3" />
                <span>{lang === 'EN' ? 'Next Step' : 'Susunod na Step'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Safety / Educational Tip */}
        <div className="ai-drawer-cascade-item ai-drawer-stagger-2 flex items-start gap-2 px-1 text-[11.5px] text-slate-400 leading-relaxed">
          <HelpCircle className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
          <span>{lastTurn?.whyTip || currentStep.whyWeTestTaglish}</span>
        </div>

        {/* Interactive Follow-Up & Quick-Ask Buttons */}
        <div className="ai-drawer-cascade-item ai-drawer-stagger-3 space-y-1.5">
          <div className="font-mono text-[10px] text-slate-400">
            {lang === 'EN' ? 'Quick voice questions:' : 'Subukan itong itanong:'}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => triggerQuickCommand(chip)}
                className="px-2.5 py-1 rounded border border-slate-700/90 bg-slate-900/90 hover:border-cyan-500/60 hover:text-cyan-200 font-mono text-[10.5px] text-slate-200 cursor-pointer transition-colors"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Footer: Barge-In + Noisy-Shop Text Command Input */}
      <div className="ai-drawer-cascade-item ai-drawer-stagger-3 px-3.5 py-2.5 border-t border-slate-800 bg-[#0B1528] space-y-2 shrink-0">
        <form onSubmit={handleManualSubmit} className="flex gap-1.5">
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder={
              lang === 'EN'
                ? 'Ask anything ("How to use 3D twin?", "Open Pinouts")...'
                : 'Magtanong ("Paano gamitin ang 3D twin?", "Anong meron doon?")...'
            }
            className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!manualText.trim()}
            className="px-3 py-1.5 rounded-md border border-cyan-500/70 bg-cyan-600/25 hover:bg-cyan-500/35 disabled:opacity-45 font-mono text-[11px] font-semibold text-cyan-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{lang === 'EN' ? 'Ask' : 'Tanong'}</span>
          </button>
          <button
            type="button"
            onClick={bargeInInterrupt}
            className="px-2.5 py-1.5 rounded-md border border-rose-500/65 bg-rose-950/45 hover:bg-rose-900/55 font-mono text-[11px] font-semibold text-rose-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title={lang === 'EN' ? 'Stop speaking and listen now' : 'Ihinto ang boses at makinig agad'}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>{lang === 'EN' ? 'Speak' : 'Magsalita'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
