/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { retrieveAdaptiveKnowledge } from '../../services/ai/adaptiveKnowledgeEngine';
import { searchLocalFirstKnowledge } from '../../services/ai/localKnowledgeDB';
import { verifySignedClientDiagnosticToken } from '../../services/clientDiagnosticPdfService';
import {
  buildFirestoreSessionAuditDocPayload,
  clearSessionAuditVaultForTests,
  compileAndArchiveSessionAuditReport,
  formatRemainingRetentionWindow,
  getActiveSessionAuditState,
  getTechnicianShopProfile,
  listRetainedSessionAuditReports,
  purgeExpiredSessionAuditReports,
  recordSessionInteraction,
  recordSessionTelemetrySnapshot,
  resetActiveSessionAuditLog,
  saveTechnicianShopProfile,
  SESSION_AUDIT_RETENTION_TTL_MS,
  syncTechnicianShopProfileFromAuth,
  TELEMETRY_DEBOUNCE_WINDOW_MS,
  type SessionTelemetrySnapshotInput,
} from '../../services/sessionAuditReportService';
import type {
  InjectedFault,
  MultimeterState,
  PowerSupplyState,
} from '../../types/ecu';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_ECU_PINS,
  DEFAULT_WIRES,
  solveCircuit,
} from '../../utils/circuitSolver';

function createSampleFixture(options?: {
  outputEnabled?: boolean;
  voltage?: number;
  faults?: InjectedFault[];
}): SessionTelemetrySnapshotInput {
  const powerSupply: PowerSupplyState = {
    isOutputEnabled: options?.outputEnabled ?? true,
    voltageSetting: options?.voltage ?? 13.8,
    currentLimit: 5.0,
    preset: '12V_BENCH',
  };

  const faults: InjectedFault[] = options?.faults ?? [];

  const multimeter: MultimeterState = {
    isPowered: true,
    mode: 'V_DC',
    rangeAuto: true,
    holdValue: false,
    redProbe: { attachedToPinId: 'ecu-pin-5', attachedLabel: 'Pin 5 (VREF_5V)' },
    blackProbe: { attachedToPinId: 'ecu-pin-1', attachedLabel: 'Pin 1 (KL31 GND)' },
  };

  const circuitSolution = solveCircuit(
    powerSupply,
    DEFAULT_ECU_PINS,
    faults,
    DEFAULT_WIRES,
    DEFAULT_BENCH_COMPONENTS,
    multimeter
  );

  return {
    powerSupply,
    multimeter,
    circuitSolution,
    pins: DEFAULT_ECU_PINS,
    wires: DEFAULT_WIRES,
    faults,
    selectedPinId: 'ecu-pin-5',
    ecuProfileLabel: 'Bosch ME7.5 Engine Management ECU',
    vehicleLabel: '2022 Toyota Hilux 2.8L 1GD-FTV',
  };
}

test('Session Audit PDF Service: embeds technician profile & optional shop details into signed PDF report', async () => {
  await clearSessionAuditVaultForTests();

  const updatedProfile = saveTechnicianShopProfile({
    technicianId: 'tech-uid-901',
    technicianName: 'Engr. Ruben Llego',
    technicianEmail: 'ruben@rmati-autolab.ph',
    certificationLevel: 'Master Automotive Electrical & ECU Specialist',
    shopName: 'RMATi Precision ECU Diagnostics Manila',
    shopAddress: 'Quezon Ave, Quezon City, Metro Manila',
    shopPhone: '+63-2-8555-0199',
    bayIdentifier: 'ECU-BENCH-02',
    repairOrderNumber: 'RO-2026-8841',
  });

  assert.equal(updatedProfile.shopName, 'RMATi Precision ECU Diagnostics Manila');
  assert.equal(getTechnicianShopProfile().bayIdentifier, 'ECU-BENCH-02');

  // Verify auth sync preserves custom shop name while syncing uid/email
  const synced = syncTechnicianShopProfileFromAuth({
    uid: 'firebase-auth-uid-77',
    displayName: 'Ruben Llego',
    email: 'rubenllego12@gmail.com',
  });
  assert.equal(synced.technicianId, 'firebase-auth-uid-77');
  assert.equal(synced.shopName, 'RMATi Precision ECU Diagnostics Manila');
});

test('Session Audit Flight Recorder: logs individual UI clicks and debounced MNA telemetry changes', async () => {
  await clearSessionAuditVaultForTests();
  const t0 = 1_765_000_000_000;
  resetActiveSessionAuditLog(t0);

  // 1. Log semantic UI clicks across workspace controls
  recordSessionInteraction({
    category: 'PSU_CONTROL',
    targetLabel: 'Bench Power Supply Enable',
    actionSummary: 'Clicked BUTTON [psu-enable-btn]: Energized KL30/KL15 rails at 13.8V',
    workspaceTab: 'BENCH_LAB',
    timestampMs: t0 + 100,
  });
  recordSessionInteraction({
    category: 'PROBE_MOVE',
    targetLabel: 'DMM Red Probe -> Pin 5',
    actionSummary: 'Attached Red DMM probe to Pin 5 (5V VREF Sensor Supply)',
    workspaceTab: 'PINOUT',
    timestampMs: t0 + 250,
  });
  recordSessionInteraction({
    category: 'FAULT_ACTION',
    targetLabel: 'Inject Fault ecu-pin-5',
    actionSummary: 'Injected HIGH_RESISTANCE fault on Pin 5 (5V VREF Sensor Supply)',
    workspaceTab: 'FAULTS',
    timestampMs: t0 + 400,
  });

  // 2. Record initial telemetry snapshot
  const initialSnap = createSampleFixture({ outputEnabled: true, voltage: 13.8, faults: [] });
  const deltas0 = recordSessionTelemetrySnapshot(initialSnap, { nowMs: t0 + 100 });
  assert.equal(deltas0.length, 1);
  assert.equal(deltas0[0].parameter, 'PSU_OUTPUT');

  // 3. Inject a fault -> discrete transition logs immediately even within <500ms
  const faultSnap = createSampleFixture({
    outputEnabled: true,
    voltage: 13.8,
    faults: [
      {
        pinId: 'ecu-pin-5',
        faultType: 'HIGH_RESISTANCE_1K',
        description: 'Corroded VREF splice (1k Ohms)',
        timestamp: t0 + 300,
      },
    ],
  });
  const deltasFault = recordSessionTelemetrySnapshot(faultSnap, { nowMs: t0 + 300 });
  assert.ok(deltasFault.some((d) => d.parameter === 'FAULT_STATE'));

  // 4. Analog voltage change within 500ms debounce window is suppressed until 500ms elapses
  const voltageChangeSnap = createSampleFixture({
    outputEnabled: true,
    voltage: 14.2,
    faults: [...faultSnap.faults],
  });
  const suppressedDeltas = recordSessionTelemetrySnapshot(voltageChangeSnap, {
    nowMs: t0 + 100 + TELEMETRY_DEBOUNCE_WINDOW_MS - 100,
  });
  assert.equal(
    suppressedDeltas.filter((d) => d.parameter === 'PSU_VOLTAGE').length,
    0,
    'Analog voltage delta within 500ms debounce window must be debounced'
  );

  // After 500ms debounce window, analog voltage delta is recorded
  const releasedDeltas = recordSessionTelemetrySnapshot(voltageChangeSnap, {
    nowMs: t0 + 100 + TELEMETRY_DEBOUNCE_WINDOW_MS + 50,
  });
  assert.ok(
    releasedDeltas.some((d) => d.parameter === 'PSU_VOLTAGE'),
    'Analog voltage delta after 500ms window must be logged'
  );

  // 5. Resolve the fault -> increments resolvedFaultCount
  const resolvedSnap = createSampleFixture({
    outputEnabled: true,
    voltage: 14.2,
    faults: [],
  });
  recordSessionTelemetrySnapshot(resolvedSnap, { nowMs: t0 + 1200 });

  const state = getActiveSessionAuditState();
  assert.ok(state.interactions.length >= 4); // boot + 3 clicks
  assert.ok(state.telemetryDeltas.length >= 3);
  assert.equal(state.resolvedFaultCount, 1);
});

test('End-to-End PDF Compilation, 3-Day Retention TTL Purge, and Central Knowledge DB Enrichment', async () => {
  await clearSessionAuditVaultForTests();
  const baseTimeMs = 1_765_100_000_000;
  resetActiveSessionAuditLog(baseTimeMs);

  saveTechnicianShopProfile({
    technicianName: 'Master Tech Marco Santos',
    technicianEmail: 'marco@autoelectriclab.ph',
    certificationLevel: 'L3 Master Diagnostic Specialist',
    shopName: 'Metro Manila Auto Electrical & ECU Lab',
    shopAddress: 'Makati City, PH',
    shopPhone: '+63-917-555-0144',
    bayIdentifier: 'BAY-04',
    repairOrderNumber: 'RO-2026-9910',
  });

  // Simulate session with an injected fault that the technician diagnoses and resolves
  recordSessionInteraction({
    category: 'CLICK',
    targetLabel: 'Open Pinout Inspector',
    actionSummary: 'Inspected Bosch ME7.5 Pin 5 (5V VREF Sensor Supply)',
    workspaceTab: 'PINOUT',
    timestampMs: baseTimeMs + 1000,
  });

  const faultSnap = createSampleFixture({
    outputEnabled: true,
    voltage: 13.8,
    faults: [
      {
        pinId: 'ecu-pin-5',
        faultType: 'OPEN_CIRCUIT',
        description: 'Broken 5V VREF reference feed to TPS sensor',
        timestamp: baseTimeMs + 1500,
      },
    ],
  });
  recordSessionTelemetrySnapshot(faultSnap, { nowMs: baseTimeMs + 1500 });

  const repairedSnap = createSampleFixture({
    outputEnabled: true,
    voltage: 13.8,
    faults: [],
  });
  recordSessionTelemetrySnapshot(repairedSnap, { nowMs: baseTimeMs + 3500 });

  // Compile and archive the session report on SESSION_FINISH
  const compiled = await compileAndArchiveSessionAuditReport({
    triggerReason: 'SESSION_FINISH',
    snapshot: repairedSnap,
    skipBrowserDownload: true,
    nowMs: baseTimeMs + 5000,
  });

  assert.ok(compiled, 'compileAndArchiveSessionAuditReport must return a compiled report result');
  const { retainedReport, pdfResult, enrichment } = compiled;

  // 1. Verify valid PDF binary & cryptographic SHA-256 signature verification
  const headerAscii = new TextDecoder().decode(pdfResult.pdfBytes.slice(0, 5));
  assert.equal(headerAscii, '%PDF-', 'Generated session report must start with %PDF- header');
  assert.ok(pdfResult.pdfBytes.byteLength > 2500, 'PDF must contain multi-section diagnostic & audit tables');

  const verifiedToken = await verifySignedClientDiagnosticToken(pdfResult.envelope.qrToken);
  assert.equal(verifiedToken.valid, true, 'Cryptographic SHA-256 QR token must verify as GENUINE');
  assert.equal(verifiedToken.status, 'GENUINE');
  assert.ok(pdfResult.envelope.payload.sessionAuditSummary, 'Signed payload must embed sessionAuditSummary');
  assert.equal(
    pdfResult.envelope.payload.sessionAuditSummary?.shopName,
    'Metro Manila Auto Electrical & ECU Lab'
  );
  assert.equal(retainedReport.sessionSuccessStatus, 'RESOLVED');

  // 2. Verify exact 3-day retention TTL (259,200,000 ms) & Firestore rule payload compliance
  assert.equal(SESSION_AUDIT_RETENTION_TTL_MS, 259_200_000);
  assert.equal(retainedReport.expiresAtMs, retainedReport.createdAtMs + 259_200_000);

  const firestoreDoc = buildFirestoreSessionAuditDocPayload('user-uid-123', retainedReport);
  assert.equal(
    firestoreDoc.expiresAtMs,
    Number(firestoreDoc.createdAtMs) + 259_200_000,
    'Firestore document payload must satisfy firestore.rules exact 3-day TTL invariant'
  );

  // 3. Verify Automated Central Knowledge Database Enrichment
  assert.ok(enrichment.enrichedCount >= 2, 'Must harvest both resolved fault workflow and verified MNA pinout baseline');
  assert.ok(enrichment.verifiedKnowledgeIds.length >= 1, 'Must save verified entry into localKnowledgeDB');
  assert.ok(enrichment.adaptiveCatalogIds.length >= 1, 'Must capture and approve entry in adaptiveKnowledgeEngine');

  const localHit = await searchLocalFirstKnowledge({
    query: 'How to diagnose and verify OPEN_CIRCUIT on Pin 5 for Bosch ME7.5 Engine Management ECU?',
    lang: 'EN',
  });
  assert.ok(localHit, 'Central localKnowledgeDB must return harvested session diagnostic knowledge');

  const adaptiveHits = retrieveAdaptiveKnowledge({
    query: 'Bosch ME7.5 Pin 5 telemetry baseline',
  });
  assert.ok(adaptiveHits.length >= 1, 'Adaptive Knowledge Engine must retrieve TECHNICIAN_CONFIRMED session harvest');

  // 4. Verify 3-Day Retention Vault listing before expiry (e.g. 2 days later)
  const twoDaysLaterMs = retainedReport.createdAtMs + 2 * 24 * 60 * 60 * 1000;
  const activeReportsAtDay2 = await listRetainedSessionAuditReports('user-uid-123', twoDaysLaterMs);
  assert.equal(activeReportsAtDay2.length, 1);
  const windowAtDay2 = formatRemainingRetentionWindow(retainedReport.expiresAtMs, twoDaysLaterMs);
  assert.equal(windowAtDay2.expired, false);
  assert.ok(windowAtDay2.label.includes('1d'), `Expected ~1d remaining label, got ${windowAtDay2.label}`);

  // 5. Verify automatic deletion after 3 days (72 hours + 1 second)
  const afterThreeDaysMs = retainedReport.createdAtMs + SESSION_AUDIT_RETENTION_TTL_MS + 1000;
  const purgeResult = await purgeExpiredSessionAuditReports('user-uid-123', afterThreeDaysMs);
  assert.ok(
    purgeResult.purgedReportIds.includes(retainedReport.reportId),
    'Report older than 3 days must be automatically purged'
  );
  assert.equal(purgeResult.remainingCount, 0);

  const reportsAfter3Days = await listRetainedSessionAuditReports('user-uid-123', afterThreeDaysMs);
  assert.equal(reportsAfter3Days.length, 0, 'Vault must contain 0 reports after 3-day TTL expiration');
});
