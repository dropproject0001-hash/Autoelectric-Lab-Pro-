/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import {
  decodeSmdComponentMarking,
  calculateShuntCurrentFromMillivolts,
  buildResistanceWindow,
} from '../../services/pcb/smdComponentDecoder';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error('   ', err instanceof Error ? err.message : err);
    failed++;
  }
}

console.log('\n=== SMD Power Inductor & Resistance Gauge Unit Tests ===');

runTest('1. Power inductor markings (100uH, 4R7, 2R2, 100, 470, 221) decode correctly with DCR & saturation tips', () => {
  const l100uh = decodeSmdComponentMarking('100uH');
  assert.equal(l100uh[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l100uh[0]?.decodedValue, '100 µH');
  assert.ok(l100uh[0]?.benchDmmTarget.includes('LCR meter'));
  assert.ok(l100uh[0]?.proTip.includes('shorted turns'));

  const l4r7 = decodeSmdComponentMarking('4R7', { refDes: 'L10' });
  assert.equal(l4r7[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l4r7[0]?.decodedValue, '4.7 µH');

  const l2r2 = decodeSmdComponentMarking('2R2', { refDes: 'L5' });
  assert.equal(l2r2[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l2r2[0]?.decodedValue, '2.2 µH');

  const l100 = decodeSmdComponentMarking('100', { refDes: 'L3', packageHint: 'shielded inductor' });
  assert.equal(l100[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l100[0]?.decodedValue, '10 µH');

  const l470 = decodeSmdComponentMarking('470', { refDes: 'L1', packageHint: 'choke' });
  assert.equal(l470[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l470[0]?.decodedValue, '47 µH');

  const l221 = decodeSmdComponentMarking('221', { refDes: 'L8', packageHint: 'inductor' });
  assert.equal(l221[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l221[0]?.decodedValue, '220 µH');
});

runTest('2. ShuntCurrentCalculator logic calculates Amps and Watts accurately using Ohm Law', () => {
  const calc1 = calculateShuntCurrentFromMillivolts(50, 0.010); // 50mV across 10mΩ (0.010Ω)
  assert.ok(calc1 !== null);
  assert.equal(calc1!.amps, 5); // 0.050V / 0.010Ω = 5A
  assert.equal(calc1!.watts, 0.25); // 0.050V * 5A = 0.25W

  const calc2 = calculateShuntCurrentFromMillivolts(140, 0.028); // 140mV across 28mΩ
  assert.ok(calc2 !== null);
  assert.equal(calc2!.amps, 5); // 0.140V / 0.028Ω = 5A

  assert.equal(calculateShuntCurrentFromMillivolts(-10, 0.01), null);
  assert.equal(calculateShuntCurrentFromMillivolts(10, 0), null);
});

runTest('3. Resistance window tolerance calculations produce exact min/max limits', () => {
  const win1 = buildResistanceWindow(10_000, 1); // 10kΩ ±1%
  assert.ok(win1 !== undefined);
  assert.equal(win1!.minOhms, 9_900);
  assert.equal(win1!.maxOhms, 10_100);
  assert.equal(win1!.tolerancePercent, 1);

  const win5 = buildResistanceWindow(4_700, 5); // 4.7kΩ ±5%
  assert.ok(win5 !== undefined);
  assert.equal(win5!.minOhms, 4_465);
  assert.equal(win5!.maxOhms, 4_935);
  assert.equal(win5!.tolerancePercent, 5);
});

console.log(`\nSMD Power Inductor & Resistance Gauge Suite Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
