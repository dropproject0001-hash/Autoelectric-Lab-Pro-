/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert';
import {
  buildGroundedAiContext,
  formatGroundedContextPromptInjection,
} from '../../server/services/aiContextBridge';
import {
  evaluateGatewayRequestPolicy,
  resetGeminiFreeTierGatewayForTests,
} from '../../server/services/geminiFreeTierGateway';

test('Phase 3 AI Intelligence Integration: AI Context Bridge & Provenance Categorization', async (t) => {
  await t.test('buildGroundedAiContext categorizes MNA solver telemetry and reference knowledge with provenance', () => {
    const context = buildGroundedAiContext(
      {
        manufacturer: 'Toyota',
        model: 'Hilux',
        year: 2019,
        dtc: 'P0335',
        symptom: 'No-crank / CKP sensor signal loss',
      },
      {
        nodeVoltages: { 'node-batt': 12.6, 'node-ckp-sig': 0.02 },
        wireCurrentsMa: { 'wire-main': 1250 },
        supplyVoltage: 12.6,
        activeFaults: [
          { id: 'f1', type: 'OPEN_CIRCUIT', targetId: 'ckp-signal', description: 'CKP Signal Interruption' },
        ],
        relayStates: { 'EFI-MAIN': true },
        fuseStates: { 'ECU-1': true },
        solverStatus: 'CONVERGED',
      }
    );

    assert.strictEqual(context.solverTelemetry.status.provenance, 'CALCULATED');
    assert.strictEqual(context.solverTelemetry.status.value, 'CONVERGED');
    assert.strictEqual(context.solverTelemetry.supplyVoltage.value, 12.6);
    assert.strictEqual(context.solverTelemetry.activeFaults.value.length, 1);
    assert.strictEqual(context.matchedKnowledgeRecords.length, 1);
    assert.strictEqual(context.matchedKnowledgeRecords[0].provenance, 'OEM_REFERENCE');

    const promptText = formatGroundedContextPromptInjection(context);
    assert.ok(promptText.includes('=== GROUNDED AUTOMOTIVE DIAGNOSTIC CONTEXT ==='));
    assert.ok(promptText.includes('CALCULATED'));
    assert.ok(promptText.includes('P0335'));
  });

  await t.test('Gateway policy blocks unallowlisted models and triggers graceful local AI fallback', () => {
    resetGeminiFreeTierGatewayForTests();
    const policy = evaluateGatewayRequestPolicy({
      modelId: 'gemini-2.5-flash',
      prompt: 'Diagnose Toyota Hilux no-start fault P0335',
      actor: 'test-technician',
    });

    assert.strictEqual(policy.allowed, false);
    assert.strictEqual(policy.fallbackToLocalAi, true);
    assert.strictEqual(policy.code, 'MODEL_NOT_ALLOWLISTED');
  });
});
