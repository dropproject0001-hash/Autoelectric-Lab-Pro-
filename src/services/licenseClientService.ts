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
