/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type LicenseDurationPlan =
  | 'TRIAL_1D'
  | 'SHORT_7D'
  | 'MONTHLY_30D'
  | 'QUARTERLY_90D'
  | 'SEMI_ANNUAL_180D'
  | 'ANNUAL_365D'
  | 'CUSTOM';

export type LicenseStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED';

export interface ClientLicenseDevice {
  deviceId: string;
  deviceLabel: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
}

export interface ClientLicenseRecord {
  licenseId: string;
  maskedCode: string;
  plan: LicenseDurationPlan;
  durationDays: number;
  maxDevices: number;
  unusedExpiryDays: number;
  createdAtMs: number;
  unusedExpiresAtMs: number;
  activatedAtMs: number | null;
  expiresAtMs: number | null;
  revokedAtMs: number | null;
  revokeReason: string | null;
  assignedUid: string | null;
  assignedEmail: string | null;
  devices: ClientLicenseDevice[];
  notes: string;
  status: LicenseStatus;
}

export interface UserLicenseStatusResponse {
  status: 'SUCCESS';
  isAdmin: boolean;
  hasLicense: boolean;
  licenseState: LicenseStatus | 'ADMIN_BYPASS' | 'UNLICENSED';
  license: ClientLicenseRecord | null;
  deviceRegistered: boolean;
  leaseToken: string | null;
}

const DEVICE_ID_STORAGE_KEY = 'vecl_workstation_device_id_v1';
const LEGACY_LEASE_TOKEN_STORAGE_KEY = 'vecl_offline_lease_token_v1';

// Keep signed license lease tokens strictly in JS memory (never localStorage/sessionStorage)
let inMemoryOfflineLeaseToken: string | null = null;
let inMemoryFallbackDeviceId: string | null = null;

function generateCryptographicDeviceSuffix(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Array.from({ length: 16 }, () =>
    Math.floor(Math.random() * 36).toString(36)
  ).join('');
}

export function getOrCreateWorkstationDeviceId(): string {
  if (typeof window === 'undefined') return 'srv_workstation_node';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const created = `vecl_dev_${generateCryptographicDeviceSuffix()}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    // Generate an ephemeral cryptographically random per-session device ID instead of a static fallback
    if (!inMemoryFallbackDeviceId) {
      inMemoryFallbackDeviceId = `vecl_dev_${generateCryptographicDeviceSuffix()}`;
    }
    return inMemoryFallbackDeviceId;
  }
}

let inMemoryWorkstationFingerprint: string | null = null;
let inMemoryFingerprintPromise: Promise<string> | null = null;

function collectCanvasFingerprintSnippet(): string {
  if (typeof document === 'undefined') return 'no_dom';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 220;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no_2d';
    ctx.textBaseline = 'top';
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#10243d';
    ctx.fillRect(0, 0, 220, 48);
    ctx.fillStyle = '#19c8f5';
    ctx.fillText('RMATI-VECL-ECU-FP', 4, 6);
    ctx.strokeStyle = '#ffb020';
    ctx.beginPath();
    ctx.arc(180, 24, 14, 0, Math.PI * 1.5);
    ctx.stroke();
    return canvas.toDataURL().slice(-64);
  } catch {
    return 'canvas_err';
  }
}

function collectWebGlRendererSnippet(): string {
  if (typeof document === 'undefined') return 'no_dom';
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return 'no_webgl';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
      const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      return `${vendor}|${renderer}`;
    }
    return `${String(gl.getParameter(gl.VENDOR) || '')}|${String(gl.getParameter(gl.RENDERER) || '')}`;
  } catch {
    return 'webgl_err';
  }
}

function collectAudioHardwareSnippet(): string {
  if (typeof window === 'undefined') return 'no_dom';
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return 'no_audio';
    const ctx = new AudioCtx();
    const info = `${ctx.sampleRate}|${ctx.destination?.maxChannelCount ?? 0}`;
    void ctx.close().catch(() => {});
    return info;
  } catch {
    return 'audio_err';
  }
}

function deterministicHexFallback64(input: string): string {
  // Deterministic 256-bit (64 hex chars) pure-JS digest fallback when crypto.subtle is unavailable
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5];
  const state = [...seeds];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    for (let s = 0; s < state.length; s++) {
      state[s] = Math.imul(state[s] ^ (code + i + s * 31), 0x01000193) >>> 0;
    }
  }
  return state.map((v) => v.toString(16).padStart(8, '0')).join('');
}

async function computeWorkstationFingerprintInternal(): Promise<string> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return '';
  }
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();
  const navAny = navigator as Navigator & { deviceMemory?: number };
  const screenInfo =
    typeof window.screen !== 'undefined'
      ? `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}@${window.devicePixelRatio || 1}`
      : 'no_screen';
  const signals = [
    navigator.platform || '',
    String(navigator.hardwareConcurrency || ''),
    String(navAny.deviceMemory || ''),
    String(navigator.maxTouchPoints || 0),
    screenInfo,
    tz,
    Array.isArray(navigator.languages) ? navigator.languages.join(',') : navigator.language || '',
    collectWebGlRendererSnippet(),
    collectCanvasFingerprintSnippet(),
    collectAudioHardwareSnippet(),
  ].join('||');

  try {
    if (globalThis.crypto?.subtle && typeof TextEncoder !== 'undefined') {
      const encoded = new TextEncoder().encode(`vecl:client-fp:v1:${signals}`);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      return `vecl_fp_v1_${hex}`;
    }
  } catch {
    // Fall through to deterministic digest fallback
  }
  return `vecl_fp_v1_${deterministicHexFallback64(`vecl:client-fp:v1:${signals}`)}`;
}

/**
 * Computes and caches a deterministic non-PII workstation hardware/browser fingerprint
 * that persists across localStorage resets and Incognito/private windows on the same device.
 */
export async function getOrCreateWorkstationFingerprint(): Promise<string> {
  if (typeof window === 'undefined') return '';
  if (inMemoryWorkstationFingerprint) {
    return inMemoryWorkstationFingerprint;
  }
  if (!inMemoryFingerprintPromise) {
    inMemoryFingerprintPromise = computeWorkstationFingerprintInternal()
      .then((fp) => {
        if (fp) {
          inMemoryWorkstationFingerprint = fp;
        }
        return fp;
      })
      .finally(() => {
        inMemoryFingerprintPromise = null;
      });
  }
  return inMemoryFingerprintPromise;
}

export function getDefaultWorkstationLabel(): string {
  if (typeof navigator === 'undefined') return 'Virtual ECU Bench Workstation';
  const platform = navigator.platform || 'Workstation';
  return `Bench Terminal (${platform})`;
}

export function saveOfflineLeaseToken(token: string | null): void {
  inMemoryOfflineLeaseToken = token && token.trim() ? token.trim() : null;
  if (typeof window === 'undefined') return;
  try {
    // Purge any legacy persisted lease token from localStorage
    window.localStorage.removeItem(LEGACY_LEASE_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function getSavedOfflineLeaseToken(): string | null {
  return inMemoryOfflineLeaseToken;
}

async function buildAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const { getClientBearerToken } = await import('./trialPinClientService');
  const token = await getClientBearerToken(forceRefresh);
  if (!token) {
    throw new Error('Authentication required. Sign in with Google or enter an active 8-digit PIN.');
  }
  return {
    Authorization: `Bearer ${token}`,
    'X-VECL-Device-Id': getOrCreateWorkstationDeviceId(),
  };
}

async function authenticatedLicenseFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  let headers = await buildAuthHeaders(false);
  let res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers || {}),
    },
  });

  // If 401 occurs (token expired or audience mismatch), retry once with forced token refresh
  if (res.status === 401) {
    try {
      headers = await buildAuthHeaders(true);
      res = await fetch(url, {
        ...options,
        headers: {
          ...headers,
          ...(options.headers || {}),
        },
      });
    } catch {
      // Continue to error extraction
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `License service error (${res.status})`);
  }
  return data as T;
}

export async function fetchUserLicenseStatus(forceRefresh = false): Promise<{
  isAdmin: boolean;
  hasLicense: boolean;
  status: LicenseStatus | 'ADMIN_BYPASS' | 'UNLICENSED';
  license: ClientLicenseRecord | null;
  deviceRegistered: boolean;
  leaseToken: string | null;
}> {
  if (forceRefresh) {
    await buildAuthHeaders(true).catch(() => {});
  }
  const deviceId = getOrCreateWorkstationDeviceId();
  const data = await authenticatedLicenseFetch<{
    isAdmin: boolean;
    hasLicense: boolean;
    status: LicenseStatus | 'ADMIN_BYPASS' | 'UNLICENSED';
    license: ClientLicenseRecord | null;
    deviceRegistered: boolean;
    leaseToken: string | null;
  }>('/api/autoelectric/license/status', {
    method: 'GET',
    headers: { 'X-VECL-Device-Id': deviceId },
  });

  if (data.leaseToken) {
    saveOfflineLeaseToken(data.leaseToken);
  }
  return data;
}

export async function redeemLicenseCodeClient(rawCode: string, deviceLabel?: string) {
  const deviceId = getOrCreateWorkstationDeviceId();
  const data = await authenticatedLicenseFetch<{
    status: 'SUCCESS';
    newlyActivated: boolean;
    licenseStatus: LicenseStatus;
    license: ClientLicenseRecord;
    leaseToken: string;
  }>('/api/autoelectric/license/redeem', {
    method: 'POST',
    body: JSON.stringify({
      code: rawCode.trim(),
      deviceId,
      deviceLabel: deviceLabel || getDefaultWorkstationLabel(),
    }),
  });

  if (data.leaseToken) {
    saveOfflineLeaseToken(data.leaseToken);
  }
  return data;
}

async function masterPinAdminLicenseFetch<T>(
  url: string,
  masterPin: string,
  options: RequestInit = {}
): Promise<T> {
  const cleanPin = masterPin.trim();
  if (!cleanPin) {
    throw new Error('Master Admin PIN is required for license administrator operations.');
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Pin': cleanPin,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `License admin service error (${res.status})`);
  }
  return data as T;
}

export async function fetchAdminLicensesList(masterPin = ''): Promise<{
  adminUid: string;
  licenses: ClientLicenseRecord[];
}> {
  return masterPinAdminLicenseFetch<{
    adminUid: string;
    licenses: ClientLicenseRecord[];
  }>('/api/autoelectric/license/admin/list', masterPin, {
    method: 'GET',
  });
}

export async function generateAdminLicenseCode(
  params: {
    plan: LicenseDurationPlan;
    customDays?: number;
    unusedExpiryDays?: number;
    notes?: string;
  },
  masterPin = ''
): Promise<{
  plainCode: string;
  license: ClientLicenseRecord;
}> {
  return masterPinAdminLicenseFetch<{
    plainCode: string;
    license: ClientLicenseRecord;
  }>('/api/autoelectric/license/admin/generate', masterPin, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function extendAdminLicense(
  licenseId: string,
  additionalDays: number,
  masterPin = ''
) {
  return masterPinAdminLicenseFetch('/api/autoelectric/license/admin/extend', masterPin, {
    method: 'POST',
    body: JSON.stringify({ licenseId, additionalDays }),
  });
}

export async function resetAdminLicenseDevices(licenseId: string, masterPin = '') {
  return masterPinAdminLicenseFetch('/api/autoelectric/license/admin/reset-devices', masterPin, {
    method: 'POST',
    body: JSON.stringify({ licenseId }),
  });
}

export async function setAdminLicenseRevocation(
  licenseId: string,
  revoked: boolean,
  reason?: string,
  masterPin = ''
) {
  return masterPinAdminLicenseFetch('/api/autoelectric/license/admin/revoke', masterPin, {
    method: 'POST',
    body: JSON.stringify({ licenseId, revoked, reason }),
  });
}
