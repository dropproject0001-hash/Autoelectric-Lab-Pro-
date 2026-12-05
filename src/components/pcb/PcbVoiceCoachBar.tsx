/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crop,
  GitBranch,
  Mic,
  MicOff,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  GeminiLiveVoiceSession,
  type LiveVoiceConnectionState,
} from '../../services/geminiLiveVoiceClient';
import type { PcbBoardReliabilityReport } from '../../services/pcb/pcbReliabilityEngine';
import {
  buildPcbLiveVoiceSystemContext,
  buildPcbVoiceGuidanceResponse,
  parsePcbVoiceCommand,
  type PcbVoiceCoachContext,
  type PcbVoiceCommandAction,
} from '../../services/pcb/pcbVoiceCoachEngine';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface PcbVoiceCoachBarProps {
  context: PcbVoiceCoachContext;
  report: PcbBoardReliabilityReport;
  activeWizardStep: 1 | 2 | 3 | 4 | 5;
  onSetActiveWizardStep: (step: 1 | 2 | 3 | 4 | 5) => void;
  onExecuteVoiceAction: (
    action: PcbVoiceCommandAction,
    payload: { targetRefDes?: string; stepNumber?: 1 | 2 | 3 | 4 | 5 }
  ) => void;
  externalSpeechRequest?: { id: number; text: string; citation?: string } | null;
}

type VoiceEnginePreference = 'HYBRID_AUTO' | 'OFFLINE_SPEECH';
type ActiveVoiceRuntime = 'STANDBY' | 'LIVE_AI_CONNECTING' | 'LIVE_AI' | 'OFFLINE_LISTENING';

export const PcbVoiceCoachBar: React.FC<PcbVoiceCoachBarProps> = ({
  context,
  report,
  activeWizardStep,
  onSetActiveWizardStep,
  onExecuteVoiceAction,
  externalSpeechRequest,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [enginePreference, setEnginePreference] = useState<VoiceEnginePreference>('HYBRID_AUTO');
  const [runtimeState, setRuntimeState] = useState<ActiveVoiceRuntime>('STANDBY');
  const [lang, setLang] = useState<'EN' | 'TL'>('EN');
  const [muted, setMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micRms, setMicRms] = useState(0);
  const [lastTranscript, setLastTranscript] = useState('');
  const [coachMessage, setCoachMessage] = useState(report.nextRecommendedVoiceBrief);
  const [coachCitation, setCoachCitation] = useState('Guided Scan Wizard · Ready');
  const [commandInput, setCommandInput] = useState('');

  const liveSessionRef = useRef<GeminiLiveVoiceSession | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const lastSpokenRef = useRef<string>(report.nextRecommendedVoiceBrief);
  const contextRef = useRef(context);
  const reportRef = useRef(report);
  const activeStepRef = useRef(activeWizardStep);
  const langRef = useRef(lang);

  contextRef.current = context;
  reportRef.current = report;
  activeStepRef.current = activeWizardStep;
  langRef.current = lang;

  const stopBrowserSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
      }
    }
    setIsSpeaking(false);
  }, []);

  const speakBrowserText = useCallback(
    (text: string) => {
      if (!text.trim() || muted) return;
      lastSpokenRef.current = text;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = langRef.current === 'TL' ? 'fil-PH' : 'en-US';
        utter.rate = 1.02;
        utter.pitch = 1.0;
        utter.onstart = () => setIsSpeaking(true);
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utter);
      } catch {
        setIsSpeaking(false);
      }
    },
    [muted]
  );

  // Allow child panels (e.g. Reliability Audit Panel) to trigger spoken readouts cleanly
  useEffect(() => {
    if (!externalSpeechRequest?.text) return;
    setCoachMessage(externalSpeechRequest.text);
    setCoachCitation(externalSpeechRequest.citation || 'Automotive PCB Reliability Audit');
    speakBrowserText(externalSpeechRequest.text);
  }, [externalSpeechRequest, speakBrowserText]);

  const stopOfflineRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  const stopLiveSession = useCallback(() => {
    if (liveSessionRef.current) {
      liveSessionRef.current.stop();
      liveSessionRef.current = null;
    }
  }, []);

  const stopAllVoice = useCallback(() => {
    stopLiveSession();
    stopOfflineRecognition();
    stopBrowserSpeech();
    setMicRms(0);
    setRuntimeState('STANDBY');
  }, [stopBrowserSpeech, stopLiveSession, stopOfflineRecognition]);

  useEffect(() => {
    return () => {
      stopAllVoice();
    };
  }, [stopAllVoice]);

  const handleParsedTranscript = useCallback(
    (rawTranscript: string, speakReply: boolean) => {
      const parsed = parsePcbVoiceCommand(rawTranscript, contextRef.current.components);
      const reply = buildPcbVoiceGuidanceResponse(parsed, {
        ...contextRef.current,
        activeWizardStep: activeStepRef.current,
        lastSpokenText: lastSpokenRef.current,
        lang: langRef.current,
        reliabilityReport: reportRef.current,
      });

      setLastTranscript(rawTranscript);
      setCoachMessage(reply.spokenText || reply.displaySummary);
      setCoachCitation(reply.sourceCitation);

      if (reply.nextWizardStep) {
        onSetActiveWizardStep(reply.nextWizardStep);
      }

      if (reply.action === 'STOP_TALKING') {
        stopBrowserSpeech();
      } else {
        onExecuteVoiceAction(reply.action, {
          targetRefDes: reply.targetRefDes,
          stepNumber: reply.nextWizardStep,
        });
        if (speakReply && reply.shouldSpeak && reply.spokenText) {
          speakBrowserText(reply.spokenText);
        }
      }
    },
    [onExecuteVoiceAction, onSetActiveWizardStep, speakBrowserText, stopBrowserSpeech]
  );

  const startOfflineSpeechRecognition = useCallback(
    (fallbackReason?: string) => {
      stopLiveSession();
      stopOfflineRecognition();

      if (fallbackReason) {
        setCoachCitation(`Offline Speech Active (${fallbackReason})`);
      } else {
        setCoachCitation('Offline Speech Coach · Listening');
      }

      const SpeechRecCtor =
        typeof window !== 'undefined'
          ? (window as unknown as {
              SpeechRecognition?: new () => BrowserSpeechRecognition;
              webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
            }).SpeechRecognition ||
            (window as unknown as {
              webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
            }).webkitSpeechRecognition
          : undefined;

      if (!SpeechRecCtor) {
        setRuntimeState('STANDBY');
        const msg =
          'Browser voice recognition is unavailable here—use the quick voice buttons or command bar below, and I will still guide you aloud.';
        setCoachMessage(msg);
        speakBrowserText(msg);
        return;
      }

      try {
        const rec = new SpeechRecCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = langRef.current === 'TL' ? 'fil-PH' : 'en-US';
        rec.onstart = () => {
          setRuntimeState('OFFLINE_LISTENING');
        };
        rec.onresult = (ev) => {
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const res = ev.results[i];
            const transcript = res[0]?.transcript?.trim() || '';
            if (!transcript) continue;
            setLastTranscript(transcript);
            if (res.isFinal) {
              handleParsedTranscript(transcript, true);
            }
          }
        };
        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setRuntimeState('STANDBY');
            setCoachCitation('Mic permission blocked — use quick command buttons');
          }
        };
        rec.onend = () => {
          if (recognitionRef.current === rec) {
            setRuntimeState('STANDBY');
            recognitionRef.current = null;
          }
        };
        recognitionRef.current = rec;
        rec.start();
      } catch {
        setRuntimeState('STANDBY');
      }
    },
    [handleParsedTranscript, speakBrowserText, stopLiveSession, stopOfflineRecognition]
  );

  const startHybridVoiceCoach = useCallback(async () => {
    stopBrowserSpeech();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

    if (enginePreference === 'OFFLINE_SPEECH' || !isOnline) {
      startOfflineSpeechRecognition(!isOnline ? 'Offline Mode' : undefined);
      return;
    }

    stopOfflineRecognition();
    stopLiveSession();
    setRuntimeState('LIVE_AI_CONNECTING');
    setCoachCitation('Connecting Hybrid Gemini Live Voice...');

    const session = new GeminiLiveVoiceSession({
      onStateChange: (state: LiveVoiceConnectionState) => {
        if (state === 'LIVE') {
          setRuntimeState('LIVE_AI');
          setCoachCitation('Live AI Voice · Hands-Free PCB Coach');
        } else if (state === 'CONNECTING') {
          setRuntimeState('LIVE_AI_CONNECTING');
        } else if (state === 'ERROR') {
          startOfflineSpeechRecognition('Live AI Fallback');
        }
      },
      onInputTranscript: (delta) => {
        if (!delta.trim()) return;
        setLastTranscript(delta.trim());
        // Also run local hands-free command execution so saying "Macro crop" or "Show schematic" acts on the UI live!
        const parsed = parsePcbVoiceCommand(delta.trim(), contextRef.current.components);
        if (parsed.action !== 'ASK_KNOWLEDGE' && parsed.confidence >= 0.94) {
          onExecuteVoiceAction(parsed.action, {
            targetRefDes: parsed.targetRefDes,
            stepNumber: parsed.stepNumber,
          });
        }
      },
      onOutputTranscript: (delta) => {
        if (delta.trim()) {
          setCoachMessage(delta.trim());
          lastSpokenRef.current = delta.trim();
        }
      },
      onMicLevel: (rms) => setMicRms(rms),
      onModelSpeakingChange: (speaking) => setIsSpeaking(speaking),
      onError: () => {
        // Automatic seamless fallback to Offline Speech Coach (zero dead-end)
        startOfflineSpeechRecognition('Auto Fallback');
      },
      onClosed: () => {
        if (liveSessionRef.current === session) {
          liveSessionRef.current = null;
          setRuntimeState((prev) => (prev === 'OFFLINE_LISTENING' ? prev : 'STANDBY'));
        }
      },
    });

    liveSessionRef.current = session;
    const liveBenchContext = buildPcbLiveVoiceSystemContext({
      ...contextRef.current,
      activeWizardStep: activeStepRef.current,
      lang: langRef.current,
      reliabilityReport: reportRef.current,
    });

    try {
      await session.start({
        voiceName: 'Zephyr',
        benchContext: liveBenchContext,
      });
    } catch {
      startOfflineSpeechRecognition('Offline Fallback');
    }
  }, [
    enginePreference,
    onExecuteVoiceAction,
    startOfflineSpeechRecognition,
    stopBrowserSpeech,
    stopLiveSession,
    stopOfflineRecognition,
  ]);

  const handleToggleMic = () => {
    if (runtimeState !== 'STANDBY') {
      stopAllVoice();
    } else {
      void startHybridVoiceCoach();
    }
  };

  const handleSubmitTextCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const text = commandInput.trim();
    if (!text) return;
    setCommandInput('');
    handleParsedTranscript(text, true);
  };

  const statusIndicator =
    runtimeState === 'LIVE_AI'
      ? { text: '● LIVE AI VOICE', cls: 'text-emerald-300' }
      : runtimeState === 'LIVE_AI_CONNECTING'
        ? { text: '▲ CONNECTING LIVE', cls: 'text-amber-300' }
        : runtimeState === 'OFFLINE_LISTENING'
          ? { text: '● OFFLINE SPEECH', cls: 'text-cyan-300' }
          : isSpeaking
            ? { text: '● COACHING ALOUD', cls: 'text-cyan-300' }
            : { text: '● VOICE STANDBY', cls: 'text-slate-400' };

  const scoreTone =
    report.boardHealthScore >= 80
      ? 'text-emerald-300 border-emerald-500/40'
      : report.boardHealthScore >= 55
        ? 'text-amber-300 border-amber-500/40'
        : 'text-rose-300 border-rose-500/40';

  return (
    <section
      aria-label="PCB Scanner AI Voice Coach and Guided Wizard"
      className="bg-[#07090E] border-b border-slate-800 px-3 py-2 flex flex-col gap-2 shrink-0"
    >
      {/* Top Compact Status & Voice Control Strip */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleToggleMic}
            className={`min-h-[34px] px-3 py-1 rounded-[3px] font-mono text-[10.5px] font-bold flex items-center gap-1.5 border transition cursor-pointer shrink-0 ${
              runtimeState !== 'STANDBY'
                ? 'bg-rose-950/80 border-rose-500 text-rose-200 hover:bg-rose-900/80'
                : 'bg-cyan-950/70 border-cyan-500/70 text-cyan-200 hover:bg-cyan-900/70'
            }`}
          >
            {runtimeState !== 'STANDBY' ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>Stop Mic</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>Voice Coach</span>
              </>
            )}
          </button>

          {/* Engine Status & Live Mic Bar */}
          <div className="flex items-center gap-2 min-w-0 font-mono text-[10px]">
            <span className={`font-bold shrink-0 ${statusIndicator.cls}`}>
              {statusIndicator.text}
            </span>
            {runtimeState === 'LIVE_AI' && (
              <div
                aria-hidden="true"
                className="w-10 h-1.5 bg-slate-800 rounded-[1px] overflow-hidden shrink-0"
              >
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${Math.min(100, Math.round(micRms * 260))}%` }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right Telemetry + Mode Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Board Health Score Readout */}
          <button
            type="button"
            onClick={() => handleParsedTranscript('check reliability', true)}
            className={`px-2 py-1 rounded-[2px] bg-[#0F141D] border font-mono text-[10px] font-bold tabular-nums flex items-center gap-1 cursor-pointer ${scoreTone}`}
            title="Hear Automotive PCB Reliability & Board Health Score"
          >
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>HEALTH {report.boardHealthScore}/100</span>
          </button>

          {/* Engine Mode Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = enginePreference === 'HYBRID_AUTO' ? 'OFFLINE_SPEECH' : 'HYBRID_AUTO';
              setEnginePreference(next);
              if (runtimeState !== 'STANDBY') {
                stopAllVoice();
              }
            }}
            className="px-2 py-1 rounded-[2px] bg-[#0F141D] border border-slate-700 hover:border-slate-500 font-mono text-[9.5px] text-slate-300 flex items-center gap-1 cursor-pointer"
            title="Switch between Hybrid Live AI + Offline fallback or Offline Speech only"
          >
            <Radio className="w-3 h-3 text-cyan-400" />
            <span>{enginePreference === 'HYBRID_AUTO' ? 'Hybrid AI' : 'Offline Only'}</span>
          </button>

          {/* Language Toggle */}
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'EN' ? 'TL' : 'EN'))}
            className="px-2 py-1 rounded-[2px] bg-[#0F141D] border border-slate-700 hover:border-slate-500 font-mono text-[9.5px] text-slate-300 cursor-pointer"
            title="Toggle English / Taglish coaching"
          >
            {lang}
          </button>

          {/* Stop Speech / Mute */}
          {isSpeaking ? (
            <button
              type="button"
              onClick={stopBrowserSpeech}
              className="px-2 py-1 rounded-[2px] bg-amber-950/60 border border-amber-500/60 text-amber-200 font-mono text-[9.5px] flex items-center gap-1 cursor-pointer"
              title="Stop speaking"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMuted((m) => !m);
                if (!muted) stopBrowserSpeech();
              }}
              className="p-1.5 rounded-[2px] bg-[#0F141D] border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
              title={muted ? 'Unmute Voice Coach' : 'Mute Voice Coach'}
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* Expand/Collapse Wizard & Transcript */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="p-1.5 rounded-[2px] bg-[#0F141D] border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            aria-expanded={expanded}
            title={expanded ? 'Collapse Voice Coach panel' : 'Expand Voice Coach panel'}
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-col gap-2">
          {/* 5-Step Guided Scan Wizard Stepper */}
          <div className="grid grid-cols-5 gap-1">
            {report.wizardSteps.map((step) => {
              const isSelected = activeWizardStep === step.stepNumber;
              const statusDot =
                step.status === 'COMPLETED'
                  ? 'text-emerald-400'
                  : isSelected
                    ? 'text-cyan-300'
                    : 'text-slate-500';
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    onSetActiveWizardStep(step.stepNumber);
                    handleParsedTranscript(`step ${step.stepNumber}`, true);
                  }}
                  className={`px-2 py-1.5 rounded-[2px] border text-left transition cursor-pointer min-w-0 ${
                    isSelected
                      ? 'bg-[#122030] border-cyan-500/70 text-cyan-100'
                      : step.status === 'COMPLETED'
                        ? 'bg-[#0C1414] border-emerald-700/40 text-slate-200 hover:border-emerald-500/60'
                        : 'bg-[#0F141D] border-slate-800 text-slate-400 hover:border-slate-600'
                  }`}
                  title={step.completionNote}
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-[9.5px] font-bold truncate">
                    <span className="truncate">{step.shortLabel}</span>
                    <span className={`shrink-0 ${statusDot}`}>
                      {step.status === 'COMPLETED' ? '●' : isSelected ? '▸' : '○'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Live Spoken Coach Briefing + Quick Hands-Free Actions */}
          <div className="bg-[#0F141D] border border-slate-800 rounded-[2px] px-2.5 py-2 flex flex-col gap-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-mono text-[9px] text-cyan-400 uppercase tracking-wider">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span className="truncate">{coachCitation}</span>
                  {lastTranscript && (
                    <span className="text-slate-500 truncate normal-case">
                      Heard: &ldquo;{lastTranscript}&rdquo;
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-100 font-sans leading-snug mt-0.5">
                  {coachMessage}
                </p>
              </div>
              <button
                type="button"
                onClick={() => speakBrowserText(coachMessage)}
                className="p-1.5 rounded-[2px] bg-[#07090E] border border-slate-700 hover:border-cyan-400 text-cyan-300 shrink-0 cursor-pointer"
                title="Speak current guidance aloud"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Quick Voice Command Triggers & Workshop Text Input */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-800/80">
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleParsedTranscript('guide me', true)}
                  className="px-2 py-1 rounded-[2px] bg-[#07090E] border border-slate-700 hover:border-cyan-400 text-[9.5px] font-mono text-cyan-200 cursor-pointer"
                >
                  Guide Me
                </button>
                <button
                  type="button"
                  onClick={() => handleParsedTranscript('next step', true)}
                  className="px-2 py-1 rounded-[2px] bg-[#07090E] border border-slate-700 hover:border-cyan-400 text-[9.5px] font-mono text-slate-200 cursor-pointer"
                >
                  Next Step
                </button>
                <button
                  type="button"
                  onClick={() => handleParsedTranscript('explain this part', true)}
                  className="px-2 py-1 rounded-[2px] bg-[#07090E] border border-slate-700 hover:border-amber-400 text-[9.5px] font-mono text-amber-200 cursor-pointer"
                >
                  Explain Part
                </button>
                <button
                  type="button"
                  onClick={() => handleParsedTranscript('macro crop', true)}
                  className="px-2 py-1 rounded-[2px] bg-[#07090E] border border-slate-700 hover:border-amber-400 text-[9.5px] font-mono text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <Crop className="w-2.5 h-2.5 text-amber-400" />
                  <span>Macro Crop</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleParsedTranscript(
                      context.canvasViewMode === 'SCHEMATIC' ? 'show board' : 'show schematic',
                      true
                    )
                  }
                  className="px-2 py-1 rounded-[2px] bg-[#07090E] border border-slate-700 hover:border-cyan-400 text-[9.5px] font-mono text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <GitBranch className="w-2.5 h-2.5 text-cyan-400" />
                  <span>{context.canvasViewMode === 'SCHEMATIC' ? 'Board' : 'Schematic'}</span>
                </button>
              </div>

              {/* Silent / Noisy-Shop Command & PCB Q&A Input */}
              <form
                onSubmit={handleSubmitTextCommand}
                className="flex items-center gap-1 flex-1 min-w-[200px] max-w-sm"
              >
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='Ask "IPC-6012?", "CTI 600V?", or say a command...'
                  className="flex-1 min-w-0 px-2 py-1 rounded-[2px] bg-[#07090E] border border-slate-700 text-[10px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 font-sans"
                />
                <button
                  type="submit"
                  className="px-2 py-1 rounded-[2px] bg-cyan-950 border border-cyan-500/70 text-cyan-200 hover:bg-cyan-900 cursor-pointer"
                  title="Send voice coach command or question"
                >
                  <Send className="w-3 h-3" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
