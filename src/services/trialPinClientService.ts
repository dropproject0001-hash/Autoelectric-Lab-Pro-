/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  getDefaultWorkstationLabel,
  getOrCreateWorkstationDeviceId,
  getOrCreateWorkstationFingerprint,
} from './licenseClientService';
import { firebaseAuth } from '../lib/firebase';
import {
  fetchRegistryVaultFromFirestore,
  loadPersistedFreeTrialClaimHint,
  loadPersistedRegistryVaultToken,
  loadPersistedTrialSessionToken,
  savePersistedAdminSessionToken,
  savePersistedFreeTrialClaimHint,
  savePersistedRegistryVaultToken,
  savePersistedTrialSessionToken,
} from './trialFirestoreSyncService';

const MAX_ADMIN_VAULT_HEADER_BYTES = 8192;

export type TrialDurationHours = 0.5 | 3 | 4 | 5 | 6 | 720 | 2160 | 4320 | 8760;
export type TrialPinStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED';
export type AccountOrigin = 'SELF_SERVICE' | 'STAFF_ISSUED';
export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'PROFESSOR';
export type AssignedStaffRole = 'ADMIN' | 'PROFESSOR';
export type AccountIssuerRole = 'SELF_SERVICE' | StaffRole;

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

/**
 * Staff-issuable duration presets (4 hours to 1 year) for Super Admin, Admin, and Professor.
 */
export const STAFF_DURATION_PRESETS = TRIAL_DURATION_PRESETS.filter((preset) => preset.hours >= 4);

export function formatTrialDurationLabel(
  durationHours: number,
  style: 'short' | 'full' = 'short'
): string {
  if (durationHours === 0.5) {
    return style === 'short' ? '30m' : '30 Minutes';
  }
  const match = TRIAL_DURATION_PRESETS.find((preset) => preset.hours === durationHours);
  if (match) {
    return style === 'short' ? match.shortLabel : match.fullLabel;
  }
  return style === 'short' ? `${durationHours}h` : `${durationHours} Hours`;
}

export function formatStaffRoleLabel(role: AccountIssuerRole | StaffRole | null | undefined): string {
  if (role === 'SUPER_ADMIN') return 'Super Admin';
  if (role === 'ADMIN') return 'Admin';
  if (role === 'PROFESSOR') return 'Professor';
  if (role === 'SELF_SERVICE') return 'Self-Service 30m';
  return 'Staff';
}

export type TrialAuditEventType =
  | 'GENERATED'
  | 'ACTIVATED'
  | 'DEVICE_BIND'
  | 'SESSION_TAKEOVER'
  | 'REVERIFIED'
  | 'DEVICE_RESET'
  | 'DEVICE_TRIAL_MARKED'
  | 'DEVICE_TRIAL_BLOCKED'
  | 'DEVICE_TRIAL_RESET'
  | 'STAFF_CREATED'
  | 'STAFF_PIN_ROTATED'
  | 'STAFF_REVOKED'
  | 'REVOKED'
  | 'RESTORED'
  | 'IMPORTED';

export interface DeviceTrialEligibility {
  hasUsedFreeTrial: boolean;
  claimedAtMs: number | null;
  maskedDeviceId: string | null;
  trialId: string | null;
}

export interface ClientClaimedFreeTrialDevice {
  deviceIdHash: string;
  maskedDeviceId: string;
  deviceLabel: string;
  technicianName: string;
  trialId: string;
  claimedAtMs: number;
}

export interface ClientStaffIssuerRecord {
  staffId: string;
  displayName: string;
  role: AssignedStaffRole;
  email: string | null;
  status: 'ACTIVE' | 'REVOKED';
  createdBy: string;
  createdAtMs: number;
  revokedAtMs: number | null;
  revokeReason: string | null;
  lastLoginAtMs: number | null;
  issuedCount: number;
}

export interface AdminSessionProfile {
  role: StaffRole;
  staffId: string | null;
  displayName: string;
  email: string | null;
}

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
  markedFreeTrialDevices?: number;
  activeStaffIssuers?: number;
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
  accountOrigin?: AccountOrigin;
  issuedByRole?: AccountIssuerRole;
  issuedByActor?: string;
  allowDeviceSwitch?: boolean;
  sessionVersion?: number;
  lastTakeoverFromLabel?: string | null;
  lastTakeoverAtMs?: number | null;
}

export interface TrialDeviceStatusResponse {
  status: 'SUCCESS';
  accessState: 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'TRIAL_REVOKED' | 'SESSION_REPLACED' | 'UNLICENSED';
  hasAccess: boolean;
  trial: ClientTrialPinRecord | null;
  trialToken: string | null;
  replacedByDeviceLabel?: string | null;
  deviceTrialEligibility?: DeviceTrialEligibility;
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

export class TrialRegistrationError extends Error {
  code: string;
  deviceTrialEligibility?: DeviceTrialEligibility;

  constructor(message: string, code: string, deviceTrialEligibility?: DeviceTrialEligibility) {
    super(message);
    this.name = 'TrialRegistrationError';
    this.code = code;
    this.deviceTrialEligibility = deviceTrialEligibility;
  }
}

const LOCAL_FREE_TRIAL_HINT_KEY = 'vecl_free_trial_claimed_v1';

function parseFreeTrialHintJson(raw: string | null): DeviceTrialEligibility | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DeviceTrialEligibility>;
    if (!parsed.hasUsedFreeTrial) return null;
    return {
      hasUsedFreeTrial: true,
      claimedAtMs: typeof parsed.claimedAtMs === 'number' ? parsed.claimedAtMs : null,
      maskedDeviceId: typeof parsed.maskedDeviceId === 'string' ? parsed.maskedDeviceId : null,
      trialId: typeof parsed.trialId === 'string' ? parsed.trialId : null,
    };
  } catch {
    return null;
  }
}

export function readLocalFreeTrialHint(): DeviceTrialEligibility | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return parseFreeTrialHintJson(window.localStorage.getItem(LOCAL_FREE_TRIAL_HINT_KEY));
  } catch {
    return null;
  }
}

export async function readDurableFreeTrialHint(): Promise<DeviceTrialEligibility | null> {
  const local = readLocalFreeTrialHint();
  if (local) return local;
  const fromIdb = await loadPersistedFreeTrialClaimHint();
  const parsed = parseFreeTrialHintJson(fromIdb);
  if (parsed && typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(LOCAL_FREE_TRIAL_HINT_KEY, JSON.stringify(parsed));
    } catch {
      // Ignore storage access errors
    }
  }
  return parsed;
}

export function syncLocalFreeTrialHint(eligibility: DeviceTrialEligibility | undefined | null): void {
  if (!eligibility) return;
  const serialized = eligibility.hasUsedFreeTrial ? JSON.stringify(eligibility) : null;
  void savePersistedFreeTrialClaimHint(serialized);
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (serialized) {
      window.localStorage.setItem(LOCAL_FREE_TRIAL_HINT_KEY, serialized);
    } else {
      window.localStorage.removeItem(LOCAL_FREE_TRIAL_HINT_KEY);
    }
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

// Keep signed trial & admin tokens strictly in JS memory (never localStorage/sessionStorage)
let inMemoryTrialToken: string | null = null;
let inMemoryAdminToken: string | null = null;
let inMemoryAdminProfile: AdminSessionProfile | null = null;

type TrialLockListener = (
  code: string,
  message: string,
  meta?: { replacedByDeviceLabel?: string | null }
) => void;
const trialLockListeners = new Set<TrialLockListener>();

type AdminSessionListener = (unlocked: boolean, profile: AdminSessionProfile | null) => void;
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
      listener(unlocked, unlocked ? inMemoryAdminProfile : null);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function notifyTrialLockedFromServer(
  code: string,
  message: string,
  meta?: { replacedByDeviceLabel?: string | null }
): void {
  if (code === 'TRIAL_EXPIRED' || code === 'TRIAL_REVOKED' || code === 'SESSION_REPLACED') {
    inMemoryTrialToken = null;
    void savePersistedTrialSessionToken(null);
  }
  for (const listener of trialLockListeners) {
    try {
      listener(code, message, meta);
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

export function getAdminSessionProfile(): AdminSessionProfile | null {
  return inMemoryAdminProfile;
}

export function setAdminPinToken(
  token: string | null,
  profile?: AdminSessionProfile | null
): void {
  const prev = inMemoryAdminToken;
  const next = token && token.trim() ? token.trim() : null;
  inMemoryAdminToken = next;
  if (!next) {
    inMemoryAdminProfile = null;
  } else if (profile) {
    inMemoryAdminProfile = profile;
  } else if (!inMemoryAdminProfile) {
    inMemoryAdminProfile = {
      role: 'SUPER_ADMIN',
      staffId: null,
      displayName: 'Super Admin',
      email: null,
    };
  }
  // Never persist Master Admin / Staff session tokens in IndexedDB/browser storage
  void savePersistedAdminSessionToken(null);
  if (Boolean(prev) !== Boolean(next) || (next && profile)) {
    notifyAdminSessionChanged(Boolean(next));
  }
}

export async function getClientBearerToken(forceRefresh = false): Promise<string | null> {
  if (inMemoryAdminToken) {
    return inMemoryAdminToken;
  }
  if (!inMemoryTrialToken) {
    const restoredTrial = await loadPersistedTrialSessionToken();
    if (restoredTrial) {
      inMemoryTrialToken = restoredTrial;
    }
  }
  if (inMemoryTrialToken) {
    return inMemoryTrialToken;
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
  const [bearer, fingerprint] = await Promise.all([
    getClientBearerToken(forceRefresh),
    getOrCreateWorkstationFingerprint(),
  ]);
  return {
    'X-VECL-Device-Id': getOrCreateWorkstationDeviceId(),
    ...(fingerprint ? { 'X-VECL-Device-Fingerprint': fingerprint } : {}),
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    ...extra,
  };
}

export function inspectAndHandleTrialErrorPayload(
  status: number,
  data: { code?: string; error?: string; replacedByDeviceLabel?: string | null } | null | undefined
): void {
  if (!data?.code) return;
  if (
    (status === 401 || status === 403) &&
    data.code === 'SESSION_REPLACED'
  ) {
    notifyTrialLockedFromServer(
      'SESSION_REPLACED',
      data.error ||
        (data.replacedByDeviceLabel
          ? `Session ended: this account was signed in on ${data.replacedByDeviceLabel}.`
          : 'Session ended: this account was signed in on another device.'),
      { replacedByDeviceLabel: data.replacedByDeviceLabel ?? null }
    );
    return;
  }
  if (status === 403 && (data.code === 'TRIAL_EXPIRED' || data.code === 'TRIAL_REVOKED')) {
    notifyTrialLockedFromServer(
      data.code,
      data.error || 'Your trial PIN session has expired. AI tools and local exports are locked.'
    );
  }
}

export async function fetchTrialDeviceStatus(): Promise<TrialDeviceStatusResponse> {
  const deviceId = getOrCreateWorkstationDeviceId();
  const [fingerprint, persistedTrialToken] = await Promise.all([
    getOrCreateWorkstationFingerprint(),
    inMemoryTrialToken ? Promise.resolve(inMemoryTrialToken) : loadPersistedTrialSessionToken(),
  ]);
  if (!inMemoryTrialToken && persistedTrialToken) {
    inMemoryTrialToken = persistedTrialToken;
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-VECL-Device-Id': deviceId,
    ...(fingerprint ? { 'X-VECL-Device-Fingerprint': fingerprint } : {}),
    ...(inMemoryTrialToken ? { Authorization: `Bearer ${inMemoryTrialToken}` } : {}),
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

  if (data.deviceTrialEligibility) {
    syncLocalFreeTrialHint(data.deviceTrialEligibility);
  }

  if (data.hasAccess && data.trialToken) {
    setActiveTrialToken(data.trialToken);
  } else if (
    data.accessState === 'TRIAL_EXPIRED' ||
    data.accessState === 'TRIAL_REVOKED' ||
    data.accessState === 'SESSION_REPLACED' ||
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
  tookOverFromLabel: string | null;
  trial: ClientTrialPinRecord;
  trialToken: string;
  serverNowMs: number;
}> {
  const deviceId = getOrCreateWorkstationDeviceId();
  const res = await fetch('/api/autoelectric/trial/redeem', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-VECL-Device-Id': deviceId,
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
    tookOverFromLabel?: string | null;
    trial?: ClientTrialPinRecord;
    trialToken?: string;
    serverNowMs?: number;
  };

  if (!res.ok || !data.trial || !data.trialToken) {
    throw new Error(data.error || `Access PIN activation failed (${res.status}).`);
  }

  setActiveTrialToken(data.trialToken);
  return {
    newlyActivated: Boolean(data.newlyActivated),
    tookOverFromLabel: typeof data.tookOverFromLabel === 'string' ? data.tookOverFromLabel : null,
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
  deviceTrialEligibility?: DeviceTrialEligibility;
  serverNowMs: number;
}> {
  const deviceId = getOrCreateWorkstationDeviceId();
  const deviceFingerprint = await getOrCreateWorkstationFingerprint();
  const res = await fetch('/api/autoelectric/trial/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-VECL-Device-Id': deviceId,
      ...(deviceFingerprint ? { 'X-VECL-Device-Fingerprint': deviceFingerprint } : {}),
    },
    body: JSON.stringify({
      technicianName: (params.technicianName || '').trim(),
      bayLabel: (params.bayLabel || getDefaultWorkstationLabel()).trim(),
      deviceId,
      ...(deviceFingerprint ? { deviceFingerprint } : {}),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    trial?: ClientTrialPinRecord;
    trialToken?: string;
    plainPin?: string;
    formattedPin?: string;
    deviceTrialEligibility?: DeviceTrialEligibility;
    serverNowMs?: number;
  };

  if (data.deviceTrialEligibility) {
    syncLocalFreeTrialHint(data.deviceTrialEligibility);
  }

  if (!res.ok || !data.trial || !data.trialToken) {
    throw new TrialRegistrationError(
      data.error || `Self-service trial registration failed (${res.status}).`,
      data.code || 'TRIAL_REGISTRATION_FAILED',
      data.deviceTrialEligibility
    );
  }

  setActiveTrialToken(data.trialToken);

  return {
    trial: data.trial,
    trialToken: data.trialToken,
    plainPin: data.plainPin || '',
    formattedPin: data.formattedPin || '',
    deviceTrialEligibility: data.deviceTrialEligibility,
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
  profile: AdminSessionProfile;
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
  const profile: AdminSessionProfile = {
    role: 'SUPER_ADMIN',
    staffId: null,
    displayName: 'Super Admin',
    email: null,
  };
  setAdminPinToken(data.adminToken, profile);
  return {
    adminToken: data.adminToken,
    expiresAtMs: data.expiresAtMs ?? Date.now() + 12 * 3600_000,
    profile,
  };
}

export async function loginAdminMasterPinClient(masterPin: string): Promise<{
  adminToken: string;
  expiresAtMs: number;
  profile: AdminSessionProfile;
}> {
  const res = await fetch('/api/autoelectric/trial/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ masterPin: masterPin.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    adminToken?: string;
    expiresAtMs?: number;
    role?: StaffRole;
    staffId?: string | null;
    displayName?: string;
    email?: string | null;
    error?: string;
  };
  if (!res.ok || !data.adminToken) {
    throw new Error(data.error || `Staff / Admin unlock failed (${res.status}).`);
  }
  const role: StaffRole = data.role ?? 'SUPER_ADMIN';
  const profile: AdminSessionProfile = {
    role,
    staffId: data.staffId ?? null,
    displayName: data.displayName || formatStaffRoleLabel(role),
    email: data.email ?? null,
  };
  setAdminPinToken(data.adminToken, profile);
  return {
    adminToken: data.adminToken,
    expiresAtMs: data.expiresAtMs ?? Date.now() + 12 * 3600_000,
    profile,
  };
}

export async function loginAdminWithGoogleClient(): Promise<{
  adminToken: string;
  expiresAtMs: number;
  profile: AdminSessionProfile;
}> {
  const user = firebaseAuth?.currentUser;
  if (!user) {
    throw new Error('Sign in with your Google account first to unlock your assigned staff role.');
  }
  const idToken = await user.getIdToken(true);
  const res = await fetch('/api/autoelectric/trial/admin/google-login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as {
    adminToken?: string;
    expiresAtMs?: number;
    role?: StaffRole;
    staffId?: string | null;
    displayName?: string;
    email?: string | null;
    error?: string;
  };
  if (!res.ok || !data.adminToken) {
    throw new Error(
      data.error ||
        `Google staff authentication failed (${res.status}).`
    );
  }
  const role: StaffRole = data.role ?? 'ADMIN';
  const profile: AdminSessionProfile = {
    role,
    staffId: data.staffId ?? null,
    displayName: data.displayName || formatStaffRoleLabel(role),
    email: data.email ?? user.email ?? null,
  };
  setAdminPinToken(data.adminToken, profile);
  return {
    adminToken: data.adminToken,
    expiresAtMs: data.expiresAtMs ?? Date.now() + 12 * 3600_000,
    profile,
  };
}

export async function fetchAdminSessionProfileClient(): Promise<AdminSessionProfile> {
  const headers = await buildAdminAuthHeaders({ includeVaultHeader: false });
  const res = await fetch('/api/autoelectric/trial/admin/me', {
    method: 'GET',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    role?: StaffRole;
    staffId?: string | null;
    displayName?: string;
    email?: string | null;
    error?: string;
  };
  if (!res.ok) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to verify staff session (${res.status}).`);
  }
  const role: StaffRole = data.role ?? 'SUPER_ADMIN';
  const profile: AdminSessionProfile = {
    role,
    staffId: data.staffId ?? null,
    displayName: data.displayName || formatStaffRoleLabel(role),
    email: data.email ?? null,
  };
  if (inMemoryAdminToken) {
    setAdminPinToken(inMemoryAdminToken, profile);
  }
  return profile;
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
  setAdminPinToken(data.adminToken, inMemoryAdminProfile ?? {
    role: 'SUPER_ADMIN',
    staffId: null,
    displayName: 'Super Admin',
    email: null,
  });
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

async function resolveAdminVaultToken(): Promise<string | null> {
  const cloudVault = await fetchRegistryVaultFromFirestore();
  if (cloudVault) return cloudVault;
  return loadPersistedRegistryVaultToken();
}

async function buildAdminAuthHeaders(options?: { includeVaultHeader?: boolean }): Promise<Record<string, string>> {
  if (!inMemoryAdminToken) {
    throw new Error('Unlock the Staff & Admin Console first.');
  }
  const includeVaultHeader = options?.includeVaultHeader !== false;
  let vaultHeader: Record<string, string> = {};
  if (includeVaultHeader) {
    const vaultToken = await resolveAdminVaultToken();
    // Cap header size to 8 KB to prevent HTTP 431 Request Header Fields Too Large on Node/Vercel.
    if (vaultToken && vaultToken.length <= MAX_ADMIN_VAULT_HEADER_BYTES) {
      vaultHeader = { 'X-VECL-Trial-Vault': vaultToken };
    }
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${inMemoryAdminToken}`,
    ...vaultHeader,
  };
}

export async function fetchAdminTrialPinsList(): Promise<{
  role: StaffRole;
  displayName: string;
  trials: ClientTrialPinRecord[];
  auditLog: ClientTrialAuditEvent[];
  summary: AdminTrialAuditSummary;
  staffIssuers: ClientStaffIssuerRecord[];
  claimedFreeTrialDevices: ClientClaimedFreeTrialDevice[];
  serverNowMs: number;
}> {
  const vaultToken = await resolveAdminVaultToken();
  const useBodySync = Boolean(vaultToken && vaultToken.length > MAX_ADMIN_VAULT_HEADER_BYTES);
  const headers = await buildAdminAuthHeaders({ includeVaultHeader: !useBodySync });
  const res = useBodySync
    ? await fetch('/api/autoelectric/trial/admin/sync-vault', {
        method: 'POST',
        headers,
        body: JSON.stringify({ registryVaultToken: vaultToken }),
      })
    : await fetch('/api/autoelectric/trial/admin/list', {
        method: 'GET',
        headers,
      });
  const data = (await res.json().catch(() => ({}))) as {
    role?: StaffRole;
    displayName?: string;
    trials?: ClientTrialPinRecord[];
    auditLog?: ClientTrialAuditEvent[];
    summary?: AdminTrialAuditSummary;
    staffIssuers?: ClientStaffIssuerRecord[];
    claimedFreeTrialDevices?: ClientClaimedFreeTrialDevice[];
    registryVaultToken?: string | null;
    serverNowMs?: number;
    error?: string;
  };
  if (!res.ok) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to list access PINs (${res.status}).`);
  }
  const trials = Array.isArray(data.trials) ? data.trials : [];
  const auditLog = Array.isArray(data.auditLog) ? data.auditLog : [];
  const staffIssuers = Array.isArray(data.staffIssuers) ? data.staffIssuers : [];
  const claimedFreeTrialDevices = Array.isArray(data.claimedFreeTrialDevices)
    ? data.claimedFreeTrialDevices
    : [];
  const role: StaffRole = data.role ?? inMemoryAdminProfile?.role ?? 'SUPER_ADMIN';
  const displayName = data.displayName || inMemoryAdminProfile?.displayName || formatStaffRoleLabel(role);

  if (inMemoryAdminToken) {
    inMemoryAdminProfile = {
      role,
      staffId: inMemoryAdminProfile?.staffId ?? null,
      displayName,
      email: inMemoryAdminProfile?.email ?? null,
    };
  }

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
    markedFreeTrialDevices: claimedFreeTrialDevices.length,
    activeStaffIssuers: staffIssuers.filter((s) => s.status === 'ACTIVE').length,
  };
  return {
    role,
    displayName,
    trials,
    auditLog,
    summary,
    staffIssuers,
    claimedFreeTrialDevices,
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
    throw new Error(data.error || `Failed to generate access PIN (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial], { partial: true });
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
    throw new Error(data.error || `Failed to update access PIN status (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial], { partial: true });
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
    void savePersistedRegistryVaultToken(data.registryVaultToken, [data.trial], { partial: true });
  }
  return data.trial;
}

// ============================================================================
// SUPER ADMIN: STAFF ISSUER MANAGEMENT (ADMIN & PROFESSOR ROLES)
// ============================================================================

export async function createStaffIssuerClient(params: {
  displayName: string;
  role: AssignedStaffRole;
  email?: string;
  customPin?: string;
}): Promise<{
  staff: ClientStaffIssuerRecord;
  plainStaffPin: string;
  formattedStaffPin: string;
  staffIssuers: ClientStaffIssuerRecord[];
}> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/staff/create', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      displayName: params.displayName.trim(),
      role: params.role,
      email: params.email?.trim() || undefined,
      customPin: params.customPin?.trim() || undefined,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    staff?: ClientStaffIssuerRecord;
    plainStaffPin?: string;
    formattedStaffPin?: string;
    staffIssuers?: ClientStaffIssuerRecord[];
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok || !data.staff || !data.plainStaffPin || !data.formattedStaffPin) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to assign staff account (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [], { partial: true });
  }
  return {
    staff: data.staff,
    plainStaffPin: data.plainStaffPin,
    formattedStaffPin: data.formattedStaffPin,
    staffIssuers: Array.isArray(data.staffIssuers) ? data.staffIssuers : [data.staff],
  };
}

export async function rotateStaffIssuerPinClient(
  staffId: string,
  customPin?: string
): Promise<{
  staff: ClientStaffIssuerRecord;
  plainStaffPin: string;
  formattedStaffPin: string;
  staffIssuers: ClientStaffIssuerRecord[];
}> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/staff/rotate-pin', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      staffId,
      customPin: customPin?.trim() || undefined,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    staff?: ClientStaffIssuerRecord;
    plainStaffPin?: string;
    formattedStaffPin?: string;
    staffIssuers?: ClientStaffIssuerRecord[];
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok || !data.staff || !data.plainStaffPin || !data.formattedStaffPin) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to rotate staff PIN (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [], { partial: true });
  }
  return {
    staff: data.staff,
    plainStaffPin: data.plainStaffPin,
    formattedStaffPin: data.formattedStaffPin,
    staffIssuers: Array.isArray(data.staffIssuers) ? data.staffIssuers : [data.staff],
  };
}

export async function setStaffIssuerRevocationClient(
  staffId: string,
  revoked: boolean,
  reason?: string
): Promise<{
  staff: ClientStaffIssuerRecord;
  staffIssuers: ClientStaffIssuerRecord[];
}> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/staff/revoke', {
    method: 'POST',
    headers,
    body: JSON.stringify({ staffId, revoked, reason }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    staff?: ClientStaffIssuerRecord;
    staffIssuers?: ClientStaffIssuerRecord[];
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok || !data.staff) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to update staff status (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [], { partial: true });
  }
  return {
    staff: data.staff,
    staffIssuers: Array.isArray(data.staffIssuers) ? data.staffIssuers : [data.staff],
  };
}

// ============================================================================
// SUPER ADMIN: MARKED FREE-TRIAL DEVICES GOVERNANCE
// ============================================================================

export async function resetClaimedFreeTrialDeviceClient(
  deviceIdHash: string
): Promise<{
  removed: boolean;
  claimedFreeTrialDevices: ClientClaimedFreeTrialDevice[];
}> {
  const headers = await buildAdminAuthHeaders();
  const res = await fetch('/api/autoelectric/trial/admin/claimed-devices/reset', {
    method: 'POST',
    headers,
    body: JSON.stringify({ deviceIdHash }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    removed?: boolean;
    claimedFreeTrialDevices?: ClientClaimedFreeTrialDevice[];
    registryVaultToken?: string | null;
    error?: string;
  };
  if (!res.ok) {
    if (res.status === 401) {
      setAdminPinToken(null);
    }
    throw new Error(data.error || `Unable to reset marked free-trial device (${res.status}).`);
  }
  if (data.registryVaultToken) {
    void savePersistedRegistryVaultToken(data.registryVaultToken, [], { partial: true });
  }
  return {
    removed: Boolean(data.removed),
    claimedFreeTrialDevices: Array.isArray(data.claimedFreeTrialDevices)
      ? data.claimedFreeTrialDevices
      : [],
  };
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
