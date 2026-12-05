/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTOMOTIVE_PCB_GUIDE_RECORDS } from '../../data/pcb/automotivePcbGuideCatalog';
import {
  buildAutomotivePcbGuideRepairReferences,
  computeAutomotivePcbGuideContentHash,
  deduplicateAutomotivePcbGuideRecords,
  getAllAutomotivePcbGuideEntries,
  getAutomotivePcbGuideAuditStats,
  sanitizeAutomotivePcbGuideFirestorePayload,
  searchAutomotivePcbGuide,
} from '../../services/pcb/automotivePcbGuideKnowledgeService';
import {
  resetAutomotiveKnowledgeCacheForTests,
  searchAutomotiveKnowledge,
} from '../../services/automotiveKnowledgeService';
import {
  adoptMultiStoreLocalKnowledge,
  runEndToEndCalibrationAudit,
} from '../../services/ai/localKnowledgeAdoptionEngine';
import { evaluatePcbBoardReliability } from '../../services/pcb/pcbReliabilityEngine';
import {
  buildPcbLiveVoiceSystemContext,
  buildPcbVoiceGuidanceResponse,
  parsePcbVoiceCommand,
} from '../../services/pcb/pcbVoiceCoachEngine';
import type { ImageAnalysisComponent } from '../../server/services/imageAnalysisTypes';

function makeMockComponent(overrides: Partial<ImageAnalysisComponent> = {}): ImageAnalysisComponent {
  return {
    refDes: 'U1',
    category: 'VOLTAGE_REGULATOR',
    marking: 'TLE4275',
    decodedValue: '5V 450mA Automotive LDO Regulator',
    packageType: 'TO-263-5',
    bbox: { ymin: 100, xmin: 100, ymax: 200, xmax: 200 },
    confidenceScore: 0.92,
    verificationStatus: 'UNVERIFIED',
    circuitFunction: 'Regulates KL30 to 5V logic rail',
    terminalIds: ['U1-1', 'U1-2', 'U1-3'],
    notes: 'Engine ECU 5V regulator',
    pinSpecs: [
      { pinNumber: 1, pinName: 'VIN', category: 'power', nominalVoltage: 12.6, connectedNetId: 'NET_KL30_VBAT', notes: '' },
      { pinNumber: 2, pinName: 'GND', category: 'ground', nominalVoltage: 0, connectedNetId: 'NET_GND', notes: '' },
      { pinNumber: 3, pinName: 'VOUT', category: 'power', nominalVoltage: 5.0, connectedNetId: 'NET_5V_REG', notes: '' },
    ],
    ...overrides,
  };
}

test('Automotive PCB Guide corpus loads all 8 curated sections from pcbandassembly.com with zero duplicates', () => {
  const entries = getAllAutomotivePcbGuideEntries();
  const stats = getAutomotivePcbGuideAuditStats();

  assert.equal(entries.length, 8);
  assert.equal(stats.uniqueEntries, 8);
  assert.equal(stats.duplicatesRemoved, 0);
  assert.equal(stats.zeroDuplicatesVerified, true);
  assert.equal(stats.sourceUrl, 'https://pcbandassembly.com/blog/automotive-pcb-guide/');
});

test('3-Layer Deduplication Engine blocks exact ID, URL+slug, content-hash, and title+standard duplicates', () => {
  const baseline = getAllAutomotivePcbGuideEntries();

  // Re-ingesting identical batch must add 0 and skip all 8
  const idempotentRes = deduplicateAutomotivePcbGuideRecords(baseline, baseline);
  assert.equal(idempotentRes.addedCount, 0);
  assert.equal(idempotentRes.updatedCount, 0);
  assert.equal(idempotentRes.skippedDuplicateCount, baseline.length);

  // Clone with brand-new IDs to verify Layer 1 (URL+slug), Layer 2 (content hash), Layer 3 (title+standard)
  const cloneUrlSlug = { ...baseline[0], id: 'cloned-url-slug-id' };
  const cloneContentHash = {
    ...baseline[1],
    id: 'cloned-hash-id',
    sectionSlug: 'different-slug-but-same-content',
  };
  const cloneTitleSig = {
    ...baseline[2],
    id: 'cloned-title-sig-id',
    sectionSlug: 'another-slug',
    summary: 'Slightly reworded summary to bypass content hash while matching title+standard signature.',
  };

  const dupRes = deduplicateAutomotivePcbGuideRecords(
    [cloneUrlSlug, cloneContentHash, cloneTitleSig],
    baseline
  );
  assert.equal(dupRes.addedCount, 0);
  assert.equal(dupRes.skippedDuplicateCount, 3);
  assert.equal(dupRes.uniqueRecords.length, baseline.length);
  assert.ok(dupRes.duplicateReasons.some((r) => r.includes('Layer 1')));
  assert.ok(dupRes.duplicateReasons.some((r) => r.includes('Layer 2')));
  assert.ok(dupRes.duplicateReasons.some((r) => r.includes('Layer 3')));
});

test('Firestore payload sanitizer enforces blueprint bounds and stable content hash', () => {
  const sample = AUTOMOTIVE_PCB_GUIDE_RECORDS[0];
  const payload = sanitizeAutomotivePcbGuideFirestorePayload(sample, 'user_test_123');

  assert.equal(payload.id, sample.id);
  assert.equal(payload.ownerId, 'user_test_123');
  assert.equal(payload.contentHash, computeAutomotivePcbGuideContentHash(sample));
  assert.ok(payload.sourceUrl.startsWith('https://'));
  assert.ok(payload.applicableStandards.length <= 12);
  assert.ok(payload.keySpecs.length <= 10);
  assert.ok(payload.tags.length <= 20);
  assert.ok(payload.summary.length <= 600);
});

test('Automotive PCB Guide integrates cleanly with unified catalog, MiniSearch, and Local AI Knowledge Adoption', () => {
  resetAutomotiveKnowledgeCacheForTests();

  const catalogHits = searchAutomotiveKnowledge({ query: 'IPC-6012FA Class 3 PTH' });
  assert.ok(
    catalogHits.some((h) => h.reference.id === 'ref-auto-pcb-guide-standards-compliance'),
    'Expected IPC-6012FA guide to be searchable in unified automotive catalog'
  );

  // Idempotent catalog reference builder skips already-existing references
  const firstBatch = buildAutomotivePcbGuideRepairReferences([]);
  const secondBatch = buildAutomotivePcbGuideRepairReferences(firstBatch);
  assert.equal(firstBatch.length, 8);
  assert.equal(secondBatch.length, 0);

  // Local Knowledge Adoption Engine adopts AUTOMOTIVE_PCB_ENGINEERING_GUIDE store
  const adopted = adoptMultiStoreLocalKnowledge({
    query: '800V EV BMS CTI 600V creepage clearance isolation',
    maxItems: 6,
  });
  assert.ok(
    adopted.storesQueried.includes('AUTOMOTIVE_PCB_ENGINEERING_GUIDE'),
    'Expected AUTOMOTIVE_PCB_ENGINEERING_GUIDE in queried stores'
  );
  assert.ok(
    adopted.items.some((item) => item.store === 'AUTOMOTIVE_PCB_ENGINEERING_GUIDE'),
    'Expected EV CTI guide item adopted into Local AI knowledge result'
  );

  // End-to-end calibration audit verifies zero duplicates across all stores
  const audit = runEndToEndCalibrationAudit();
  const pcbGuideAudit = audit.storeAudits.find((s) =>
    s.storeName.includes('Automotive PCB Engineering Guide')
  );
  assert.ok(pcbGuideAudit, 'Expected Automotive PCB Engineering Guide in calibration audit');
  assert.equal(pcbGuideAudit.duplicateCount, 0);
  assert.equal(pcbGuideAudit.uniqueCount, 8);
});

test('evaluatePcbBoardReliability enforces optical honesty on uploaded photos and classifies EV HV vs Under-Hood zones', () => {
  const uploadedComponents = [
    makeMockComponent({ refDes: 'U1', marking: 'UNREADABLE' }),
    makeMockComponent({ refDes: 'U2', marking: 'UNREADABLE' }),
    makeMockComponent({ refDes: 'Q1', category: 'MOSFET_DRIVER', marking: 'ISL9V5036P3' }),
  ];

  const report = evaluatePcbBoardReliability({
    boardTitle: 'Uploaded Engine ECU PCB',
    isUploadedPhotoBoard: true,
    components: uploadedComponents,
    nets: [],
    hotspots: [
      {
        id: 'hs-1',
        label: 'Overheated MOSFET pad',
        severity: 'CRITICAL',
        notes: 'Darkened resin near Q1',
        bbox: { ymin: 100, xmin: 100, ymax: 150, xmax: 150 },
        source: 'AI',
      },
    ],
  });

  assert.equal(report.measurementBasis, 'OPTICAL_ESTIMATE');
  assert.ok(report.measurementBasisDisclosure.includes('OPTICAL ESTIMATE ONLY'));
  assert.equal(report.inferredThermalZone.zoneId, 'UNDER_HOOD_150C');
  assert.equal(report.currentWizardStepNumber, 3);
  assert.ok(report.boardHealthScore >= 0 && report.boardHealthScore <= 100);
  assert.equal(report.wizardSteps.length, 5);

  const evReport = evaluatePcbBoardReliability({
    boardTitle: '800V EV BMS Master Controller',
    isUploadedPhotoBoard: false,
    components: [
      makeMockComponent({
        refDes: 'U1',
        decodedValue: 'BMS Galvanic Isolator',
        marking: 'ADuM4135',
      }),
    ],
    nets: [
      {
        name: 'NET_HV_BUS',
        signalType: 'POWER',
        connectedComponentRefs: ['U1'],
        connectedTerminalIds: ['U1-1'],
        tracePoints: [],
        confidenceScore: 0.9,
        verificationStatus: 'VERIFIED',
        isComplete: true,
      },
    ],
    hotspots: [],
  });
  assert.equal(evReport.measurementBasis, 'SIMULATED_BENCH_STAGE');
  assert.equal(evReport.inferredThermalZone.zoneId, 'EV_HIGH_VOLTAGE_125C');
  assert.ok(evReport.applicableStandards.some((s) => s.includes('CTI >= 600V')));
});

test('PCB Voice Coach parses hands-free commands, enforces zero-fabrication on UNREADABLE parts, and answers guide questions', () => {
  const components = [
    makeMockComponent({ refDes: 'U4', marking: 'UNREADABLE', decodedValue: 'Unverified IC' }),
    makeMockComponent({ refDes: 'U1', marking: 'TLE4275', decodedValue: '5V Regulator' }),
  ];

  assert.equal(parsePcbVoiceCommand('guide me', components).action, 'GUIDE_ME');
  assert.equal(parsePcbVoiceCommand('next step', components).action, 'NEXT_STEP');
  assert.equal(parsePcbVoiceCommand('previous step', components).action, 'PREV_STEP');
  assert.equal(parsePcbVoiceCommand('next unreadable', components).action, 'NEXT_UNREADABLE');
  assert.equal(parsePcbVoiceCommand('macro crop U4', components).action, 'MACRO_CROP');
  assert.equal(parsePcbVoiceCommand('show schematic', components).action, 'SHOW_SCHEMATIC');
  assert.equal(parsePcbVoiceCommand('show board', components).action, 'SHOW_BOARD');
  assert.equal(parsePcbVoiceCommand('rotate pin 1', components).action, 'ROTATE_PIN1');
  assert.equal(parsePcbVoiceCommand('toggle thermal', components).action, 'TOGGLE_THERMAL');
  assert.equal(parsePcbVoiceCommand('decode marking', components).action, 'DECODE_MARKING');
  assert.equal(parsePcbVoiceCommand('explain U4', components).targetRefDes, 'U4');
  assert.equal(parsePcbVoiceCommand('check reliability', components).action, 'CHECK_RELIABILITY');
  assert.equal(parsePcbVoiceCommand('export report', components).action, 'EXPORT_REPORT');
  assert.equal(parsePcbVoiceCommand('sync knowledge', components).action, 'SYNC_KNOWLEDGE');
  assert.equal(parsePcbVoiceCommand('stop talking', components).action, 'STOP_TALKING');

  const baseCtx = {
    boardTitle: 'Test Engine ECU',
    isUploadedPhotoBoard: true,
    components,
    nets: [],
    hotspots: [],
    selectedComponent: components[0],
    canvasViewMode: 'BOARD' as const,
    activeWizardStep: 3 as const,
    lang: 'EN' as const,
  };

  // Zero-fabrication guard on UNREADABLE component
  const explainUnread = buildPcbVoiceGuidanceResponse(
    parsePcbVoiceCommand('explain U4', components),
    baseCtx
  );
  assert.ok(explainUnread.spokenText.includes('UNREADABLE'));
  assert.ok(explainUnread.spokenText.toLowerCase().includes('macro crop'));

  // Automotive PCB engineering Q&A grounded in scraped pcbandassembly.com guide
  const ipcReply = buildPcbVoiceGuidanceResponse(
    parsePcbVoiceCommand('What is conformal coating thickness under IPC-A-610?', components),
    baseCtx
  );
  assert.equal(ipcReply.action, 'ASK_KNOWLEDGE');
  assert.ok(ipcReply.spokenText.includes('25 to 250'));
  assert.ok(ipcReply.sourceCitation.includes('pcbandassembly.com'));

  // Search helper returns relevant sections for solder fatigue
  const fatigueHits = searchAutomotivePcbGuide('solder fatigue dendrite tin whisker');
  assert.ok(fatigueHits.length > 0);
  assert.equal(fatigueHits[0].record.id, 'auto-pcb-guide-failure-mechanisms');

  // Live system context embeds active board score & verified guide corpus
  const liveCtx = buildPcbLiveVoiceSystemContext(baseCtx);
  assert.ok(liveCtx.includes('UPLOADED PHOTO — OPTICAL ESTIMATE ONLY'));
  assert.ok(liveCtx.includes('IPC-6012FA'));
});
