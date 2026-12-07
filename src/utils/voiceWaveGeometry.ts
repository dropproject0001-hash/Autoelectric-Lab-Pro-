/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import * as d3 from 'd3';

export interface VoiceWavePathsInput {
  width: number;
  height: number;
  intensity: number;
  phase: number;
  sampleCount?: number;
}

export interface VoiceWavePathsOutput {
  primaryPath: string;
  secondaryPath: string;
  areaPath: string;
  baselinePath: string;
  peakAmplitudePx: number;
  clampedIntensity: number;
}

/**
 * Converts Web Audio 8-bit unsigned time-domain samples (0..255, silence = 128)
 * into a calibrated 0.0..1.0 microphone intensity level with a quiet noise floor gate.
 */
export function computeNormalizedRms(timeDomainSamples: ArrayLike<number>): number {
  const len = timeDomainSamples.length;
  if (len === 0) return 0;

  let sumSquares = 0;
  for (let i = 0; i < len; i += 1) {
    const centered = (timeDomainSamples[i] - 128) / 128;
    sumSquares += centered * centered;
  }

  const rms = Math.sqrt(sumSquares / len);
  const noiseFloor = 0.014;
  if (rms <= noiseFloor) return 0;

  // Perceptual compression so normal workshop speech moves smoothly across 0.2..0.85
  const gated = (rms - noiseFloor) / (0.32 - noiseFloor);
  return Math.max(0, Math.min(1, Math.pow(Math.min(1, gated), 0.78)));
}

/**
 * Asymmetric attack/release smoothing for responsive yet calm vocal metering.
 */
export function smoothAudioLevel(
  previousLevel: number,
  targetLevel: number,
  attackAlpha = 0.36,
  releaseAlpha = 0.14
): number {
  const prev = Math.max(0, Math.min(1, Number.isFinite(previousLevel) ? previousLevel : 0));
  const target = Math.max(0, Math.min(1, Number.isFinite(targetLevel) ? targetLevel : 0));
  const alpha = target > prev ? attackAlpha : releaseAlpha;
  const next = prev + (target - prev) * alpha;
  return next < 0.002 ? 0 : Math.min(1, next);
}

/**
 * Builds subtle dual-harmonic SVG paths and soft area fill using D3 Catmull-Rom spline interpolation.
 * Edges are Hann-windowed so the ribbon anchors cleanly to the center baseline.
 */
export function generateVoiceWavePaths({
  width,
  height,
  intensity,
  phase,
  sampleCount = 48,
}: VoiceWavePathsInput): VoiceWavePathsOutput {
  const safeWidth = Math.max(40, width);
  const safeHeight = Math.max(12, height);
  const clampedIntensity = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0));
  const count = Math.max(12, Math.floor(sampleCount));

  const midY = safeHeight / 2;
  const maxAmp = safeHeight * 0.44;
  const peakAmplitudePx = maxAmp * clampedIntensity;

  const lineGenerator = d3
    .line<[number, number]>()
    .x((d) => d[0])
    .y((d) => d[1])
    .curve(d3.curveCatmullRom.alpha(0.5));

  const areaGenerator = d3
    .area<[number, number]>()
    .x((d) => d[0])
    .y0(midY)
    .y1((d) => d[1])
    .curve(d3.curveCatmullRom.alpha(0.5));

  const primaryPoints: [number, number][] = [];
  const secondaryPoints: [number, number][] = [];

  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const x = t * safeWidth;
    // Hann window anchors left & right edges cleanly to midY
    const envelope = Math.sin(Math.PI * t) ** 2;

    const carrier =
      Math.sin(t * Math.PI * 4.5 + phase) * 0.68 +
      Math.sin(t * Math.PI * 9.0 - phase * 1.45) * 0.32;

    const harmonic =
      Math.sin(t * Math.PI * 6.0 - phase * 0.85 + 1.1) * 0.72 +
      Math.cos(t * Math.PI * 11.5 + phase * 1.2) * 0.28;

    const y1 = midY + carrier * envelope * peakAmplitudePx;
    const y2 = midY + harmonic * envelope * peakAmplitudePx * 0.56;

    primaryPoints.push([Number(x.toFixed(2)), Number(y1.toFixed(2))]);
    secondaryPoints.push([Number(x.toFixed(2)), Number(y2.toFixed(2))]);
  }

  const flatLine = `M0,${midY.toFixed(2)}L${safeWidth.toFixed(2)},${midY.toFixed(2)}`;

  return {
    primaryPath: lineGenerator(primaryPoints) || flatLine,
    secondaryPath: lineGenerator(secondaryPoints) || flatLine,
    areaPath: areaGenerator(primaryPoints) || flatLine,
    baselinePath: flatLine,
    peakAmplitudePx: Number(peakAmplitudePx.toFixed(2)),
    clampedIntensity,
  };
}
