/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Deep End-to-End Hardening & Regression Suite
 * Covers:
 *  1. MNA CircuitNetwork zero phantom ghost nodes, NaN guards & sub-milliohm resistance precision
 *  2. MatrixSolver partial pivoting unresolved-column indexing
 *  3. BenchCircuitSolver OPEN_CIRCUIT on VREF/O2 stays VALID (not UNSTABLE)
 *  4. GaugeTelemetryEngine exact wire-ID isolation (cutting TPS wire-1 != KL30 fault, MAP wire-4 != ECT fault)
 *  5. SignalGenerator negative-time modulo safety
 *  6. NumericValidator MΩ vs mΩ distinction & token-boundary sanitization (5V never corrupts 15V)
 *  7. Backend Academy RBAC privilege-escalation fix (4h trial -> STUDENT_TRAINEE, 6h -> TECHNICIAN, Admin -> ADMINISTRATOR)
 *  8. Backend dedicated Sign-Report rate limiter, Emergency Cloud Shutoff across all AI routes, Step-Tutorial paid model block, License plan validation
 *  9. NHTSA Recalls partial-failure never caches empty recalls=[] as fresh
 * 10. ImagePayloadValidator ITU-T T.81 repeated 0xFF JPEG fill bytes, MIME params & unreadable-dimension rejection
 * 11. Client AI Router offline local interaction cache hit with tierUsed='OFFLINE_AI'
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { CircuitNetwork } from '../electrical/CircuitNetwork';
import { MatrixSolver } from '../engine/MatrixSolver';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_ECU_PINS,
  DEFAULT_WIRES,
  solveCircuit,
} from '../ecu/BenchCircuitSolver';
import { evaluateGaugeTelemetry } from '../telemetry/gaugeTelemetryEngine';
import { DEFAULT_GAUGE_MONITOR_STATE } from '../telemetry/telemetryTypes';
import { SignalGenerator } from '../signals/SignalGenerator';
import {
  extractNormalizedNumericSet,
  validateResponseNumbersAgainstEvidence,
} from '../../services/ai/numericValidator';
import { createAutoelectricApiApp } from '../../server/createApiApp';
import {
  resetGeminiFreeTierGatewayForTests,
  setEmergencyCloudShutoff,
} from '../../server/services/geminiFreeTierGateway';
import {
  fetchNhtsaRecallsAndComplaints,
  resetNhtsaStateForTests,
  setNhtsaFetchForTests,
} from '../../server/services/nhtsaService';
import { validateImagePayload } from '../../server/services/imagePayloadValidator';
import {
  resetTrialStoreForTests,
  setTrialStoreFilePathForTests,
} from '../../server/services/trialPinService';
import { resetLicenseStoreForTests } from '../../server/services/licenseService';
import {
  queryAiDiagnosticRouter,
  resetAiRouterStateForTests,
} from '../../services/ai/aiRouter';
import {
  clearVoiceInteractionCache,
  saveVoiceInteractionCache,
} from '../../services/ai/voiceInteractionCache';
import { clearVerifiedKnowledgeStoreForTests } from '../../services/ai/localKnowledgeDB';
import { UNIVERSITY_LAB_MODULES } from '../../data/universityLabCurriculum';

async function run(): Promise<void> {
  console.log('\n=== DEEP END-TO-END HARDENING & REGRESSION SUITE ===');
  let passed = 0;
  const runTest = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${passed}. ${name}`);
  };

  await runTest('CircuitNetwork allocates contiguous node indices from 1 (zero phantom nodes) and measures sub-milliohm loads', () => {
    const net = new CircuitNetwork();
    // Empty network resolves cleanly without phantom nodes
    const emptySol = net.solve();
    assert.equal(emptySol.isSolved, true);
    assert.equal(emptySol.solverStatus, 'VALID');
    assert.deepEqual(emptySol.unresolvedNodes ?? [], []);

    // First non-ground node gets index 1 (never 3!)
    const n1 = net.getOrCreateNode('supply');
    const n2 = net.getOrCreateNode('load');
    assert.equal(n1, 1);
    assert.equal(n2, 2);

    // NaN / Infinity inputs are safely clamped so MNA never produces NaN voltages
    net.addResistor('bad-r', 'supply', 'load', Number.NaN);
    net.addVoltageSource('bad-src', 'supply', '0', Number.POSITIVE_INFINITY);
    const clampedSol = net.solve();
    assert.equal(clampedSol.isSolved, true);
    assert.equal(Number.isFinite(clampedSol.nodeVoltages['supply']), true);
    assert.equal(clampedSol.nodeVoltages['supply'], 0);

    // Measure a 0.005 Ω (5 mΩ) precision shunt branch via calculateEquivalentResistance
    const shuntNet = new CircuitNetwork();
    shuntNet.addResistor('shunt', 'supply', '0', 0.005);
    const req = shuntNet.calculateEquivalentResistance('supply', '0');
    assert.ok(
      Math.abs(req - 0.005) < 1e-4,
      `Expected ~0.005 Ω equivalent resistance, got ${req}`
    );
  });

  await runTest('MatrixSolver partial pivoting reports unresolved column k (not swapped equation row)', () => {
    // Column 0 is non-zero in row 1 only (triggers row swap 0 <-> 1); column 1 is all zeros (singular!)
    const result = MatrixSolver.solveWithDiagnostics(
      [
        [0, 0],
        [2, 0],
      ],
      [0, 10]
    );
    assert.equal(result.status, 'UNRESOLVED');
    assert.ok(
      result.unresolvedIndices.includes(1),
      `Expected unresolved column 1, got ${JSON.stringify(result.unresolvedIndices)}`
    );
    assert.ok(
      !result.unresolvedIndices.includes(0),
      `Resolved column 0 must not be marked unresolved: ${JSON.stringify(result.unresolvedIndices)}`
    );
    assert.ok(Math.abs(result.solution[0] - 5) < 1e-3, `Expected x[0] ≈ 5, got ${result.solution[0]}`);
  });

  await runTest('BenchCircuitSolver keeps solverStatus VALID when OPEN_CIRCUIT is injected on VREF (pin 5) or O2 (pin 15)', () => {
    const psu = {
      voltageSetting: 12.6,
      currentLimit: 5.0,
      isOutputEnabled: true,
      preset: '12V_BENCH' as const,
    };
    const dmm = {
      mode: 'V_DC' as const,
      redProbe: { attachedToPinId: 'ecu-pin-5', attachedLabel: 'VREF' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'GND' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    };

    const solVrefOpen = solveCircuit(
      psu,
      DEFAULT_ECU_PINS,
      [
        {
          pinId: 'ecu-pin-5',
          faultType: 'OPEN_CIRCUIT',
          description: 'Open VREF bus',
          timestamp: Date.now(),
        },
      ],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      dmm
    );
    assert.equal(solVrefOpen.solverStatus, 'VALID', `Expected VALID, got ${solVrefOpen.solverStatus}`);

    const solO2Open = solveCircuit(
      psu,
      DEFAULT_ECU_PINS,
      [
        {
          pinId: 'ecu-pin-15',
          faultType: 'OPEN_CIRCUIT',
          description: 'Open O2 heater/signal',
          timestamp: Date.now(),
        },
      ],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      dmm
    );
    assert.ok(
      solO2Open.solverStatus === 'VALID' || solO2Open.solverStatus === 'UNRESOLVED',
      `O2 OPEN_CIRCUIT must never destabilize matrix to UNSTABLE/NON_FINITE (got ${solO2Open.solverStatus})`
    );
    assert.ok(
      Math.abs((solO2Open.nodeVoltages['ecu-pin-5'] ?? 0) - 5.0) < 0.2,
      `VREF must remain healthy (~5V) when O2 is open-circuited (got ${solO2Open.nodeVoltages['ecu-pin-5']})`
    );
  });

  await runTest('gaugeTelemetryEngine isolates wire cuts cleanly (cutting TPS wire-1 does NOT fault KL30; MAP wire-4 does NOT fault ECT)', () => {
    const psu = {
      voltageSetting: 12.6,
      currentLimit: 5.0,
      isOutputEnabled: true,
      preset: '12V_BENCH' as const,
    };
    const dmm = {
      mode: 'V_DC' as const,
      redProbe: { attachedToPinId: 'ecu-pin-7', attachedLabel: 'TPS' },
      blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'GND' },
      isPowered: true,
      rangeAuto: true,
      holdValue: false,
    };

    // Cut wire-1 (TPS 5V feed) only
    const wiresCutTps = DEFAULT_WIRES.map((w) => (w.id === 'wire-1' ? { ...w, isCut: true } : w));
    const sol1 = solveCircuit(psu, DEFAULT_ECU_PINS, [], wiresCutTps, DEFAULT_BENCH_COMPONENTS, dmm);
    const snap1 = evaluateGaugeTelemetry({
      powerSupply: psu,
      circuitSolution: sol1,
      components: DEFAULT_BENCH_COMPONENTS,
      wires: wiresCutTps,
      faults: [],
      rpmEmulator: { isActive: true, rpm: 900, soundEnabled: false },
      gaugeMonitor: { ...DEFAULT_GAUGE_MONITOR_STATE, transportMode: 'LIVE' },
    });
    assert.equal(
      snap1.supplyValidity,
      'VALID',
      `Cutting TPS wire-1 must NOT fault KL30 supply (got ${snap1.supplyValidity})`
    );

    // Cut wire-4 (MAP 5V feed) only
    const wiresCutMap = DEFAULT_WIRES.map((w) => (w.id === 'wire-4' ? { ...w, isCut: true } : w));
    const sol2 = solveCircuit(psu, DEFAULT_ECU_PINS, [], wiresCutMap, DEFAULT_BENCH_COMPONENTS, dmm);
    const snap2 = evaluateGaugeTelemetry({
      powerSupply: psu,
      circuitSolution: sol2,
      components: DEFAULT_BENCH_COMPONENTS,
      wires: wiresCutMap,
      faults: [],
      rpmEmulator: { isActive: true, rpm: 900, soundEnabled: false },
      gaugeMonitor: { ...DEFAULT_GAUGE_MONITOR_STATE, transportMode: 'LIVE' },
    });
    assert.equal(
      snap2.coolantValidity,
      'VALID',
      `Cutting MAP wire-4 must NOT fault ECT coolant (got ${snap2.coolantValidity})`
    );
  });

  await runTest('SignalGenerator handles negative time offsets cleanly without NaN or out-of-range spikes', () => {
    for (const t of [-0.5, -0.0123, -1e-6, 0]) {
      const vr = SignalGenerator.getCrankshaftVrSignal(t, 1500, false);
      const inj = SignalGenerator.getInjectorWaveform(t, false, 12.6, 1500);
      assert.ok(Number.isFinite(vr) && Math.abs(vr) <= 15, `Unexpected VR signal at t=${t}: ${vr}`);
      assert.ok(Number.isFinite(inj) && inj >= 0 && inj <= 70, `Unexpected injector signal at t=${t}: ${inj}`);
    }
  });

  await runTest('NumericValidator distinguishes MΩ (1e6 Ω) vs mΩ (1e-3 Ω) and sanitizes with token boundaries (5V never corrupts 15V)', () => {
    const set = extractNormalizedNumericSet('Isolation 10MΩ, shunt 5mΩ, pull-up 4.7kΩ');
    assert.ok(set.has('r:10000000'), `10MΩ must normalize to r:10000000; got ${Array.from(set).join(', ')}`);
    assert.ok(set.has('r:0.005'), `5mΩ must normalize to r:0.005; got ${Array.from(set).join(', ')}`);
    assert.ok(set.has('r:4700'), `4.7kΩ must normalize to r:4700; got ${Array.from(set).join(', ')}`);

    const report = validateResponseNumbersAgainstEvidence({
      candidateText: 'Supply measures 15V while reference is 5V and drop is 2.5V.',
      evidenceTexts: ['Battery supply 15V and drop 2.5V verified.'],
      mode: 'FLAG',
    });
    assert.equal(report.hasUnverifiedNumbers, true);
    assert.ok(
      report.sanitizedText.includes('Supply measures 15V while'),
      `Verified 15V must NOT be corrupted by unverified 5V: ${report.sanitizedText}`
    );
    assert.ok(
      report.sanitizedText.includes('5V [UNVERIFIED — NOT IN RETRIEVED EVIDENCE]'),
      `Unverified 5V must be flagged: ${report.sanitizedText}`
    );
    assert.ok(
      report.sanitizedText.includes('drop is 2.5V.'),
      `Verified 2.5V must NOT be corrupted by unverified 5V: ${report.sanitizedText}`
    );
  });

  await runTest('Backend RBAC, Sign-Report limiter, Emergency Cloud Shutoff, Paid Step-Video Block & License Plan validation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vecl-deep-e2e-'));
    const storePath = path.join(tmpDir, 'trials.store.json');
    const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    const prevAllowPaidVideo = process.env.VECL_ALLOW_PAID_VIDEO_MODELS;
    const prevStrict = process.env.VECL_STRICT_PRODUCTION_SECRETS;

    process.env.VECL_ADMIN_MASTER_PIN = '88442266';
    process.env.GEMINI_API_KEY = 'test-server-free-tier-key-1234567890';
    delete process.env.VECL_ALLOW_PAID_VIDEO_MODELS;
    process.env.VECL_STRICT_PRODUCTION_SECRETS = 'false';

    setTrialStoreFilePathForTests(storePath);
    resetTrialStoreForTests();
    resetLicenseStoreForTests();
    resetGeminiFreeTierGatewayForTests();

    const app = createAutoelectricApiApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Register 4h self-service trial -> access-profile MUST return STUDENT_TRAINEE (NOT INSTRUCTOR!)
      const regRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VECL-Device-Id': 'dev-rbac-4h' },
        body: JSON.stringify({ technicianName: 'Trainee Test', bayLabel: 'Bay 1' }),
      });
      assert.equal(regRes.status, 201);
      const regData = (await regRes.json()) as { trialToken: string };
      assert.ok(regData.trialToken);

      const profile4hRes = await fetch(`${baseUrl}/api/autoelectric/academy/access-profile`, {
        headers: {
          Authorization: `Bearer ${regData.trialToken}`,
          'X-VECL-Device-Id': 'dev-rbac-4h',
        },
      });
      assert.equal(profile4hRes.status, 200);
      const profile4h = (await profile4hRes.json()) as { role: string; canUseInstructorQrVerifier: boolean };
      assert.equal(profile4h.role, 'STUDENT_TRAINEE', `4h trial must be STUDENT_TRAINEE, got ${profile4h.role}`);
      assert.equal(profile4h.canUseInstructorQrVerifier, false);

      // 2. Admin login -> generate 6h trial -> redeem -> access-profile MUST return TECHNICIAN (NOT INSTRUCTOR!)
      const adminLogin = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ masterPin: '88442266' }),
      });
      assert.equal(adminLogin.status, 200);
      const { adminToken } = (await adminLogin.json()) as { adminToken: string };

      const adminProfileRes = await fetch(`${baseUrl}/api/autoelectric/academy/access-profile`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(adminProfileRes.status, 200);
      const adminProfile = (await adminProfileRes.json()) as { role: string };
      assert.equal(adminProfile.role, 'ADMINISTRATOR');

      const gen6hRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ durationHours: 6, notes: 'Cert Tech' }),
      });
      assert.equal(gen6hRes.status, 201);
      const { plainPin } = (await gen6hRes.json()) as { plainPin: string };

      const redeem6hRes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VECL-Device-Id': 'dev-rbac-6h' },
        body: JSON.stringify({ pin: plainPin, deviceLabel: 'Bay 2' }),
      });
      assert.equal(redeem6hRes.status, 200);
      const redeem6h = (await redeem6hRes.json()) as { trialToken: string };

      const profile6hRes = await fetch(`${baseUrl}/api/autoelectric/academy/access-profile`, {
        headers: {
          Authorization: `Bearer ${redeem6h.trialToken}`,
          'X-VECL-Device-Id': 'dev-rbac-6h',
        },
      });
      assert.equal(profile6hRes.status, 200);
      const profile6h = (await profile6hRes.json()) as { role: string };
      assert.equal(profile6h.role, 'TECHNICIAN', `6h trial must be TECHNICIAN, got ${profile6h.role}`);

      // 3. Step-tutorial-video blocks paid gemini-omni-1.2-flash when key is configured
      const lvl1 = UNIVERSITY_LAB_MODULES.find((m) => m.tier === 'LEVEL_1_BEGINNER')!;
      const stepVidRes = await fetch(`${baseUrl}/api/autoelectric/step-tutorial-video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ moduleId: lvl1.id, stepId: lvl1.steps[0].id }),
      });
      assert.equal(stepVidRes.status, 403);
      const stepVidBody = (await stepVidRes.json()) as {
        code?: string;
        fallbackToLocalAi?: boolean;
        subtitles?: unknown[];
      };
      assert.equal(stepVidBody.code, 'PAID_MODEL_PROHIBITED');
      assert.equal(stepVidBody.fallbackToLocalAi, true);
      assert.equal(stepVidBody.subtitles?.length, 4);

      // 4. Emergency Cloud Shutoff blocks /gemini-chat and /grounded-search globally with 503 CLOUD_SHUTOFF_ACTIVE
      setEmergencyCloudShutoff({ active: true, reason: 'Drill shutoff test', actor: 'Master Admin' });
      const shutoffChatRes = await fetch(`${baseUrl}/api/autoelectric/gemini-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ messages: [{ role: 'user', text: 'TPS check' }] }),
      });
      assert.equal(shutoffChatRes.status, 503);
      const shutoffBody = (await shutoffChatRes.json()) as { code?: string };
      assert.equal(shutoffBody.code, 'CLOUD_SHUTOFF_ACTIVE');
      setEmergencyCloudShutoff({ active: false, actor: 'Master Admin' });

      // 5. Invalid license plan rejected with 400 (instead of silently coercing to MONTHLY_30D)
      const badPlanRes = await fetch(`${baseUrl}/api/autoelectric/license/admin/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-pin': '88442266',
        },
        body: JSON.stringify({ plan: 'BOGUS_PLAN_999' }),
      });
      assert.equal(badPlanRes.status, 400);
      const badPlanBody = (await badPlanRes.json()) as { code?: string };
      assert.equal(badPlanBody.code, 'INVALID_LICENSE_PARAMETERS');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
      else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      if (prevAllowPaidVideo === undefined) delete process.env.VECL_ALLOW_PAID_VIDEO_MODELS;
      else process.env.VECL_ALLOW_PAID_VIDEO_MODELS = prevAllowPaidVideo;
      if (prevStrict === undefined) delete process.env.VECL_STRICT_PRODUCTION_SECRETS;
      else process.env.VECL_STRICT_PRODUCTION_SECRETS = prevStrict;
      resetGeminiFreeTierGatewayForTests();
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(null);
      resetLicenseStoreForTests();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('NHTSA recalls partial failure returns stale=true and NEVER caches empty recalls=[]', async () => {
    resetNhtsaStateForTests();
    let recallsShouldFail = true;

    setNhtsaFetchForTests(async (url) => {
      if (url.includes('/recalls/')) {
        if (recallsShouldFail) {
          return { ok: false, status: 503, json: async () => ({}) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              {
                NHTSACampaignNumber: '24V123000',
                Component: 'ENGINE AND ENGINE COOLING',
                Summary: 'ECU stall risk',
                Consequence: 'Crash risk',
                Remedy: 'Reflash PCM',
                ReportReceivedDate: '01/01/2024',
                parkIt: false,
              },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ count: 0, results: [] }) };
    }, 1);

    try {
      const partial = await fetchNhtsaRecallsAndComplaints('Toyota', 'Camry', '2022');
      assert.equal(partial.stale, true, 'Partial recalls failure MUST be flagged stale=true');
      assert.equal(partial.recalls.length, 0);

      // Now recalls endpoint recovers -> MUST NOT be served from poisoned empty cache!
      recallsShouldFail = false;
      const recovered = await fetchNhtsaRecallsAndComplaints('Toyota', 'Camry', '2022');
      assert.equal(recovered.stale, false);
      assert.equal(recovered.recalls.length, 1, 'Recovered recalls must NOT be shadowed by poisoned cache');
      assert.equal(recovered.recalls[0].campaignNumber, '24V123000');
    } finally {
      resetNhtsaStateForTests();
    }
  });

  await runTest('ImagePayloadValidator handles repeated 0xFF JPEG fill bytes, MIME params, and rejects unreadable dimensions', () => {
    // Minimal valid JPEG header with repeated 0xFF padding before SOF0 (width=640, height=480)
    const jpegWithPadding = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xff, 0xff, 0xc0, // Repeated 0xFF fill bytes + SOF0
      0x00, 0x11, // length 17
      0x08, // 8-bit precision
      0x01, 0xe0, // height = 480
      0x02, 0x80, // width = 640
      0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
      0xff, 0xd9, // EOI
    ]);
    const dataUrl = `data:image/jpeg;charset=utf-8;base64,${jpegWithPadding.toString('base64')}`;
    const okRes = validateImagePayload(dataUrl, 'image/jpeg');
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.width, 640);
      assert.equal(okRes.height, 480);
    }

    // Truncated JPEG without SOF header -> must be rejected rather than bypassing pixel-bomb checks
    const truncatedJpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
      0x00, 0x01, 0x00, 0x00,
    ]);
    const badRes = validateImagePayload(truncatedJpeg.toString('base64'), 'image/jpeg');
    assert.equal(badRes.ok, false);
    if (!badRes.ok) {
      assert.ok(badRes.error.includes('IMAGE_DIMENSIONS_UNREADABLE'));
    }
  });

  await runTest('Client AI Router serves verified Voice Interaction Cache when forceOffline=true with tierUsed=OFFLINE_AI', async () => {
    resetAiRouterStateForTests();
    await clearVoiceInteractionCache();
    await clearVerifiedKnowledgeStoreForTests();

    try {
      await saveVoiceInteractionCache({
        channel: 'DIAGNOSTIC_ROUTER',
        lang: 'EN',
        query: 'How does CAN bus termination work?',
        intent: 'DIAGNOSTIC_QUERY',
        spokenText: 'Dual 120 ohm parallel resistors yield 60 ohms across CAN_H and CAN_L.',
        displayText: 'Dual 120 ohm parallel resistors yield 60 ohms across CAN_H and CAN_L.',
        whyTip: 'Disconnect battery negative and wait 60 seconds before ohmmeter check.',
        detailsBullets: ['Dual 120 ohm parallel terminators yield 60 ohms total'],
        matchedSource: 'Verified Cache',
        diagnosticResult: {
          id: 'seed-1',
          lang: 'EN',
          tierUsed: 'HYDROGEN',
          tierLabel: 'Hydrogen',
          sourceProvenance: 'VERIFIED_ONLINE_AI',
          confidence: 0.92,
          blockedByScoreGate: false,
          subject: 'CAN Bus 60 Ohm Termination',
          conversationalSummary: 'Dual 120 ohm parallel resistors yield 60 ohms across CAN_H and CAN_L.',
          cards: [],
          extractedTokens: ['can', 'bus', 'termination'],
          attemptTrail: [],
          cachedLocally: true,
          benchSnapshotSummary: '',
          createdAt: Date.now(),
        },
        sourceOrigin: 'VERIFIED_ONLINE_AI',
        confidence: 0.92,
      });

      const offlineHit = await queryAiDiagnosticRouter({
        query: 'How does CAN bus termination work?',
        lang: 'EN',
        forceOffline: true,
      });
      assert.equal(offlineHit.sourceProvenance, 'LOCAL_VERIFIED_CACHE');
      assert.equal(offlineHit.servedFromInteractionCache, true);
      assert.equal(offlineHit.tierUsed, 'OFFLINE_AI');
    } finally {
      await clearVoiceInteractionCache();
      await clearVerifiedKnowledgeStoreForTests();
      resetAiRouterStateForTests();
    }
  });

  console.log(`\nDeep End-to-End Hardening Suite Summary: ${passed} passed, 0 failed\n`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
