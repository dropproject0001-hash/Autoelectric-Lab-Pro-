/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { useEffect, useState } from 'react';

export type UiThemeMode = 'dark' | 'high-contrast';

export const UI_THEME_STORAGE_KEY = 'aelp_ui_theme_mode';

const listeners = new Set<(mode: UiThemeMode) => void>();
let cachedTheme: UiThemeMode | null = null;

export function isValidUiThemeMode(value: unknown): value is UiThemeMode {
  return value === 'dark' || value === 'high-contrast';
}

export function detectDefaultUiThemeMode(): UiThemeMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(prefers-contrast: more)').matches) {
        return 'high-contrast';
      }
    } catch {
      // Ignore matchMedia errors in headless/sandbox environments
    }
  }
  return 'dark';
}

export function applyUiThemeAttribute(mode: UiThemeMode): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = mode;
  }
}

export function getUiThemeMode(): UiThemeMode {
  if (cachedTheme) return cachedTheme;

  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
      if (isValidUiThemeMode(saved)) {
        cachedTheme = saved;
        applyUiThemeAttribute(saved);
        return saved;
      }
    } catch {
      // Ignore storage access failures in restricted iframes
    }
  }

  const fallback = detectDefaultUiThemeMode();
  cachedTheme = fallback;
  applyUiThemeAttribute(fallback);
  return fallback;
}

export function setUiThemeMode(mode: UiThemeMode): UiThemeMode {
  const safeMode: UiThemeMode = isValidUiThemeMode(mode) ? mode : 'dark';
  cachedTheme = safeMode;
  applyUiThemeAttribute(safeMode);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(UI_THEME_STORAGE_KEY, safeMode);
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

export function toggleUiThemeMode(current?: UiThemeMode): UiThemeMode {
  const active = current ?? getUiThemeMode();
  const next: UiThemeMode = active === 'high-contrast' ? 'dark' : 'high-contrast';
  return setUiThemeMode(next);
}

export function subscribeUiThemeMode(listener: (mode: UiThemeMode) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function initUiThemeMode(): UiThemeMode {
  const mode = getUiThemeMode();
  applyUiThemeAttribute(mode);
  return mode;
}

/**
 * Resets in-memory cache (primarily for deterministic automated tests).
 */
export function resetUiThemeCacheForTests(): void {
  cachedTheme = null;
}

export function getUiThemeModeMeta(mode: UiThemeMode): {
  label: string;
  shortLabel: string;
  description: string;
} {
  if (mode === 'high-contrast') {
    return {
      label: 'High Contrast',
      shortLabel: 'HI-CON',
      description: 'High-contrast glare-resistant workbench theme for bright shop bays & sunlight',
    };
  }
  return {
    label: 'Dark Lab',
    shortLabel: 'DARK',
    description: 'Standard midnight navy automotive diagnostic console theme',
  };
}

export function useUiThemeMode(): {
  themeMode: UiThemeMode;
  isHighContrast: boolean;
  setThemeMode: (mode: UiThemeMode) => void;
  toggleThemeMode: () => void;
} {
  const [themeMode, setThemeState] = useState<UiThemeMode>(() => getUiThemeMode());

  useEffect(() => {
    const sync = getUiThemeMode();
    if (sync !== themeMode) setThemeState(sync);
    return subscribeUiThemeMode(setThemeState);
  }, []);

  return {
    themeMode,
    isHighContrast: themeMode === 'high-contrast',
    setThemeMode: (mode: UiThemeMode) => {
      setUiThemeMode(mode);
    },
    toggleThemeMode: () => {
      toggleUiThemeMode();
    },
  };
}
