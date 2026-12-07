/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  UI_THEME_STORAGE_KEY,
  getUiThemeMode,
  getUiThemeModeMeta,
  initUiThemeMode,
  isValidUiThemeMode,
  resetUiThemeCacheForTests,
  setUiThemeMode,
  subscribeUiThemeMode,
  toggleUiThemeMode,
  type UiThemeMode,
} from './uiTheme';

function installMockDom(options?: { saved?: string | null; prefersHighContrast?: boolean }) {
  const store = new Map<string, string>();
  if (options?.saved !== undefined && options.saved !== null) {
    store.set(UI_THEME_STORAGE_KEY, options.saved);
  }
  const dataset: Record<string, string> = {};

  (globalThis as unknown as { document?: unknown }).document = {
    documentElement: { dataset },
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    matchMedia: (query: string) => ({
      matches: Boolean(options?.prefersHighContrast && query.includes('prefers-contrast: more')),
    }),
  };

  return { store, dataset };
}

test('validates theme modes and falls back to dark by default', () => {
  resetUiThemeCacheForTests();
  const { dataset } = installMockDom({ prefersHighContrast: false });

  assert.equal(isValidUiThemeMode('dark'), true);
  assert.equal(isValidUiThemeMode('high-contrast'), true);
  assert.equal(isValidUiThemeMode('neon'), false);

  assert.equal(initUiThemeMode(), 'dark');
  assert.equal(dataset.theme, 'dark');
});

test('respects OS prefers-contrast: more when no saved preference exists', () => {
  resetUiThemeCacheForTests();
  const { dataset } = installMockDom({ prefersHighContrast: true });

  assert.equal(getUiThemeMode(), 'high-contrast');
  assert.equal(dataset.theme, 'high-contrast');
});

test('toggles between dark and high-contrast, persists to localStorage, and notifies subscribers', () => {
  resetUiThemeCacheForTests();
  const { store, dataset } = installMockDom({ saved: 'dark' });

  const seen: UiThemeMode[] = [];
  const unsubscribe = subscribeUiThemeMode((mode) => seen.push(mode));

  assert.equal(getUiThemeMode(), 'dark');
  assert.equal(toggleUiThemeMode(), 'high-contrast');
  assert.equal(dataset.theme, 'high-contrast');
  assert.equal(store.get(UI_THEME_STORAGE_KEY), 'high-contrast');

  assert.equal(toggleUiThemeMode(), 'dark');
  assert.equal(dataset.theme, 'dark');
  assert.equal(store.get(UI_THEME_STORAGE_KEY), 'dark');

  // Invalid mode coerces safely to dark
  assert.equal(setUiThemeMode('invalid' as UiThemeMode), 'dark');
  unsubscribe();
  assert.deepEqual(seen, ['high-contrast', 'dark', 'dark']);

  assert.equal(getUiThemeModeMeta('high-contrast').shortLabel, 'HI-CON');
  assert.equal(getUiThemeModeMeta('dark').shortLabel, 'DARK');
});

test('LabTopNav wires Dark/High Contrast toggle in CSS Grid header and index.css defines high-contrast tokens', () => {
  const navSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/LabTopNav.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

  assert.ok(navSrc.includes('data-testid="theme-contrast-toggle-btn"'), 'LabTopNav must expose theme toggle testid');
  assert.ok(navSrc.includes('grid-cols-[minmax(0,1fr)_auto]'), 'LabTopNav Row 1 must use CSS Grid layout');
  assert.ok(navSrc.includes('grid-flow-col auto-cols-max'), 'LabTopNav control cluster must use CSS Grid flow');
  assert.ok(navSrc.includes('lg:grid-cols-8'), 'LabTopNav Row 2 must preserve 8-column desktop tab grid');
  assert.ok(navSrc.includes('aria-pressed={isHighContrast}'), 'Theme toggle must expose aria-pressed state');
  assert.ok(cssSrc.includes("html[data-theme='high-contrast']"), 'src/index.css must define high-contrast theme rules');
});
