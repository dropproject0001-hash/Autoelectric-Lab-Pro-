/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  getDefaultWorkstationLabel,
  getOrCreateWorkstationDeviceId,
} from './licenseClientService';
import { firebaseAuth } from '../lib/firebase';
import {
  fetchRegistryVaultFromFirestore,
  getCachedRegistryVaultToken,
  loadPersistedAdminSessionToken,
  loadPersistedRegistryVaultToken,
  loadPersistedTrialSessionToken,
  savePersistedAdminSessionToken,
  savePersistedRegistryVaultToken,
  savePersistedTrialSessionToken,
} from './trialFirestoreSyncService';

export type TrialDurationHours = 3 | 4 | 5 | 6 | 720 | 2160 | 4320 | 8760;
export type TrialPinStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED';

export const TRIAL_DURATION_PRESETS: ReadonlyArray<{
  hours: TrialDurationHours;
  shortLabel: string;
  fullLabel: string;
  group: 'SHORT' | 'EXTENDED';
}> = [
  { hours: 3, shortLabel: '3h', fullLabel: '3 Hours', group: 'SHORT' },
  { hours: 4, shortLabel: '4h', fullLabel: '4 Hours', group: 'SHORT' },
  { hours: 5, shortLabel: '5h', fullLabel: '5 Hours', group: 'SHORT' },
  { hours: 6, shortLabel: '6h', fullLabel: '6 Hours', group: 'SHORT' },
  { hours: 720, shortLabel: '30d', fullLabel: '30 Days', group: 'EXTENDED' },
  { hours: 2160, shortLabel: '3m', fullLabel: '3 Months', group: 'EXTENDED' },
  { hours: 4320, shortLabel: '6m', fullLabel: '6 Months', group: 'EXTENDED' },
  { hours: 8760, shortLabel: '1y', fullLabel: '1 Year', group: 'EXTENDED' },
];

export function formatTrialDurationLabel(
  durationHours: number,
  style: 'short' | 'full' = 'short'
): string {
  const match = TRIAL_DURATION_PRESETS.find((preset) => preset.hours === durationHours);
  if (match) {
    return style === 'short' ? match.shortLabel : match.fullLabel;
  }
  return style === 'short' ? `${durationHours}h` : `${durationHours} Hours`;
}
export type TrialAuditEventType =
  | 'GENERATED'
  | 'ACTIVATED'
  | 'DEVICE_BIND'
  | 'REVERIFIED'
  | 'DEVICE_RESET'
  | 'REVOKED'
  | 'RESTORED'
  | 'IMPORTED';

export interface PublicTrialDeviceUsage {
  maskedDeviceId: string;
  deviceLabel: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
  activationCount: number;
  isCurrentlyBound: boolean;
}

export interface ClientTrialAuditEvent {
  eventId: string;
  timestampMs: number;
  eventType: TrialAuditEventType;
  trialId: string;
  maskedPin: string;
  durationHours: TrialDurationHours;
  actor: string;
  deviceLabel: string | null;
  maskedDeviceId: string | null;
  detail: string;
}

export interface AdminTrialAuditSummary {
  totalPins: number;
  activePins: number;
  unusedPins: number;
  expiredPins: number;
  revokedPins: number;
  expiringSoonPins: number;
  totalUniqueDevicesUsed: number;
  totalActivations: number;
}

export interface ClientTrialPinRecord {
  trialId: string;
  maskedPin: string;
  durationHours: TrialDurationHours;
  maxDevices: 1;
  unusedExpiryHours: number;
  createdAtMs: number;
  unusedExpiresAtMs: number;
  activatedAtMs: number | null;
  expiresAtMs: number | null;
  revokedAtMs: number | null;
  revokeReason: string | null;
  boundDeviceId: string | null;
  boundDeviceLabel: string | null;
  lastSeenAtMs: number | null;
  notes: string;
  status: TrialPinStatus;
  remainingSeconds: number | null;
  totalDevicesUsed: number;
  totalActivations: number;
  usageHistory: PublicTrialDeviceUsage[];
}

export interface TrialDeviceStatusResponse {
  status: 'SUCCESS';
  accessState: 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'TRIAL_REVOKED' | 'UNLICENSED';
  hasAccess: boolean;
  trial: ClientTrialPinRecord | null;
  trialToken: string | null;
  registryVaultToken?: string | null;
  serverNowMs: number;
}

export interface AdminPinConfigStatus {
  masterEnvConfigured: boolean;
  adminClaimed: boolean;
  setupEnabled: boolean;
  pinInitialized: boolean;
  strictMode?: boolean;
  envPinPolicyError?: 'ADMIN_ENV_PIN_TOO_WEAK' | 'LICENSE_HMAC_SECRET_MISSING_OR_WEAK' | null;
}

// Keep signed trial & admin tokens strictly in JS memory (never localStorage/sessionStorage)
let inMemoryTrialToken: string | null = null;
let inMemoryAdminToken: string | null = null;

type TrialLockListener = (code: string, message: string) => void;
const trialLockListeners = new Set<TrialLockListener>();

type AdminSessionListener = (unlocked: boolean) => void;
const adminSessionListeners = new Set<AdminSessionListener>();

export function subscribeTrialLockEvents(listener: TrialLockListener): () => void {
  trialLockListeners.add(listener);
  return () => {
    trialLockListeners.delete(listener);
  };
}

export function subscribeAdminSessionChanges(listener: AdminSessionListener): () => void {
  adminSessionListeners.add(listener);
  return () => {
    adminSessionListeners.delete(listener);
  };
}

function notifyAdminSessionChanged(unlocked: boolean): void {
  for (const listener of adminSessionListeners) {
    try {
      listener(unlocked);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function notifyTrialLockedFromServer(code: string, message: string): void {
  if (code === 'TRIAL_EXPIRED' || code === 'TRIAL_REVOKED') {
    inMemoryTrialToken = null;
    void savePersistedTrialSessionToken(null);
  }
  for (const listener of trialLockListeners) {
    try {
      listener(code, message);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getActiveTrialToken(): string | null {
  return inMemoryTrialToken;
}

export function setActiveTrialToken(token: string | null): void {
  const next = token && token.trim() ? token.trim() : null;
  inMemoryTrialToken = next;
  void savePersistedTrialSessionToken(next);
}

export function getAdminPinToken(): string | null {
  return inMemoryAdminToken;
}

export function setAdminPinToken(token: string | null): void {
  const prev = inMemoryAdminToken;
  const next = token && token.trim() ? token.trim() : null;
  inMemoryAdminToken = next;
  void savePersistedAdminSessionToken(next);
  if (Boolean(prev) !== Boolean(next)) {
    notifyAdminSessionChanged(Boolean(next));
  }
}

export async function getClientBearerToken(forceRefresh = false): Promise<string | null> {
  if (!inMemoryTrialToken) {
    const restoredTrial = await loadPersistedTrialSessionToken();
    if (restoredTrial) {
      inMemoryTrialToken = restoredTrial;
    }
  }
  if (inMemoryTrialToken) {
    return inMemoryTrialToken;
  }
  if (!inMemoryAdminToken) {
    const restoredAdmin = await loadPersistedAdminSessionToken();
    if (restoredAdmin) {
      inMemoryAdminToken = restoredAdmin;
    }
  }
  if (inMemoryAdminToken) {
    return inMemoryAdminToken;
  }
  if (firebaseAuth?.currentUser) {
    try {
      return await firebaseAuth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }
  return null;
}

export async function buildUnifiedApiHeaders(
  extra: Record<string, string> = {},
  forceRefresh = false
): Promise<Record<string, string>> {
  const bearer = await getClientBearerToken(forceRefresh);
  const vaultToken = getCachedRegistryVaultToken() || (await loadPersistedRegistryVaultToken());
  return {
    'X-VECL-Device-Id': getOrCreateWorkstationDeviceId(),
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    ...(vaultToken ? { 'X-VECL-Trial-Vault': vaultToken } : {}),
    ...extra,
  };
}

export function inspectAndHandleTrialErrorPayload(
  status: number,
  data: { code?: string; error?: string } | null | undefined
): void {
  if (status === 403 && data?.code && (data.code === 'TRIAL_EXPIRED' || data.code === 'TRIAL_REVOKED')) {
    notifyTrialLockedFromServer(
      data.code,
      data.error || 'Your trial PIN session has expired. AI tools and local exports are locked.'
    );
  }
}

export async function fetchTrialDeviceStatus(): Promise<TrialDeviceStatusResponse> {
  const deviceId = getOrCreateWorkstationDeviceId();
  if (!inMemoryTrialToken) {
    const persistedTrialToken = await loadPersistedTrialSessionToken();
    if (persistedTrialToken) {
      inMemoryTrialToken = persistedTrialToken;
    }
  }
  if (!inMemoryAdminToken) {
    const persistedAdminToken = await loadPersistedAdminSessionToken();
    if (persistedAdminToken) {
      setAdminPinToken(persistedAdminToken);
    }
  }
  const vaultToken = await loadPersistedRegistryVaultToken();

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-VECL-Device-Id': deviceId,
    ...(inMemoryTrialToken ? { Authorization: `Bearer ${inMemoryTrialToken}` } : {}),
    ...(vaultToken ? { 'X-VECL-Trial-Vault': vaultToken } : {}),
  };

  const res = await fetch('/api/autoelectric/trial/status', {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });
  const data = (await res.json().catch(() => ({}))) as Partial<TrialDeviceStatusResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Unable to check trial status (${res.status})`);
  }

  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(
      data.registryVaultToken,
      data.trial ? [data.trial] : undefined
    );
  }

  if (data.hasAccess && data.trialToken) {
    setActiveTrialToken(data.trialToken);
  } else if (
    data.accessState === 'TRIAL_EXPIRED' ||
    data.accessState === 'TRIAL_REVOKED' ||
    data.accessState === 'UNLICENSED'
  ) {
    setActiveTrialToken(null);
  }

  return data as TrialDeviceStatusResponse;
}

export async function redeemTrialPinClient(
  rawPin: string,
  deviceLabel?: string
): Promise<{
  newlyActivated: boolean;
  trial: ClientTrialPinRecord;
  trialToken: string;
  serverNowMs: number;
}> {
  const deviceId = getOrCreateWorkstationDeviceId();
  const vaultToken = await loadPersistedRegistryVaultToken();
  const res = await fetch('/api/autoelectric/trial/redeem', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-VECL-Device-Id': deviceId,
      ...(vaultToken ? { 'X-VECL-Trial-Vault': vaultToken } : {}),
    },
    body: JSON.stringify({
      pin: rawPin.trim(),
      deviceId,
      deviceLabel: (deviceLabel || getDefaultWorkstationLabel()).trim(),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    newlyActivated?: boolean;
    trial?: ClientTrialPinRecord;
    trialToken?: string;
    registryVaultToken?: string | null;
    serverNowMs?: number;
  };

  if (!res.ok || !data.trial || !data.trialToken) {
    throw new Error(data.error || `Trial PIN activation failed (${res.status}).`);
  }

  setActiveTrialToken(data.trialToken);
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial]);
  }
  return {
    newlyActivated: Boolean(data.newlyActivated),
    trial: data.trial,
    trialToken: data.trialToken,
    serverNowMs: typeof data.serverNowMs === 'number' ? data.serverNowMs : Date.now(),
  };
}

export async function registerSelfServiceTrialClient(params: {
  technicianName: string;
  bayLabel?: string;
}): Promise<{
  trial: ClientTrialPinRecord;
  trialToken: string;
  plainPin: string;
  formattedPin: string;
  serverNowMs: number;
}> {
  const deviceId = getOrCreateWorkstationDeviceId();
  const vaultToken = await loadPersistedRegistryVaultToken();
  const res = await fetch('/api/autoelectric/trial/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-VECL-Device-Id': deviceId,
      ...(vaultToken ? { 'X-VECL-Trial-Vault': vaultToken } : {}),
    },
    body: JSON.stringify({
      technicianName: (params.technicianName || '').trim(),
      bayLabel: (params.bayLabel || getDefaultWorkstationLabel()).trim(),
      deviceId,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    trial?: ClientTrialPinRecord;
    trialToken?: string;
    plainPin?: string;
    formattedPin?: string;
    registryVaultToken?: string | null;
    serverNowMs?: number;
  };

  if (!res.ok || !data.trial || !data.trialToken) {
    throw new Error(data.error || `Self-service trial registration failed (${res.status}).`);
  }

  setActiveTrialToken(data.trialToken);
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial]);
  }

  return {
    trial: data.trial,
    trialToken: data.trialToken,
    plainPin: data.plainPin || '',
    formattedPin: data.formattedPin || '',
    serverNowMs: typeof data.serverNowMs === 'number' ? data.serverNowMs : Date.now(),
  };
}

export async function fetchAdminPinConfigStatus(): Promise<AdminPinConfigStatus> {
  const res = await fetch('/api/autoelectric/trial/admin/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminPinConfigStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Unable to load admin configuration (${res.status})`);
  }
  const masterEnvConfigured = Boolean(data.masterEnvConfigured);
  const adminClaimed = Boolean(data.adminClaimed);
  return {
    masterEnvConfigured,
    adminClaimed,
    setupEnabled: Boolean(data.setupEnabled),
    pinInitialized:
      typeof data.pinInitialized === 'boolean'
        ? data.pinInitialized
        : masterEnvConfigured || adminClaimed,
    strictMode: Boolean(data.strictMode),
    envPinPolicyError: data.envPinPolicyError ?? null,
  };
}

export async function setupFirstRunAdminPinClient(masterPin: string): Promise<{
  adminToken: string;
  expiresAtMs: number;
}> {
  const res = await fetch('/api/autoelectric/trial/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ masterPin: masterPin.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    adminToken?: string;
    expiresAtMs?: number;
    error?: string;
  };
  if (!res.ok || !data.adminToken) {
    throw new Error(data.error || `Failed to set up Master Admin PIN (${res.status}).`);
  }
  setAdminPinToken(data.adminToken);
  return {
    adminToken: data.adminToken,
    expiresAtMs: data.expiresAtMs ?? Date.now() + 12 * 3600_000,
  };
}

export async function loginAdminMasterPinClient(masterPin: string): Promise<{
  adminToken: string;
  expiresAtMs: number;
}> {
  const res = await fetch('/api/autoelectric/trial/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ masterPin: masterPin.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    adminToken?: string;
    expiresAtMs?: number;
    error?: string;
  };
  if (!res.ok || !data.adminToken) {
    throw new Error(data.error || `Admin unlock failed (${res.status}).`);
  }
  setAdminPinToken(data.adminToken);
  return {
    adminToken: data.adminToken,
    expiresAtMs: data.expiresAtMs ?? Date.now() + 12 * 3600_000,
  };
}

export async function changeAdminMasterPinClient(
  currentPin: string,
  newPin: string
): Promise<{ adminToken: string; expiresAtMs: number }> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/change-pin', {
    method: 'POST',
    headers,
    body: JSON.stringify({ currentPin: currentPin.trim(), newPin: newPin.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    adminToken?: string;
    expiresAtMs?: number;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.adminToken) {
    if (res.status === 401 && data.code !== 'INVALID_MASTER_PIN') {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Failed to update Master Admin PIN (${res.status}).`);
  }
  setAdminPinToken(data.adminToken);
  return {
    adminToken: data.adminToken,
    expiresAtMs: data.expiresAtMs ?? Date.now() + 12 * 3600_000,
  };
}

export async function logoutAdminSessionClient(): Promise<void> {
  const token = inMemoryAdminToken;
  setAdminPinToken(null);
  if (!token) return;
  try {
    await fetch('/api/autoelectric/trial/admin/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    // Token is already cleared in memory; ignore network offline error on logout
  }
}

async function buildAdminAuthHeaders(): Promise<Record<string, string>> {
  if (!inMemoryAdminToken) {
    const persisted = await loadPersistedAdminSessionToken();
    if (persisted) {
      inMemoryAdminToken = persisted;
    }
  }
  if (inMemoryAdminToken) {
    const cloudVault = await fetchRegistryVaultFromFirestore();
    const localVault = await loadPersistedRegistryVaultToken();
    const vaultToken = cloudVault || localVault;
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${inMemoryAdminToken}`,
      ...(vaultToken ? { 'X-VECL-Trial-Vault': vaultToken } : {}),
    };
  }
  throw new Error('Unlock Administrator Console with the Master Admin PIN first.');
}

export async function fetchAdminTrialPinsList(): Promise<{
  trials: ClientTrialPinRecord[];
  auditLog: ClientTrialAuditEvent[];
  summary: AdminTrialAuditSummary;
  serverNowMs: number;
}> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/list', {
    method: 'GET',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    trials?: ClientTrialPinRecord[];
    auditLog?: ClientTrialAuditEvent[];
    summary?: AdminTrialAuditSummary;
    registryVaultToken?: string | null;
    serverNowMs?: number;
    error?: string;
  };
  if (!res.ok) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to list trial PINs (${res.status}).`);
  }
  const trials = Array.isArray(data.trials) ? data.trials : [];
  const auditLog = Array.isArray(data.auditLog) ? data.auditLog : [];
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, trials);
  }
  const summary: AdminTrialAuditSummary = data.summary ?? {
    totalPins: trials.length,
    activePins: trials.filter((t) => t.status === 'ACTIVE').length,
    unusedPins: trials.filter((t) => t.status === 'UNUSED').length,
    expiredPins: trials.filter((t) => t.status === 'EXPIRED').length,
    revokedPins: trials.filter((t) => t.status === 'REVOKED').length,
    expiringSoonPins: trials.filter(
      (t) =>
        t.status === 'ACTIVE' &&
        t.remainingSeconds !== null &&
        t.remainingSeconds > 0 &&
        t.remainingSeconds < 1800
    ).length,
    totalUniqueDevicesUsed: trials.reduce((acc, t) => acc + (t.totalDevicesUsed ?? 0), 0),
    totalActivations: trials.reduce((acc, t) => acc + (t.totalActivations ?? 0), 0),
  };
  return {
    trials,
    auditLog,
    summary,
    serverNowMs: typeof data.serverNowMs === 'number' ? data.serverNowMs : Date.now(),
  };
}

export async function generateAdminTrialPinClient(params: {
  durationHours: TrialDurationHours;
  unusedExpiryHours?: number;
  notes?: string;
}): Promise<{
  plainPin: string;
  formattedPin: string;
  trial: ClientTrialPinRecord;
}> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    plainPin?: string;
    formattedPin?: string;
    trial?: ClientTrialPinRecord;
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok || !data.plainPin || !data.formattedPin || !data.trial) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Failed to generate trial PIN (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial]);
  }
  return {
    plainPin: data.plainPin,
    formattedPin: data.formattedPin,
    trial: data.trial,
  };
}

export async function revokeAdminTrialPinClient(
  trialId: string,
  revoked: boolean,
  reason?: string
): Promise<ClientTrialPinRecord> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/revoke', {
    method: 'POST',
    headers,
    body: JSON.stringify({ trialId, revoked, reason }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    trial?: ClientTrialPinRecord;
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok || !data.trial) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Failed to update trial PIN status (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial]);
  }
  return data.trial;
}

export async function resetAdminTrialDeviceClient(trialId: string): Promise<ClientTrialPinRecord> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/reset-device', {
    method: 'POST',
    headers,
    body: JSON.stringify({ trialId }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    trial?: ClientTrialPinRecord;
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok || !data.trial) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Failed to reset device binding (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial]);
  }
  return data.trial;
}

export interface ImportTrialAuditCsvResult {
  importedEvents: number;
  skippedDuplicateEvents: number;
  importedTrials: number;
  skippedExistingTrials: number;
  skippedInvalidRows: number;
  trials: ClientTrialPinRecord[];
  auditLog: ClientTrialAuditEvent[];
  summary: AdminTrialAuditSummary;
  serverNowMs: number;
}

export async function importAdminTrialAuditCsv(
  csvContent: string,
  filename?: string
): Promise<ImportTrialAuditCsvResult> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/import', {
    method: 'POST',
    headers,
    body: JSON.stringify({ csvContent, filename }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ImportTrialAuditCsvResult> & {
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Failed to import audit CSV (${res.status}).`);
  }
  const trials = Array.isArray(data.trials) ? data.trials : [];
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, trials);
  }
  return {
    importedEvents: Number(data.importedEvents ?? 0),
    skippedDuplicateEvents: Number(data.skippedDuplicateEvents ?? 0),
    importedTrials: Number(data.importedTrials ?? 0),
    skippedExistingTrials: Number(data.skippedExistingTrials ?? 0),
    skippedInvalidRows: Number(data.skippedInvalidRows ?? 0),
    trials,
    auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
    summary: data.summary ?? {
      totalPins: 0,
      activePins: 0,
      unusedPins: 0,
      expiredPins: 0,
      revokedPins: 0,
      expiringSoonPins: 0,
      totalUniqueDevicesUsed: 0,
      totalActivations: 0,
    },
    serverNowMs: typeof data.serverNowMs === 'number' ? data.serverNowMs : Date.now(),
  };
}

