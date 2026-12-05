/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Local Multi-Turn Conversation & Follow-Up Context Engine
 *
 * Shared pure-TypeScript state manager used by both:
 *   - AiDiagnosticAssistantPanel (Offline Engine & AI Router)
 *   - HandsFreeVoiceCoach / localVoiceBrain
 *
 * Capabilities:
 *   1. Tracks active Vehicle (Make / Model / Year / Engine) and active ECU (Part#, HW/SW ID, Connector).
 *   2. Tracks active diagnostic topic (Subject / DTC / Pin / Component) & measurement history.
 *   3. Resolves anaphoric & shorthand follow-ups ("What about its ground?", "What should I check next?",
 *      "I measured 0.04V", "How about on a Hilux 1GD?").
 *   4. Binds user-supplied ECU Identification directly to paused queries after an Evidence Gap block.
 */

import type {
  BenchTelemetry,
  BilingualLang,
  LocalConversationTurn,
  LocalDiagnosticContextState,
} from '../../types/aiAssistant';
import { extractAutomotiveQueryEntities } from './localKnowledgeAdoptionEngine';

export type FollowUpResolutionKind =
  | 'ECU_ID_FULFILLMENT'
  | 'MEASUREMENT_EVALUATION'
  | 'ANAPHORIC_FOLLOW_UP'
  | 'NEW_TOPIC';

export interface ResolvedConversationTurn {
  kind: FollowUpResolutionKind;
  rawInput: string;
  resolvedQuery: string;
  inheritedContextLabels: string[];
  make?: string;
  model?: string;
  year?: string;
  engineCode?: string;
  ecuPartNumber?: string;
  hardwareId?: string;
  softwareId?: string;
  measuredReading?: {
    value: number;
    unit: 'V' | 'OHM' | 'A' | 'HZ';
  };
  resolvedContextSummary?: string;
}

const MAX_CONVERSATION_TURNS = 20;

export function createLocalConversationState(
  channel: 'DIAGNOSTIC_ASSISTANT' | 'VOICE_COACH',
  telemetry?: Partial<BenchTelemetry>
): LocalDiagnosticContextState {
  const initialEntities = extractAutomotiveQueryEntities(
    `${telemetry?.vehicleLabel || ''} ${telemetry?.ecuProfileLabel || ''}`
  );
  return {
    sessionId: `conv-${channel.toLowerCase()}-${Date.now()}`,
    channel,
    activeVehicle: {
      make: initialEntities.makes[0],
      model: initialEntities.models[0],
      year: initialEntities.years[0],
      engineCode: initialEntities.engineCodes[0],
    },
    activeEcu: {
      ecuPartNumber: initialEntities.ecuPartNumbers[0],
      profileLabel: telemetry?.ecuProfileLabel,
    },
    activeTopic: {
      dtcCode: telemetry?.activeDtcs?.[0]?.code,
      pinNumber: telemetry?.selectedPin?.pinNumber,
      pinLabel: telemetry?.selectedPin?.label,
    },
    pendingResolution: {
      waitingFor: null,
    },
    turns: [],
    measurementHistory: [],
  };
}

export function resetLocalConversationState(
  state: LocalDiagnosticContextState,
  telemetry?: Partial<BenchTelemetry>
): LocalDiagnosticContextState {
  return createLocalConversationState(state.channel, telemetry);
}

function parseMeasurementFromInput(
  text: string
): { value: number; unit: 'V' | 'OHM' | 'A' | 'HZ' } | undefined {
  const normalized = text.trim();
  const voltMatch = normalized.match(/\b(\d+(?:\.\d+)?)\s*(?:v|volt|volts|boltahe)\b/i);
  if (voltMatch) {
    return { value: parseFloat(voltMatch[1]), unit: 'V' };
  }
  const ohmMatch = normalized.match(/\b(\d+(?:\.\d+)?)\s*(?:ohm|ohms|ω)\b/i);
  if (ohmMatch) {
    return { value: parseFloat(ohmMatch[1]), unit: 'OHM' };
  }
  const ampMatch = normalized.match(/\b(\d+(?:\.\d+)?)\s*(?:a|amp|amps|ma)\b/i);
  if (ampMatch) {
    const raw = parseFloat(ampMatch[1]);
    return {
      value: /\bma\b/i.test(ampMatch[0]) ? Number((raw / 1000).toFixed(3)) : raw,
      unit: 'A',
    };
  }
  const hzMatch = normalized.match(/\b(\d+(?:\.\d+)?)\s*(?:hz|khz)\b/i);
  if (hzMatch) {
    const raw = parseFloat(hzMatch[1]);
    return {
      value: /\bkhz\b/i.test(hzMatch[0]) ? raw * 1000 : raw,
      unit: 'HZ',
    };
  }
  return undefined;
}

function parseHwSwId(text: string): { hardwareId?: string; softwareId?: string } {
  const hwMatch = text.match(/\b(?:hw|hardware(?:\s*id)?)\s*[:#-]?\s*([a-z0-9._-]{3,})/i);
  const swMatch = text.match(/\b(?:sw|software(?:\s*id)?)\s*[:#-]?\s*([a-z0-9._-]{3,})/i);
  return {
    hardwareId: hwMatch?.[1],
    softwareId: swMatch?.[1],
  };
}

function isAnaphoricFollowUpPhrase(text: string): boolean {
  const lower = text.toLowerCase().trim();
  if (!lower) return false;
  return (
    /\b(what about|how about|and its|what next|what should i check next|next step|next check|explain simpler|mas simple|paliwanag|ano next|sunod|paano naman|eh yung|yung ground|its ground|its power|its signal|pin\s*\d+\s*instead|on a |sa\s+[a-z]+\s+naman)\b/i.test(
      lower
    ) ||
    /^(?:next|why\??|bakit\??|paano\??|ground\??|power\??|fuse\??|pin\s*\d+\??)$/i.test(lower)
  );
}

/**
 * Resolves user follow-up utterances or ECU ID submissions against the stored
 * multi-turn conversation state without fabricating missing OEM values.
 */
export function resolveFollowUpWithConversationContext(params: {
  rawInput: string;
  state?: LocalDiagnosticContextState;
  telemetry?: Partial<BenchTelemetry>;
}): ResolvedConversationTurn {
  const rawInput = params.rawInput.trim();
  const state = params.state;

  if (!rawInput || !state) {
    const entities = extractAutomotiveQueryEntities(rawInput);
    const hwSw = parseHwSwId(rawInput);
    return {
      kind: 'NEW_TOPIC',
      rawInput,
      resolvedQuery: rawInput,
      inheritedContextLabels: [],
      make: entities.makes[0],
      model: entities.models[0],
      year: entities.years[0],
      engineCode: entities.engineCodes[0],
      ecuPartNumber: entities.ecuPartNumbers[0],
      hardwareId: hwSw.hardwareId,
      softwareId: hwSw.softwareId,
      measuredReading: parseMeasurementFromInput(rawInput),
    };
  }

  const entities = extractAutomotiveQueryEntities(rawInput);
  const hwSw = parseHwSwId(rawInput);
  const measuredReading = parseMeasurementFromInput(rawInput);
  const inheritedContextLabels: string[] = [];

  // 1. Check if the user is fulfilling a pending ECU Identification request
  const hasIdentityDetails =
    entities.makes.length > 0 ||
    entities.models.length > 0 ||
    entities.years.length > 0 ||
    entities.engineCodes.length > 0 ||
    entities.ecuPartNumbers.length > 0 ||
    Boolean(hwSw.hardwareId || hwSw.softwareId);

  if (
    state.pendingResolution.waitingFor === 'ECU_ID' &&
    state.pendingResolution.pausedQuery &&
    hasIdentityDetails
  ) {
    const mergedMake = entities.makes[0] || state.activeVehicle.make;
    const mergedModel = entities.models[0] || state.activeVehicle.model;
    const mergedYear = entities.years[0] || state.activeVehicle.year;
    const mergedEngine = entities.engineCodes[0] || state.activeVehicle.engineCode;
    const mergedPart = entities.ecuPartNumbers[0] || state.activeEcu.ecuPartNumber;
    const mergedHw = hwSw.hardwareId || state.activeEcu.hardwareId;
    const mergedSw = hwSw.softwareId || state.activeEcu.softwareId;

    const idBadgeParts = [
      mergedMake,
      mergedModel,
      mergedYear,
      mergedEngine,
      mergedPart ? `ECU ${mergedPart}` : undefined,
      mergedHw ? `HW ${mergedHw}` : undefined,
    ].filter(Boolean);

    const resolvedQuery = `${state.pendingResolution.pausedQuery} ${rawInput}`.trim();
    return {
      kind: 'ECU_ID_FULFILLMENT',
      rawInput,
      resolvedQuery,
      inheritedContextLabels: ['Paused Query Resumed', ...idBadgeParts.map(String)],
      make: mergedMake,
      model: mergedModel,
      year: mergedYear,
      engineCode: mergedEngine,
      ecuPartNumber: mergedPart,
      hardwareId: mergedHw,
      softwareId: mergedSw,
      resolvedContextSummary: `Resumed with ECU ID: ${idBadgeParts.join(' · ')}`,
    };
  }

  // 2. Check if user reported a numeric measurement for the active diagnostic topic
  if (
    measuredReading &&
    /\b(measured|reading|got|nakuha|lumabas|reads|volt|volts|ohm|ohms|amp|amps|hz)\b/i.test(
      rawInput
    ) &&
    (state.activeTopic.subject || state.activeTopic.dtcCode || state.activeTopic.pinLabel)
  ) {
    const contextPrefix = [
      state.activeVehicle.make,
      state.activeVehicle.model,
      state.activeTopic.dtcCode,
      state.activeTopic.pinLabel,
      state.activeTopic.componentName || state.activeTopic.subject,
    ]
      .filter(Boolean)
      .join(' ');

    if (contextPrefix) inheritedContextLabels.push(contextPrefix);

    return {
      kind: 'MEASUREMENT_EVALUATION',
      rawInput,
      resolvedQuery: `${contextPrefix} measurement ${measuredReading.value}${measuredReading.unit} ${rawInput}`.trim(),
      inheritedContextLabels,
      make: entities.makes[0] || state.activeVehicle.make,
      model: entities.models[0] || state.activeVehicle.model,
      year: entities.years[0] || state.activeVehicle.year,
      engineCode: entities.engineCodes[0] || state.activeVehicle.engineCode,
      ecuPartNumber: entities.ecuPartNumbers[0] || state.activeEcu.ecuPartNumber,
      hardwareId: hwSw.hardwareId || state.activeEcu.hardwareId,
      softwareId: hwSw.softwareId || state.activeEcu.softwareId,
      measuredReading,
      resolvedContextSummary: `Bound reading ${measuredReading.value}${measuredReading.unit} to ${contextPrefix}`,
    };
  }

  // 3. Check if user asked an anaphoric or topic-continuing follow-up
  const hasPreviousContext =
    Boolean(
      state.activeTopic.subject ||
        state.activeTopic.dtcCode ||
        state.activeTopic.pinLabel ||
        state.activeVehicle.model ||
        state.activeVehicle.make
    ) && state.turns.length > 0;

  if (hasPreviousContext && isAnaphoricFollowUpPhrase(rawInput)) {
    // Allow switching vehicle/model on follow-up ("How about on a Hilux 1GD?") while carrying DTC/component
    const nextMake = entities.makes[0] || state.activeVehicle.make;
    const nextModel = entities.models[0] || state.activeVehicle.model;
    const nextYear = entities.years[0] || state.activeVehicle.year;
    const nextEngine = entities.engineCodes[0] || state.activeVehicle.engineCode;
    const nextPart = entities.ecuPartNumbers[0] || state.activeEcu.ecuPartNumber;

    const carryOverBits: string[] = [];
    if (!entities.makes.length && nextMake) carryOverBits.push(nextMake);
    if (!entities.models.length && nextModel) carryOverBits.push(nextModel);
    if (!entities.engineCodes.length && nextEngine) carryOverBits.push(nextEngine);
    if (!entities.dtcCodes.length && state.activeTopic.dtcCode) {
      carryOverBits.push(state.activeTopic.dtcCode);
    }
    if (!entities.pinRefs.length && state.activeTopic.pinLabel && !/\bpin\b/i.test(rawInput)) {
      carryOverBits.push(state.activeTopic.pinLabel);
    }
    if (
      state.activeTopic.componentName &&
      !rawInput.toLowerCase().includes(state.activeTopic.componentName.toLowerCase())
    ) {
      carryOverBits.push(state.activeTopic.componentName);
    } else if (
      carryOverBits.length === 0 &&
      state.activeTopic.subject &&
      state.activeTopic.subject.length <= 48
    ) {
      carryOverBits.push(state.activeTopic.subject);
    }

    const prefix = carryOverBits.join(' ').trim();
    const resolvedQuery = prefix ? `${prefix} ${rawInput}`.trim() : rawInput;
    if (prefix) inheritedContextLabels.push(prefix);

    return {
      kind: 'ANAPHORIC_FOLLOW_UP',
      rawInput,
      resolvedQuery,
      inheritedContextLabels,
      make: nextMake,
      model: nextModel,
      year: nextYear,
      engineCode: nextEngine,
      ecuPartNumber: nextPart,
      hardwareId: hwSw.hardwareId || state.activeEcu.hardwareId,
      softwareId: hwSw.softwareId || state.activeEcu.softwareId,
      measuredReading,
      resolvedContextSummary: prefix ? `Follow-up resolved using context: ${prefix}` : undefined,
    };
  }

  // 4. Fresh standalone query (unless user omitted vehicle while active vehicle exists and asks about OEM pinout)
  const carryVehicleOnly =
    Boolean(state.activeVehicle.model) &&
    entities.models.length === 0 &&
    entities.makes.length === 0 &&
    !entities.isUniversalBenchQuery &&
    /\b(pinout|wiring|fuse|relay|ground|power|diagram|can)\b/i.test(rawInput);

  const mergedMake = entities.makes[0] || (carryVehicleOnly ? state.activeVehicle.make : undefined);
  const mergedModel = entities.models[0] || (carryVehicleOnly ? state.activeVehicle.model : undefined);
  const mergedEngine =
    entities.engineCodes[0] || (carryVehicleOnly ? state.activeVehicle.engineCode : undefined);

  return {
    kind: 'NEW_TOPIC',
    rawInput,
    resolvedQuery: carryVehicleOnly
      ? `${[mergedMake, mergedModel, mergedEngine].filter(Boolean).join(' ')} ${rawInput}`.trim()
      : rawInput,
    inheritedContextLabels: carryVehicleOnly
      ? [`Active Vehicle: ${[mergedMake, mergedModel, mergedEngine].filter(Boolean).join(' ')}`]
      : [],
    make: mergedMake,
    model: mergedModel,
    year: entities.years[0] || (carryVehicleOnly ? state.activeVehicle.year : undefined),
    engineCode: mergedEngine,
    ecuPartNumber: entities.ecuPartNumbers[0],
    hardwareId: hwSw.hardwareId,
    softwareId: hwSw.softwareId,
    measuredReading,
    resolvedContextSummary: carryVehicleOnly
      ? `Scoped to active vehicle: ${[mergedMake, mergedModel, mergedEngine].filter(Boolean).join(' ')}`
      : undefined,
  };
}

/**
 * Commits a completed user+assistant interaction into immutable multi-turn state.
 */
export function commitConversationTurn(params: {
  state: LocalDiagnosticContextState;
  rawInput: string;
  resolvedQuery: string;
  subject: string;
  dtcCode?: string;
  pinNumber?: number;
  pinLabel?: string;
  componentName?: string;
  provenance: string;
  confidence: number;
  requiresEcuId?: boolean;
  missingFields?: string[];
  make?: string;
  model?: string;
  year?: string;
  engineCode?: string;
  ecuPartNumber?: string;
  hardwareId?: string;
  softwareId?: string;
  measurement?: {
    label: string;
    value: number;
    unit: string;
    withinSpec?: boolean;
  };
}): LocalDiagnosticContextState {
  const now = Date.now();
  const entities = extractAutomotiveQueryEntities(params.resolvedQuery);

  const userTurn: LocalConversationTurn = {
    id: `turn-u-${now}`,
    role: 'user',
    rawInput: params.rawInput,
    resolvedQuery: params.resolvedQuery,
    timestamp: now,
    dtcCode: params.dtcCode || entities.dtcCodes[0],
    pinLabel: params.pinLabel,
  };

  const assistantTurn: LocalConversationTurn = {
    id: `turn-a-${now + 1}`,
    role: 'assistant',
    rawInput: params.rawInput,
    resolvedQuery: params.subject,
    timestamp: now + 1,
    subject: params.subject,
    dtcCode: params.dtcCode || entities.dtcCodes[0],
    pinLabel: params.pinLabel,
    provenance: params.provenance,
    confidence: params.confidence,
    requiresEcuId: params.requiresEcuId,
  };

  const nextTurns = [...params.state.turns, userTurn, assistantTurn].slice(-MAX_CONVERSATION_TURNS);

  const nextMeasurementHistory = params.measurement
    ? [
        ...params.state.measurementHistory,
        { ...params.measurement, timestamp: now },
      ].slice(-12)
    : params.state.measurementHistory;

  const detectedComponent =
    params.componentName ||
    params.resolvedQuery.match(/\b(tps|ect|ckp|cmp|map|maf|iat|o2|scv|vref|can|injector|coil|horn|headlight|brake|turn|hazard)\b/i)?.[1]?.toUpperCase() ||
    params.state.activeTopic.componentName;

  return {
    ...params.state,
    activeVehicle: {
      make: params.make || entities.makes[0] || params.state.activeVehicle.make,
      model: params.model || entities.models[0] || params.state.activeVehicle.model,
      year: params.year || entities.years[0] || params.state.activeVehicle.year,
      engineCode: params.engineCode || entities.engineCodes[0] || params.state.activeVehicle.engineCode,
    },
    activeEcu: {
      ...params.state.activeEcu,
      ecuPartNumber:
        params.ecuPartNumber || entities.ecuPartNumbers[0] || params.state.activeEcu.ecuPartNumber,
      hardwareId: params.hardwareId || params.state.activeEcu.hardwareId,
      softwareId: params.softwareId || params.state.activeEcu.softwareId,
    },
    activeTopic: {
      ...params.state.activeTopic,
      subject: params.subject || params.state.activeTopic.subject,
      dtcCode: params.dtcCode || entities.dtcCodes[0] || params.state.activeTopic.dtcCode,
      pinNumber: params.pinNumber ?? params.state.activeTopic.pinNumber,
      pinLabel: params.pinLabel || params.state.activeTopic.pinLabel,
      componentName: detectedComponent,
    },
    pendingResolution: params.requiresEcuId
      ? {
          waitingFor: 'ECU_ID',
          pausedQuery: params.rawInput,
          missingFields: params.missingFields || [],
          askedAt: now,
        }
      : {
          waitingFor: null,
        },
    turns: nextTurns,
    measurementHistory: nextMeasurementHistory,
  };
}

/**
 * Generates contextual clickable follow-up prompts tailored to the user's
 * current topic, evidence state, and bilingual language.
 */
export function buildContextAwareFollowUpPrompts(params: {
  lang: BilingualLang;
  subject: string;
  dtcCode?: string;
  requiresEcuId?: boolean;
  matchedStores?: string[];
  activeModel?: string;
}): string[] {
  const { lang, dtcCode, requiresEcuId, matchedStores = [], activeModel } = params;

  if (requiresEcuId) {
    return lang === 'TL'
      ? [
          'Toyota Hilux 2018 1GD-FTV Denso 89661-0KD80',
          'Mitsubishi L300 4N14 Euro-4 2019',
          'Universal 12V Bench Trainer ang gamit ko',
        ]
      : [
          'Toyota Hilux 2018 1GD-FTV Denso 89661-0KD80',
          'Mitsubishi L300 4N14 Euro-4 2019',
          'Using Universal 12V Bench Trainer',
        ];
  }

  const prompts: string[] = [];
  if (lang === 'TL') {
    if (dtcCode) {
      prompts.push(`Ano next check para sa ${dtcCode}?`);
      prompts.push(`Ano ang expected voltage at ground ng ${dtcCode}?`);
    } else {
      prompts.push('Ano ang dapat i-check next?');
      prompts.push('Paano naman ang ground at power supply nito?');
    }
    if (matchedStores.includes('OSCILLOSCOPE_OEM_WAVEFORMS')) {
      prompts.push('Ano itsura ng known-good vs faulty waveform?');
    }
    if (matchedStores.includes('ECU_PCB_COMPONENTS') || matchedStores.includes('OEM_PCB_HARDWARE_SPECS')) {
      prompts.push('Anong PCB component test at diode mode reading?');
    }
    if (activeModel) {
      prompts.push(`Anong DLC at CAN pins ng ${activeModel}?`);
    } else {
      prompts.push('Nakakuha ako ng 0.04V, normal ba ito?');
    }
  } else {
    if (dtcCode) {
      prompts.push(`What should I check next for ${dtcCode}?`);
      prompts.push(`What about ${dtcCode} ground and power supply?`);
    } else {
      prompts.push('What should I check next?');
      prompts.push('What about its ground and reference voltage?');
    }
    if (matchedStores.includes('OSCILLOSCOPE_OEM_WAVEFORMS')) {
      prompts.push('Show known-good vs faulty oscilloscope rule');
    }
    if (matchedStores.includes('ECU_PCB_COMPONENTS') || matchedStores.includes('OEM_PCB_HARDWARE_SPECS')) {
      prompts.push('What PCB diode-mode and shunt check applies?');
    }
    if (activeModel) {
      prompts.push(`Show ${activeModel} DLC & CAN pinouts`);
    } else {
      prompts.push('I measured 0.04V on signal pin, what does it mean?');
    }
  }

  return prompts.slice(0, 4);
}
