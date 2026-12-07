/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 *
 * Regression tests for the PCB scanner integrity audit. Each test reproduces a defect that
 * existed before the fix. Run with: tsx src/simulation/tests/pcbScannerRegressionFixes.test.ts
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fusePcbVisionResults, mergeMacroCropResults } from '../../utils/pcbLocalVision';
import { normalizeVisionPayload } from '../../server/services/imageAnalysisNormalizer';
import { measureDualProbePcb } from '../pcb/PcbDiagnosticEngine';
import {
  findBestOverlapIndex,
  formatProbeDeltaV,
  mergeLocalCvRerun,
  reserveUniqueNetName,
  isProbeNetTrusted,
} from '../../services/pcb/pcbFusionFixes';

const box = (ymin: number, xmin: number, ymax: number, xmax: number) => ({ ymin, xmin, ymax, xmax });

const comp = (refDes: string, b: ReturnType<typeof box>, extra: Record<string, unknown> = {}) => ({
  refDes,
  category: 'IC',
  marking: 'UNREADABLE',
  decodedValue: '',
  packageType: 'SOIC-8',
  bbox: b,
  confidenceScore: 0.6,
  verificationStatus: 'UNKNOWN' as const,
  circuitFunction: 'test part',
  terminalIds: [] as string[],
  source: 'AI' as const,
  ...extra,
});

const aiResult = (components: unknown[], nets: unknown[] = [], hotspots: unknown[] = []) =>
  ({
    documentType: 'pcb',
    confidenceScore: 0.8,
    detectionMethod: 'AI_ANALYZED' as const,
    analysisSummary: 'test',
    components,
    terminals: [],
    nets,
    hotspots,
    warnings: [],
    model: 'test-model',
    provider: 'gemini',
  }) as any;

const emptyLocal = { components: [], nets: [], hotspots: [], analysisSummary: '' };

const seg = (name: string, refs: string[], pts: Array<{ x: number; y: number }>, status = 'UNVERIFIED') => ({
  name,
  signalType: 'signal',
  connectedComponentRefs: refs,
  connectedTerminalIds: [] as string[],
  tracePoints: pts,
  confidenceScore: 0.8,
  verificationStatus: status,
  isComplete: pts.length >= 2 && refs.length >= 2,
});

describe('H6 — best-overlap matching in macro crop merge', () => {
  it('writes the marking to the part with the BEST overlap, not the first overlapping one', () => {
    const existing = [comp('U1', box(380, 380, 600, 600)), comp('U2', box(400, 400, 600, 600))];
    const raw = comp('Q9', box(400, 400, 600, 600), { marking: 'BTS141' });
    const merged = mergeMacroCropResults(
      { components: existing as any, nets: [], hotspots: [] },
      box(0, 0, 1000, 1000),
      aiResult([raw]) as any
    );
    const u1 = merged.components.find((c) => c.refDes === 'U1')!;
    const u2 = merged.components.find((c) => c.refDes === 'U2')!;
    assert.notEqual(u1.marking, 'BTS141', 'U1 must not receive U2 marking');
    assert.equal(u2.marking, 'BTS141');
  });

  it('findBestOverlapIndex returns the highest IoU above the gate, or -1 below it', () => {
    const items = [{ bbox: box(0, 0, 100, 100) }, { bbox: box(10, 10, 100, 100) }];
    assert.equal(findBestOverlapIndex(items, box(10, 10, 100, 100), 0.3), 1);
    assert.equal(findBestOverlapIndex(items, box(900, 900, 990, 990), 0.3), -1);
  });

  it('keeps higher-detail macro trace as its own segment instead of discarding it', () => {
    const board = {
      components: [comp('U1', box(100, 100, 200, 200))],
      nets: [seg('VBAT', ['U1'], [{ x: 150, y: 150 }, { x: 160, y: 150 }])],
      hotspots: [],
    };
    const crop = aiResult(
      [comp('U1', box(0, 0, 400, 400))],
      [seg('VBAT', ['U1'], [{ x: 0, y: 0 }, { x: 900, y: 900 }])]
    );
    const merged = mergeMacroCropResults(board as any, box(100, 100, 300, 300), crop as any);
    const vbatNets = merged.nets.filter((n) => n.name.startsWith('VBAT'));
    assert.equal(vbatNets.length, 2, 'both the original and the macro segment must be kept');
    assert.ok(
      vbatNets.some((n) => n.tracePoints.some((p) => p.x >= 100 && p.x <= 300 && p.y >= 100)),
      'macro trace geometry must survive the merge'
    );
  });
});

describe('H5 — duplicate reference designators and repeated net names', () => {
  it('keeps every same-named net segment instead of overwriting the earlier ones', () => {
    const ai = aiResult(
      [comp('U1', box(100, 100, 300, 300)), comp('U2', box(500, 500, 700, 700))],
      [
        seg('GND', ['U1'], [{ x: 200, y: 200 }, { x: 250, y: 250 }], 'UNVERIFIED'),
        seg('GND', ['U2'], [{ x: 600, y: 600 }, { x: 650, y: 650 }], 'UNVERIFIED'),
      ]
    );
    const fused = fusePcbVisionResults(ai, emptyLocal);
    const gndNets = fused.nets.filter((n) => n.name === 'GND' || n.name.startsWith('GND_'));
    assert.equal(gndNets.length, 2, 'both GND segments must survive');
    assert.equal(new Set(fused.nets.map((n) => n.name)).size, fused.nets.length, 'net names must be unique');
    assert.ok(gndNets.some((n) => n.connectedComponentRefs.includes('U1')));
    assert.ok(gndNets.some((n) => n.connectedComponentRefs.includes('U2')));
  });

  it('does not silently attach a net to one of two parts that share a designator', () => {
    const ai = aiResult(
      [comp('C1', box(100, 100, 150, 150)), comp('C1', box(700, 700, 750, 750))],
      [seg('VBAT_IN', ['C1'], [{ x: 120, y: 120 }, { x: 720, y: 720 }], 'UNVERIFIED')]
    );
    const fused = fusePcbVisionResults(ai, emptyLocal);
    const vbat = fused.nets.find((n) => n.name === 'VBAT_IN')!;
    assert.deepEqual(vbat.connectedComponentRefs, [], 'ambiguous ref must not be assigned to either part');
    assert.equal(vbat.isComplete, false);
    assert.match(vbat.incompleteNotes || '', /Ambiguous reference/);
    assert.equal(new Set(fused.components.map((c) => c.refDes)).size, 2, 'component refs must be unique');
  });

  it('reserveUniqueNetName produces GND, GND_2, GND_3 without collisions', () => {
    const taken = new Set<string>();
    assert.equal(reserveUniqueNetName('GND', taken), 'GND');
    assert.equal(reserveUniqueNetName('GND', taken), 'GND_2');
    assert.equal(reserveUniqueNetName('GND', taken), 'GND_3');
  });
});

describe('H3 — Rerun Local CV merges new detections instead of discarding them', () => {
  it('adds non-overlapping local parts and hotspots while leaving existing parts unchanged', () => {
    const existing = {
      components: [comp('U1', box(100, 100, 300, 300), { marking: 'TLE4275G' })],
      hotspots: [],
    };
    const local = {
      components: [comp('C1', box(600, 600, 700, 700), { source: 'LOCAL_CV' })],
      hotspots: [
        { id: 'cv-burn-1', label: 'Thermal', severity: 'CRITICAL', bbox: box(10, 10, 50, 50), notes: '', source: 'LOCAL_CV' },
      ],
    };
    const out = mergeLocalCvRerun(existing as any, local as any);
    assert.equal(out.addedComponents, 1);
    assert.equal(out.addedHotspots, 1);
    assert.equal(out.components.length, 2);
    assert.equal(out.components[0].marking, 'TLE4275G', 'existing technician work must not change');
    assert.ok(out.components.some((c) => c.refDes === 'LCV-C1'), 'local part gets a collision-safe ref');
  });

  it('does not add a local part that overlaps an existing one', () => {
    const existing = { components: [comp('U1', box(100, 100, 300, 300))], hotspots: [] };
    const local = { components: [comp('U1', box(105, 105, 305, 305), { source: 'LOCAL_CV' })], hotspots: [] };
    const out = mergeLocalCvRerun(existing as any, local as any);
    assert.equal(out.addedComponents, 0);
    assert.equal(out.components.length, 1);
  });
});

describe('H1/H2 — probe measurements respect net verification', () => {
  const psu = { voltageSetting: 12.6, currentLimit: 5, isOutputEnabled: true, preset: '12V_BENCH' } as any;
  const probe = (netId: string, label: string) => ({ label, compRefDes: 'U1', pinNumber: 1, netId, nominalVoltage: 0, xNorm: 300, yNorm: 300 });

  it('does not report "copper verified" continuity for an unobserved net', () => {
    const invented = { ...seg('NET_UNVERIFIED_TRACE_1', ['U1', 'U2'], [{ x: 1, y: 1 }, { x: 2, y: 2 }], 'UNKNOWN'), impedanceOhms: 0.05 };
    const m = measureDualProbePcb({
      probeA: probe(invented.name, 'A'),
      probeB: probe(invented.name, 'B'),
      components: [],
      nets: [invented] as any,
      powerSupply: psu,
    });
    assert.equal(m.continuityStatus, 'UNVERIFIED_NET');
    assert.equal(m.estimatedOhms, null);
    assert.doesNotMatch(m.guidance, /copper path verified|verified on /i, 'must not claim a verified copper path');
    assert.doesNotMatch(m.continuityLabel, /BEEP/);
  });

  it('does not produce a rail voltage from an AI-invented net name', () => {
    const fake = seg('AI_CLAIMED_5V_RAIL', [], [], 'UNKNOWN');
    const m = measureDualProbePcb({
      probeA: probe(fake.name, 'A'),
      probeB: probe('NET_UNASSIGNED', 'B'),
      components: [],
      nets: [fake] as any,
      powerSupply: psu,
    });
    assert.equal(m.continuityStatus, 'UNVERIFIED_NET');
    assert.ok(Number.isNaN(m.voltageA), 'no model voltage may be reported for an unobserved net');
  });

  it('a curated reference net still measures normally (no regression for reference boards)', () => {
    assert.equal(isProbeNetTrusted('NET_RAW_KL30', []), true);
    const m = measureDualProbePcb({
      probeA: probe('NET_RAW_KL30', 'A'),
      probeB: probe('NET_CHASSIS_GND', 'B'),
      components: [],
      nets: [],
      nodeVoltages: { 'ecu-pin-3': 12.6, 'ecu-pin-1': 0 },
      powerSupply: psu,
    });
    assert.notEqual(m.continuityStatus, 'UNVERIFIED_NET');
    assert.ok(Number.isFinite(m.voltageA));
  });

  it('formatProbeDeltaV never prints NaN', () => {
    assert.equal(formatProbeDeltaV(Number.NaN, 3), '— V (net not verified)');
    assert.equal(formatProbeDeltaV(0.5, 3), '+0.500 V');
    assert.equal(formatProbeDeltaV(-1.25, 2, 'V DC'), '-1.25 V DC');
  });
});

describe('M4 — AI terminal references are validated', () => {
  it('drops connectedTerminalIds that do not belong to a detected component', () => {
    const out = normalizeVisionPayload(
      {
        analysisSummary: 'ok',
        confidenceScore: 0.9,
        components: [
          { refDes: 'U1', category: 'IC', marking: 'TLE4275G', bbox: box(100, 100, 300, 300), circuitFunction: 'LDO', confidenceScore: 0.9 },
        ],
        nets: [
          {
            name: 'VBAT',
            signalType: 'power',
            connectedComponentRefs: ['U1'],
            connectedTerminalIds: ['U1-1', 'GHOST9-2'],
            tracePoints: [{ x: 110, y: 110 }, { x: 200, y: 200 }],
            confidenceScore: 0.9,
          },
        ],
      },
      { documentType: 'pcb', model: 'm', provider: 'gemini', providerDisplayName: 'm' }
    );
    assert.deepEqual(out.nets[0].connectedTerminalIds, ['U1-1']);
  });
});
