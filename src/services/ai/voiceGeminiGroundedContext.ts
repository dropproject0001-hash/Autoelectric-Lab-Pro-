/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Gemini API SDK Voice-First Grounded Context Assembler & Priority Orchestrator
 *
 * Bridges AutoElectric Lab Pro's existing verified local knowledge stores, live MNA
 * simulated bench telemetry, Academy curriculum steps, and conversation memory into a
 * privacy-scrubbed, token-budgeted dossier spoon-fed to the server-side `@google/genai`
 * SDK as the primary Voice Interactive option—while preserving full quota/model rotation
 * and seamless fallback into the hardened Local WebGPU LLM + 8-Store Local DB + Local Voice Brain.
 */

import { ACADEMY_CURRICULUM_MODULES } from '../../data/academy/universityCurriculum';
import type { LabTab } from '../../components/LabTopNav';
import { DEFAULT_ECU_PINS } from '../../simulation/ecu/BenchCircuitSolver';
import type {
  BenchTelemetry,
  BilingualLang,
  DiagnosticSkillId,
  VerifiedKnowledgeRecord,
} from '../../types/aiAssistant';
import type { EcuPin } from '../../types/ecu';
import { searchAutomotiveKnowledge } from '../automotiveKnowledgeService';
import { buildActiveSkillPromptSection } from './diagnosticAgentSkills';
import {
  sendGeminiVoiceInteractive,
  type ChatMessageEntry,
  type ChatResponsePayload,
  type StructuredAiHttpError,
} from '../geminiIntelligenceService';
import { queryAiDiagnosticRouter } from './aiRouter';
import {
  adoptMultiStoreLocalKnowledge,
  formatOrchestratorResponseForVoice,
} from './localKnowledgeAdoptionEngine';
import {
  sanitizeToNaturalTaglish,
  type VoiceCoachTurnResult,
  type VoiceSessionMemory,
} from './localVoiceBrain';
import {
  validateResponseNumbersAgainstEvidence,
  type NumericValidationReport,
} from './numericValidator';
import { scrubSensitiveDataForCloud } from './privacyFilter';
import {
  getSystemTopicByTab,
  matchSystemModuleTopic,
} from './systemVoiceKnowledgeBase';
import {
  runUnifiedAiOrchestrator,
  type UnifiedOrchestratorRequest,
  type UnifiedOrchestratorResponse,
} from './unifiedAiOrchestrator';

export type VoiceAiPriorityMode = 'GEMINI_SDK_FIRST' | 'LOCAL_FIRST';

export type VoiceEngineExecutionSource =
  | 'GEMINI_SDK_PRIMARY'
  | 'GEMINI_SDK_ROTATED'
  | 'LOCAL_WEBGPU_LLM'
  | 'LOCAL_MULTI_STORE_DB'
  | 'LOCAL_VOICE_BRAIN'
  | 'DIAGNOSTIC_ROUTER_FALLBACK';

export const VOICE_AI_PRIORITY_STORAGE_KEY = 'autoelectric_voice_ai_priority_v1';

export function loadVoiceAiPriorityMode(): VoiceAiPriorityMode {
  if (typeof window === 'undefined') return 'GEMINI_SDK_FIRST';
  try {
    const raw = window.localStorage.getItem(VOICE_AI_PRIORITY_STORAGE_KEY);
    if (raw === 'LOCAL_FIRST' || raw === 'GEMINI_SDK_FIRST') {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'GEMINI_SDK_FIRST';
}

export function persistVoiceAiPriorityMode(mode: VoiceAiPriorityMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_AI_PRIORITY_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

export interface VoiceGroundedDossierInput {
  query: string;
  lang: BilingualLang;
  activeTab: LabTab;
  memory: VoiceSessionMemory;
  telemetry?: Partial<BenchTelemetry>;
  pins?: EcuPin[];
  nodeVoltages?: Record<string, number>;
  cachedKnowledge?: VerifiedKnowledgeRecord[];
  baselineTurn?: VoiceCoachTurnResult;
  includeUnverifiedDb?: boolean;
}

export interface VoiceGroundedDossierResult {
  benchContext: string;
  groundedKnowledge: string;
  messages: ChatMessageEntry[];
  evidenceTexts: string[];
  hasSimulationContext: boolean;
  privacyRedactions: number;
  sourcesIncluded: string[];
}

function normalizeFullTelemetry(partialTel?: Partial<BenchTelemetry>): BenchTelemetry {
  return {
    vehicleLabel: partialTel?.vehicleLabel ?? 'Universal 4-Cyl EFI',
    ecuProfileLabel: partialTel?.ecuProfileLabel ?? 'Universal 16-Pin EFI ECU',
    psuEnabled: Boolean(partialTel?.psuEnabled),
    psuVoltageSetting: Number(partialTel?.psuVoltageSetting ?? 12.6),
    psuCurrentLimitAmps: Number(partialTel?.psuCurrentLimitAmps ?? 5),
    psuCurrentDrawAmps: Number(partialTel?.psuCurrentDrawAmps ?? 0),
    isOcpTripped: Boolean(partialTel?.isOcpTripped),
    activeDtcs: partialTel?.activeDtcs ?? [],
    activeFaults: partialTel?.activeFaults ?? [],
    selectedPin: partialTel?.selectedPin,
    dmm: partialTel?.dmm ?? {
      isPowered: true,
      mode: 'V_DC',
      displayReading: '0.00',
      unit: 'V',
      redProbeLabel: 'Unattached',
      blackProbeLabel: 'GND',
    },
    solverStatus: partialTel?.solverStatus,
    unresolvedNodes: partialTel?.unresolvedNodes,
    validatedNodeVoltages: partialTel?.validatedNodeVoltages,
    multimeterToleranceHook: partialTel?.multimeterToleranceHook,
    pcbOverlayHook: partialTel?.pcbOverlayHook,
  };
}

function matchCachedIndexedDbKnowledge(
  query: string,
  cachedKnowledge: VerifiedKnowledgeRecord[]
): VerifiedKnowledgeRecord[] {
  if (!cachedKnowledge.length) return [];
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return [];

  return cachedKnowledge
    .filter((rec) => rec.classification !== 'REJECTED_INFORMATION')
    .map((rec) => {
      const hay = [
        rec.subject,
        rec.rootCauseSummary,
        rec.verificationStep,
        rec.originalQuestion || '',
        ...(rec.tokens || []),
      ]
        .join(' ')
        .toLowerCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      return { rec, hits };
    })
    .filter((entry) => entry.hits >= Math.min(2, tokens.length))
    .sort((a, b) => b.hits - a.hits || b.rec.confidence - a.rec.confidence)
    .slice(0, 3)
    .map((e) => e.rec);
}

/**
 * Gathers and spoon-feeds ALL verified local knowledge stores + live SIMULATED MNA bench
 * telemetry + Academy lab context + conversation memory into a single privacy-scrubbed
 * grounding packet for the Gemini API SDK voice-interactive model.
 */
export function buildVoiceGroundedContextDossier(
  input: VoiceGroundedDossierInput
): VoiceGroundedDossierResult {
  const query = input.query.trim();
  const fullTelemetry = normalizeFullTelemetry(input.telemetry);
  const pins = input.pins && input.pins.length > 0 ? input.pins : DEFAULT_ECU_PINS;
  const nodeVoltages = input.nodeVoltages || {};
  const evidenceTexts: string[] = [query];
  const sourcesIncluded: string[] = [];

  // 1. Live MNA Bench Telemetry Snapshot (explicitly marked SIMULATED)
  const benchLines: string[] = [
    'BENCH MODE: SIMULATED virtual ECU bench (all live voltages, currents, faults, and DMM readings are SIMULATED).',
    `Workspace Tab: ${input.activeTab} | Vehicle: ${fullTelemetry.vehicleLabel} | ECU Profile: ${fullTelemetry.ecuProfileLabel}`,
    `PSU: ${fullTelemetry.psuEnabled ? 'ON' : 'OFF'} | Setting: ${fullTelemetry.psuVoltageSetting.toFixed(2)} V | Draw: ${fullTelemetry.psuCurrentDrawAmps.toFixed(2)} A (Limit: ${fullTelemetry.psuCurrentLimitAmps.toFixed(2)} A) | OCP Tripped: ${fullTelemetry.isOcpTripped ? 'YES' : 'NO'}`,
    `DMM: ${fullTelemetry.dmm.isPowered ? 'ON' : 'OFF'} | Mode: ${fullTelemetry.dmm.mode} | Reading: ${fullTelemetry.dmm.displayReading} ${fullTelemetry.dmm.unit} | Red Probe: ${fullTelemetry.dmm.redProbeLabel} | Black Probe: ${fullTelemetry.dmm.blackProbeLabel}${fullTelemetry.dmm.warning ? ` | Warning: ${fullTelemetry.dmm.warning}` : ''}`,
  ];

  if (fullTelemetry.selectedPin) {
    const measured =
      fullTelemetry.selectedPin.measuredVoltage === null
        ? 'UNRESOLVED'
        : `${fullTelemetry.selectedPin.measuredVoltage.toFixed(2)} V`;
    benchLines.push(
      `Selected Pin: Pin ${fullTelemetry.selectedPin.pinNumber} (${fullTelemetry.selectedPin.label} — ${fullTelemetry.selectedPin.name}) | Simulated Measured: ${measured} | Nominal: ${fullTelemetry.selectedPin.nominalVoltage} V`
    );
  }

  if (fullTelemetry.activeDtcs.length > 0) {
    benchLines.push(
      `Active Simulated DTCs: ${fullTelemetry.activeDtcs
        .map((d) => `${d.code} [${d.severity}] ${d.description}`)
        .join('; ')}`
    );
  } else {
    benchLines.push('Active Simulated DTCs: None');
  }

  if (fullTelemetry.activeFaults.length > 0) {
    benchLines.push(
      `Active Injected Faults: ${fullTelemetry.activeFaults
        .map((f) => `${f.pinId} ${f.faultType} (${f.description})`)
        .join('; ')}`
    );
  } else {
    benchLines.push('Active Injected Faults: None');
  }

  // Compact live pin-voltage table from MNA circuit solver
  const pinSummaryBits: string[] = [];
  for (const pin of pins.slice(0, 20)) {
    const liveV = nodeVoltages[pin.id];
    const vText =
      typeof liveV === 'number' && Number.isFinite(liveV)
        ? `${liveV.toFixed(2)}V`
        : `${pin.nominalVoltage}V(nom)`;
    pinSummaryBits.push(`Pin ${pin.pinNumber} ${pin.label}=${vText}`);
  }
  if (pinSummaryBits.length > 0) {
    benchLines.push(`ECU Pin Map & Simulated Voltages: ${pinSummaryBits.join(', ')}`);
  }

  const rawBenchContext = benchLines.join('\n').slice(0, 3800);
  evidenceTexts.push(rawBenchContext);

  // 2. Grounded Multi-Store Automotive Knowledge Dossier
  const dossierSections: string[] = [];

  // 2a. Active Academy Lab Step
  const activeModule = ACADEMY_CURRICULUM_MODULES.find(
    (m) => m.id === input.memory.activeModuleId
  );
  if (activeModule) {
    const step = activeModule.steps[input.memory.currentStepIndex] || activeModule.steps[0];
    if (step) {
      const academyBlock = [
        `[ACTIVE ACADEMY LAB STEP] ${activeModule.exerciseCode} (${activeModule.titleTaglish}) — Step ${step.stepNumber}/${activeModule.steps.length}: ${step.titleTaglish}`,
        `Mode: ${step.dmmModeDisplay} | Required PSU: ${step.requiredPsuState} | Red(+): ${step.redProbeLabel} | Black(COM): ${step.blackProbeLabel} | Expected: ${step.expectedReadingLabel}`,
        `Safety/Why: ${input.lang === 'EN' ? step.whyWeTestEnglish : step.whyWeTestTaglish}`,
      ].join('\n');
      dossierSections.push(academyBlock);
      evidenceTexts.push(academyBlock);
      sourcesIncluded.push(`Academy ${activeModule.exerciseCode}`);
    }
  }

  // 2b. System Voice Knowledge Base Topic (how AutoElectric Lab Pro features work)
  const matchedTopic = matchSystemModuleTopic(query) || {
    topic: getSystemTopicByTab(input.activeTab),
    score: 0.5,
  };
  if (matchedTopic?.topic) {
    const t = matchedTopic.topic;
    const topicText = [
      `[SYSTEM WORKSPACE GUIDE] ${t.titleEN} (${t.id})`,
      `How to use: ${input.lang === 'EN' ? t.howToUseEN : t.howToUseTL}`,
      `Capabilities: ${input.lang === 'EN' ? t.whatsInsideEN : t.whatsInsideTL}`,
      `Safety Tip: ${input.lang === 'EN' ? t.safetyTipEN : t.safetyTipTL}`,
    ].join('\n');
    dossierSections.push(topicText);
    evidenceTexts.push(topicText);
    sourcesIncluded.push(`System Guide (${t.id})`);
  }

  // 2c. Primary Verified OEM Automotive Knowledge Catalog
  const oemHits = searchAutomotiveKnowledge({
    query,
    verifiedOnly: !input.includeUnverifiedDb,
    includeUnverified: Boolean(input.includeUnverifiedDb),
  }).slice(0, 3);
  if (oemHits.length > 0) {
    const oemLines = ['[VERIFIED OEM AUTOMOTIVE CATALOG]'];
    for (const hit of oemHits) {
      const ref = hit.reference;
      oemLines.push(
        `- ${ref.make} ${ref.model} (${ref.years}) — ${ref.title} [${ref.verified ? 'VERIFIED_OEM' : 'UNVERIFIED_DB'}]: ${ref.summary.slice(0, 240)}`
      );
      if (ref.electricalSpecs?.length) {
        for (const sp of ref.electricalSpecs.slice(0, 4)) {
          const specParts = [
            sp.pinNumber,
            sp.signalName,
            sp.voltageRange,
            sp.resistanceRange,
            sp.frequencyRange,
            sp.testCondition ? `(${sp.testCondition})` : '',
          ].filter(Boolean);
          oemLines.push(`  Spec: ${specParts.join(' | ')}`);
        }
      }
      if (ref.provenance?.sourceDocument) {
        oemLines.push(
          `  Source: ${ref.provenance.sourceDocument} (${ref.provenance.pageOrSection})`
        );
      }
    }
    const oemBlock = oemLines.join('\n');
    dossierSections.push(oemBlock);
    evidenceTexts.push(oemBlock);
    sourcesIncluded.push(`OEM Catalog (${oemHits.length})`);
  }

  // 2d. Multi-Store Local Knowledge Adoption (all 8 supplementary stores!)
  const adopted = adoptMultiStoreLocalKnowledge({
    query,
    includeUnverified: Boolean(input.includeUnverifiedDb),
    maxItems: 5,
  });
  if (adopted.items.length > 0) {
    const multiBlock = `[MULTI-STORE VERIFIED LOCAL KNOWLEDGE (${adopted.items.length} matches)]\n${adopted.localLlmContextBlock}`;
    dossierSections.push(multiBlock);
    for (const item of adopted.items) {
      evidenceTexts.push(`${item.title} ${item.summary} ${item.specsText}`);
    }
    sourcesIncluded.push(
      ...Array.from(new Set(adopted.items.map((it) => it.store)))
    );
  }

  // 2e. Verified IndexedDB Knowledge Cache (`AutoLabPro_LocalKnowledge`)
  const idbHits = matchCachedIndexedDbKnowledge(query, input.cachedKnowledge || []);
  if (idbHits.length > 0) {
    const idbLines = ['[VERIFIED INDEXEDDB LOCAL KNOWLEDGE]'];
    for (const rec of idbHits) {
      idbLines.push(
        `- ${rec.subject} (conf=${rec.confidence}): ${rec.rootCauseSummary.slice(0, 200)} | Verify: ${rec.verificationStep.slice(0, 160)} | Safety: ${rec.safetyWarning.slice(0, 140)}`
      );
    }
    const idbBlock = idbLines.join('\n');
    dossierSections.push(idbBlock);
    evidenceTexts.push(idbBlock);
    sourcesIncluded.push(`IndexedDB KB (${idbHits.length})`);
  }

  // 2f. Deterministic Local Voice Brain Verified Anchor
  if (input.baselineTurn && !input.baselineTurn.usedClarificationFallback) {
    const base = input.baselineTurn;
    const baseLines = [
      `[LOCAL VERIFIED BENCH ANCHOR — ${base.matchedSource}]`,
      `Summary: ${base.displayText.slice(0, 380)}`,
    ];
    if (base.structuredDiagnostic) {
      const sd = base.structuredDiagnostic;
      baseLines.push(
        `Finding: ${sd.finding} | Check: ${sd.check} | Expected: ${sd.expectedResult} | Safety: ${sd.safety} | Next: ${sd.nextStep}`
      );
    }
    if (base.detailsBullets?.length) {
      baseLines.push(`Steps: ${base.detailsBullets.slice(0, 4).join(' | ')}`);
    }
    const baseBlock = baseLines.join('\n');
    dossierSections.push(baseBlock);
    evidenceTexts.push(baseBlock);
    sourcesIncluded.push(base.matchedSource);
  }

  // 2g. Session Measurement History & Continuity State
  if (
    input.memory.currentDiagnosticScenarioId ||
    (input.memory.measurementHistory && input.memory.measurementHistory.length > 0)
  ) {
    const memLines = ['[DIAGNOSTIC SESSION CONTINUITY]'];
    if (input.memory.currentDiagnosticScenarioId) {
      memLines.push(`Active Scenario: ${input.memory.currentDiagnosticScenarioId}`);
    }
    if (input.memory.measurementHistory?.length) {
      const recentMeas = input.memory.measurementHistory
        .slice(-4)
        .map(
          (m) =>
            `${m.pinOrComponent}=${m.value}${m.unit} (${m.withinSpec ? 'IN_SPEC' : 'OUT_OF_SPEC'})`
        )
        .join(', ');
      memLines.push(`Recorded Measurements: ${recentMeas}`);
    }
    const memBlock = memLines.join('\n');
    dossierSections.push(memBlock);
    evidenceTexts.push(memBlock);
  }

  // 2h. Active Automotive Diagnostic Agent Skill & Live Safety Interlocks
  if (input.baselineTurn?.activeSkill) {
    const skillBlock = buildActiveSkillPromptSection(input.baselineTurn.activeSkill, input.lang);
    dossierSections.push(skillBlock);
    evidenceTexts.push(skillBlock);
    sourcesIncluded.push(`AgentSkill:${input.baselineTurn.activeSkill.skillId}`);
  }

  const rawGroundedKnowledge = dossierSections.join('\n\n').slice(0, 10_500);

  // 3. Mandatory Privacy Scrub BEFORE anything leaves the browser
  const scrubbedBench = scrubSensitiveDataForCloud(rawBenchContext);
  const scrubbedKnowledge = scrubSensitiveDataForCloud(rawGroundedKnowledge);
  const scrubbedQuery = scrubSensitiveDataForCloud(query);

  // 4. Multi-turn conversational messages for natural follow-ups
  const messages: ChatMessageEntry[] = [];
  const recentReplies = input.memory.lastFiveResponses.slice(-3);
  for (const prevReply of recentReplies) {
    const cleanPrev = scrubSensitiveDataForCloud(prevReply).sanitizedText.trim();
    if (cleanPrev) {
      messages.push({ role: 'model', text: cleanPrev.slice(0, 400) });
    }
  }
  messages.push({ role: 'user', text: scrubbedQuery.sanitizedText });

  const hasSimulationContext =
    Boolean(input.telemetry) &&
    (fullTelemetry.psuEnabled ||
      fullTelemetry.activeFaults.length > 0 ||
      fullTelemetry.activeDtcs.length > 0 ||
      Boolean(fullTelemetry.selectedPin) ||
      Object.keys(nodeVoltages).length > 0);

  return {
    benchContext: scrubbedBench.sanitizedText,
    groundedKnowledge: scrubbedKnowledge.sanitizedText,
    messages,
    evidenceTexts,
    hasSimulationContext,
    privacyRedactions:
      scrubbedBench.redactedCount +
      scrubbedKnowledge.redactedCount +
      scrubbedQuery.redactedCount,
    sourcesIncluded: Array.from(new Set(sourcesIncluded)).slice(0, 8),
  };
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*#_`~>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FormattedGeminiVoiceResult {
  spokenText: string;
  displayText: string;
  detailsBullets: string[];
  whyTip: string;
  matchedSource: string;
  followUpChips: string[];
  numericValidation: NumericValidationReport;
  fellBackToVerifiedBaseline: boolean;
}

/**
 * Post-processes and verifies a Gemini SDK voice-interactive reply:
 * - Strips markdown for fluent TTS speech
 * - Enforces natural Filipino workshop Taglish (0 banned archaic Tagalog words)
 * - Runs mandatory Numeric Validator against the spoon-fed evidence corpus
 * - Preserves SIMULATED disclosure for virtual bench readings
 */
export function formatAndVerifyGeminiVoiceReply(params: {
  rawReply: string;
  model: string;
  lang: BilingualLang;
  evidenceTexts: string[];
  hasSimulationContext: boolean;
  rotationApplied?: boolean;
  reroutedFrom?: string;
  switchedKeyFrom?: string;
  baselineTurn?: VoiceCoachTurnResult;
  sourcesIncluded?: string[];
}): FormattedGeminiVoiceResult {
  const {
    rawReply,
    model,
    lang,
    evidenceTexts,
    hasSimulationContext,
    rotationApplied,
    reroutedFrom,
    switchedKeyFrom,
    baselineTurn,
    sourcesIncluded = [],
  } = params;

  const rawLines = rawReply
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const bulletLines = rawLines
    .filter((l) => /^[-•*]\s+/.test(l))
    .map((l) => {
      const stripped = stripMarkdownForSpeech(l.replace(/^[-•*]\s+/, ''));
      return lang === 'TL' ? sanitizeToNaturalTaglish(stripped) : stripped;
    })
    .filter(Boolean)
    .slice(0, 4);

  const narrativeLines = rawLines
    .filter((l) => !/^[-•*]\s+/.test(l))
    .map((l) => {
      const stripped = stripMarkdownForSpeech(l);
      return lang === 'TL' ? sanitizeToNaturalTaglish(stripped) : stripped;
    })
    .filter(Boolean);

  const combinedClean = (narrativeLines.join(' ') || bulletLines.join(' ') || stripMarkdownForSpeech(rawReply)).trim();
  const normalizedClean = lang === 'TL' ? sanitizeToNaturalTaglish(combinedClean) : combinedClean;

  // Mandatory Anti-Hallucination Numeric Check against the exact spoon-fed dossier
  const numericValidation = validateResponseNumbersAgainstEvidence({
    candidateText: normalizedClean,
    evidenceTexts,
    mode: 'STRIP',
  });

  // If Gemini introduced >= 3 unverified numeric specs and we have a high-confidence verified
  // local baseline, prefer the verified baseline rather than speaking unverified electrical specs.
  if (
    numericValidation.unverifiedClaims.length >= 3 &&
    baselineTurn &&
    !baselineTurn.usedClarificationFallback
  ) {
    return {
      spokenText: baselineTurn.spokenText,
      displayText: baselineTurn.displayText,
      detailsBullets: baselineTurn.detailsBullets || [],
      whyTip:
        lang === 'TL'
          ? 'Na-filter ang ilang hindi beripikadong numero mula sa cloud AI; ginamit ang verified local bench guide para ligtas ang test.'
          : 'Filtered unverified numeric specs from cloud output; served verified local bench guidance for safety.',
      matchedSource: `${baselineTurn.matchedSource} (Safety Guarded)`,
      followUpChips: baselineTurn.followUpChips || [],
      numericValidation,
      fellBackToVerifiedBaseline: true,
    };
  }

  let spokenCore = numericValidation.hasUnverifiedNumbers
    ? numericValidation.sanitizedText
        .replace(/\[REMOVED: UNVERIFIED SPEC NOT IN DATABASE\]/g, lang === 'TL' ? '(i-verify sa OEM manual)' : '(verify in OEM manual)')
        .replace(/\s+/g, ' ')
        .trim()
    : normalizedClean;

  // Preserve SIMULATED disclosure whenever referencing live simulated bench telemetry
  if (
    hasSimulationContext &&
    /\b(?:volts?|vdc|amps?|dmm|psu|bench|reading|pin\s*\d+|fault|dtc|p0\d{3})\b/i.test(spokenCore) &&
    !/\bsimulated\b/i.test(spokenCore)
  ) {
    spokenCore =
      lang === 'TL'
        ? `Paalala, SIMULATED bench reading ito: ${spokenCore}`
        : `Note, SIMULATED bench reading: ${spokenCore}`;
  }

  const spokenText = spokenCore.slice(0, 420);
  const displayText = spokenCore;

  const rotationTag =
    rotationApplied || reroutedFrom || switchedKeyFrom
      ? `Rotated -> ${model}`
      : model;
  const groundedHint =
    sourcesIncluded.length > 0 ? ` · ${sourcesIncluded.slice(0, 2).join(' + ')}` : '';
  const matchedSource = `Gemini SDK (${rotationTag})${groundedHint}`;

  const whyTip = numericValidation.hasUnverifiedNumbers
    ? lang === 'TL'
      ? 'May numeric value na hindi makita sa lokal na OEM DB kaya minarkahan para i-double check sa eksaktong ECU part number at OEM manual.'
      : 'Some numeric values were not found in the local OEM database and were marked for verification against the exact ECU part number and OEM manual.'
    : baselineTurn?.whyTip ||
      (lang === 'TL'
        ? 'Laging i-verify ang eksaktong ECU part number at wiring diagram bago mag-probe sa totoong sasakyan.'
        : 'Always verify the exact ECU part number and OEM wiring diagram before probing a physical vehicle.');

  const followUpChips =
    baselineTurn?.followUpChips && baselineTurn.followUpChips.length > 0
      ? baselineTurn.followUpChips
      : lang === 'TL'
        ? [
            'Ano reading ngayon?',
            'Ano ang next step?',
            'Ipakita ang pinout',
            'Focus sa power at relays',
          ]
        : [
            'What is the bench status?',
            'What should I check next?',
            'Show pinout table',
            'Focus power & relays',
          ];

  return {
    spokenText,
    displayText,
    detailsBullets:
      bulletLines.length > 0
        ? bulletLines
        : baselineTurn?.detailsBullets || [],
    whyTip,
    matchedSource,
    followUpChips,
    numericValidation,
    fellBackToVerifiedBaseline: false,
  };
}

export interface ExecuteVoicePriorityParams {
  query: string;
  lang: BilingualLang;
  activeTab: LabTab;
  memory: VoiceSessionMemory;
  baselineTurn: VoiceCoachTurnResult;
  priorityMode: VoiceAiPriorityMode;
  isOffline: boolean;
  telemetry?: Partial<BenchTelemetry>;
  pins?: EcuPin[];
  nodeVoltages?: Record<string, number>;
  cachedKnowledge?: VerifiedKnowledgeRecord[];
  pinnedSkillId?: DiagnosticSkillId | null;
  signal?: AbortSignal;
  /** Optional dependency injection hooks for deterministic automated testing */
  geminiVoiceTransport?: (req: {
    messages: ChatMessageEntry[];
    benchContext: string;
    groundedKnowledge: string;
    lang: BilingualLang;
    activeTab: LabTab;
    signal?: AbortSignal;
  }) => Promise<ChatResponsePayload>;
  localOrchestratorFn?: (req: UnifiedOrchestratorRequest) => Promise<UnifiedOrchestratorResponse>;
  diagnosticRouterFn?: typeof queryAiDiagnosticRouter;
}

export interface ExecuteVoicePriorityOutcome {
  turn: VoiceCoachTurnResult;
  engineSource: VoiceEngineExecutionSource;
  shouldCacheAsOnlineAi: boolean;
  modelUsed?: string;
  rotationApplied: boolean;
  fallbackReason?: string;
}

/**
 * Unified Voice Interactive Priority Executor:
 * - Instant zero-latency pass-through for direct workspace navigation actions.
 * - `GEMINI_SDK_FIRST` (default): spoon-feeds full verified local knowledge dossier + live
 *   SIMULATED MNA telemetry to the server-side Gemini API Key SDK first (with backend multi-key
 *   & multi-model quota rotation). If quota is consumed, unavailable, or offline, rotates
 *   immediately into the recent hardened setup (Unified AI Orchestrator: Local WebGPU LLM +
 *   8-Store Local DB -> Local Voice Brain deterministic anchor).
 * - `LOCAL_FIRST`: runs the recent hardened local-first setup first, escalating to cloud
 *   diagnostic router only on an evidence gap.
 */
export async function executeVoiceInteractiveTurnWithPriority(
  params: ExecuteVoicePriorityParams
): Promise<ExecuteVoicePriorityOutcome> {
  const {
    query,
    lang,
    activeTab,
    memory,
    baselineTurn,
    priorityMode,
    isOffline,
    telemetry,
    pins,
    nodeVoltages,
    cachedKnowledge,
    pinnedSkillId,
    signal,
    geminiVoiceTransport,
    localOrchestratorFn = runUnifiedAiOrchestrator,
    diagnosticRouterFn = queryAiDiagnosticRouter,
  } = params;

  // 0. Direct workspace navigation commands execute immediately with zero network latency
  if (baselineTurn.navigationAction) {
    return {
      turn: baselineTurn,
      engineSource: 'LOCAL_VOICE_BRAIN',
      shouldCacheAsOnlineAi: false,
      rotationApplied: false,
    };
  }

  const fullTelemetry = normalizeFullTelemetry(telemetry);
  const dossier = buildVoiceGroundedContextDossier({
    query,
    lang,
    activeTab,
    memory,
    telemetry: fullTelemetry,
    pins,
    nodeVoltages,
    cachedKnowledge,
    baselineTurn,
    includeUnverifiedDb: false,
  });

  // Strict Refuse-to-Guess & Ask-for-ECU-ID gate: never send restricted or missing OEM pinouts to guess in cloud
  if (baselineTurn.requiresEcuId) {
    return {
      turn: baselineTurn,
      engineSource: 'LOCAL_VOICE_BRAIN',
      shouldCacheAsOnlineAi: false,
      rotationApplied: false,
    };
  }

  // 1. PRIORITY OPTION: GEMINI_SDK_FIRST (when online)
  let geminiFallbackReason: string | undefined;
  if (priorityMode === 'GEMINI_SDK_FIRST' && !isOffline && query.trim().length >= 3) {
    try {
      const transport =
        geminiVoiceTransport ||
        ((req) =>
          sendGeminiVoiceInteractive({
            messages: req.messages,
            benchContext: req.benchContext,
            groundedKnowledge: req.groundedKnowledge,
            lang: req.lang,
            activeTab: req.activeTab,
            timeoutMs: 8_500,
            signal: req.signal,
          }));

      const geminiRes = await transport({
        messages: dossier.messages,
        benchContext: dossier.benchContext,
        groundedKnowledge: dossier.groundedKnowledge,
        lang,
        activeTab,
        signal,
      });

      if (geminiRes?.reply && geminiRes.reply.trim().length > 0) {
        const verified = formatAndVerifyGeminiVoiceReply({
          rawReply: geminiRes.reply,
          model: geminiRes.model || 'gemini-2.5-flash',
          lang,
          evidenceTexts: dossier.evidenceTexts,
          hasSimulationContext: dossier.hasSimulationContext,
          rotationApplied: geminiRes.rotationApplied,
          reroutedFrom: geminiRes.reroutedFrom,
          switchedKeyFrom: geminiRes.switchedKeyFrom,
          baselineTurn,
          sourcesIncluded: dossier.sourcesIncluded,
        });

        const updatedMemory: VoiceSessionMemory = {
          ...baselineTurn.updatedMemory,
          lastFiveResponses: [
            ...memory.lastFiveResponses.slice(-4),
            verified.spokenText,
          ],
          activeTab,
          lang,
        };

        const geminiTurn: VoiceCoachTurnResult = {
          ...baselineTurn,
          intent: baselineTurn.usedClarificationFallback
            ? 'DTC_OR_COMPONENT_LOOKUP'
            : baselineTurn.intent,
          confidence: verified.fellBackToVerifiedBaseline
            ? baselineTurn.confidence
            : Math.max(baselineTurn.confidence, 0.93),
          spokenText: verified.spokenText,
          displayText: verified.displayText,
          whyTip: verified.whyTip,
          matchedSource: verified.matchedSource,
          usedClarificationFallback: false,
          updatedMemory,
          navigationAction: null,
          suggestedAction: baselineTurn.suggestedAction ?? null,
          detailsBullets: verified.detailsBullets.length > 0 ? verified.detailsBullets : undefined,
          followUpChips: verified.followUpChips,
        };

        const wasRotated = Boolean(
          geminiRes.rotationApplied || geminiRes.reroutedFrom || geminiRes.switchedKeyFrom
        );

        return {
          turn: geminiTurn,
          engineSource: verified.fellBackToVerifiedBaseline
            ? 'LOCAL_VOICE_BRAIN'
            : wasRotated
              ? 'GEMINI_SDK_ROTATED'
              : 'GEMINI_SDK_PRIMARY',
          shouldCacheAsOnlineAi: !verified.fellBackToVerifiedBaseline,
          modelUsed: geminiRes.model,
          rotationApplied: wasRotated,
        };
      }
    } catch (err: unknown) {
      const httpErr = err as StructuredAiHttpError | undefined;
      const errCode = httpErr?.code || (httpErr?.status === 429 ? 'QUOTA_EXHAUSTED' : 'UNAVAILABLE');
      geminiFallbackReason = `Gemini SDK rotated to local setup (${errCode})`;
    }
  } else if (priorityMode === 'GEMINI_SDK_FIRST' && isOffline) {
    geminiFallbackReason = 'Offline mode — rotated directly to Local AI + Offline DB';
  }

  // 2. RECENT SETUP ROTATION FALLBACK (Unified AI Orchestrator: Local WebGPU LLM + 8-Store DB -> Local Voice Brain -> Diagnostic Router)
  const needsDeepLocalOrchestrator =
    query.trim().length >= 6 &&
    (baselineTurn.usedClarificationFallback || baselineTurn.confidence < 0.72);

  if (needsDeepLocalOrchestrator) {
    try {
      const orchRes = await localOrchestratorFn({
        query: query.trim(),
        lang,
        allowLocalLlm: true,
        includeUnverifiedDb: false,
        isOffline,
        pinnedSkillId,
        simulationContext: {
          ecuName: fullTelemetry.ecuProfileLabel,
          selectedComponent: fullTelemetry.selectedPin?.label,
          injectedFaults: fullTelemetry.activeFaults.map(
            (f) => `${f.pinId}:${f.faultType} (${f.description})`
          ),
          activeDtcs: fullTelemetry.activeDtcs.map((d) => `${d.code} (${d.description})`),
          dmmReadingSummary: `${fullTelemetry.dmm.mode}: ${fullTelemetry.dmm.displayReading} ${fullTelemetry.dmm.unit}`,
          psuSummary: `${fullTelemetry.psuEnabled ? 'ON' : 'OFF'} ${fullTelemetry.psuVoltageSetting}V / ${fullTelemetry.psuCurrentDrawAmps}A`,
          telemetry: fullTelemetry,
        },
      });

      if (!orchRes.hasEvidenceGap) {
        const formatted = formatOrchestratorResponseForVoice({
          answer: orchRes.answer,
          evidenceLevel: orchRes.evidenceLevel,
          executionMode: orchRes.executionMode,
          sources: orchRes.sources,
          hasEvidenceGap: orchRes.hasEvidenceGap,
          lang,
          hasSimulationContext:
            fullTelemetry.activeFaults.length > 0 || fullTelemetry.activeDtcs.length > 0,
        });

        const updatedMemory: VoiceSessionMemory = {
          ...memory,
          lastIntent: 'DTC_OR_COMPONENT_LOOKUP',
          lastFiveResponses: [...memory.lastFiveResponses.slice(-4), formatted.spokenText],
          activeTab,
          lang,
        };

        const voiceConfidence =
          orchRes.evidenceLevel === 'VERIFIED_OEM'
            ? 0.96
            : orchRes.evidenceLevel === 'TECHNICIAN_CONFIRMED'
              ? 0.9
              : 0.82;

        const orchTurn: VoiceCoachTurnResult = {
          intent: 'DTC_OR_COMPONENT_LOOKUP',
          confidence: voiceConfidence,
          spokenText: formatted.spokenText,
          displayText: formatted.displayText,
          whyTip: formatted.whyTip,
          nextStepIndex: memory.currentStepIndex,
          matchedSource: formatted.matchedSource,
          usedClarificationFallback: false,
          updatedMemory,
          navigationAction: null,
          suggestedAction: null,
          detailsBullets: formatted.detailsBullets,
          followUpChips: formatted.followUpChips,
          matchedStores: orchRes.sources.map((s) => s.title).slice(0, 4),
          activeSkill: orchRes.activeSkill ?? baselineTurn.activeSkill,
        };

        return {
          turn: orchTurn,
          engineSource:
            orchRes.executionMode === 'LOCAL_WEBGPU_LLM'
              ? 'LOCAL_WEBGPU_LLM'
              : 'LOCAL_MULTI_STORE_DB',
          shouldCacheAsOnlineAi: false,
          rotationApplied: Boolean(geminiFallbackReason),
          fallbackReason: geminiFallbackReason,
        };
      }

      // If local multi-store DB reported an evidence gap, run existing diagnostic router cascade
      const aiResult = await diagnosticRouterFn({
        query: query.trim(),
        lang,
        telemetry: fullTelemetry,
        timeoutMs: 9_500,
        forceOffline: isOffline || Boolean(geminiFallbackReason),
        conversationState: memory.conversationState,
        includeUnverifiedDb: false,
        pinnedSkillId,
      });

      const rootCard = aiResult.cards.find((c) => c.stepNumber === 2);
      const verifyCard = aiResult.cards.find((c) => c.stepNumber === 3);
      const safetyCard = aiResult.cards.find((c) => c.stepNumber === 1);
      const cleanDisplay = (aiResult.conversationalSummary || baselineTurn.displayText).trim();
      const spokenClean = stripMarkdownForSpeech(cleanDisplay).slice(0, 360);
      const bullets = [rootCard?.body, verifyCard?.body]
        .map((b) => (b || '').trim())
        .filter(Boolean);

      const updatedMemory: VoiceSessionMemory = {
        ...memory,
        lastIntent: 'DTC_OR_COMPONENT_LOOKUP',
        lastFiveResponses: [...memory.lastFiveResponses.slice(-4), spokenClean],
        activeTab,
        lang,
        conversationState: aiResult.updatedConversationState || memory.conversationState,
      };

      const routerTurn: VoiceCoachTurnResult = {
        intent: 'DTC_OR_COMPONENT_LOOKUP',
        confidence: aiResult.confidence,
        spokenText: lang === 'TL' ? sanitizeToNaturalTaglish(spokenClean) : spokenClean,
        displayText: cleanDisplay,
        whyTip: safetyCard?.body || baselineTurn.whyTip,
        nextStepIndex: memory.currentStepIndex,
        matchedSource: `${aiResult.tierLabel} Intelligent Voice Guide`,
        usedClarificationFallback: Boolean(aiResult.blockedByScoreGate),
        requiresEcuId: aiResult.requiresEcuId,
        missingIdentityFields: aiResult.missingIdentityFields,
        matchedStores: aiResult.matchedStores,
        resolvedContextSummary: aiResult.resolvedContextSummary,
        activeSkill: aiResult.activeSkill ?? baselineTurn.activeSkill,
        updatedMemory,
        navigationAction: null,
        suggestedAction: null,
        detailsBullets: bullets.length > 0 ? bullets : undefined,
        followUpChips:
          aiResult.suggestedFollowUps && aiResult.suggestedFollowUps.length > 0
            ? aiResult.suggestedFollowUps
            : lang === 'EN'
              ? [
                  'What is the bench status?',
                  'Start guided tour',
                  'Show engine block',
                  'Focus power & relays',
                ]
              : [
                  'Ano reading ngayon?',
                  'Simulan ang guided tour',
                  'Ipakita ang engine block',
                  'Tingnan ang power at relays',
                ],
      };

      return {
        turn: routerTurn,
        engineSource: 'DIAGNOSTIC_ROUTER_FALLBACK',
        shouldCacheAsOnlineAi: aiResult.sourceProvenance === 'VERIFIED_ONLINE_AI',
        rotationApplied: Boolean(geminiFallbackReason),
        fallbackReason: geminiFallbackReason,
      };
    } catch {
      // Fall through cleanly to verified deterministic baseline
    }
  }

  return {
    turn: baselineTurn,
    engineSource: 'LOCAL_VOICE_BRAIN',
    shouldCacheAsOnlineAi: false,
    rotationApplied: Boolean(geminiFallbackReason),
    fallbackReason: geminiFallbackReason,
  };
}
