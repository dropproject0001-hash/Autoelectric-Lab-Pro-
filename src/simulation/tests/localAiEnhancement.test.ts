/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import {
  createLocalConversationState,
  resetLocalConversationState,
  resolveFollowUpWithConversationContext,
} from '../../services/ai/localConversationEngine';
import { fuseLocalVerifiedKnowledge } from '../../services/ai/localKnowledgeAdoptionEngine';
import {
  BANNED_DEEP_TAGALOG_WORDS,
  createInitialVoiceSessionMemory,
  processVoiceCoachTurn,
} from '../../services/ai/localVoiceBrain';
import { runOfflineDiagnosticEngine } from '../../services/ai/offlineEngine';
import { executeVoiceInteractiveTurnWithPriority } from '../../services/ai/voiceGeminiGroundedContext';
import type { BenchTelemetry } from '../../types/aiAssistant';

function makeBenchTelemetry(): BenchTelemetry {
  return {
    vehicleLabel: 'Universal 4-Cyl EFI',
    ecuProfileLabel: 'Universal 16-Pin Bench Trainer',
    psuEnabled: true,
    psuVoltageSetting: 12.6,
    psuCurrentLimitAmps: 5.0,
    psuCurrentDrawAmps: 0.42,
    isOcpTripped: false,
    activeDtcs: [
      {
        code: 'P0122',
        severity: 'HIGH',
        description: 'Throttle Position Sensor A Circuit Low Input',
      },
    ],
    activeFaults: [],
    selectedPin: {
      id: 'PIN_7',
      pinNumber: 7,
      label: 'TPS_SIG',
      name: 'TPS Signal',
      measuredVoltage: 0.04,
      nominalVoltage: 0.5,
    },
    dmm: {
      isPowered: true,
      mode: 'VOLTS_DC',
      displayReading: '0.04',
      unit: 'V',
      redProbeLabel: 'PIN_7',
      blackProbeLabel: 'GND',
      evidenceStatus: 'VALID',
    },
    solverStatus: 'VALID',
    unresolvedNodes: [],
  };
}

async function runTests(): Promise<void> {
  console.log('=== LOCAL AI MULTI-STORE FUSION & CONVERSATIONAL INTELLIGENCE SUITE ===');

  const telemetry = makeBenchTelemetry();

  // 1. Multi-store verified fusion pulls verified local stores & excludes unverified Archive.org
  const fusedOem = fuseLocalVerifiedKnowledge({
    query: 'Toyota Hilux 1GD-FTV 89661-0KD80 CAN bus TPS Pin 5',
    includeUnverified: false,
    maxItems: 8,
  });
  assert.ok(fusedOem.items.length >= 1, 'Expected verified stores to match Toyota Hilux / CAN / TPS');
  assert.ok(
    !fusedOem.matchedStores.includes('ARCHIVE_ORG_TOYOTA'),
    'Archive.org unverified manuals must be excluded when includeUnverified is false'
  );
  assert.equal(fusedOem.requiresEcuId, false, 'Identified Hilux/1GD query should not require ECU ID');
  console.log('  ✓ 1. Multi-store verified fusion adopts verified DBs while excluding unverified Archive.org');

  // 2. Restricted model & unknown OEM query enforce Refuse-to-Guess ECU ID gate
  const restrictedFusion = fuseLocalVerifiedKnowledge({
    query: 'Toyota Raize 2023 1KR-VET ECU pinout voltage',
    includeUnverified: false,
  });
  assert.equal(restrictedFusion.requiresEcuId, true, 'Restricted model must require ECU ID');
  assert.equal(restrictedFusion.evidenceGapReason, 'RESTRICTED_MODEL');

  const unknownOemDiag = await runOfflineDiagnosticEngine({
    query: '2024 Isuzu D-Max 4JJ3-TCX ECU pin 42 voltage pinout',
    lang: 'EN',
    telemetry,
    includeUnverifiedDb: false,
  });
  assert.equal(unknownOemDiag.requiresEcuId, true, 'Unknown OEM pinout query must ask for ECU ID instead of guessing');
  assert.ok((unknownOemDiag.missingIdentityFields?.length ?? 0) >= 1, 'Missing identity fields must be reported');
  assert.ok(
    !unknownOemDiag.conversationalSummary.includes('4.95V'),
    'Must not fabricate fake OEM pin voltage specifications'
  );
  console.log('  ✓ 2. Restricted & missing OEM pinout queries refuse to guess and request ECU ID');

  // 3. Diagnostic Assistant multi-turn memory & follow-up resolution + ECU ID resumption
  let diagState = createLocalConversationState('DIAGNOSTIC_ASSISTANT', telemetry);
  const turn1 = await runOfflineDiagnosticEngine({
    query: 'P0122 TPS Pin 7 check',
    lang: 'EN',
    telemetry,
    conversationState: diagState,
  });
  assert.ok(turn1.updatedConversationState, 'Turn 1 must return updatedConversationState');
  assert.equal(turn1.blockedByScoreGate, false);
  assert.equal(turn1.updatedConversationState.activeTopic.dtcCode, 'P0122');
  diagState = turn1.updatedConversationState;

  const turn2 = await runOfflineDiagnosticEngine({
    query: 'What about its ground?',
    lang: 'EN',
    telemetry,
    conversationState: diagState,
  });
  assert.equal(turn2.blockedByScoreGate, false, 'Anaphoric follow-up must resolve using prior turn context');
  assert.ok(
    Boolean(turn2.resolvedContextSummary),
    'Follow-up must report resolvedContextSummary'
  );
  assert.ok(turn2.updatedConversationState && turn2.updatedConversationState.turns.length === 4);
  diagState = turn2.updatedConversationState!;

  const turn3 = await runOfflineDiagnosticEngine({
    query: 'I measured 0.04V',
    lang: 'EN',
    telemetry,
    conversationState: diagState,
  });
  assert.equal(turn3.blockedByScoreGate, false, 'Measurement follow-up must be evaluated in context');
  assert.ok(
    (turn3.updatedConversationState?.measurementHistory.length ?? 0) >= 1,
    'Measurement value should be recorded in conversation measurementHistory'
  );

  // Paused query -> ECU ID fulfillment test
  const pausedDiag = await runOfflineDiagnosticEngine({
    query: 'What is the CAN high and low pinout voltage on my unknown vehicle?',
    lang: 'EN',
    telemetry,
  });
  assert.equal(pausedDiag.requiresEcuId, true);
  assert.equal(pausedDiag.updatedConversationState?.pendingResolution.waitingFor, 'ECU_ID');

  const ecuFulfillmentResolution = resolveFollowUpWithConversationContext({
    rawInput: 'Toyota Hilux 2018 1GD-FTV Denso 89661-0KD80',
    state: pausedDiag.updatedConversationState,
    telemetry,
  });
  assert.equal(ecuFulfillmentResolution.kind, 'ECU_ID_FULFILLMENT');
  assert.equal(ecuFulfillmentResolution.ecuPartNumber, '89661-0KD80');

  const resetDiag = resetLocalConversationState(diagState, telemetry);
  assert.equal(resetDiag.turns.length, 0);
  console.log('  ✓ 3. Diagnostic Assistant preserves multi-turn context, measurement history, and ECU ID resumption');

  // 4. Voice Coach multi-turn memory, Taglish cleanliness & zero-guessing gate
  let voiceMem = createInitialVoiceSessionMemory('mod-tps-5v-ref', 'BENCH_LAB', 'TL');
  const voiceTurn1 = processVoiceCoachTurn({
    transcript: 'Paano i-check ang P0122 TPS Pin 7?',
    memory: voiceMem,
    telemetry,
    activeTab: 'BENCH_LAB',
    lang: 'TL',
  });
  assert.equal(voiceTurn1.usedClarificationFallback, false);
  voiceMem = voiceTurn1.updatedMemory;

  const voiceTurn2 = processVoiceCoachTurn({
    transcript: 'What about its ground?',
    memory: voiceMem,
    telemetry,
    activeTab: 'BENCH_LAB',
    lang: 'TL',
  });
  assert.equal(voiceTurn2.usedClarificationFallback, false, 'Voice follow-up should stay anchored to P0122/TPS');
  for (const banned of BANNED_DEEP_TAGALOG_WORDS) {
    assert.ok(
      !voiceTurn2.spokenText.toLowerCase().includes(banned),
      `Found banned archaic Tagalog word "${banned}" in voice response`
    );
  }
  voiceMem = voiceTurn2.updatedMemory;

  const voiceRestricted = processVoiceCoachTurn({
    transcript: 'Toyota Raize 1KR-VET ECU pinout specs',
    memory: voiceMem,
    telemetry,
    activeTab: 'ECU_PINOUT',
    lang: 'TL',
  });
  assert.equal(voiceRestricted.requiresEcuId, true, 'Voice Coach must block restricted OEM pinouts and request ECU ID');
  console.log('  ✓ 4. Voice Coach tracks multi-turn state, blocks restricted OEM guesses, and stays natural Taglish');

  // 5. Voice priority orchestrator must NEVER call cloud LLM when requiresEcuId gate triggers
  let cloudCalled = false;
  const gatedPriorityOutcome = await executeVoiceInteractiveTurnWithPriority({
    query: 'Toyota Raize 1KR-VET ECU pinout specs',
    lang: 'EN',
    activeTab: 'ECU_PINOUT',
    memory: voiceMem,
    baselineTurn: {
      ...voiceRestricted,
      requiresEcuId: true,
    },
    priorityMode: 'GEMINI_SDK_FIRST',
    isOffline: false,
    telemetry,
    geminiVoiceTransport: async () => {
      cloudCalled = true;
      return {
        status: 'SUCCESS',
        model: 'gemini-2.5-flash',
        reply: 'Should never be called',
        timestamp: new Date().toISOString(),
      };
    },
  });
  assert.equal(cloudCalled, false, 'Cloud Gemini must NOT be called when requiresEcuId Refuse-to-Guess gate is active');
  assert.equal(gatedPriorityOutcome.turn.requiresEcuId, true);
  console.log('  ✓ 5. Gemini-1st voice priority strictly respects requiresEcuId zero-guessing gate');

  console.log('Local AI Enhancement Suite Summary: 5 passed, 0 failed');
}

void runTests().catch((err) => {
  console.error('Local AI Enhancement test failed:', err);
  process.exit(1);
});
