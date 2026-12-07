/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 *
 * Regression tests for PCB scanner fix pack 2: upload-path edit preservation (H4) and
 * colour-heuristic wording (M2). Run: tsx src/simulation/tests/pcbScannerPack2Fixes.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { preserveUserEdits, COLOUR_HOTSPOT_COPY } from '../../services/pcb/pcbFusionFixes';

const box = (ymin: number, xmin: number, ymax: number, xmax: number) => ({ ymin, xmin, ymax, xmax });
const comp = (refDes: string, b: ReturnType<typeof box>, extra: Record<string, unknown> = {}) =>
  ({ refDes, category: 'IC', marking: 'UNREADABLE', bbox: b, confidenceScore: 0.6, verificationStatus: 'UNKNOWN', ...extra }) as any;

describe('H4 — upload path keeps technician work made during the AI wait', () => {
  it('returns the AI components unchanged when the technician made no edits', () => {
    const baseline = [comp('U1', box(100, 100, 300, 300))];
    const current = [...baseline];
    const ai = [comp('U1', box(100, 100, 300, 300), { marking: 'TLE4275G' })];
    assert.equal(preserveUserEdits(baseline, current, ai), ai);
  });

  it('keeps an edited part and drops the AI version that overlaps it', () => {
    const baseline = [comp('U1', box(100, 100, 300, 300))];
    const edited = { ...baseline[0], marking: 'MY_READING', verificationStatus: 'VERIFIED' };
    const ai = [comp('U1', box(105, 105, 305, 305), { marking: 'AI_GUESS' }), comp('C5', box(600, 600, 650, 650))];
    const out = preserveUserEdits(baseline, [edited], ai);
    assert.ok(out.some((c) => c.marking === 'MY_READING'), 'technician edit must survive');
    assert.ok(!out.some((c) => c.marking === 'AI_GUESS'), 'overlapping AI version must not return');
    assert.ok(out.some((c) => c.refDes === 'C5'), 'non-overlapping AI parts are still added');
  });

  it('does not bring back a part the technician deleted during the wait', () => {
    const baseline = [comp('U1', box(100, 100, 300, 300)), comp('U2', box(500, 500, 700, 700))];
    const current = [baseline[0]]; // U2 deleted
    const ai = [comp('U2', box(505, 505, 705, 705)), comp('C9', box(800, 100, 850, 150))];
    const out = preserveUserEdits(baseline, current, ai);
    assert.ok(!out.some((c) => c.bbox.ymin === 505), 'deleted part must not be re-added by the AI');
    assert.ok(out.some((c) => c.refDes === 'C9'));
  });

  it('keeps a technician-added part and renames a colliding AI ref', () => {
    const baseline: any[] = [];
    const added = comp('U1', box(100, 100, 200, 200), { marking: 'MANUAL' });
    const ai = [comp('U1', box(600, 600, 700, 700), { marking: 'AI_U1' })];
    const out = preserveUserEdits(baseline, [added], ai);
    assert.equal(out.length, 2);
    assert.equal(new Set(out.map((c) => c.refDes)).size, 2, 'refDes must stay unique');
    assert.ok(out.some((c) => c.marking === 'MANUAL' && c.refDes === 'U1'));
  });
});

describe('M2 — colour-heuristic hotspots never overclaim', () => {
  it('uses WARNING at most and does not claim a confirmed burn or residue', () => {
    const copy = [COLOUR_HOTSPOT_COPY.burn, COLOUR_HOTSPOT_COPY.oxidation];
    for (const c of copy) {
      assert.notEqual(c.severity, 'CRITICAL');
      assert.match(c.notes, /NOT (a )?confirmed/);
      assert.doesNotMatch(c.notes, /moisture ingress|shorted driver|overheated regulator/i);
      assert.doesNotMatch(c.label, /Scorch|Carbonized|Residue Anomaly/);
    }
  });
});
