/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { useEffect, useState } from 'react';

export type UiEffectsMode = 'full' | 'balanced' | 'reduced';

export const UI_EFFECTS_STORAGE_KEY = 'aelp_ui_effects_mode';

const VALID_MODES: readonly UiEffectsMode[] = ['full', 'balanced', 'reduced'] as const;

const listeners = new Set<(mode: UiEffectsMode) => void>();
let cachedMode: UiEffectsMode | null = null;

export function isValidUiEffectsMode(value: unknown): value is UiEffectsMode {
  return value === 'full' || value === 'balanced' || value === 'reduced';
}

export function detectDefaultUiEffectsMode(): UiEffectsMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return 'reduced';
      }
    } catch {
      // Ignore matchMedia errors in headless/sandbox environments
    }
  }
  return 'full';
}

export function applyUiEffectsAttribute(mode: UiEffectsMode): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.uiEffects = mode;
  }
}

export function getUiEffectsMode(): UiEffectsMode {
  if (cachedMode) return cachedMode;

  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(UI_EFFECTS_STORAGE_KEY);
      if (isValidUiEffectsMode(saved)) {
        cachedMode = saved;
        applyUiEffectsAttribute(saved);
        return saved;
      }
    } catch {
      // Ignore storage access failures in restricted iframes
    }
  }

  const fallback = detectDefaultUiEffectsMode();
  cachedMode = fallback;
  applyUiEffectsAttribute(fallback);
  return fallback;
}

export function setUiEffectsMode(mode: UiEffectsMode): UiEffectsMode {
  const safeMode: UiEffectsMode = isValidUiEffectsMode(mode) ? mode : 'balanced';
  cachedMode = safeMode;
  applyUiEffectsAttribute(safeMode);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(UI_EFFECTS_STORAGE_KEY, safeMode);
    } catch {
      // Ignore storage errors
    }
  }

  listeners.forEach((fn) => {
    try {
      fn(safeMode);
    } catch {
      // Isolate listener errors
    }
  });
  return safeMode;
}

export function cycleUiEffectsMode(current?: UiEffectsMode): UiEffectsMode {
  const active = current ?? getUiEffectsMode();
  const idx = VALID_MODES.indexOf(active);
  const next = VALID_MODES[(idx + 1) % VALID_MODES.length];
  return setUiEffectsMode(next);
}

export function subscribeUiEffectsMode(listener: (mode: UiEffectsMode) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function initUiEffectsMode(): UiEffectsMode {
  const mode = getUiEffectsMode();
  applyUiEffectsAttribute(mode);
  return mode;
}

/**
 * Resets in-memory cache (primarily for deterministic automated tests).
 */
export function resetUiEffectsCacheForTests(): void {
  cachedMode = null;
}

/**
 * React hook subscribed to the live UI Effects intensity tier.
 */
export function useUiEffectsMode(): {
  effectsMode: UiEffectsMode;
  setEffectsMode: (mode: UiEffectsMode) => void;
  cycleEffectsMode: () => void;
  isFull: boolean;
  isReduced: boolean;
} {
  const [effectsMode, setModeState] = useState<UiEffectsMode>(() => getUiEffectsMode());

  useEffect(() => {
    const sync = getUiEffectsMode();
    if (sync !== effectsMode) setModeState(sync);
    return subscribeUiEffectsMode(setModeState);
  }, []);

  return {
    effectsMode,
    setEffectsMode: (mode: UiEffectsMode) => {
      setUiEffectsMode(mode);
    },
    cycleEffectsMode: () => {
      cycleUiEffectsMode();
    },
    isFull: effectsMode === 'full',
    isReduced: effectsMode === 'reduced',
  };
}

export function getUiEffectsModeMeta(mode: UiEffectsMode): {
  label: string;
  shortLabel: string;
  description: string;
} {
  switch (mode) {
    case 'full':
      return {
        label: 'Full OEM FX',
        shortLabel: 'FULL',
        description: 'All precision lighting, phosphor glow, current flow, hover sheen & sweeps',
      };
    case 'balanced':
      return {
        label: 'Balanced FX',
        shortLabel: 'BAL',
        description: 'Crisp view transitions, tactile press & live electrical indicators (low GPU)',
      };
    case 'reduced':
      return {
        label: 'Reduced FX',
        shortLabel: 'MIN',
        description: 'Instant state highlights with continuous motion & sweeps disabled',
      };
  }
}

/**
 * Computes realistic SVG electron-flow animation duration (in seconds)
 * inversely proportional to live MNA conductor current (mA).
 * - Higher current (e.g. 800mA injector/relay) -> brisk 0.34s cycle
 * - Medium current (e.g. 50mA sensor supply) -> steady 0.68s cycle
 * - Micro-amp / energized static reference -> calm 1.25s cycle
 * - Zero / cut / reduced mode -> null (static)
 */
export function computeWireFlowDurationSec(
  currentMa: number,
  isEnergized: boolean,
  isCut: boolean,
  effectsMode: UiEffectsMode
): number | null {
  if (isCut || !isEnergized || effectsMode === 'reduced') {
    return null;
  }
  const absMa = Math.abs(Number.isFinite(currentMa) ? currentMa : 0);
  // Logarithmic compression across 0.1mA .. 3000mA so both sensors and actuators feel physically legible
  const norm = Math.min(1, Math.log10(1 + absMa) / Math.log10(1 + 1200));
  const rawSec = 1.25 - norm * 0.91; // 1.25s down to 0.34s
  const scaled = effectsMode === 'balanced' ? rawSec * 1.25 : rawSec;
  return Number(Math.max(0.32, Math.min(1.6, scaled)).toFixed(2));
}
