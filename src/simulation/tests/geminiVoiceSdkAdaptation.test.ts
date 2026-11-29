/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createAutoelectricApiApp } from '../../server/createApiApp';
import { classifyGeminiError } from '../../server/services/geminiErrorClassifier';
import { getSinglePrimaryGeminiApiKey } from '../../server/services/geminiFreeTierGateway';
import {
  GEMINI_SDK_VOICE_PRIORITY_MODELS,
  recordModelFailure,
  recordRouteAttemptStart,
  resetFreeTierRouterForTests,
  resolveVoicePriorityModelCascade,
  selectVoiceSdkPriorityRoutes,
} from '../../server/services/geminiFreeTierRouter';
import { resetLicenseStoreForTests } from '../../server/services/licenseService';
import { loadConfiguredGeminiKeysFromEnv } from '../../server/services/quotaManager';
import {
  resetTrialStoreForTests,
  setTrialStoreFilePathForTests,
} from '../../server/services/trialPinService';
import { loadApiKeysFromEnv } from '../../services/ai/QuotaManager';
import {
  BANNED_DEEP_TAGALOG_WORDS,
  createInitialVoiceSessionMemory,
  processVoiceCoachTurn,
} from '../../services/ai/localVoiceBrain';
import {
  buildVoiceGroundedContextDossier,
  executeVoiceInteractiveTurnWithPriority,
  formatAndVerifyGeminiVoiceReply,
} from '../../services/ai/voiceGeminiGroundedContext';
import { DEFAULT_ECU_PINS } from '../ecu/BenchCircuitSolver';
import type { BenchTelemetry, VerifiedKnowledgeRecord } from '../../types/aiAssistant';

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

async function main() {
  console.log('\n[Gemini API SDK Voice-First Adaptation, Spoon-Fed Grounding & Rotation Suite]');

  const sampleTelemetry: Partial<BenchTelemetry> = {
    vehicleLabel: 'Toyota Hilux 1KD-FTV',
    ecuProfileLabel: 'Toyota Denso 1KD/2KD',
    psuEnabled: true,
    psuVoltageSetting: 12.6,
    psuCurrentLimitAmps: 2.0,
    psuCurrentDrawAmps: 0.48,
    isOcpTripped: false,
    activeDtcs: [{ code: 'P0122', severity: 'CRITICAL', description: 'TPS Low Input' }],
    activeFaults: [
      { pinId: 'ecu-pin-7', faultType: 'SHORT_TO_GND', description: 'TPS shorted to GND' },
    ],
    dmm: {
      isPowered: true,
      mode: 'V_DC',
      displayReading: '4.98',
      unit: 'V',
      redProbeLabel: 'Pin 5 (VREF_5V)',
      blackProbeLabel: 'Pin 1 (KL31)',
    },
  };

  const sampleVoltages: Record<string, number> = {
    'ecu-pin-1': 0.0,
    'ecu-pin-3': 12.6,
    'ecu-pin-5': 4.98,
    'ecu-pin-7': 0.04,
  };

  const sampleCachedKb: VerifiedKnowledgeRecord[] = [
    {
      id: 'kb-tps-1',
      normalizedKey: 'p0122 tps pin 5 vref',
      subject: 'P0122 TPS VREF_5V Short Check',
      tokens: ['p0122', 'tps', 'vref', 'pin'],
      lang: 'TL',
      sourceTier: 'CARBON',
      confidence: 0.94,
      safetyWarning: 'Turn PSU OFF before continuity checks.',
      rootCauseSummary: 'TPS signal on Pin 7 reads 0.04V due to short to ground while Pin 5 VREF stays at 4.98V.',
      verificationStep: 'Disconnect TPS sensor and re-measure Pin 7 and Pin 5.',
      rawAnswer: 'Verify Pin 5 VREF 5.0V and Pin 7 signal range 0.45V-4.55V.',
      savedAtMs: Date.now(),
    },
  ];

  await runTest('1. Resolves GEMINI_API_KEY with GEMEMINI_API_KEY fallback without duplicating slots or allowing placeholders', () => {
    const onlyTypoKey = loadConfiguredGeminiKeysFromEnv({
      GEMEMINI_API_KEY: 'test-sdk-fallback-key-998877',
    } as NodeJS.ProcessEnv);
    assert.equal(onlyTypoKey.length, 1);
    assert.equal(onlyTypoKey[0].id, 'gemini-key-1');
    assert.equal(onlyTypoKey[0].apiKey, 'test-sdk-fallback-key-998877');

    const bothKeys = loadConfiguredGeminiKeysFromEnv({
      GEMINI_API_KEY: 'test-sdk-primary-key-112233',
      GEMEMINI_API_KEY: 'test-sdk-fallback-key-998877',
    } as NodeJS.ProcessEnv);
    assert.equal(bothKeys.length, 1, 'GEMINI_API_KEY must take precedence without inflating key count');
    assert.equal(bothKeys[0].apiKey, 'test-sdk-primary-key-112233');

    assert.equal(
      getSinglePrimaryGeminiApiKey({ GEMEMINI_API_KEY: 'test-sdk-fallback-key-998877' } as NodeJS.ProcessEnv),
      'test-sdk-fallback-key-998877'
    );
    assert.equal(
      getSinglePrimaryGeminiApiKey({ GEMEMINI_API_KEY: 'MY_GEMINI_API_KEY' } as NodeJS.ProcessEnv),
      null
    );

    const sanitizedPlaceholder = loadApiKeysFromEnv({
      GEMEMINI_API_KEY: 'MY_GEMINI_API_KEY',
    });
    assert.equal(sanitizedPlaceholder.length, 0);
  });

  await runTest('2. Voice SDK cascade prioritizes free-tier Gemini SDK models first and permanently blocks paid models', () => {
    const defaultCascade = resolveVoicePriorityModelCascade({} as NodeJS.ProcessEnv);
    assert.deepEqual(defaultCascade, [...GEMINI_SDK_VOICE_PRIORITY_MODELS]);
    assert.equal(defaultCascade[0], 'gemini-2.5-flash');

    const freeOverrideCascade = resolveVoicePriorityModelCascade({
      GEMINI_VOICE_MODEL: 'gemini-3.5-flash-lite',
    } as NodeJS.ProcessEnv);
    assert.equal(freeOverrideCascade[0], 'gemini-3.5-flash-lite');
    assert.ok(freeOverrideCascade.includes('gemini-2.5-flash'));

    for (const paid of ['gemini-2.5-pro', 'gpt-4o-mini', 'claude-3-5-sonnet', 'gemini-omni-1.2-flash']) {
      const blocked = resolveVoicePriorityModelCascade({
        GEMINI_VOICE_MODEL: paid,
      } as NodeJS.ProcessEnv);
      assert.equal(blocked.includes(paid), false, `Paid model ${paid} must never enter voice cascade`);
      assert.equal(blocked[0], 'gemini-2.5-flash');
    }
  });

  await runTest('3. Voice SDK QuotaManager rotates proactively across keys & models and reports allInCooldown when exhausted', () => {
    resetFreeTierRouterForTests();
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKey2 = process.env.GEMINI_API_KEY_2;
    const prevTypo = process.env.GEMEMINI_API_KEY;
    const prevRpm = process.env.GEMINI_KEY_RPM_LIMIT;

    process.env.GEMINI_API_KEY = 'test-voice-rot-key-alpha-11111';
    process.env.GEMINI_API_KEY_2 = 'test-voice-rot-key-beta-22222';
    delete process.env.GEMEMINI_API_KEY;
    process.env.GEMINI_KEY_RPM_LIMIT = '5';

    try {
      const t0 = 1_765_000_000_000;
      const plan1 = selectVoiceSdkPriorityRoutes(t0);
      assert.equal(plan1.allInCooldown, false);
      assert.equal(plan1.selected?.model, 'gemini-2.5-flash');
      assert.equal(plan1.selected?.keyId, 'gemini-key-1');

      // Saturate key-1 soft limit (4/5) -> proactively rotates to key-2 while staying on gemini-2.5-flash
      for (let i = 0; i < 4; i++) {
        recordRouteAttemptStart({ keyId: 'gemini-key-1', endpointId: 'gemini-2.5-flash' }, t0 + i * 50);
      }
      const planKeyRot = selectVoiceSdkPriorityRoutes(t0 + 300);
      assert.equal(planKeyRot.selected?.model, 'gemini-2.5-flash');
      assert.equal(planKeyRot.selected?.keyId, 'gemini-key-2');
      assert.equal(planKeyRot.preQuotaSwitched, true);

      // Cool down gemini-2.5-flash -> rotates cleanly to gemini-2.5-flash-lite
      recordModelFailure(
        'gemini-2.5-flash',
        classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED retry in 30s')),
        t0 + 400
      );
      const planModelRot = selectVoiceSdkPriorityRoutes(t0 + 500);
      assert.equal(planModelRot.selected?.model, 'gemini-2.5-flash-lite');
      assert.equal(planModelRot.switchedFromEndpointId, 'gemini-2.5-flash');

      // Cool down all voice SDK + ADK models -> fast-fail allInCooldown
      for (const m of GEMINI_SDK_VOICE_PRIORITY_MODELS) {
        recordModelFailure(
          m,
          classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED retry in 25s')),
          t0 + 600
        );
      }
      const exhausted = selectVoiceSdkPriorityRoutes(t0 + 700);
      assert.equal(exhausted.allInCooldown, true);
      assert.equal(exhausted.candidates.length, 0);
      assert.ok(exhausted.earliestRetryAfterSec >= 20);
    } finally {
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
      if (prevKey2 === undefined) delete process.env.GEMINI_API_KEY_2;
      else process.env.GEMINI_API_KEY_2 = prevKey2;
      if (prevTypo === undefined) delete process.env.GEMEMINI_API_KEY;
      else process.env.GEMEMINI_API_KEY = prevTypo;
      if (prevRpm === undefined) delete process.env.GEMINI_KEY_RPM_LIMIT;
      else process.env.GEMINI_KEY_RPM_LIMIT = prevRpm;
      resetFreeTierRouterForTests();
    }
  });

  await runTest('4. Spoon-fed Grounded Context Dossier packs multi-store automotive DB + live MNA telemetry and scrubs PII', () => {
    const mem = createInitialVoiceSessionMemory(undefined, 'BENCH_LAB', 'TL');
    const baseline = processVoiceCoachTurn({
      transcript: 'Paano i-check ang P0122 TPS Pin 5 VREF?',
      memory: mem,
      telemetry: sampleTelemetry,
      activeTab: 'BENCH_LAB',
      lang: 'TL',
      pins: DEFAULT_ECU_PINS,
      nodeVoltages: sampleVoltages,
      cachedKnowledge: sampleCachedKb,
    });

    const dossier = buildVoiceGroundedContextDossier({
      query: 'Owner email tech@shop.ph VIN 1HGCM82633A004352 phone 555-222-3333: Paano i-check ang P0122 TPS Pin 5 VREF?',
      lang: 'TL',
      activeTab: 'BENCH_LAB',
      memory: mem,
      telemetry: sampleTelemetry,
      pins: DEFAULT_ECU_PINS,
      nodeVoltages: sampleVoltages,
      cachedKnowledge: sampleCachedKb,
      baselineTurn: baseline,
      includeUnverifiedDb: true,
    });

    assert.ok(dossier.benchContext.includes('SIMULATED'));
    assert.ok(dossier.benchContext.includes('12.60 V'));
    assert.ok(dossier.benchContext.includes('P0122'));
    assert.ok(dossier.benchContext.includes('Pin 5 VREF_5V=4.98V'));
    assert.ok(dossier.groundedKnowledge.includes('[ACTIVE ACADEMY LAB STEP]'));
    assert.ok(dossier.groundedKnowledge.includes('[VERIFIED INDEXEDDB LOCAL KNOWLEDGE]'));
    assert.ok(dossier.groundedKnowledge.includes('[LOCAL VERIFIED BENCH ANCHOR'));
    assert.ok(dossier.sourcesIncluded.length >= 3);

    // Mandatory privacy redaction check
    const combinedOutbound = `${dossier.benchContext}\n${dossier.groundedKnowledge}\n${dossier.messages.map((m) => m.text).join('\n')}`;
    assert.equal(combinedOutbound.includes('tech@shop.ph'), false, 'Email must be scrubbed');
    assert.equal(combinedOutbound.includes('1HGCM82633A004352'), false, 'Full VIN must be scrubbed');
    assert.equal(combinedOutbound.includes('555-222-3333'), false, 'Phone must be scrubbed');
    assert.ok(dossier.privacyRedactions >= 3);
  });

  await runTest('5. GEMINI_SDK_FIRST answers first via Gemini SDK, strips markdown & archaic Tagalog, enforces numeric guard, and falls back seamlessly on 429/offline', async () => {
    const mem = createInitialVoiceSessionMemory(undefined, 'BENCH_LAB', 'TL');
    const query = 'Ano ang problema sa P0122 TPS Pin 7 at Pin 5?';
    const baseline = processVoiceCoachTurn({
      transcript: query,
      memory: mem,
      telemetry: sampleTelemetry,
      activeTab: 'BENCH_LAB',
      lang: 'TL',
      pins: DEFAULT_ECU_PINS,
      nodeVoltages: sampleVoltages,
      cachedKnowledge: sampleCachedKb,
    });

    // 5a. Online GEMINI_SDK_FIRST succeeds on primary SDK model with spoon-fed dossier
    let receivedGroundedLen = 0;
    let receivedBenchLen = 0;
    const okOutcome = await executeVoiceInteractiveTurnWithPriority({
      query,
      lang: 'TL',
      activeTab: 'BENCH_LAB',
      memory: mem,
      baselineTurn: baseline,
      priorityMode: 'GEMINI_SDK_FIRST',
      isOffline: false,
      telemetry: sampleTelemetry,
      pins: DEFAULT_ECU_PINS,
      nodeVoltages: sampleVoltages,
      cachedKnowledge: sampleCachedKb,
      geminiVoiceTransport: async (req) => {
        receivedGroundedLen = req.groundedKnowledge.length;
        receivedBenchLen = req.benchContext.length;
        return {
          status: 'SUCCESS',
          model: 'gemini-2.5-flash',
          reply:
            '**Boss**, gamitin ang sonda sa Pin 5 na may 4.98V at i-check ang kawad ng Pin 7 na bumagsak sa 0.04V dahil sa P0122.\n- I-disconnect ang TPS sensor at i-test ulit ang Pin 7.',
          timestamp: new Date().toISOString(),
        };
      },
    });

    assert.equal(okOutcome.engineSource, 'GEMINI_SDK_PRIMARY');
    assert.equal(okOutcome.shouldCacheAsOnlineAi, true);
    assert.ok(receivedGroundedLen > 200, 'Gemini SDK must receive spoon-fed grounded knowledge dossier');
    assert.ok(receivedBenchLen > 100, 'Gemini SDK must receive live SIMULATED bench telemetry');
    assert.equal(okOutcome.turn.spokenText.includes('**'), false, 'Markdown must be stripped for TTS');
    assert.ok(/simulated/i.test(okOutcome.turn.spokenText), 'SIMULATED disclosure must be preserved');
    for (const banned of BANNED_DEEP_TAGALOG_WORDS) {
      assert.equal(
        okOutcome.turn.spokenText.toLowerCase().includes(banned),
        false,
        `Spoken text leaked banned archaic Tagalog "${banned}"`
      );
    }

    // 5b. Anti-hallucination guard catches fabricated pins/voltages absent from evidence
    const hallucinatedCheck = formatAndVerifyGeminiVoiceReply({
      rawReply: 'Apply 48V to Pin 99 and verify 999 ohms on Pin 88.',
      model: 'gemini-2.5-flash',
      lang: 'EN',
      evidenceTexts: ['Pin 5 VREF_5V = 4.98V', 'Pin 7 TPS_SIG = 0.04V'],
      hasSimulationContext: true,
      baselineTurn: baseline,
    });
    assert.equal(hallucinatedCheck.numericValidation.hasUnverifiedNumbers, true);
    assert.equal(hallucinatedCheck.fellBackToVerifiedBaseline, true);

    // 5c. Quota exhaustion (429) on Gemini SDK rotates cleanly to recent setup (Local WebLLM / DB / Voice Brain)
    const rotatedFallback = await executeVoiceInteractiveTurnWithPriority({
      query: 'Explain Toyota Corolla EFI fuse cavity',
      lang: 'EN',
      activeTab: 'BENCH_LAB',
      memory: mem,
      baselineTurn: processVoiceCoachTurn({
        transcript: 'Explain Toyota Corolla EFI fuse cavity',
        memory: mem,
        telemetry: sampleTelemetry,
        activeTab: 'BENCH_LAB',
        lang: 'EN',
      }),
      priorityMode: 'GEMINI_SDK_FIRST',
      isOffline: false,
      telemetry: sampleTelemetry,
      geminiVoiceTransport: async () => {
        const err = new Error('All free-tier Gemini chat models are cooling down') as Error & {
          status?: number;
          code?: string;
        };
        err.status = 429;
        err.code = 'ALL_FREE_TIERS_COOLDOWN';
        throw err;
      },
    });
    assert.equal(rotatedFallback.rotationApplied, true);
    assert.ok(rotatedFallback.fallbackReason?.includes('ALL_FREE_TIERS_COOLDOWN'));
    assert.ok(
      rotatedFallback.engineSource === 'LOCAL_MULTI_STORE_DB' ||
        rotatedFallback.engineSource === 'LOCAL_WEBGPU_LLM' ||
        rotatedFallback.engineSource === 'LOCAL_VOICE_BRAIN' ||
        rotatedFallback.engineSource === 'DIAGNOSTIC_ROUTER_FALLBACK'
    );

    // 5d. Offline mode or LOCAL_FIRST priority mode skips Gemini SDK transport completely (0 calls)
    let transportCalls = 0;
    const offlineOutcome = await executeVoiceInteractiveTurnWithPriority({
      query,
      lang: 'TL',
      activeTab: 'BENCH_LAB',
      memory: mem,
      baselineTurn: baseline,
      priorityMode: 'GEMINI_SDK_FIRST',
      isOffline: true,
      telemetry: sampleTelemetry,
      geminiVoiceTransport: async () => {
        transportCalls += 1;
        throw new Error('Should never be called offline');
      },
    });
    assert.equal(transportCalls, 0);
    assert.equal(offlineOutcome.engineSource, 'LOCAL_VOICE_BRAIN');

    const localFirstOutcome = await executeVoiceInteractiveTurnWithPriority({
      query,
      lang: 'TL',
      activeTab: 'BENCH_LAB',
      memory: mem,
      baselineTurn: baseline,
      priorityMode: 'LOCAL_FIRST',
      isOffline: false,
      telemetry: sampleTelemetry,
      geminiVoiceTransport: async () => {
        transportCalls += 1;
        throw new Error('Should never be called in LOCAL_FIRST mode');
      },
    });
    assert.equal(transportCalls, 0);
    assert.equal(localFirstOutcome.engineSource, 'LOCAL_VOICE_BRAIN');

    // 5e. Direct workspace navigation executes immediately with 0 Gemini calls even in GEMINI_SDK_FIRST
    const navTurn = processVoiceCoachTurn({
      transcript: 'Buksan ang 3D twin',
      memory: mem,
      activeTab: 'BENCH_LAB',
      lang: 'TL',
    });
    const navOutcome = await executeVoiceInteractiveTurnWithPriority({
      query: 'Buksan ang 3D twin',
      lang: 'TL',
      activeTab: 'BENCH_LAB',
      memory: mem,
      baselineTurn: navTurn,
      priorityMode: 'GEMINI_SDK_FIRST',
      isOffline: false,
      geminiVoiceTransport: async () => {
        transportCalls += 1;
        throw new Error('Navigation must execute immediately locally');
      },
    });
    assert.equal(transportCalls, 0);
    assert.equal(navOutcome.turn.navigationAction?.type, 'TAB');
  });

  await runTest('6. HTTP /api/autoelectric/gemini-chat (VOICE_INTERACTIVE) & /live-voice enforce auth, expose SDK-first cascade, and fast-fail on cooldown without leaking secrets', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vecl-voice-sdk-'));
    const storePath = path.join(tmpDir, 'trials.store.json');
    const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
    const prevKey = process.env.GEMINI_API_KEY;
    const prevTypo = process.env.GEMEMINI_API_KEY;

    process.env.VECL_ADMIN_MASTER_PIN = '665544';
    delete process.env.GEMINI_API_KEY;
    process.env.GEMEMINI_API_KEY = 'test-secret-gememini-env-key-999';
    setTrialStoreFilePathForTests(storePath);
    resetTrialStoreForTests();
    resetLicenseStoreForTests();
    resetFreeTierRouterForTests();

    const app = createAutoelectricApiApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // Unauth blocked with 401
      const unauthRes = await fetch(`${baseUrl}/api/autoelectric/gemini-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'VOICE_INTERACTIVE',
          messages: [{ role: 'user', text: 'Check Pin 5' }],
        }),
      });
      assert.equal(unauthRes.status, 401);

      const loginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ masterPin: '665544' }),
      });
      assert.equal(loginRes.status, 200);
      const { adminToken } = (await loginRes.json()) as { adminToken: string };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      };

      // Quota status detects GEMEMINI_API_KEY, exposes voiceSdkCascade, and NEVER leaks secret value
      const quotaRes = await fetch(`${baseUrl}/api/autoelectric/ai/quota-status`, {
        headers: authHeaders,
      });
      assert.equal(quotaRes.status, 200);
      const quotaRaw = await quotaRes.text();
      assert.equal(quotaRaw.includes('test-secret-gememini-env-key-999'), false);
      const quotaBody = JSON.parse(quotaRaw) as {
        voiceSdkCascade?: string[];
        quotaManager?: { hasConfiguredKeys: boolean; totalConfiguredKeys: number };
      };
      assert.equal(quotaBody.quotaManager?.hasConfiguredKeys, true);
      assert.equal(quotaBody.quotaManager?.totalConfiguredKeys, 1);
      assert.equal(quotaBody.voiceSdkCascade?.[0], 'gemini-2.5-flash');

      // Cooldown all voice SDK models -> fast-fail 429 ALL_FREE_TIERS_COOLDOWN before hitting network
      const now = Date.now();
      for (const m of GEMINI_SDK_VOICE_PRIORITY_MODELS) {
        recordModelFailure(m, classifyGeminiError(new Error('429 retry in 30s')), now);
      }

      const voiceChatCooldown = await fetch(`${baseUrl}/api/autoelectric/gemini-chat`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          role: 'VOICE_INTERACTIVE',
          lang: 'TL',
          benchContext: 'PSU ON 12.6V',
          groundedKnowledge: 'Pin 5 VREF_5V = 5.0V',
          messages: [{ role: 'user', text: 'Ano ang Pin 5?' }],
        }),
      });
      assert.equal(voiceChatCooldown.status, 429);
      const voiceChatBody = (await voiceChatCooldown.json()) as {
        code?: string;
        allFreeTiersExhausted?: boolean;
      };
      assert.equal(voiceChatBody.code, 'ALL_FREE_TIERS_COOLDOWN');
      assert.equal(voiceChatBody.allFreeTiersExhausted, true);

      const liveVoiceCooldown = await fetch(`${baseUrl}/api/autoelectric/live-voice`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          speechText: 'Check Pin 5 VREF',
          lang: 'EN',
        }),
      });
      assert.equal(liveVoiceCooldown.status, 429);
    } finally {
      if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
      else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
      if (prevTypo === undefined) delete process.env.GEMEMINI_API_KEY;
      else process.env.GEMEMINI_API_KEY = prevTypo;
      resetFreeTierRouterForTests();
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(null);
      resetLicenseStoreForTests();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('7. HandsFreeVoiceCoach UI exposes Gemini-1st vs Local-1st priority option while preserving non-blocking drawer contracts', () => {
    const coachSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ai/HandsFreeVoiceCoach.tsx'),
      'utf8'
    );
    assert.ok(coachSrc.includes('data-testid="voice-ai-priority-bar"'));
    assert.ok(coachSrc.includes('data-testid="voice-priority-gemini-btn"'));
    assert.ok(coachSrc.includes('data-testid="voice-priority-local-btn"'));
    assert.ok(coachSrc.includes('data-testid="voice-matched-source-badge"'));
    assert.equal(coachSrc.includes('fixed inset-0'), false);
    assert.ok(coachSrc.includes('aria-modal="false"'));
  });

  console.log(`\n[Gemini API SDK Voice-First Adaptation Suite] PASSED ${passed}/7 assertions.\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
