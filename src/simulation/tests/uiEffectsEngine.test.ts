/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeWireFlowDurationSec,
  cycleUiEffectsMode,
  getUiEffectsMode,
  getUiEffectsModeMeta,
  isValidUiEffectsMode,
  resetUiEffectsCacheForTests,
  setUiEffectsMode,
  subscribeUiEffectsMode,
  type UiEffectsMode,
} from '../../utils/uiEffects';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

function main() {
  runTest('1. Validates UI effects tiers and exposes crisp metadata for Full / Balanced / Reduced', () => {
    assert.equal(isValidUiEffectsMode('full'), true);
    assert.equal(isValidUiEffectsMode('balanced'), true);
    assert.equal(isValidUiEffectsMode('reduced'), true);
    assert.equal(isValidUiEffectsMode('turbo'), false);
    assert.equal(isValidUiEffectsMode(null), false);

    assert.equal(getUiEffectsModeMeta('full').shortLabel, 'FULL');
    assert.equal(getUiEffectsModeMeta('balanced').shortLabel, 'BAL');
    assert.equal(getUiEffectsModeMeta('reduced').shortLabel, 'MIN');
  });

  runTest('2. Cycles Full -> Balanced -> Reduced -> Full and notifies subscribers immediately', () => {
    resetUiEffectsCacheForTests();
    const observed: UiEffectsMode[] = [];
    const unsubscribe = subscribeUiEffectsMode((m) => observed.push(m));

    assert.equal(getUiEffectsMode(), 'full');
    assert.equal(cycleUiEffectsMode(), 'balanced');
    assert.equal(cycleUiEffectsMode(), 'reduced');
    assert.equal(cycleUiEffectsMode(), 'full');

    setUiEffectsMode('balanced');
    assert.equal(getUiEffectsMode(), 'balanced');
    unsubscribe();

    assert.deepEqual(observed, ['balanced', 'reduced', 'full', 'balanced']);
  });

  runTest('3. computeWireFlowDurationSec scales monotonically with live current and halts on cut/de-energized/reduced', () => {
    assert.equal(computeWireFlowDurationSec(500, true, true, 'full'), null, 'Cut wire must halt flow');
    assert.equal(computeWireFlowDurationSec(500, false, false, 'full'), null, 'De-energized wire must halt flow');
    assert.equal(computeWireFlowDurationSec(500, true, false, 'reduced'), null, 'Reduced mode must halt flow');

    const microAmpDur = computeWireFlowDurationSec(1, true, false, 'full');
    const sensorDur = computeWireFlowDurationSec(50, true, false, 'full');
    const injectorDur = computeWireFlowDurationSec(900, true, false, 'full');
    assert.ok(microAmpDur !== null && sensorDur !== null && injectorDur !== null);
    assert.ok(injectorDur < sensorDur, `Expected injector (${injectorDur}s) faster than sensor (${sensorDur}s)`);
    assert.ok(sensorDur < microAmpDur, `Expected sensor (${sensorDur}s) faster than 1mA ref (${microAmpDur}s)`);

    const balancedInjectorDur = computeWireFlowDurationSec(900, true, false, 'balanced');
    assert.ok(balancedInjectorDur !== null && balancedInjectorDur > injectorDur);
    assert.ok(balancedInjectorDur >= 0.32 && balancedInjectorDur <= 1.6);
  });

  runTest('4. Global stylesheet includes Precision OEM effects classes and Balanced/Reduced tier overrides', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    for (const token of [
      '.oem-view-reveal',
      '.oem-instrument-card',
      '.oem-fault-alert-pulse',
      '.oem-warn-alert-pulse',
      '.oem-rail-energize-sweep',
      '.oem-lcd-confirm-flash',
      '.oem-scope-phosphor',
      '.oem-pcb-scan-beam',
      '.oem-probe-lock-ripple',
      '.ecu-hero-trace-flow',
      '.ecu-hero-trace-return',
      '.ecu-holo-ring-cw',
      '.ecu-holo-ring-ccw',
      '.ecu-holo-sweep-beam',
      '.ecu-crest-sheen',
      '.ecu-core-aura',
      '.studio-card-wave-flow',
      '.studio-card-dtc-sweep',
      "html[data-ui-effects='balanced']",
      "html[data-ui-effects='reduced']",
    ]) {
      assert.ok(css.includes(token), `Missing required CSS token ${token} in src/index.css`);
    }
  });

  runTest('5. Holographic 3D ECU drawer hero & studio cards wire live bench state and respect Effects modes', () => {
    const brandSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/icons/RamtiBrandAssets.tsx'),
      'utf-8'
    );
    const navDrawerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/NavigationDrawer.tsx'),
      'utf-8'
    );
    const topNavSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/LabTopNav.tsx'),
      'utf-8'
    );

    assert.ok(
      brandSrc.includes('export const RamtiHolographicEcuHero'),
      'RamtiBrandAssets.tsx must export RamtiHolographicEcuHero'
    );
    assert.ok(
      brandSrc.includes('ramti-holographic-ecu-hero') &&
        brandSrc.includes('ramti-hero-bench-status') &&
        brandSrc.includes('computeWireFlowDurationSec'),
      'Holographic hero must expose test hooks and scale trace velocity using computeWireFlowDurationSec'
    );
    assert.ok(
      brandSrc.includes('studio-card-wave-flow') && brandSrc.includes('studio-card-dtc-sweep'),
      'RamtiStudioVisualCard must include animated signal waveform & DTC reticle sweep'
    );
    assert.ok(
      navDrawerSrc.includes('<RamtiHolographicEcuHero') &&
        navDrawerSrc.includes('effectiveEffectsMode') &&
        navDrawerSrc.includes('isBenchPowered={isBenchPowered}'),
      'NavigationDrawer must render RamtiHolographicEcuHero synchronized with effectiveEffectsMode and bench power'
    );
    assert.ok(
      topNavSrc.includes('isBenchPowered={isPowerOn}') &&
        topNavSrc.includes('busVoltage={busVolts}') &&
        topNavSrc.includes('hasBenchTripOrFault='),
      'LabTopNav must pass live MNA bench power/voltage/trip state to NavigationDrawer'
    );
  });

  console.log(`\nUI Effects Engine Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main();
