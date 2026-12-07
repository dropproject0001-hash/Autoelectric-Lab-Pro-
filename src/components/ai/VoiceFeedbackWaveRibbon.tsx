/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import type { BilingualLang } from '../../types/aiAssistant';
import {
  microphoneManager,
  type MicLifecycleSnapshot,
} from '../../services/ai/microphoneManager';
import {
  computeNormalizedRms,
  generateVoiceWavePaths,
  smoothAudioLevel,
} from '../../utils/voiceWaveGeometry';

export interface VoiceFeedbackWaveRibbonProps {
  isDrawerOpen: boolean;
  isQuickMicListening: boolean;
  lang: BilingualLang;
}

const SVG_WIDTH = 280;
const SVG_HEIGHT = 36;

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const VoiceFeedbackWaveRibbon: React.FC<VoiceFeedbackWaveRibbonProps> = ({
  isDrawerOpen,
  isQuickMicListening,
  lang,
}) => {
  const gradientId = useId();
  const [micSnap, setMicSnap] = useState<MicLifecycleSnapshot>(() =>
    microphoneManager.getSnapshot()
  );
  const [displayLevel, setDisplayLevel] = useState(0);
  const [probeIntensityOverride, setProbeIntensityOverride] = useState<number | null>(null);

  const primaryPathRef = useRef<SVGPathElement | null>(null);
  const secondaryPathRef = useRef<SVGPathElement | null>(null);
  const areaPathRef = useRef<SVGPathElement | null>(null);
  const smoothedLevelRef = useRef(0);
  const phaseRef = useRef(0);
  const probeOverrideRef = useRef<number | null>(null);
  const lastUiReportRef = useRef(0);

  useEffect(() => {
    probeOverrideRef.current = probeIntensityOverride;
  }, [probeIntensityOverride]);

  useEffect(() => {
    return microphoneManager.subscribe((next) => {
      setMicSnap(next);
    });
  }, []);

  // Deterministic audio intensity probe listener for automated UI verification
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleProbe = (ev: Event) => {
      const detail = (ev as CustomEvent<{ intensity?: number | null }>).detail;
      if (detail && typeof detail.intensity === 'number') {
        setProbeIntensityOverride(Math.max(0, Math.min(1, detail.intensity)));
      } else {
        setProbeIntensityOverride(null);
      }
    };
    window.addEventListener('aelp:voice-intensity-probe', handleProbe);
    return () => {
      window.removeEventListener('aelp:voice-intensity-probe', handleProbe);
    };
  }, []);

  const isListening =
    isDrawerOpen &&
    (isQuickMicListening ||
      micSnap.state === 'LISTENING' ||
      micSnap.state === 'RECORDING' ||
      probeIntensityOverride !== null);

  const isSpeaking = isDrawerOpen && !isListening && micSnap.state === 'SPEAKING';
  const isExpanded = isListening || isSpeaking;

  const baselinePaths = useMemo(
    () =>
      generateVoiceWavePaths({
        width: SVG_WIDTH,
        height: SVG_HEIGHT,
        intensity: 0,
        phase: 0,
      }),
    []
  );

  // Attach Web Audio API AnalyserNode only while actively listening (prefers shared stream)
  useEffect(() => {
    if (!isDrawerOpen) {
      smoothedLevelRef.current = 0;
      setDisplayLevel(0);
      return;
    }

    const reducedMotion = getPrefersReducedMotion();
    let cancelled = false;
    let rafId: number | null = null;
    let ownedStream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let sampleBuffer: Uint8Array<ArrayBuffer> | null = null;

    const applyPathsToSvg = (intensity: number, phase: number) => {
      const paths = generateVoiceWavePaths({
        width: SVG_WIDTH,
        height: SVG_HEIGHT,
        intensity: reducedMotion ? 0 : intensity,
        phase,
      });
      if (primaryPathRef.current) {
        primaryPathRef.current.setAttribute('d', paths.primaryPath);
      }
      if (secondaryPathRef.current) {
        secondaryPathRef.current.setAttribute('d', paths.secondaryPath);
      }
      if (areaPathRef.current) {
        areaPathRef.current.setAttribute('d', paths.areaPath);
      }
    };

    const stopAudioNodes = () => {
      // Only stop tracks owned exclusively by this ribbon; never stop microphoneManager's shared stream
      if (ownedStream) {
        try {
          ownedStream.getTracks().forEach((track) => track.stop());
        } catch {
          // Ignore track stop errors
        }
        ownedStream = null;
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      analyser = null;
      sampleBuffer = null;
    };

    const startAnalyser = async () => {
      if (!isListening || probeOverrideRef.current !== null) {
        return;
      }

      const AudioCtxCtor =
        typeof window !== 'undefined'
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!AudioCtxCtor) {
        return;
      }

      try {
        // Reuse microphoneManager's live shared stream first to prevent mobile/desktop mic contention
        let stream = microphoneManager.getActiveStream();
        if (!stream) {
          if (
            typeof navigator === 'undefined' ||
            !navigator.mediaDevices ||
            typeof navigator.mediaDevices.getUserMedia !== 'function'
          ) {
            return;
          }
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          ownedStream = stream;
        }

        if (cancelled) return;
        audioCtx = new AudioCtxCtor();
        const source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        sampleBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      } catch {
        // Permission denied or headless mic-less device: fall back gracefully to subtle active cadence
      }
    };

    if (isListening) {
      void startAnalyser();
    }

    const tick = (nowMs: number) => {
      if (cancelled) return;

      let targetIntensity = 0;
      if (probeOverrideRef.current !== null) {
        targetIntensity = probeOverrideRef.current;
      } else if (isListening) {
        if (analyser && sampleBuffer) {
          analyser.getByteTimeDomainData(sampleBuffer);
          // Subtle living baseline (0.08) + real microphone RMS volume energy
          targetIntensity = Math.min(1, 0.08 + computeNormalizedRms(sampleBuffer) * 0.92);
        } else {
          // Graceful low-profile cadence when hardware mic stream is unavailable
          targetIntensity = 0.16 + Math.abs(Math.sin(nowMs * 0.0032)) * 0.12;
        }
      } else if (isSpeaking) {
        targetIntensity = 0.18 + Math.abs(Math.sin(nowMs * 0.0055)) * 0.18;
      }

      const releaseAlpha = isListening || isSpeaking ? 0.14 : 0.34;
      const nextLevel = smoothAudioLevel(smoothedLevelRef.current, targetIntensity, 0.36, releaseAlpha);
      smoothedLevelRef.current = nextLevel;
      phaseRef.current += isListening || isSpeaking ? 0.11 + nextLevel * 0.14 : 0.04;

      applyPathsToSvg(nextLevel, phaseRef.current);

      if (nowMs - lastUiReportRef.current >= 65) {
        lastUiReportRef.current = nowMs;
        setDisplayLevel(Math.round(nextLevel * 100));
      }

      if (isListening || isSpeaking || nextLevel > 0.015) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        smoothedLevelRef.current = 0;
        applyPathsToSvg(0, 0);
        setDisplayLevel(0);
        rafId = null;
      }
    };

    if (isListening || isSpeaking || smoothedLevelRef.current > 0.004) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      applyPathsToSvg(0, 0);
      setDisplayLevel(0);
    }

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      stopAudioNodes();
    };
  }, [isDrawerOpen, isListening, isSpeaking, probeIntensityOverride]);

  const statusLabel = isListening
    ? lang === 'TL'
      ? 'Mic Active'
      : 'Mic Active'
    : isSpeaking
      ? 'Coach Audio'
      : 'Voice Idle';

  const fillGradId = `voice-wave-fill-${gradientId}`;

  return (
    <div
      data-testid="d3-voice-wave-ribbon"
      data-voice-wave-state={isListening ? 'active' : isSpeaking ? 'speaking' : 'idle'}
      data-voice-wave-expanded={isExpanded ? 'true' : 'false'}
      data-voice-intensity={displayLevel}
      className={`flex items-center gap-2 rounded-md border px-2.5 overflow-hidden transition-[height,border-color,background-color] duration-200 ease-out ${
        isExpanded
          ? isListening
            ? 'h-[46px] border-[#19C8F5]/60 bg-[#061428]/95'
            : 'h-[46px] border-[#20D889]/50 bg-[#061B19]/90'
          : 'h-[28px] border-[#1B2D47]/80 bg-[#050B16]/80'
      }`}
    >
      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[9.5px]">
        <Mic
          className={`w-3 h-3 shrink-0 transition-colors duration-200 ${
            isListening
              ? 'text-[#19C8F5]'
              : isSpeaking
                ? 'text-[#20D889]'
                : 'text-[#6E84A3]'
          }`}
          aria-hidden="true"
        />
        <span
          className={`font-semibold whitespace-nowrap ${
            isListening
              ? 'text-[#7EE2FF]'
              : isSpeaking
                ? 'text-[#86EFAC]'
                : 'text-[#8195B0]'
          }`}
        >
          {statusLabel}
        </span>
      </div>

      {/* Adaptive D3 Catmull-Rom Waveform Canvas */}
      <div
        className={`flex-1 min-w-0 flex items-center transition-[height] duration-200 ease-out ${
          isExpanded ? 'h-[36px]' : 'h-[18px]'
        }`}
      >
        <svg
          data-testid="d3-voice-wave-svg"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={
            isListening
              ? `Live microphone input waveform at ${displayLevel}% intensity`
              : isSpeaking
                ? `Voice coach audio output waveform at ${displayLevel}% intensity`
                : 'Microphone input waveform idle baseline'
          }
          className="w-full h-full overflow-visible"
        >
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={isSpeaking ? '#34D399' : '#19C8F5'}
                stopOpacity={isExpanded ? 0.24 : 0}
              />
              <stop
                offset="100%"
                stopColor={isSpeaking ? '#20D889' : '#1677FF'}
                stopOpacity={0.02}
              />
            </linearGradient>
          </defs>

          <path
            d={baselinePaths.baselinePath}
            fill="none"
            stroke={isExpanded ? '#243C5E' : '#1C314E'}
            strokeWidth={1}
          />
          <path
            ref={areaPathRef}
            data-testid="d3-voice-wave-area"
            d={baselinePaths.areaPath}
            fill={`url(#${fillGradId})`}
            stroke="none"
          />
          <path
            ref={secondaryPathRef}
            d={baselinePaths.secondaryPath}
            fill="none"
            stroke={isSpeaking ? '#20D889' : '#1677FF'}
            strokeOpacity={isExpanded ? 0.52 : 0.12}
            strokeWidth={1.35}
            strokeLinecap="round"
          />
          <path
            ref={primaryPathRef}
            d={baselinePaths.primaryPath}
            fill="none"
            stroke={isSpeaking ? '#34D399' : '#19C8F5'}
            strokeOpacity={isExpanded ? 0.95 : 0.22}
            strokeWidth={isExpanded ? 1.85 : 1.25}
            strokeLinecap="round"
          />
        </svg>
      </div>

      <span
        data-testid="d3-voice-wave-level"
        className={`shrink-0 w-8 text-right font-mono text-[9.5px] font-bold tabular-nums ${
          isListening
            ? 'text-[#7EE2FF]'
            : isSpeaking
              ? 'text-[#86EFAC]'
              : 'text-[#6E84A3]'
        }`}
      >
        {displayLevel}%
      </span>
    </div>
  );
};
