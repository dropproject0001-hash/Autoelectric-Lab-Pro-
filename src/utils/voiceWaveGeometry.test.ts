/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNormalizedRms,
  generateVoiceWavePaths,
  smoothAudioLevel,
} from './voiceWaveGeometry';

test('computeNormalizedRms returns 0 for silence and scales monotonically with amplitude', () => {
  const silence = new Uint8Array(128).fill(128);
  assert.equal(computeNormalizedRms(silence), 0);

  const softVoice = new Uint8Array(128).map((_, idx) =>
    Math.round(128 + Math.sin(idx * 0.4) * 14)
  );
  const loudVoice = new Uint8Array(128).map((_, idx) =>
    Math.round(128 + Math.sin(idx * 0.4) * 52)
  );

  const softRms = computeNormalizedRms(softVoice);
  const loudRms = computeNormalizedRms(loudVoice);

  assert.ok(softRms > 0.05 && softRms < 0.7, `Expected moderate softRms, got ${softRms}`);
  assert.ok(loudRms > softRms && loudRms <= 1, `Expected loudRms (${loudRms}) > softRms (${softRms})`);
});

test('smoothAudioLevel attacks faster than it releases and clamps to [0, 1]', () => {
  const attacked = smoothAudioLevel(0, 1);
  const released = smoothAudioLevel(1, 0);
  assert.ok(attacked > 0.25 && attacked < 0.5, `Unexpected attack step: ${attacked}`);
  assert.ok(released > 0.75 && released < 0.95, `Unexpected release step: ${released}`);
  assert.equal(smoothAudioLevel(0.001, 0), 0);
});

test('generateVoiceWavePaths generates valid D3 SVG spline paths that scale with intensity', () => {
  const idle = generateVoiceWavePaths({
    width: 320,
    height: 28,
    intensity: 0,
    phase: 0.4,
  });
  const active = generateVoiceWavePaths({
    width: 320,
    height: 28,
    intensity: 0.85,
    phase: 1.2,
  });

  assert.equal(idle.peakAmplitudePx, 0);
  assert.ok(idle.primaryPath.startsWith('M'));
  assert.ok(idle.areaPath.startsWith('M'));
  assert.ok(active.peakAmplitudePx > 8);
  assert.ok(active.primaryPath.startsWith('M'));
  assert.ok(active.secondaryPath.startsWith('M'));
  assert.ok(active.areaPath.startsWith('M'));
  assert.notEqual(active.primaryPath, idle.primaryPath);
  assert.notEqual(active.areaPath, idle.areaPath);
  assert.notEqual(active.primaryPath, active.secondaryPath);
});
