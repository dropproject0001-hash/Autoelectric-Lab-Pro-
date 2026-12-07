/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { BilingualLang } from '../types/aiAssistant';

export const BILINGUAL_LANG_STORAGE_KEY = 'vecl_bilingual_lang_v1';

export function loadPersistedBilingualLang(): BilingualLang {
  if (typeof window === 'undefined') return 'TL';
  try {
    const saved = window.localStorage.getItem(BILINGUAL_LANG_STORAGE_KEY);
    if (saved === 'EN' || saved === 'TL') return saved;
  } catch {
    // Ignore storage access restriction
  }
  return 'TL';
}

export function persistBilingualLang(lang: BilingualLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BILINGUAL_LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage access restriction
  }
}
