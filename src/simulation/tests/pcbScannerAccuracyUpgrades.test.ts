/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPcbPromptText,
  normalizeRotationDeg,
  normalizeVisionPayload,
} from '../../server/services/imageAnalysisNormalizer';
import { fusePcbVisionResults, mergeMacroCropResults } from '../../utils/pcbLocalVision';
import {
  buildBoardDiagnosticMarkdownReport,
  buildBoardIntelligenceSummary,
  enrichDetectedPcbComponents,
  enrichSinglePcbComponent,
  resolveComponentDiagnosticDossier,
} from '../../services/pcb/pcbVisionEnricher';
import {
  buildPcbSignalFlowStages,
  computeComponentPinCoords,
  computePin1MarkerCoords,
} from '../pcb/PcbDiagnosticEngine';
import type {
  ImageAnalysisComponent,
  ImageAnalysisHotspot,
  ImageAnalysisNet,
  ImageAnalysisPinSpec,
  ImageAnalysisResult,
} from '../../server/services/imageAnalysisTypes';
import type { PowerSupplyState } from '../../types/ecu';

function makeBaseComponent(overrides: Partial<ImageAnalysisComponent> = {}): ImageAnalysisComponent {
  return {
    refDes: 'U1',
    category: 'IC',
    marking: 'UNREADABLE',
    packageType: 'SOIC-8',
    decodedValue: 'Unknown',
    circuitFunction: 'Unverified IC',
    verificationStatus: 'UNVERIFIED',
    confidenceScore: 0.75,
    terminalIds: [],
    bbox: { ymin: 200, xmin: 200, ymax: 320, xmax: 320 },
    pinSpecs: [],
    ...overrides,
  };
}

function makePin(
  pinNumber: number,
  pinName: string,
  connectedNetId: string,
  nominalVoltage: number,
  category: ImageAnalysisPinSpec['category'] = 'signal_in'
): ImageAnalysisPinSpec {
  return {
    pinNumber,
    pinName,
    connectedNetId,
    nominalVoltage,
    category,
    notes: 'Test pin fixture',
  };
}

function makeNet(overrides: Partial<ImageAnalysisNet> & { name: string }): ImageAnalysisNet {
  return {
    signalType: 'POWER',
    connectedComponentRefs: [],
    connectedTerminalIds: [],
    tracePoints: [],
    confidenceScore: 0.85,
    verificationStatus: 'CROSS_REFERENCED',
    isComplete: true,
    ...overrides,
  };
}

const TEST_PSU_ON: PowerSupplyState = {
  voltageSetting: 12.6,
  currentLimit: 3.0,
  isOutputEnabled: true,
  preset: '12V_BENCH',
};

describe('PCB Scanner Accuracy Upgrades (Parts 1–4)', () => {
  it('Part 1: normalizeVisionPayload drops components and hotspots with missing or invalid bboxes instead of inventing [100,100,250,250]', () => {
    const normalized = normalizeVisionPayload(
      {
        analysisSummary: 'Test board',
        components: [
          {
            refDes: 'U1',
            category: 'IC',
            marking: 'TJA1050',
            packageType: 'SOIC-8',
            bbox: { ymin: 100, xmin: 100, ymax: 220, xmax: 220 },
          },
          {
            refDes: 'U_MISSING_BOX',
            category: 'IC',
            marking: 'TLE6250G',
          },
          {
            refDes: 'U_ZERO_AREA',
            category: 'IC',
            marking: 'L9132',
            bbox: { ymin: 300, xmin: 300, ymax: 300, xmax: 300 },
          },
        ],
        hotspots: [
          {
            id: 'HS_VALID',
            label: 'Charred pad',
            severity: 'CRITICAL',
            notes: 'Charred pad',
            bbox: { ymin: 400, xmin: 400, ymax: 480, xmax: 480 },
          },
          {
            id: 'HS_NO_BOX',
            label: 'Missing box should be dropped',
            severity: 'WARNING',
            notes: 'No coordinates',
          },
        ],
      },
      {
        documentType: 'pcb',
        model: 'gemini-3.1-flash-lite',
        provider: 'gemini',
        providerDisplayName: 'Gemini Vision',
      }
    );

    assert.equal(normalized.components.length, 1);
    assert.equal(normalized.components[0].refDes, 'U1');
    assert.equal(normalized.hotspots?.length, 1);
    assert.equal(normalized.hotspots?.[0].id, 'HS_VALID');
  });

  it('Part 1: fusePcbVisionResults never shorts unassigned pins onto the first net and does not pollute AI scans with CV# clusters or synthetic nets', () => {
    const aiResult: ImageAnalysisResult = {
      documentType: 'pcb',
      confidenceScore: 0.86,
      detectionMethod: 'AI_ANALYZED',
      analysisSummary: 'Two verified ICs with one known rail',
      components: [
        makeBaseComponent({
          refDes: 'U1',
          marking: 'TJA1050',
          bbox: { ymin: 100, xmin: 100, ymax: 220, xmax: 220 },
          pinSpecs: [
            makePin(1, 'VCC', 'NET_5V', 5, 'power'),
            makePin(2, 'TXD', 'NET_UNASSIGNED', 0, 'signal_in'),
          ],
        }),
        makeBaseComponent({
          refDes: 'R10',
          category: 'RESISTOR',
          marking: '472',
          packageType: '0805',
          bbox: { ymin: 500, xmin: 500, ymax: 540, xmax: 560 },
          pinSpecs: [
            makePin(1, 'PIN_1', 'NET_5V', 5, 'power'),
            makePin(2, 'PIN_2', '', 0, 'signal_out'),
          ],
        }),
      ],
      terminals: [],
      nets: [
        makeNet({
          name: 'NET_5V',
          signalType: 'POWER',
          connectedComponentRefs: ['U1', 'R10'],
          tracePoints: [
            { x: 160, y: 160 },
            { x: 530, y: 520 },
          ],
        }),
      ],
      hotspots: [],
      warnings: [],
      model: 'gemini-3.1-flash-lite',
      provider: 'gemini',
    };

    const noisyHotspot: ImageAnalysisHotspot = {
      id: 'cv-burn-1',
      label: 'Dark IC false positive',
      severity: 'WARNING',
      notes: 'Dark IC false positive',
      source: 'LOCAL_CV',
      bbox: { ymin: 100, xmin: 100, ymax: 220, xmax: 220 },
    };

    const noisyLocalCv = {
      components: [
        makeBaseComponent({
          refDes: 'CV1',
          category: 'SMD_CLUSTER',
          marking: 'CV_DETECTED',
          bbox: { ymin: 700, xmin: 700, ymax: 760, xmax: 760 },
        }),
      ],
      nets: [
        makeNet({
          name: 'NET_CV_LINK_1',
          signalType: 'SIGNAL',
          connectedComponentRefs: ['CV1', 'U1'],
          tracePoints: [
            { x: 150, y: 150 },
            { x: 720, y: 720 },
          ],
        }),
      ],
      hotspots: [noisyHotspot],
      analysisSummary: 'Local CV fallback fixture',
      metrics: {
        edgeDensity: 0.4,
        hotspotPixels: 50,
        detectedClusters: 1,
        processingMs: 12,
      },
    };

    const fused = fusePcbVisionResults(aiResult, noisyLocalCv);

    // No noisy CV# cluster or fake cv-burn hotspot or synthetic localCv.nets added
    assert.equal(fused.components.length, 2);
    assert.ok(!fused.components.some((c) => c.refDes.startsWith('CV')));
    assert.equal(fused.nets.length, 1);
    assert.equal(fused.nets[0].name, 'NET_5V');
    assert.equal(fused.hotspots?.length, 0);

    // Unassigned pins must stay NET_UNASSIGNED — NEVER shorted onto NET_5V
    const u1 = fused.components.find((c) => c.refDes === 'U1')!;
    const r10 = fused.components.find((c) => c.refDes === 'R10')!;
    assert.equal(u1.pinSpecs?.[1].connectedNetId, 'NET_UNASSIGNED');
    assert.equal(r10.pinSpecs?.[1].connectedNetId, 'NET_UNASSIGNED');
  });

  it('Part 1: mergeMacroCropResults preserves legible markings when crop returns UNREADABLE, and refines UNREADABLE when crop reads a real code', () => {
    const existing = {
      components: [
        makeBaseComponent({
          refDes: 'U1',
          marking: 'TJA1050',
          decodedValue: 'CAN Transceiver',
          bbox: { ymin: 100, xmin: 100, ymax: 200, xmax: 200 },
        }),
        makeBaseComponent({
          refDes: 'L201',
          category: 'INDUCTOR',
          marking: 'UNREADABLE',
          packageType: 'SMD Power Inductor',
          decodedValue: 'Unknown',
          bbox: { ymin: 220, xmin: 220, ymax: 300, xmax: 300 },
        }),
      ],
      nets: [],
      hotspots: [],
    };

    const cropBox = { ymin: 50, xmin: 50, ymax: 350, xmax: 350 };
    const cropResult: ImageAnalysisResult = {
      documentType: 'pcb_macro_crop',
      confidenceScore: 0.85,
      detectionMethod: 'AI_ANALYZED',
      analysisSummary: 'Macro crop scan',
      components: [
        makeBaseComponent({
          refDes: 'U_BLUR',
          marking: 'UNREADABLE',
          decodedValue: 'Unknown',
          bbox: { ymin: 167, xmin: 167, ymax: 500, xmax: 500 },
        }),
        makeBaseComponent({
          refDes: 'L201',
          category: 'INDUCTOR',
          marking: '4R7',
          packageType: 'SMD Power Inductor',
          decodedValue: '4.7 µH',
          bbox: { ymin: 567, xmin: 567, ymax: 833, xmax: 833 },
        }),
      ],
      terminals: [],
      nets: [],
      hotspots: [],
      warnings: [],
      model: 'gemini-3.1-flash-lite',
      provider: 'gemini',
    };

    const merged = mergeMacroCropResults(existing, cropBox, cropResult);
    const u1 = merged.components.find((c) => c.refDes === 'U1')!;
    const l201 = merged.components.find((c) => c.refDes === 'L201')!;

    assert.equal(u1.marking, 'TJA1050', 'Legible marking must NOT be overwritten by UNREADABLE');
    assert.equal(l201.marking, '4R7', 'UNREADABLE marking must be upgraded by legible macro crop read');
    assert.equal(l201.enrichmentSource, 'SMD_DECODER');
    assert.match(l201.decodedValue, /4\.7\s*µH/);
  });

  it('Part 2: enrichDetectedPcbComponents cross-references OEM ECU ICs and exact numeric SMD passives while ignoring UNREADABLE markings', () => {
    const raw: ImageAnalysisComponent[] = [
      makeBaseComponent({
        refDes: 'U5',
        category: 'IC',
        marking: 'TJA1050',
        decodedValue: 'Unverified IC',
        circuitFunction: 'Unknown',
      }),
      makeBaseComponent({
        refDes: 'L201',
        category: 'INDUCTOR',
        marking: '4R7',
        packageType: 'Shielded Inductor',
        decodedValue: 'Unknown',
      }),
      makeBaseComponent({
        refDes: 'C844',
        category: 'CAPACITOR',
        marking: '226C',
        packageType: 'Tantalum Case B',
        decodedValue: 'Unknown',
      }),
      makeBaseComponent({
        refDes: 'R701',
        category: 'RESISTOR',
        marking: '028',
        packageType: '2512 Shunt',
        decodedValue: 'Unknown',
      }),
      makeBaseComponent({
        refDes: 'U99',
        category: 'IC',
        marking: 'UNREADABLE',
        decodedValue: 'Unknown',
      }),
    ];

    const summary = enrichDetectedPcbComponents(raw);
    assert.equal(summary.oemEnrichedCount, 1);
    assert.equal(summary.smdEnrichedCount, 3);

    const u5 = summary.components.find((c) => c.refDes === 'U5')!;
    assert.equal(u5.enrichmentSource, 'OEM_CATALOG');
    assert.equal(u5.verificationStatus, 'CROSS_REFERENCED');
    assert.ok(u5.datasheetSummary && u5.datasheetSummary.length > 20);

    const l201 = summary.components.find((c) => c.refDes === 'L201')!;
    assert.equal(l201.enrichmentSource, 'SMD_DECODER');
    assert.match(l201.decodedValue, /4\.7\s*µH/);

    const c844 = summary.components.find((c) => c.refDes === 'C844')!;
    assert.equal(c844.enrichmentSource, 'SMD_DECODER');
    assert.match(c844.decodedValue, /22\s*µF/);

    const r701 = summary.components.find((c) => c.refDes === 'R701')!;
    assert.equal(r701.enrichmentSource, 'SMD_DECODER');
    assert.match(r701.decodedValue, /28\s*mΩ/);

    const u99 = summary.components.find((c) => c.refDes === 'U99')!;
    assert.equal(u99.enrichmentSource, undefined);
    assert.equal(u99.decodedValue, 'Unknown');
  });

  it('Part 3: buildPcbSignalFlowStages links adjacent stages only on real shared nets and marks uploaded photos as unmeasured', () => {
    const comps: ImageAnalysisComponent[] = [
      makeBaseComponent({
        refDes: 'TVS1',
        category: 'DIODE',
        circuitFunction: 'Transient surge protection',
        pinSpecs: [makePin(1, 'K', 'NET_12V_PROT', 12.6, 'power')],
      }),
      makeBaseComponent({
        refDes: 'U1',
        category: 'REGULATOR',
        circuitFunction: '5V LDO Voltage Regulator',
        pinSpecs: [
          makePin(1, 'VIN', 'NET_12V_PROT', 12.6, 'power'),
          makePin(2, 'VOUT', 'NET_5V_REG', 5.0, 'power'),
        ],
      }),
      makeBaseComponent({
        refDes: 'U_ISO',
        category: 'DRIVER',
        circuitFunction: 'Isolated CAN Transceiver',
        pinSpecs: [makePin(1, 'CANH', 'NET_CAN_H', 2.5, 'bus')],
      }),
    ];

    const stages = buildPcbSignalFlowStages({
      components: comps,
      nets: [
        makeNet({ name: 'NET_12V_PROT', signalType: 'POWER', connectedComponentRefs: ['TVS1', 'U1'] }),
        makeNet({ name: 'NET_CAN_H', signalType: 'CAN', connectedComponentRefs: ['U_ISO'] }),
      ],
      thermalMap: {},
      nodeVoltages: { VBAT: 12.6, V5_REF: 5.0 },
      powerSupply: TEST_PSU_ON,
      isUploadedUnmeasuredBoard: true,
    });

    assert.equal(stages.length, 3);
    assert.equal(stages[0].refDes, 'TVS1');
    assert.equal(stages[0].hasSharedNetWithPrev, false);
    assert.equal(stages[0].isMeasuredOnPhysicalBoard, false);

    assert.equal(stages[1].refDes, 'U1');
    assert.equal(stages[1].hasSharedNetWithPrev, true, 'TVS1 and U1 share NET_12V_PROT');
    assert.equal(stages[1].sharedNetName, 'NET_12V_PROT');

    assert.equal(stages[2].refDes, 'U_ISO');
    assert.equal(stages[2].hasSharedNetWithPrev, false, 'U_ISO does not share any net with U1');
  });

  it('Part 4: computeComponentPinCoords supports 4-sided QFP, 3-pin SOT-23, clockwise rotation, and computePin1MarkerCoords', () => {
    const qfpPins: ImageAnalysisPinSpec[] = Array.from({ length: 16 }, (_, i) =>
      makePin(i + 1, `P${i + 1}`, 'NET_UNASSIGNED', 0, 'signal_in')
    );
    const qfp = makeBaseComponent({
      refDes: 'U_MCU',
      packageType: 'LQFP-16',
      bbox: { ymin: 200, xmin: 200, ymax: 400, xmax: 400 },
      rotationDeg: 0,
      pinSpecs: qfpPins,
    });

    const p1 = computeComponentPinCoords(qfp, 0, 16); // Left edge
    const p5 = computeComponentPinCoords(qfp, 4, 16); // Bottom edge
    const p9 = computeComponentPinCoords(qfp, 8, 16); // Right edge
    const p13 = computeComponentPinCoords(qfp, 12, 16); // Top edge

    assert.equal(p1.x, 200, 'QFP Pin 1 starts on left edge');
    assert.equal(p5.y, 400, 'QFP Pin 5 starts on bottom edge');
    assert.equal(p9.x, 400, 'QFP Pin 9 starts on right edge');
    assert.equal(p13.y, 200, 'QFP Pin 13 starts on top edge');

    // Rotate 90° clockwise: Pin 1 moves from Left edge -> Top edge, Pin-1 dot moves TL -> TR -> BR -> BL
    const dot0 = computePin1MarkerCoords({ ...qfp, rotationDeg: 0 });
    const dot90 = computePin1MarkerCoords({ ...qfp, rotationDeg: 90 });
    const dot180 = computePin1MarkerCoords({ ...qfp, rotationDeg: 180 });
    const dot270 = computePin1MarkerCoords({ ...qfp, rotationDeg: 270 });

    assert.ok(dot0 && dot90 && dot180 && dot270, 'Multi-pin IC must expose Pin-1 index marker');
    assert.ok(dot0.x < 300 && dot0.y < 300, '0° Pin-1 dot is top-left');
    assert.ok(dot90.x > 300 && dot90.y < 300, '90° Pin-1 dot is top-right');
    assert.ok(dot180.x > 300 && dot180.y > 300, '180° Pin-1 dot is bottom-right');
    assert.ok(dot270.x < 300 && dot270.y > 300, '270° Pin-1 dot is bottom-left');

    const p1Rot90 = computeComponentPinCoords({ ...qfp, rotationDeg: 90 }, 0, 16);
    assert.equal(p1Rot90.y, 200, 'Rotating QFP 90° CW moves Pin 1 from left edge to top edge');

    // 3-pin SOT-23 layout: pins 1 & 2 on left edge (v=0.25, 0.75), pin 3 centered on right edge (v=0.5)
    const sot = makeBaseComponent({
      refDes: 'Q1',
      packageType: 'SOT-23',
      bbox: { ymin: 100, xmin: 100, ymax: 180, xmax: 200 },
      rotationDeg: 0,
      pinSpecs: [
        makePin(1, 'B', 'NET_UNASSIGNED', 0),
        makePin(2, 'E', 'NET_UNASSIGNED', 0),
        makePin(3, 'C', 'NET_UNASSIGNED', 0),
      ],
    });
    const s1 = computeComponentPinCoords(sot, 0, 3);
    const s2 = computeComponentPinCoords(sot, 1, 3);
    const s3 = computeComponentPinCoords(sot, 2, 3);
    assert.equal(s1.x, 100);
    assert.equal(s2.x, 100);
    assert.ok(s1.y < s2.y);
    assert.equal(s3.x, 200);
    assert.equal(s3.y, 140);
  });

  it('Upgrade: normalizeRotationDeg and normalizeVisionPayload snap Pin-1 rotation cleanly while prompt preserves anti-fabrication rules', () => {
    assert.equal(normalizeRotationDeg(0), 0);
    assert.equal(normalizeRotationDeg(92), 90);
    assert.equal(normalizeRotationDeg(-90), 270);
    assert.equal(normalizeRotationDeg(360), 0);
    assert.equal(normalizeRotationDeg(undefined), undefined);

    const normalized = normalizeVisionPayload(
      {
        analysisSummary: 'Bosch ME7 ECU stage with 5V LDO and CAN transceiver.',
        components: [
          {
            refDes: 'U1',
            category: 'IC',
            marking: 'TJA1050',
            packageType: 'SOIC-8',
            rotationDeg: 180,
            bbox: { ymin: 100, xmin: 100, ymax: 220, xmax: 220 },
          },
        ],
      },
      {
        documentType: 'pcb',
        model: 'gemini-3.5-flash-lite',
        provider: 'gemini',
        providerDisplayName: 'Gemini Vision',
      }
    );
    assert.equal(normalized.components[0].rotationDeg, 180);

    const prompt = buildPcbPromptText('ecu_board.jpg', false);
    assert.match(prompt, /ANTI-FABRICATION RULES/);
    assert.match(prompt, /rotationDeg/);
    assert.match(prompt, /UNREADABLE/);
  });

  it('Upgrade: resolveComponentDiagnosticDossier surfaces OEM IC failure modes & drop-ins, SMD tolerance/shunt math, and honest UNREADABLE playbooks', () => {
    const oemDossier = resolveComponentDiagnosticDossier(
      makeBaseComponent({ refDes: 'U2', marking: 'TJA1050', packageType: 'SOIC-8' })
    );
    assert.equal(oemDossier.matchType, 'OEM_CATALOG');
    assert.ok(oemDossier.oemRecord);
    assert.ok(oemDossier.oemRecord.visualAndFaultSignatures.commonFailureModes.length > 0);
    assert.ok(oemDossier.dropInReplacements.length > 0);

    const shuntDossier = resolveComponentDiagnosticDossier(
      makeBaseComponent({ refDes: 'R10', category: 'RESISTOR', marking: 'R010', packageType: '2512' })
    );
    assert.equal(shuntDossier.matchType, 'SMD_DECODER');
    assert.ok(shuntDossier.smdMatch?.toleranceWindow);
    assert.equal(shuntDossier.smdMatch?.kind, 'SMD_SHUNT_RESISTOR');
    assert.ok((shuntDossier.smdMatch?.shuntVoltageDrops?.length || 0) > 0);

    const unreadDossier = resolveComponentDiagnosticDossier(
      makeBaseComponent({ refDes: 'U9', marking: 'UNREADABLE' })
    );
    assert.equal(unreadDossier.matchType, 'UNREADABLE');
    assert.equal(unreadDossier.oemRecord, undefined);
    assert.equal(unreadDossier.smdMatch, undefined);
    assert.ok(unreadDossier.dmmBenchChecklist.length >= 2);

    // Live single-component marking edit enrichment
    const edited = enrichSinglePcbComponent(
      makeBaseComponent({
        refDes: 'U9',
        marking: 'TLE4275G',
        decodedValue: 'Unreadable — verify with Macro Crop',
        verificationStatus: 'UNKNOWN',
      }),
      { forceOverwriteFields: true }
    );
    assert.equal(edited.source, 'OEM_CATALOG');
    assert.equal(edited.component.verificationStatus, 'CROSS_REFERENCED');
    assert.match(edited.component.decodedValue, /TLE4275/i);
  });

  it('Upgrade: buildBoardIntelligenceSummary prioritizes large unreadable ICs and exports a structured Markdown report', () => {
    const comps = enrichDetectedPcbComponents([
      makeBaseComponent({
        refDes: 'U1',
        category: 'IC',
        marking: 'TJA1050',
        bbox: { ymin: 100, xmin: 100, ymax: 260, xmax: 260 },
      }),
      makeBaseComponent({
        refDes: 'R4',
        category: 'RESISTOR',
        marking: 'UNREADABLE',
        verificationStatus: 'UNKNOWN',
        bbox: { ymin: 400, xmin: 400, ymax: 430, xmax: 450 },
      }),
      makeBaseComponent({
        refDes: 'U8',
        category: 'MICROCONTROLLER',
        marking: 'UNREADABLE',
        verificationStatus: 'UNKNOWN',
        bbox: { ymin: 500, xmin: 500, ymax: 760, xmax: 760 },
      }),
      makeBaseComponent({
        refDes: 'R10',
        category: 'RESISTOR',
        marking: 'R010',
        bbox: { ymin: 300, xmin: 300, ymax: 350, xmax: 380 },
      }),
    ]).components;

    const intel = buildBoardIntelligenceSummary({
      components: comps,
      nets: [makeNet({ name: 'NET_5V', connectedComponentRefs: ['U1', 'U8'] })],
      hotspots: [],
    });

    assert.equal(intel.totalParts, 4);
    assert.equal(intel.oemMatchedCount, 1);
    assert.equal(intel.smdDecodedCount, 1);
    assert.equal(intel.unreadableCount, 2);
    assert.equal(intel.decodeCoveragePct, 50);
    assert.equal(intel.unreadableQueue[0], 'U8', 'Large unreadable MCU must be prioritized before small resistor R4');
    assert.equal(intel.unreadableQueue[1], 'R4');

    const md = buildBoardDiagnosticMarkdownReport({
      boardTitle: 'Uploaded ECU Photo',
      boardType: 'Automotive ECU PCB',
      analysisModel: 'gemini-3.5-flash-lite',
      analysisSummary: 'Observed CAN transceiver U1 and main MCU U8.',
      isUploadedPhotoBoard: true,
      components: comps,
      nets: [makeNet({ name: 'NET_5V', connectedComponentRefs: ['U1', 'U8'] })],
      hotspots: [],
    });
    assert.match(md, /Board Intelligence Summary/);
    assert.match(md, /\| U1 \| TJA1050 \|/);
    assert.match(md, /\| R10 \| R010 \|/);
    assert.match(md, /Safety Notice:/);
  });
});
