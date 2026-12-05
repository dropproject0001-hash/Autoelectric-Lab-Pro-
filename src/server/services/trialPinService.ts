/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import crypto from 'node:crypto';
import {
  isStrictProductionSecrets,
  resolveConfiguredMasterAdminPin,
} from './secretsPolicy';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { getAdminFirestore } from '../../lib/firebase-admin';
import {
  computePinLookupHash,
  computeStatelessPinHmacTag,
  constantTimeHexEquals,
  constantTimeUtf8DigestEquals,
  derivePinScryptDigest,
  formatTrialPin,
  hashDeviceFingerprint,
  hashDeviceIdentifier,
  isTrivialPinSequence,
  isValidTrialPinFormat,
  maskDeviceIdentifier,
  normalizeTrialPin,
  sanitizeAuditActor,
} from './trialPinCrypto';

export { formatTrialPin, isValidTrialPinFormat, normalizeTrialPin };

export const SELF_SERVICE_TRIAL_DURATION_HOURS = 0.5 as const;

export type TrialDurationHours = 0.5 | 3 | 4 | 5 | 6 | 720 | 2160 | 4320 | 8760;
export type TrialPinStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED';
export type AccountOrigin = 'SELF_SERVICE' | 'STAFF_ISSUED';
export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'PROFESSOR';
export type AssignedStaffRole = 'ADMIN' | 'PROFESSOR';
export type AccountIssuerRole = 'SELF_SERVICE' | StaffRole;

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

export interface ClaimedFreeTrialDeviceRecord {
  deviceIdHash: string;
  deviceFingerprintHash?: string | null;
  maskedDeviceId: string;
  deviceLabel: string;
  technicianName: string;
  trialId: string;
  claimedAtMs: number;
  durationHours?: TrialDurationHours;
}

export interface DeviceTrialEligibility {
  hasUsedFreeTrial: boolean;
  claimedAtMs: number | null;
  maskedDeviceId: string | null;
  trialId: string | null;
  matchedBy?: 'DEVICE_ID' | 'FINGERPRINT' | 'FIRESTORE_LOCK' | 'LEGACY_RECORD' | null;
}

export interface StaffIssuerRecord {
  staffId: string;
  displayName: string;
  role: AssignedStaffRole;
  email: string | null;
  pinSalt: string;
  pinScryptHash: string;
  status: 'ACTIVE' | 'REVOKED';
  createdBy: string;
  createdAtMs: number;
  revokedAtMs: number | null;
  revokeReason: string | null;
  lastLoginAtMs: number | null;
  minSessionIssuedAtMs?: number;
  issuedCount: number;
}

export type PublicStaffIssuerRecord = Omit<
  StaffIssuerRecord,
  'pinSalt' | 'pinScryptHash' | 'minSessionIssuedAtMs'
>;

export interface TrialDeviceUsageRecord {
  deviceIdHash: string;
  maskedDeviceId: string;
  deviceLabel: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
  activationCount: number;
}

export interface PublicTrialDeviceUsage {
  maskedDeviceId: string;
  deviceLabel: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
  activationCount: number;
  isCurrentlyBound: boolean;
}

export interface TrialAuditEvent {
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

export interface TrialPinRecord {
  trialId: string;
  maskedPin: string;
  pinLookupHash: string;
  pinSalt: string;
  pinScryptHash: string;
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
  deviceHistory?: TrialDeviceUsageRecord[];
  totalActivations?: number;
  accountOrigin?: AccountOrigin;
  issuedByRole?: AccountIssuerRole;
  issuedByActor?: string;
  allowDeviceSwitch?: boolean;
  activeSessionId?: string | null;
  sessionVersion?: number;
  lastTakeoverFromLabel?: string | null;
  lastTakeoverAtMs?: number | null;
  freeTrialMarkResetAtMs?: number | null;
}

export type PublicTrialPinRecord = Omit<
  TrialPinRecord,
  | 'pinLookupHash'
  | 'pinSalt'
  | 'pinScryptHash'
  | 'deviceHistory'
  | 'totalActivations'
  | 'activeSessionId'
> & {
  status: TrialPinStatus;
  remainingSeconds: number | null;
  totalDevicesUsed: number;
  totalActivations: number;
  usageHistory: PublicTrialDeviceUsage[];
  accountOrigin: AccountOrigin;
  issuedByRole: AccountIssuerRole;
  issuedByActor: string;
  allowDeviceSwitch: boolean;
  sessionVersion: number;
  lastTakeoverFromLabel: string | null;
  lastTakeoverAtMs: number | null;
};

export interface AdminPinCredentialRecord {
  salt: string;
  scryptHash: string;
  createdAtMs: number;
}

export interface TrialTokenPayload {
  kind: 'trial_v1';
  trialId: string;
  deviceId: string;
  issuedAtMs: number;
  expiresAtMs: number;
  sessionId?: string;
  sessionVersion?: number;
  accountOrigin?: AccountOrigin;
  issuedByRole?: AccountIssuerRole;
  issuedByActor?: string;
  allowDeviceSwitch?: boolean;
  maskedPin?: string;
  durationHours?: TrialDurationHours;
  unusedExpiryHours?: number;
  createdAtMs?: number;
  unusedExpiresAtMs?: number;
  activatedAtMs?: number;
  boundDeviceLabel?: string | null;
  notes?: string;
  totalActivations?: number;
}

export interface AdminSessionTokenPayload {
  kind: 'admin_v1';
  adminId: string;
  role?: StaffRole;
  staffId?: string | null;
  displayName?: string;
  email?: string | null;
  jti: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

interface RevokedAdminTokenEntry {
  jti: string;
  expiresAtMs: number;
}

interface DurableTrialStorePayload {
  schemaVersion: 1 | 2 | 3;
  updatedAtMs: number;
  trials: TrialPinRecord[];
  auditLog?: TrialAuditEvent[];
  claimedFreeTrialDevices?: ClaimedFreeTrialDeviceRecord[];
  staffIssuers?: StaffIssuerRecord[];
  adminCredential: AdminPinCredentialRecord | null;
  revokedAdminTokens?: RevokedAdminTokenEntry[];
  adminSessionMinIssuedAtMs?: number;
}

const ORDERED_TRIAL_DURATIONS: readonly TrialDurationHours[] = [
  3, 4, 5, 6, 720, 2160, 4320, 8760,
] as const;
const VALID_TRIAL_DURATIONS = new Set<number>([
  SELF_SERVICE_TRIAL_DURATION_HOURS,
  ...ORDERED_TRIAL_DURATIONS,
]);
const STAFF_ISSUABLE_DURATIONS = new Set<number>([3, 4, 5, 6, 720, 2160, 4320, 8760]);
const DEFAULT_UNUSED_EXPIRY_HOURS = 72;
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const REDEEM_WINDOW_MS = 5 * 60 * 1000;
const REDEEM_MAX_ATTEMPTS = 8;
const ADMIN_LOGIN_WINDOW_MS = 5 * 60 * 1000;
const ADMIN_LOGIN_MAX_ATTEMPTS = 8;

const MAX_AUDIT_LOG_EVENTS = 1000;
const MAX_IMPORT_CSV_BYTES = 1_000_000;
const MAX_IMPORT_CSV_ROWS = 2500;
const LOW_TIME_WARNING_THRESHOLD_SEC = 1800;

const trialsById = new Map<string, TrialPinRecord>();
const trialIdByLookupHash = new Map<string, string>();
const claimedFreeTrialDevicesByHash = new Map<string, ClaimedFreeTrialDeviceRecord>();
const claimedFingerprintTrialByHash = new Map<string, string>();
const staffIssuersById = new Map<string, StaffIssuerRecord>();
const wipedLookupHashesInProcess = new Set<string>();
const revokedTrialIdsInProcess = new Set<string>();
const auditEvents: TrialAuditEvent[] = [];
const trialRedemptionLocks = new Set<string>();
const trialAttemptBuckets = new Map<string, number[]>();
const adminAttemptBuckets = new Map<string, number[]>();
const revokedAdminTokenExpiries = new Map<string, number>();

let adminSessionMinIssuedAtMs = 0;
let storedAdminCredential: AdminPinCredentialRecord | null = null;
let customTrialStoreFilePath: string | null = null;
let cachedHmacSecret: string | null = null;
let cachedDerivedPinFingerprint: string | null = null;
let cachedDerivedPinSecret: string | null = null;
let warnedPinDerivedHmacSecret = false;
const PIN_DERIVATION_FINGERPRINT_KEY = crypto.randomBytes(32);
let isTrialStoreLoaded = false;

function appendAuditEvent(params: {
  eventType: TrialAuditEventType;
  record: TrialPinRecord;
  timestampMs: number;
  actor?: string;
  deviceLabel?: string | null;
  deviceId?: string | null;
  detail: string;
}): TrialAuditEvent {
  const entry: TrialAuditEvent = {
    eventId: `evt_${crypto.randomBytes(6).toString('hex')}`,
    timestampMs: params.timestampMs,
    eventType: params.eventType,
    trialId: params.record.trialId,
    maskedPin: params.record.maskedPin,
    durationHours: params.record.durationHours,
    actor: sanitizeAuditActor(params.actor, 'System'),
    deviceLabel: params.deviceLabel ? params.deviceLabel.trim().slice(0, 120) : null,
    maskedDeviceId: maskDeviceIdentifier(params.deviceId),
    detail: params.detail.trim().slice(0, 220),
  };
  auditEvents.unshift(entry);
  if (auditEvents.length > MAX_AUDIT_LOG_EVENTS) {
    auditEvents.length = MAX_AUDIT_LOG_EVENTS;
  }
  return entry;
}

function ensureBackfilledRecordHistory(rec: TrialPinRecord): TrialPinRecord {
  const existingHistory = Array.isArray(rec.deviceHistory)
    ? rec.deviceHistory.filter(
        (h) => h && typeof h.deviceIdHash === 'string' && typeof h.maskedDeviceId === 'string'
      )
    : [];

  let normalizedHistory = existingHistory.map((h) => ({ ...h }));
  if (normalizedHistory.length === 0 && rec.boundDeviceId) {
    normalizedHistory = [
      {
        deviceIdHash: hashDeviceIdentifier(rec.boundDeviceId),
        maskedDeviceId: maskDeviceIdentifier(rec.boundDeviceId) || 'dev_••••',
        deviceLabel: (rec.boundDeviceLabel || 'Workstation').trim().slice(0, 120),
        firstSeenAtMs: rec.activatedAtMs ?? rec.createdAtMs,
        lastSeenAtMs: rec.lastSeenAtMs ?? rec.activatedAtMs ?? rec.createdAtMs,
        activationCount: 1,
      },
    ];
  }

  const totalActivations =
    typeof rec.totalActivations === 'number' && Number.isFinite(rec.totalActivations)
      ? Math.max(rec.totalActivations, normalizedHistory.length)
      : rec.activatedAtMs !== null
        ? Math.max(1, normalizedHistory.length)
        : 0;

  const inferredOrigin: AccountOrigin =
    rec.accountOrigin === 'SELF_SERVICE' || rec.accountOrigin === 'STAFF_ISSUED'
      ? rec.accountOrigin
      : typeof rec.notes === 'string' && rec.notes.startsWith('Self-Service:')
        ? 'SELF_SERVICE'
        : 'STAFF_ISSUED';

  const inferredIssuerRole: AccountIssuerRole =
    rec.issuedByRole === 'SELF_SERVICE' ||
    rec.issuedByRole === 'SUPER_ADMIN' ||
    rec.issuedByRole === 'ADMIN' ||
    rec.issuedByRole === 'PROFESSOR'
      ? rec.issuedByRole
      : inferredOrigin === 'SELF_SERVICE'
        ? 'SELF_SERVICE'
        : 'SUPER_ADMIN';

  const allowDeviceSwitch =
    typeof rec.allowDeviceSwitch === 'boolean'
      ? rec.allowDeviceSwitch
      : inferredOrigin === 'STAFF_ISSUED';

  const sessionVersion =
    typeof rec.sessionVersion === 'number' && Number.isFinite(rec.sessionVersion) && rec.sessionVersion >= 0
      ? Math.floor(rec.sessionVersion)
      : rec.activatedAtMs !== null
        ? 1
        : 0;

  return {
    ...rec,
    maxDevices: 1,
    deviceHistory: normalizedHistory,
    totalActivations,
    accountOrigin: inferredOrigin,
    issuedByRole: inferredIssuerRole,
    issuedByActor:
      typeof rec.issuedByActor === 'string' && rec.issuedByActor.trim()
        ? rec.issuedByActor.trim()
        : inferredOrigin === 'SELF_SERVICE'
          ? 'Self-Service'
          : 'Super Admin',
    allowDeviceSwitch,
    activeSessionId: typeof rec.activeSessionId === 'string' ? rec.activeSessionId : null,
    sessionVersion,
    lastTakeoverFromLabel:
      typeof rec.lastTakeoverFromLabel === 'string' ? rec.lastTakeoverFromLabel : null,
    lastTakeoverAtMs:
      typeof rec.lastTakeoverAtMs === 'number' && Number.isFinite(rec.lastTakeoverAtMs)
        ? rec.lastTakeoverAtMs
        : null,
  };
}

function resolveDurableDataDir(): string {
  const envDir = (process.env.VECL_DATA_DIR || '').trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  if (
    process.env.VERCEL === '1' ||
    Boolean(process.env.VERCEL_ENV) ||
    Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)
  ) {
    return path.join(os.tmpdir(), 'autoelectric-lab-pro-data');
  }
  const localDir = path.resolve(process.cwd(), '.data');
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return path.join(os.tmpdir(), 'autoelectric-lab-pro-data');
  }
}

function resolveTrialStoreFilePath(): string {
  if (customTrialStoreFilePath) {
    return customTrialStoreFilePath;
  }
  if (process.env.VECL_TRIAL_STORE_PATH && process.env.VECL_TRIAL_STORE_PATH.trim()) {
    return path.resolve(process.env.VECL_TRIAL_STORE_PATH.trim());
  }
  if (process.env.VECL_LICENSE_STORE_PATH && process.env.VECL_LICENSE_STORE_PATH.trim()) {
    return path.join(path.dirname(path.resolve(process.env.VECL_LICENSE_STORE_PATH.trim())), 'vecl-trials.store.json');
  }
  return path.join(resolveDurableDataDir(), 'vecl-trials.store.json');
}

function resolveHmacKeyFilePath(): string {
  const storeDir = path.dirname(resolveTrialStoreFilePath());
  return path.join(storeDir, 'vecl-license-hmac.key');
}

function getHmacSecret(): string {
  const envSecret = (process.env.VECL_LICENSE_HMAC_SECRET || '').trim();
  if (isStrictProductionSecrets()) {
    if (envSecret.length < 32) {
      throw new Error(
        'LICENSE_HMAC_SECRET_MISSING_OR_WEAK: VECL_LICENSE_HMAC_SECRET must be at least 32 characters in strict production mode.'
      );
    }
    return envSecret;
  }
  if (envSecret.length >= 16) {
    return envSecret;
  }
  // In non-strict mode ONLY, if VECL_ADMIN_MASTER_PIN is configured without VECL_LICENSE_HMAC_SECRET,
  // stretch it with scrypt (N=16384, r=8, p=1) instead of a single fast hash so offline brute-force is
  // severely slowed, and warn operators to configure a dedicated 32+ char VECL_LICENSE_HMAC_SECRET.
  const envAdminPin = resolveConfiguredMasterAdminPin().sanitized;
  if (envAdminPin.length >= 4) {
    const pinFp = crypto
      .createHmac('sha256', PIN_DERIVATION_FINGERPRINT_KEY)
      .update(envAdminPin, 'utf8')
      .digest('hex');
    if (cachedDerivedPinSecret && cachedDerivedPinFingerprint === pinFp) {
      return cachedDerivedPinSecret;
    }
    if (!warnedPinDerivedHmacSecret) {
      warnedPinDerivedHmacSecret = true;
      console.warn(
        '[TrialPinService] VECL_LICENSE_HMAC_SECRET is unset; deriving a scrypt-stretched fallback key from VECL_ADMIN_MASTER_PIN in non-strict mode. Set a dedicated 32+ character VECL_LICENSE_HMAC_SECRET for production.'
      );
    }
    const stretched = crypto
      .scryptSync(envAdminPin, 'vecl:derived-hmac-secret:scrypt:v2', 32, {
        N: 16384,
        r: 8,
        p: 1,
      })
      .toString('hex');
    cachedDerivedPinFingerprint = pinFp;
    cachedDerivedPinSecret = stretched;
    return stretched;
  }
  if (cachedHmacSecret) {
    return cachedHmacSecret;
  }
  try {
    const keyPath = resolveHmacKeyFilePath();
    if (fs.existsSync(keyPath)) {
      const existing = fs.readFileSync(keyPath, 'utf8').trim();
      if (existing.length >= 64) {
        cachedHmacSecret = existing;
        return existing;
      }
    }
    fs.mkdirSync(path.dirname(keyPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    const tmpKeyPath = `${keyPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpKeyPath, generated, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpKeyPath, keyPath);
    cachedHmacSecret = generated;
    return generated;
  } catch {
    if (!cachedHmacSecret) {
      cachedHmacSecret = crypto.randomBytes(32).toString('hex');
    }
    return cachedHmacSecret;
  }
}

function pruneExpiredRevokedAdminTokens(nowMs = Date.now()): void {
  for (const [jti, exp] of revokedAdminTokenExpiries.entries()) {
    if (exp <= nowMs) {
      revokedAdminTokenExpiries.delete(jti);
    }
  }
}

function persistTrialStoreToDisk(nowMs = Date.now()): void {
  try {
    pruneExpiredRevokedAdminTokens(nowMs);
    const filePath = resolveTrialStoreFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload: DurableTrialStorePayload = {
      schemaVersion: 3,
      updatedAtMs: nowMs,
      trials: Array.from(trialsById.values()),
      auditLog: auditEvents.slice(0, MAX_AUDIT_LOG_EVENTS),
      claimedFreeTrialDevices: Array.from(claimedFreeTrialDevicesByHash.values()),
      staffIssuers: Array.from(staffIssuersById.values()),
      adminCredential: storedAdminCredential,
      revokedAdminTokens: Array.from(revokedAdminTokenExpiries.entries()).map(([jti, expiresAtMs]) => ({
        jti,
        expiresAtMs,
      })),
      adminSessionMinIssuedAtMs,
    };
    const tmpPath = `${filePath}.${process.pid}.${nowMs}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.warn('[TrialPinService] Durable store write warning:', err);
  }
}

export function reloadTrialStoreFromDisk(): {
  loadedTrials: number;
  storeFilePath: string;
} {
  const filePath = resolveTrialStoreFilePath();
  trialsById.clear();
  trialIdByLookupHash.clear();
  claimedFreeTrialDevicesByHash.clear();
  claimedFingerprintTrialByHash.clear();
  staffIssuersById.clear();
  auditEvents.length = 0;
  revokedAdminTokenExpiries.clear();
  adminSessionMinIssuedAtMs = 0;
  storedAdminCredential = null;
  isTrialStoreLoaded = true;

  if (!fs.existsSync(filePath)) {
    return { loadedTrials: 0, storeFilePath: filePath };
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DurableTrialStorePayload>;
    if (Array.isArray(parsed.trials)) {
      for (const rec of parsed.trials) {
        if (rec && typeof rec.trialId === 'string' && typeof rec.pinLookupHash === 'string') {
          const normalized = ensureBackfilledRecordHistory(rec);
          trialsById.set(rec.trialId, normalized);
          if (!rec.pinLookupHash.startsWith('imported:') && typeof rec.pinScryptHash === 'string' && rec.pinScryptHash.length > 0) {
            trialIdByLookupHash.set(rec.pinLookupHash, rec.trialId);
          }
        }
      }
    }
    if (Array.isArray(parsed.claimedFreeTrialDevices)) {
      for (const entry of parsed.claimedFreeTrialDevices) {
        if (entry && typeof entry.deviceIdHash === 'string' && entry.deviceIdHash.length >= 16) {
          const cleanFpHash =
            typeof entry.deviceFingerprintHash === 'string' &&
            entry.deviceFingerprintHash.length >= 16
              ? entry.deviceFingerprintHash
              : null;
          claimedFreeTrialDevicesByHash.set(entry.deviceIdHash, {
            deviceIdHash: entry.deviceIdHash,
            deviceFingerprintHash: cleanFpHash,
            maskedDeviceId: typeof entry.maskedDeviceId === 'string' ? entry.maskedDeviceId : 'dev_••••',
            deviceLabel: typeof entry.deviceLabel === 'string' ? entry.deviceLabel : 'Workstation',
            technicianName: typeof entry.technicianName === 'string' ? entry.technicianName : 'Technician',
            trialId: typeof entry.trialId === 'string' ? entry.trialId : 'trial_legacy',
            claimedAtMs: typeof entry.claimedAtMs === 'number' ? entry.claimedAtMs : Date.now(),
            durationHours:
              typeof entry.durationHours === 'number' && VALID_TRIAL_DURATIONS.has(entry.durationHours)
                ? (entry.durationHours as TrialDurationHours)
                : undefined,
          });
          if (cleanFpHash) {
            claimedFingerprintTrialByHash.set(cleanFpHash, entry.deviceIdHash);
          }
        }
      }
    }
    if (Array.isArray(parsed.staffIssuers)) {
      for (const staff of parsed.staffIssuers) {
        if (
          staff &&
          typeof staff.staffId === 'string' &&
          typeof staff.displayName === 'string' &&
          (staff.role === 'ADMIN' || staff.role === 'PROFESSOR') &&
          typeof staff.pinSalt === 'string' &&
          typeof staff.pinScryptHash === 'string'
        ) {
          staffIssuersById.set(staff.staffId, {
            ...staff,
            email: typeof staff.email === 'string' && staff.email.trim() ? staff.email.trim().toLowerCase() : null,
            status: staff.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
            issuedCount: typeof staff.issuedCount === 'number' && Number.isFinite(staff.issuedCount) ? staff.issuedCount : 0,
            minSessionIssuedAtMs:
              typeof staff.minSessionIssuedAtMs === 'number' && Number.isFinite(staff.minSessionIssuedAtMs)
                ? staff.minSessionIssuedAtMs
                : 0,
          });
        }
      }
    }
    if (Array.isArray(parsed.auditLog)) {
      for (const evt of parsed.auditLog) {
        if (evt && typeof evt.eventId === 'string' && typeof evt.trialId === 'string') {
          auditEvents.push(evt);
        }
      }
      auditEvents.sort((a, b) => b.timestampMs - a.timestampMs);
      if (auditEvents.length > MAX_AUDIT_LOG_EVENTS) {
        auditEvents.length = MAX_AUDIT_LOG_EVENTS;
      }
    }
    if (
      parsed.adminCredential &&
      typeof parsed.adminCredential.salt === 'string' &&
      typeof parsed.adminCredential.scryptHash === 'string'
    ) {
      storedAdminCredential = { ...parsed.adminCredential };
    }
    if (Array.isArray(parsed.revokedAdminTokens)) {
      const nowMs = Date.now();
      for (const item of parsed.revokedAdminTokens) {
        if (item && typeof item.jti === 'string' && typeof item.expiresAtMs === 'number' && item.expiresAtMs > nowMs) {
          revokedAdminTokenExpiries.set(item.jti, item.expiresAtMs);
        }
      }
    }
    if (typeof parsed.adminSessionMinIssuedAtMs === 'number' && Number.isFinite(parsed.adminSessionMinIssuedAtMs)) {
      adminSessionMinIssuedAtMs = parsed.adminSessionMinIssuedAtMs;
    }
  } catch (err) {
    console.warn('[TrialPinService] Failed to parse durable trial store:', err);
  }

  return { loadedTrials: trialsById.size, storeFilePath: filePath };
}

function ensureTrialStoreLoaded(): void {
  if (!isTrialStoreLoaded) {
    reloadTrialStoreFromDisk();
  }
}

export function setTrialStoreFilePathForTests(filePath: string | null): void {
  customTrialStoreFilePath = filePath;
  cachedHmacSecret = null;
  cachedDerivedPinFingerprint = null;
  cachedDerivedPinSecret = null;
  isTrialStoreLoaded = false;
  wipedLookupHashesInProcess.clear();
  revokedTrialIdsInProcess.clear();
}

export function resetTrialStoreForTests(): void {
  for (const hash of trialIdByLookupHash.keys()) {
    wipedLookupHashesInProcess.add(hash);
  }
  trialsById.clear();
  trialIdByLookupHash.clear();
  claimedFreeTrialDevicesByHash.clear();
  claimedFingerprintTrialByHash.clear();
  staffIssuersById.clear();
  revokedTrialIdsInProcess.clear();
  auditEvents.length = 0;
  trialRedemptionLocks.clear();
  trialAttemptBuckets.clear();
  adminAttemptBuckets.clear();
  selfServiceAttemptBuckets.clear();
  revokedAdminTokenExpiries.clear();
  adminSessionMinIssuedAtMs = 0;
  storedAdminCredential = null;
  isTrialStoreLoaded = true;
  try {
    const filePath = resolveTrialStoreFilePath();
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function checkRateBucket(
  buckets: Map<string, number[]>,
  key: string,
  windowMs: number,
  maxAttempts: number,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec?: number } {
  const windowStart = nowMs - windowMs;
  const list = (buckets.get(key) || []).filter((t) => t > windowStart);
  if (list.length >= maxAttempts) {
    const oldest = list[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    buckets.set(key, list);
    return { allowed: false, retryAfterSec };
  }
  list.push(nowMs);
  buckets.set(key, list);
  if (buckets.size > 128) {
    for (const [k, times] of buckets.entries()) {
      const active = times.filter((t) => t > windowStart);
      if (active.length === 0) {
        buckets.delete(k);
      } else if (active.length !== times.length) {
        buckets.set(k, active);
      }
    }
    while (buckets.size > 10_000) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }
  return { allowed: true };
}

export function checkTrialRedeemRateLimit(key: string, nowMs = Date.now()) {
  return checkRateBucket(trialAttemptBuckets, key, REDEEM_WINDOW_MS, REDEEM_MAX_ATTEMPTS, nowMs);
}

const SELF_SERVICE_WINDOW_MS = 15 * 60 * 1000;
const SELF_SERVICE_MAX_ATTEMPTS = 6;
const selfServiceAttemptBuckets = new Map<string, number[]>();

export function checkSelfServiceRegisterRateLimit(key: string, nowMs = Date.now()) {
  return checkRateBucket(
    selfServiceAttemptBuckets,
    key,
    SELF_SERVICE_WINDOW_MS,
    SELF_SERVICE_MAX_ATTEMPTS,
    nowMs
  );
}

const ADMIN_GLOBAL_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_GLOBAL_MAX_ATTEMPTS = 40;
const TRIAL_GLOBAL_WINDOW_MS = 5 * 60 * 1000;
const TRIAL_GLOBAL_MAX_ATTEMPTS = 300;
const GLOBAL_BUCKET_KEY = '__global__';

export function checkAdminPinRateLimit(key: string, nowMs = Date.now()) {
  const perKey = checkRateBucket(
    adminAttemptBuckets,
    key,
    ADMIN_LOGIN_WINDOW_MS,
    ADMIN_LOGIN_MAX_ATTEMPTS,
    nowMs
  );
  if (!perKey.allowed) return perKey;
  // Global ceiling: distributed / IP-rotating guessing cannot exceed this budget in total.
  return checkRateBucket(
    adminAttemptBuckets,
    GLOBAL_BUCKET_KEY,
    ADMIN_GLOBAL_WINDOW_MS,
    ADMIN_GLOBAL_MAX_ATTEMPTS,
    nowMs
  );
}

/** Global trial-PIN guess budget so rotating IPs / client-supplied device IDs cannot bypass throttling. */
export function checkTrialRedeemGlobalRateLimit(nowMs = Date.now()) {
  return checkRateBucket(
    trialAttemptBuckets,
    GLOBAL_BUCKET_KEY,
    TRIAL_GLOBAL_WINDOW_MS,
    TRIAL_GLOBAL_MAX_ATTEMPTS,
    nowMs
  );
}

const MIN_ENV_ADMIN_PIN_LENGTH_STRICT = 10;

/** Rejects weak server-managed master PINs in strict mode; warns once otherwise. */
let warnedWeakEnvAdminPin = false;
function assertEnvAdminPinStrength(envPin: string): void {
  if (envPin.length >= MIN_ENV_ADMIN_PIN_LENGTH_STRICT) return;
  if (isStrictProductionSecrets()) {
    throw new Error('ADMIN_ENV_PIN_TOO_WEAK');
  }
  if (!warnedWeakEnvAdminPin) {
    warnedWeakEnvAdminPin = true;
    console.warn(
      `[TrialPin] VECL_ADMIN_MASTER_PIN is shorter than ${MIN_ENV_ADMIN_PIN_LENGTH_STRICT} characters; this is rejected when strict production secrets are enabled.`
    );
  }
}

export function generatePlainTrialPin(durationHours: TrialDurationHours = 4): string {
  const isSelfServiceHalfHour = durationHours === SELF_SERVICE_TRIAL_DURATION_HOURS;
  const durIdx = Math.max(0, ORDERED_TRIAL_DURATIONS.indexOf(durationHours));
  let secret: string | null = null;
  try {
    secret = getHmacSecret();
  } catch {
    secret = null;
  }

  for (let i = 0; i < 64; i++) {
    if (secret) {
      const seed3Num = crypto.randomInt(100, 1000);
      const seed3 = String(seed3Num).padStart(3, '0');
      const d4 = isSelfServiceHalfHour
        ? String(8 + (seed3Num % 2))
        : String((durIdx + seed3Num) % 8);
      const prefix4 = `${seed3}${d4}`;
      const tag4 = computeStatelessPinHmacTag(prefix4, secret);
      const digits = `${prefix4}${tag4}`;
      if (!isTrivialPinSequence(digits)) {
        return digits;
      }
    } else {
      const num = crypto.randomInt(10_000_000, 100_000_000);
      const digits = String(num).padStart(8, '0');
      if (!isTrivialPinSequence(digits)) {
        return digits;
      }
    }
  }
  return String(crypto.randomInt(10_000_000, 100_000_000)).padStart(8, '0');
}

function verifyStatelessTrialPin(normalizedPin: string): {
  valid: boolean;
  durationHours?: TrialDurationHours;
} {
  if (!/^\d{8}$/.test(normalizedPin) || isTrivialPinSequence(normalizedPin)) {
    return { valid: false };
  }
  const prefix4 = normalizedPin.slice(0, 4);
  const tag4 = normalizedPin.slice(4, 8);
  const seed3Num = Number(prefix4.slice(0, 3));
  const d4Num = Number(prefix4[3]);
  if (!Number.isInteger(seed3Num) || seed3Num < 100 || !Number.isInteger(d4Num) || d4Num < 0 || d4Num > 9) {
    return { valid: false };
  }
  let secret: string;
  try {
    secret = getHmacSecret();
  } catch {
    return { valid: false };
  }
  const expectedTag4 = computeStatelessPinHmacTag(prefix4, secret);
  if (!constantTimeUtf8DigestEquals(tag4, expectedTag4)) {
    return { valid: false };
  }
  if (d4Num === 8 || d4Num === 9) {
    if (d4Num !== 8 + (seed3Num % 2)) {
      return { valid: false };
    }
    return { valid: true, durationHours: SELF_SERVICE_TRIAL_DURATION_HOURS };
  }
  const durIdx = (d4Num - (seed3Num % 8) + 8) % 8;
  const durationHours = ORDERED_TRIAL_DURATIONS[durIdx] ?? 4;
  return { valid: true, durationHours };
}

export function computeEffectiveTrialStatus(
  record: TrialPinRecord,
  nowMs = Date.now()
): TrialPinStatus {
  if (record.revokedAtMs !== null) {
    return 'REVOKED';
  }
  if (record.activatedAtMs === null) {
    if (nowMs >= record.unusedExpiresAtMs) {
      return 'EXPIRED';
    }
    return 'UNUSED';
  }
  if (record.expiresAtMs !== null && nowMs >= record.expiresAtMs) {
    return 'EXPIRED';
  }
  return 'ACTIVE';
}

export function computeRemainingSecondsForRecord(
  record: TrialPinRecord,
  nowMs = Date.now()
): number | null {
  const status = computeEffectiveTrialStatus(record, nowMs);
  if (status === 'ACTIVE' && record.expiresAtMs !== null) {
    return Math.max(0, Math.floor((record.expiresAtMs - nowMs) / 1000));
  }
  if (status === 'EXPIRED' || status === 'REVOKED') {
    return 0;
  }
  return null;
}

export function toPublicTrialPinRecord(
  record: TrialPinRecord,
  nowMs = Date.now()
): PublicTrialPinRecord {
  const normalized = ensureBackfilledRecordHistory(record);
  const currentBoundHash = normalized.boundDeviceId
    ? hashDeviceIdentifier(normalized.boundDeviceId)
    : null;
  const usageHistory: PublicTrialDeviceUsage[] = (normalized.deviceHistory || [])
    .slice()
    .sort((a, b) => b.lastSeenAtMs - a.lastSeenAtMs)
    .map((entry) => ({
      maskedDeviceId: entry.maskedDeviceId,
      deviceLabel: entry.deviceLabel,
      firstSeenAtMs: entry.firstSeenAtMs,
      lastSeenAtMs: entry.lastSeenAtMs,
      activationCount: entry.activationCount,
      isCurrentlyBound: currentBoundHash !== null && entry.deviceIdHash === currentBoundHash,
    }));

  return {
    trialId: normalized.trialId,
    maskedPin: normalized.maskedPin,
    durationHours: normalized.durationHours,
    maxDevices: 1,
    unusedExpiryHours: normalized.unusedExpiryHours,
    createdAtMs: normalized.createdAtMs,
    unusedExpiresAtMs: normalized.unusedExpiresAtMs,
    activatedAtMs: normalized.activatedAtMs,
    expiresAtMs: normalized.expiresAtMs,
    revokedAtMs: normalized.revokedAtMs,
    revokeReason: normalized.revokeReason,
    boundDeviceId: normalized.boundDeviceId,
    boundDeviceLabel: normalized.boundDeviceLabel,
    lastSeenAtMs: normalized.lastSeenAtMs,
    notes: normalized.notes,
    status: computeEffectiveTrialStatus(normalized, nowMs),
    remainingSeconds: computeRemainingSecondsForRecord(normalized, nowMs),
    totalDevicesUsed: usageHistory.length,
    totalActivations: normalized.totalActivations ?? usageHistory.length,
    usageHistory,
    accountOrigin: normalized.accountOrigin ?? 'STAFF_ISSUED',
    issuedByRole: normalized.issuedByRole ?? 'SUPER_ADMIN',
    issuedByActor: normalized.issuedByActor ?? 'Super Admin',
    allowDeviceSwitch: normalized.allowDeviceSwitch ?? true,
    sessionVersion: normalized.sessionVersion ?? 0,
    lastTakeoverFromLabel: normalized.lastTakeoverFromLabel ?? null,
    lastTakeoverAtMs: normalized.lastTakeoverAtMs ?? null,
  };
}

function signHmacToken(prefix: string, payload: object): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getHmacSecret())
    .update(`${prefix}.${payloadB64}`)
    .digest('base64url');
  return `${prefix}.${payloadB64}.${sig}`;
}

function verifyHmacToken<T>(token: string, expectedPrefix: string): { valid: boolean; payload?: T; reason?: string } {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Malformed token' };
  }
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== expectedPrefix || !parts[1] || !parts[2]) {
    return { valid: false, reason: 'Invalid token structure' };
  }
  const [, payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getHmacSecret())
    .update(`${expectedPrefix}.${payloadB64}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'Invalid token cryptographic signature' };
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T;
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'Unparseable token payload' };
  }
}

// ============================================================================
// MASTER ADMIN PIN AUTHENTICATION & FIRST-RUN SETUP
// ============================================================================

export function isFirstRunAdminSetupEnabled(): boolean {
  const envPin = resolveConfiguredMasterAdminPin().sanitized;
  if (envPin.length > 0) return false;
  if (isStrictProductionSecrets()) return false;
  const explicit = (process.env.VECL_ALLOW_FIRST_RUN_ADMIN_SETUP || '').trim().toLowerCase();
  if (explicit === 'false' || explicit === '0') return false;
  return true;
}

export type AdminPinPolicyErrorCode =
  | 'ADMIN_ENV_PIN_TOO_WEAK'
  | 'LICENSE_HMAC_SECRET_MISSING_OR_WEAK'
  | null;

export function getAdminPinConfigStatus(): {
  masterEnvConfigured: boolean;
  adminClaimed: boolean;
  setupEnabled: boolean;
  pinInitialized: boolean;
  strictMode: boolean;
  envPinPolicyError: AdminPinPolicyErrorCode;
} {
  ensureTrialStoreLoaded();
  const resolvedEnv = resolveConfiguredMasterAdminPin();
  const envPin = resolvedEnv.sanitized;
  const masterEnvConfigured = envPin.length > 0;
  const adminClaimed = storedAdminCredential !== null;
  const strictMode = isStrictProductionSecrets();

  let envPinPolicyError: AdminPinPolicyErrorCode = null;
  if (strictMode) {
    const hmacSecret = (process.env.VECL_LICENSE_HMAC_SECRET || '').trim();
    if (masterEnvConfigured && envPin.length < MIN_ENV_ADMIN_PIN_LENGTH_STRICT) {
      envPinPolicyError = 'ADMIN_ENV_PIN_TOO_WEAK';
    } else if (hmacSecret.length < 32) {
      envPinPolicyError = 'LICENSE_HMAC_SECRET_MISSING_OR_WEAK';
    }
  } else if (masterEnvConfigured && envPin.length < 4) {
    envPinPolicyError = 'ADMIN_ENV_PIN_TOO_WEAK';
  }

  return {
    masterEnvConfigured,
    adminClaimed,
    setupEnabled: isFirstRunAdminSetupEnabled() && !adminClaimed,
    pinInitialized: masterEnvConfigured || adminClaimed,
    strictMode,
    envPinPolicyError,
  };
}

export function setupFirstRunAdminPin(
  rawPin: string,
  nowMs = Date.now()
): { adminToken: string; expiresAtMs: number } {
  ensureTrialStoreLoaded();
  const envPin = resolveConfiguredMasterAdminPin().sanitized;
  if (envPin.length > 0) {
    throw new Error('ADMIN_ENV_MANAGED');
  }
  if (!isFirstRunAdminSetupEnabled()) {
    throw new Error('ADMIN_SETUP_DISABLED');
  }
  if (storedAdminCredential !== null) {
    throw new Error('ADMIN_ALREADY_CLAIMED');
  }
  const cleaned = normalizeTrialPin(rawPin);
  if (!/^\d{6,12}$/.test(cleaned)) {
    throw new Error('INVALID_ADMIN_PIN_FORMAT');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const scryptHash = crypto.scryptSync(`vecl:admin:v1:${cleaned}`, salt, 32).toString('hex');
  storedAdminCredential = {
    salt,
    scryptHash,
    createdAtMs: nowMs,
  };
  persistTrialStoreToDisk();

  const expiresAtMs = nowMs + ADMIN_SESSION_TTL_MS;
  const adminToken = signHmacToken('vecl_admin_v1', {
    kind: 'admin_v1',
    adminId: 'master_pin_admin',
    role: 'SUPER_ADMIN',
    staffId: null,
    displayName: 'Super Admin',
    email: null,
    jti: crypto.randomBytes(12).toString('hex'),
    issuedAtMs: nowMs,
    expiresAtMs,
  } satisfies AdminSessionTokenPayload);

  return { adminToken, expiresAtMs };
}

export function changeClaimedAdminPin(
  currentRawPin: string,
  newRawPin: string,
  nowMs = Date.now()
): { adminToken: string; expiresAtMs: number } {
  ensureTrialStoreLoaded();
  const envPin = resolveConfiguredMasterAdminPin().sanitized;
  if (envPin.length > 0) {
    throw new Error('ADMIN_ENV_MANAGED');
  }
  if (!storedAdminCredential) {
    throw new Error('ADMIN_PIN_NOT_INITIALIZED');
  }

  const cleanedCurrent = normalizeTrialPin(currentRawPin || '');
  if (!cleanedCurrent || cleanedCurrent.length < 4 || cleanedCurrent.length > 64) {
    throw new Error('INVALID_MASTER_PIN');
  }
  const candidateHash = crypto
    .scryptSync(`vecl:admin:v1:${cleanedCurrent}`, storedAdminCredential.salt, 32)
    .toString('hex');
  if (!constantTimeHexEquals(candidateHash, storedAdminCredential.scryptHash)) {
    throw new Error('INVALID_MASTER_PIN');
  }

  const cleanedNew = normalizeTrialPin(newRawPin || '');
  if (!/^\d{6,12}$/.test(cleanedNew)) {
    throw new Error('INVALID_ADMIN_PIN_FORMAT');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const scryptHash = crypto.scryptSync(`vecl:admin:v1:${cleanedNew}`, salt, 32).toString('hex');
  storedAdminCredential = {
    salt,
    scryptHash,
    createdAtMs: nowMs,
  };
  adminSessionMinIssuedAtMs = Math.max(adminSessionMinIssuedAtMs, nowMs);
  persistTrialStoreToDisk(nowMs);

  const issuedAtMs = Math.max(nowMs, adminSessionMinIssuedAtMs);
  const expiresAtMs = issuedAtMs + ADMIN_SESSION_TTL_MS;
  const adminToken = signHmacToken('vecl_admin_v1', {
    kind: 'admin_v1',
    adminId: 'master_pin_admin',
    role: 'SUPER_ADMIN',
    staffId: null,
    displayName: 'Super Admin',
    email: null,
    jti: crypto.randomBytes(12).toString('hex'),
    issuedAtMs,
    expiresAtMs,
  } satisfies AdminSessionTokenPayload);

  return { adminToken, expiresAtMs };
}

function classifyTrialAdminPinFormat(
  value: string
): 'empty' | 'digits_only' | 'digits_formatted' | 'alphanumeric_or_symbols' {
  if (!value) return 'empty';
  if (/^\d+$/.test(value)) return 'digits_only';
  if (/^\d[\d\s-]*\d$/.test(value)) return 'digits_formatted';
  return 'alphanumeric_or_symbols';
}

function emitTrialAdminAuthTrace(trace: Record<string, unknown>): void {
  // Structured server-only trace: never logs raw PINs, env secrets, salts, or crackable hashes.
  console.info('[TrialAdminPinAuthTrace]', JSON.stringify(trace));
}

export function verifyMasterAdminPinAndIssueToken(
  rawPin: string,
  nowMs = Date.now()
): { adminToken: string; expiresAtMs: number } {
  const startedMs = Date.now();
  const traceId = `tpin_${crypto.randomBytes(4).toString('hex')}`;
  ensureTrialStoreLoaded();

  const rawString = String(rawPin || '');
  const withoutInvisible = rawString.replace(/[\u200B-\u200D\uFEFF]/g, '');
  const hadInvisibleChars = withoutInvisible.length !== rawString.length;
  const trimmedInput = withoutInvisible.trim();
  const hadOuterWhitespace = trimmedInput.length !== withoutInvisible.length;
  const cleaned = normalizeTrialPin(trimmedInput);
  const incomingFormatClass = classifyTrialAdminPinFormat(trimmedInput);

  const resolvedEnv = resolveConfiguredMasterAdminPin();
  const envPin = resolvedEnv.sanitized;
  const strictMode = isStrictProductionSecrets();
  const hmacSecretLen = (process.env.VECL_LICENSE_HMAC_SECRET || '').trim().length;
  const envSummary = {
    sourceKey: resolvedEnv.sourceKey,
    masterEnvConfigured: envPin.length > 0,
    adminClaimed: storedAdminCredential !== null,
    strictMode,
    envRawLen: resolvedEnv.raw.length,
    envSanitizedLen: envPin.length,
    envWasSanitized: resolvedEnv.raw !== envPin,
    envFormatClass: classifyTrialAdminPinFormat(envPin),
    hmacSecretConfigured: hmacSecretLen > 0,
    hmacSecretMeetsStrict: hmacSecretLen >= 32,
  };

  if (!cleaned || cleaned.length < 4 || trimmedInput.length > 128) {
    emitTrialAdminAuthTrace({
      traceId,
      op: 'verifyMasterAdminPinAndIssueToken',
      envConfig: envSummary,
      incoming: {
        rawLen: rawString.length,
        trimmedLen: trimmedInput.length,
        normalizedLen: cleaned.length,
        hadInvisibleChars,
        hadOuterWhitespace,
        formatClass: incomingFormatClass,
      },
      outcome: 'DENY_INVALID_FORMAT_BOUNDS',
      elapsedMs: Date.now() - startedMs,
    });
    throw new Error('INVALID_MASTER_PIN');
  }

  let comparisonTrace: Record<string, unknown>;
  if (envPin.length > 0) {
    try {
      assertEnvAdminPinStrength(envPin);
    } catch (err) {
      emitTrialAdminAuthTrace({
        traceId,
        op: 'verifyMasterAdminPinAndIssueToken',
        mode: 'env_managed',
        envConfig: envSummary,
        outcome: 'DENY_ADMIN_ENV_PIN_TOO_WEAK',
        elapsedMs: Date.now() - startedMs,
      });
      throw err;
    }

    // Support exact match (trimmed), unquoted sanitized match, and hyphen/space-stripped match
    const normalizedEnv = normalizeTrialPin(envPin);
    const matchesSanitized = constantTimeUtf8DigestEquals(trimmedInput, envPin);
    const rawEnvCompareRan = resolvedEnv.raw.length > 0 && resolvedEnv.raw !== envPin;
    const matchesRawEnv =
      rawEnvCompareRan && constantTimeUtf8DigestEquals(trimmedInput, resolvedEnv.raw);
    const normalizedCompareRan = normalizedEnv.length >= 4;
    const matchesNormalized =
      normalizedCompareRan && constantTimeUtf8DigestEquals(cleaned, normalizedEnv);
    const matched = matchesSanitized || matchesRawEnv || matchesNormalized;

    comparisonTrace = {
      mode: 'env_managed',
      algorithm: 'sha256-digest-timingSafeEqual',
      lengthMatchesSanitized: trimmedInput.length === envPin.length,
      lengthMatchesNormalized: cleaned.length === normalizedEnv.length,
      sanitizedDigestMatched: matchesSanitized,
      rawEnvCompareRan,
      rawEnvDigestMatched: matchesRawEnv,
      normalizedCompareRan,
      normalizedDigestMatched: matchesNormalized,
      pinComparisonPassed: matched,
    };

    if (!matched) {
      emitTrialAdminAuthTrace({
        traceId,
        op: 'verifyMasterAdminPinAndIssueToken',
        envConfig: envSummary,
        incoming: {
          rawLen: rawString.length,
          trimmedLen: trimmedInput.length,
          normalizedLen: cleaned.length,
          hadInvisibleChars,
          hadOuterWhitespace,
          formatClass: incomingFormatClass,
        },
        comparison: comparisonTrace,
        outcome: 'DENY_ENV_DIGEST_MISMATCH',
        elapsedMs: Date.now() - startedMs,
      });
      throw new Error('INVALID_MASTER_PIN');
    }
  } else {
    if (!storedAdminCredential) {
      emitTrialAdminAuthTrace({
        traceId,
        op: 'verifyMasterAdminPinAndIssueToken',
        mode: 'claimed_scrypt',
        envConfig: envSummary,
        outcome: 'DENY_ADMIN_PIN_NOT_INITIALIZED',
        elapsedMs: Date.now() - startedMs,
      });
      throw new Error('ADMIN_PIN_NOT_INITIALIZED');
    }
    const candidateHash = crypto
      .scryptSync(`vecl:admin:v1:${cleaned}`, storedAdminCredential.salt, 32)
      .toString('hex');
    const scryptMatched = constantTimeHexEquals(candidateHash, storedAdminCredential.scryptHash);

    comparisonTrace = {
      mode: 'claimed_scrypt',
      algorithm: 'scrypt-timingSafeEqual',
      scryptMatched,
      pinComparisonPassed: scryptMatched,
    };

    if (!scryptMatched) {
      emitTrialAdminAuthTrace({
        traceId,
        op: 'verifyMasterAdminPinAndIssueToken',
        envConfig: envSummary,
        incoming: {
          rawLen: rawString.length,
          trimmedLen: trimmedInput.length,
          normalizedLen: cleaned.length,
          hadInvisibleChars,
          hadOuterWhitespace,
          formatClass: incomingFormatClass,
        },
        comparison: comparisonTrace,
        outcome: 'DENY_CLAIMED_SCRYPT_MISMATCH',
        elapsedMs: Date.now() - startedMs,
      });
      throw new Error('INVALID_MASTER_PIN');
    }
  }

  const expiresAtMs = nowMs + ADMIN_SESSION_TTL_MS;
  try {
    const adminToken = signHmacToken('vecl_admin_v1', {
      kind: 'admin_v1',
      adminId: 'master_pin_admin',
      role: 'SUPER_ADMIN',
      staffId: null,
      displayName: 'Super Admin',
      email: null,
      jti: crypto.randomBytes(12).toString('hex'),
      issuedAtMs: nowMs,
      expiresAtMs,
    } satisfies AdminSessionTokenPayload);

    emitTrialAdminAuthTrace({
      traceId,
      op: 'verifyMasterAdminPinAndIssueToken',
      envConfig: envSummary,
      incoming: {
        rawLen: rawString.length,
        trimmedLen: trimmedInput.length,
        normalizedLen: cleaned.length,
        hadInvisibleChars,
        hadOuterWhitespace,
        formatClass: incomingFormatClass,
      },
      comparison: comparisonTrace,
      hmacTokenMintStatus: 'OK',
      outcome: 'ALLOW',
      elapsedMs: Date.now() - startedMs,
    });

    return { adminToken, expiresAtMs };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'HMAC_SIGN_FAILED';
    emitTrialAdminAuthTrace({
      traceId,
      op: 'verifyMasterAdminPinAndIssueToken',
      envConfig: envSummary,
      incoming: {
        rawLen: rawString.length,
        trimmedLen: trimmedInput.length,
        normalizedLen: cleaned.length,
        hadInvisibleChars,
        hadOuterWhitespace,
        formatClass: incomingFormatClass,
      },
      comparison: comparisonTrace,
      hmacTokenMintStatus: errMsg.startsWith('LICENSE_HMAC_SECRET_MISSING_OR_WEAK')
        ? 'FAILED_LICENSE_HMAC_SECRET_MISSING_OR_WEAK'
        : 'FAILED_HMAC_SIGN',
      outcome: 'DENY_POST_MATCH_HMAC_SIGN_FAILED',
      elapsedMs: Date.now() - startedMs,
    });
    throw err;
  }
}

export function revokeAdminSessionToken(
  token: string,
  nowMs = Date.now()
): { revoked: boolean } {
  ensureTrialStoreLoaded();
  let verified: { valid: boolean; payload?: AdminSessionTokenPayload; reason?: string };
  try {
    verified = verifyHmacToken<AdminSessionTokenPayload>(token, 'vecl_admin_v1');
  } catch {
    return { revoked: false };
  }
  if (!verified.valid || !verified.payload || verified.payload.kind !== 'admin_v1') {
    return { revoked: false };
  }
  const jti = typeof verified.payload.jti === 'string' ? verified.payload.jti : '';
  const exp = typeof verified.payload.expiresAtMs === 'number' ? verified.payload.expiresAtMs : nowMs + ADMIN_SESSION_TTL_MS;
  if (jti) {
    revokedAdminTokenExpiries.set(jti, exp);
    persistTrialStoreToDisk(nowMs);
    return { revoked: true };
  }
  return { revoked: false };
}

export function revokeAllAdminSessionTokens(nowMs = Date.now()): { revokedBeforeMs: number } {
  ensureTrialStoreLoaded();
  adminSessionMinIssuedAtMs = Math.max(adminSessionMinIssuedAtMs, nowMs + 1);
  persistTrialStoreToDisk(nowMs);
  return { revokedBeforeMs: adminSessionMinIssuedAtMs };
}

export function verifyAdminSessionToken(
  token: string,
  nowMs = Date.now()
): {
  valid: boolean;
  payload?: AdminSessionTokenPayload;
  code?: 'INVALID_TOKEN' | 'TOKEN_EXPIRED' | 'TOKEN_REVOKED' | 'LICENSE_HMAC_SECRET_MISSING_OR_WEAK';
  error?: string;
} {
  ensureTrialStoreLoaded();
  let verified: { valid: boolean; payload?: AdminSessionTokenPayload; reason?: string };
  try {
    verified = verifyHmacToken<AdminSessionTokenPayload>(token, 'vecl_admin_v1');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('LICENSE_HMAC_SECRET_MISSING_OR_WEAK')) {
      emitTrialAdminAuthTrace({
        op: 'verifyAdminSessionToken',
        strictMode: isStrictProductionSecrets(),
        outcome: 'DENY_LICENSE_HMAC_SECRET_MISSING_OR_WEAK',
      });
      return {
        valid: false,
        code: 'LICENSE_HMAC_SECRET_MISSING_OR_WEAK',
        error:
          'Server signing secret (VECL_LICENSE_HMAC_SECRET) is missing or under 32 characters in strict production mode.',
      };
    }
    return {
      valid: false,
      code: 'INVALID_TOKEN',
      error: 'Admin session verification failed.',
    };
  }
  if (!verified.valid || !verified.payload || verified.payload.kind !== 'admin_v1') {
    emitTrialAdminAuthTrace({
      op: 'verifyAdminSessionToken',
      reason: verified.reason || 'INVALID_TOKEN',
      outcome: 'DENY_INVALID_TOKEN',
    });
    return {
      valid: false,
      code: 'INVALID_TOKEN',
      error: verified.reason || 'Invalid admin session token.',
    };
  }
  if (typeof verified.payload.expiresAtMs !== 'number' || nowMs >= verified.payload.expiresAtMs) {
    emitTrialAdminAuthTrace({
      op: 'verifyAdminSessionToken',
      outcome: 'DENY_TOKEN_EXPIRED',
    });
    return {
      valid: false,
      code: 'TOKEN_EXPIRED',
      error: 'Admin session has expired. Re-enter the Master Admin PIN.',
    };
  }
  if (
    (typeof verified.payload.issuedAtMs === 'number' && verified.payload.issuedAtMs < adminSessionMinIssuedAtMs) ||
    (typeof verified.payload.jti === 'string' && revokedAdminTokenExpiries.has(verified.payload.jti))
  ) {
    emitTrialAdminAuthTrace({
      op: 'verifyAdminSessionToken',
      outcome: 'DENY_TOKEN_REVOKED',
    });
    return {
      valid: false,
      code: 'TOKEN_REVOKED',
      error: 'Admin session was revoked or signed out. Re-enter your Staff or Master Admin PIN.',
    };
  }

  const resolvedRole: StaffRole =
    verified.payload.role === 'ADMIN' ||
    verified.payload.role === 'PROFESSOR' ||
    verified.payload.role === 'SUPER_ADMIN'
      ? verified.payload.role
      : 'SUPER_ADMIN';

  // For console-assigned Admin or Professor tokens, verify the staff issuer account is still ACTIVE
  if (verified.payload.staffId) {
    const staff = staffIssuersById.get(verified.payload.staffId);
    if (
      !staff ||
      staff.status !== 'ACTIVE' ||
      (typeof staff.minSessionIssuedAtMs === 'number' &&
        typeof verified.payload.issuedAtMs === 'number' &&
        verified.payload.issuedAtMs < staff.minSessionIssuedAtMs)
    ) {
      emitTrialAdminAuthTrace({
        op: 'verifyAdminSessionToken',
        staffId: verified.payload.staffId,
        outcome: 'DENY_STAFF_REVOKED_OR_ROTATED',
      });
      return {
        valid: false,
        code: 'TOKEN_REVOKED',
        error: 'This staff account was revoked or its PIN was rotated by the Super Admin.',
      };
    }
  }

  return {
    valid: true,
    payload: {
      ...verified.payload,
      role: resolvedRole,
      displayName:
        verified.payload.displayName ||
        (resolvedRole === 'SUPER_ADMIN' ? 'Super Admin' : resolvedRole),
    },
  };
}

// ============================================================================
// CONSOLE-MANAGED STAFF ISSUER ACCOUNTS (ADMIN & PROFESSOR ROLES)
// ============================================================================

const DEFAULT_OWNER_EMAILS = ['rubenllego12@gmail.com'];

function resolveOwnerEmailSet(): Set<string> {
  const raw = (process.env.VECL_OWNER_ADMIN_EMAILS || process.env.OWNER_ADMIN_EMAILS || '').trim();
  const list = raw
    ? raw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : [];
  return new Set([...DEFAULT_OWNER_EMAILS, ...list]);
}

function deriveStaffPinScryptDigest(normalizedPin: string, saltHex: string): string {
  return crypto.scryptSync(`vecl:staff:v1:${normalizedPin}`, saltHex, 32).toString('hex');
}

function generatePlainStaffPin(): string {
  for (let i = 0; i < 32; i++) {
    const num = crypto.randomInt(10_000_000, 100_000_000);
    const digits = String(num).padStart(8, '0');
    if (!isTrivialPinSequence(digits)) {
      return digits;
    }
  }
  return String(crypto.randomInt(10_000_000, 100_000_000)).padStart(8, '0');
}

function appendSystemAuditEvent(params: {
  eventType: TrialAuditEventType;
  trialId: string;
  maskedPin: string;
  durationHours?: TrialDurationHours;
  timestampMs: number;
  actor: string;
  deviceLabel?: string | null;
  deviceId?: string | null;
  detail: string;
}): TrialAuditEvent {
  const entry: TrialAuditEvent = {
    eventId: `evt_${crypto.randomBytes(6).toString('hex')}`,
    timestampMs: params.timestampMs,
    eventType: params.eventType,
    trialId: params.trialId,
    maskedPin: params.maskedPin,
    durationHours: params.durationHours ?? 4,
    actor: sanitizeAuditActor(params.actor, 'Super Admin'),
    deviceLabel: params.deviceLabel ? params.deviceLabel.trim().slice(0, 120) : null,
    maskedDeviceId: maskDeviceIdentifier(params.deviceId),
    detail: params.detail.trim().slice(0, 220),
  };
  auditEvents.unshift(entry);
  if (auditEvents.length > MAX_AUDIT_LOG_EVENTS) {
    auditEvents.length = MAX_AUDIT_LOG_EVENTS;
  }
  return entry;
}

export function toPublicStaffIssuerRecord(staff: StaffIssuerRecord): PublicStaffIssuerRecord {
  return {
    staffId: staff.staffId,
    displayName: staff.displayName,
    role: staff.role,
    email: staff.email,
    status: staff.status,
    createdBy: staff.createdBy,
    createdAtMs: staff.createdAtMs,
    revokedAtMs: staff.revokedAtMs,
    revokeReason: staff.revokeReason,
    lastLoginAtMs: staff.lastLoginAtMs,
    issuedCount: staff.issuedCount,
  };
}

export function listStaffIssuerAccounts(): PublicStaffIssuerRecord[] {
  ensureTrialStoreLoaded();
  return Array.from(staffIssuersById.values())
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .map(toPublicStaffIssuerRecord);
}

export function createStaffIssuerAccount(params: {
  displayName: string;
  role: AssignedStaffRole;
  email?: string | null;
  customPin?: string;
  actor?: string;
  nowMs?: number;
}): {
  staff: PublicStaffIssuerRecord;
  plainStaffPin: string;
  formattedStaffPin: string;
} {
  ensureTrialStoreLoaded();
  const nowMs = params.nowMs ?? Date.now();
  const displayName = (params.displayName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  if (displayName.length < 2) {
    throw new Error('INVALID_STAFF_NAME');
  }
  if (params.role !== 'ADMIN' && params.role !== 'PROFESSOR') {
    throw new Error('INVALID_STAFF_ROLE');
  }

  let normalizedEmail: string | null = null;
  if (typeof params.email === 'string' && params.email.trim()) {
    const candidate = params.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) || candidate.length > 160) {
      throw new Error('INVALID_STAFF_EMAIL');
    }
    for (const existing of staffIssuersById.values()) {
      if (existing.status === 'ACTIVE' && existing.email && existing.email === candidate) {
        throw new Error('STAFF_EMAIL_ALREADY_ASSIGNED');
      }
    }
    normalizedEmail = candidate;
  }

  let plainStaffPin: string;
  if (typeof params.customPin === 'string' && params.customPin.trim()) {
    const cleaned = normalizeTrialPin(params.customPin);
    if (!/^\d{6,12}$/.test(cleaned) || isTrivialPinSequence(cleaned)) {
      throw new Error('INVALID_STAFF_PIN_FORMAT');
    }
    plainStaffPin = cleaned;
  } else {
    plainStaffPin = generatePlainStaffPin();
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const pinScryptHash = deriveStaffPinScryptDigest(plainStaffPin, salt);
  const staffId = `staff_${crypto.randomBytes(8).toString('hex')}`;
  const actor = sanitizeAuditActor(params.actor, 'Super Admin');

  const record: StaffIssuerRecord = {
    staffId,
    displayName,
    role: params.role,
    email: normalizedEmail,
    pinSalt: salt,
    pinScryptHash,
    status: 'ACTIVE',
    createdBy: actor,
    createdAtMs: nowMs,
    revokedAtMs: null,
    revokeReason: null,
    lastLoginAtMs: null,
    minSessionIssuedAtMs: 0,
    issuedCount: 0,
  };

  staffIssuersById.set(staffId, record);
  appendSystemAuditEvent({
    eventType: 'STAFF_CREATED',
    trialId: staffId,
    maskedPin: `STAFF-${plainStaffPin.slice(-4)}`,
    timestampMs: nowMs,
    actor,
    detail: `Assigned ${params.role} issuer account for ${displayName}${normalizedEmail ? ` (${normalizedEmail})` : ''}`,
  });
  persistTrialStoreToDisk(nowMs);

  return {
    staff: toPublicStaffIssuerRecord(record),
    plainStaffPin,
    formattedStaffPin: plainStaffPin.length === 8 ? formatTrialPin(plainStaffPin) : plainStaffPin,
  };
}

export function rotateStaffIssuerPin(params: {
  staffId: string;
  customPin?: string;
  actor?: string;
  nowMs?: number;
}): {
  staff: PublicStaffIssuerRecord;
  plainStaffPin: string;
  formattedStaffPin: string;
} {
  ensureTrialStoreLoaded();
  const nowMs = params.nowMs ?? Date.now();
  const record = staffIssuersById.get(params.staffId);
  if (!record) {
    throw new Error('STAFF_NOT_FOUND');
  }

  let plainStaffPin: string;
  if (typeof params.customPin === 'string' && params.customPin.trim()) {
    const cleaned = normalizeTrialPin(params.customPin);
    if (!/^\d{6,12}$/.test(cleaned) || isTrivialPinSequence(cleaned)) {
      throw new Error('INVALID_STAFF_PIN_FORMAT');
    }
    plainStaffPin = cleaned;
  } else {
    plainStaffPin = generatePlainStaffPin();
  }

  const salt = crypto.randomBytes(16).toString('hex');
  record.pinSalt = salt;
  record.pinScryptHash = deriveStaffPinScryptDigest(plainStaffPin, salt);
  record.minSessionIssuedAtMs = nowMs + 1;

  const actor = sanitizeAuditActor(params.actor, 'Super Admin');
  appendSystemAuditEvent({
    eventType: 'STAFF_PIN_ROTATED',
    trialId: record.staffId,
    maskedPin: `STAFF-${plainStaffPin.slice(-4)}`,
    timestampMs: nowMs,
    actor,
    detail: `Rotated personal Staff PIN for ${record.role} ${record.displayName}; previous staff sessions invalidated`,
  });
  persistTrialStoreToDisk(nowMs);

  return {
    staff: toPublicStaffIssuerRecord(record),
    plainStaffPin,
    formattedStaffPin: plainStaffPin.length === 8 ? formatTrialPin(plainStaffPin) : plainStaffPin,
  };
}

export function setStaffIssuerRevocation(params: {
  staffId: string;
  revoked: boolean;
  reason?: string;
  actor?: string;
  nowMs?: number;
}): PublicStaffIssuerRecord {
  ensureTrialStoreLoaded();
  const nowMs = params.nowMs ?? Date.now();
  const record = staffIssuersById.get(params.staffId);
  if (!record) {
    throw new Error('STAFF_NOT_FOUND');
  }
  const actor = sanitizeAuditActor(params.actor, 'Super Admin');
  if (params.revoked) {
    record.status = 'REVOKED';
    record.revokedAtMs = nowMs;
    record.revokeReason = (params.reason || 'Revoked by Super Admin').trim().slice(0, 200);
    record.minSessionIssuedAtMs = nowMs + 1;
    appendSystemAuditEvent({
      eventType: 'STAFF_REVOKED',
      trialId: record.staffId,
      maskedPin: `STAFF-${record.role.slice(0, 4)}`,
      timestampMs: nowMs,
      actor,
      detail: `Revoked ${record.role} issuer account for ${record.displayName}: ${record.revokeReason}`,
    });
  } else {
    record.status = 'ACTIVE';
    record.revokedAtMs = null;
    record.revokeReason = null;
    appendSystemAuditEvent({
      eventType: 'RESTORED',
      trialId: record.staffId,
      maskedPin: `STAFF-${record.role.slice(0, 4)}`,
      timestampMs: nowMs,
      actor,
      detail: `Restored ${record.role} issuer account for ${record.displayName}`,
    });
  }
  persistTrialStoreToDisk(nowMs);
  return toPublicStaffIssuerRecord(record);
}

export function verifyStaffOrMasterPinAndIssueToken(
  rawPin: string,
  nowMs = Date.now()
): {
  adminToken: string;
  expiresAtMs: number;
  role: StaffRole;
  staffId: string | null;
  displayName: string;
  email: string | null;
} {
  ensureTrialStoreLoaded();
  try {
    const master = verifyMasterAdminPinAndIssueToken(rawPin, nowMs);
    return {
      adminToken: master.adminToken,
      expiresAtMs: master.expiresAtMs,
      role: 'SUPER_ADMIN',
      staffId: null,
      displayName: 'Super Admin',
      email: null,
    };
  } catch (err: unknown) {
    const errCode = err instanceof Error ? err.message : 'INVALID_MASTER_PIN';
    // Never fall through on policy/secret errors
    if (
      errCode === 'ADMIN_ENV_PIN_TOO_WEAK' ||
      errCode.startsWith('LICENSE_HMAC_SECRET_MISSING_OR_WEAK')
    ) {
      throw err;
    }

    const cleaned = normalizeTrialPin(String(rawPin || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim());
    if (/^\d{6,12}$/.test(cleaned)) {
      for (const staff of staffIssuersById.values()) {
        if (staff.status !== 'ACTIVE') continue;
        const candidateHash = deriveStaffPinScryptDigest(cleaned, staff.pinSalt);
        if (constantTimeHexEquals(candidateHash, staff.pinScryptHash)) {
          staff.lastLoginAtMs = nowMs;
          persistTrialStoreToDisk(nowMs);
          const issuedAtMs = Math.max(nowMs, staff.minSessionIssuedAtMs ?? 0);
          const expiresAtMs = issuedAtMs + ADMIN_SESSION_TTL_MS;
          const adminToken = signHmacToken('vecl_admin_v1', {
            kind: 'admin_v1',
            adminId: staff.staffId,
            role: staff.role,
            staffId: staff.staffId,
            displayName: staff.displayName,
            email: staff.email,
            jti: crypto.randomBytes(12).toString('hex'),
            issuedAtMs,
            expiresAtMs,
          } satisfies AdminSessionTokenPayload);
          return {
            adminToken,
            expiresAtMs,
            role: staff.role,
            staffId: staff.staffId,
            displayName: staff.displayName,
            email: staff.email,
          };
        }
      }
    }

    throw err;
  }
}

export function issueStaffSessionForVerifiedFirebaseUser(
  user: { uid: string; email: string | null; emailVerified: boolean },
  nowMs = Date.now()
): {
  adminToken: string;
  expiresAtMs: number;
  role: StaffRole;
  staffId: string | null;
  displayName: string;
  email: string;
} | null {
  ensureTrialStoreLoaded();
  if (!user.emailVerified || !user.email) {
    return null;
  }
  const normalizedEmail = user.email.trim().toLowerCase();
  if (resolveOwnerEmailSet().has(normalizedEmail)) {
    const expiresAtMs = nowMs + ADMIN_SESSION_TTL_MS;
    const adminToken = signHmacToken('vecl_admin_v1', {
      kind: 'admin_v1',
      adminId: `owner:${user.uid}`,
      role: 'SUPER_ADMIN',
      staffId: null,
      displayName: 'Super Admin',
      email: normalizedEmail,
      jti: crypto.randomBytes(12).toString('hex'),
      issuedAtMs: nowMs,
      expiresAtMs,
    } satisfies AdminSessionTokenPayload);
    return {
      adminToken,
      expiresAtMs,
      role: 'SUPER_ADMIN',
      staffId: null,
      displayName: 'Super Admin',
      email: normalizedEmail,
    };
  }

  for (const staff of staffIssuersById.values()) {
    if (staff.status === 'ACTIVE' && staff.email && staff.email === normalizedEmail) {
      staff.lastLoginAtMs = nowMs;
      persistTrialStoreToDisk(nowMs);
      const issuedAtMs = Math.max(nowMs, staff.minSessionIssuedAtMs ?? 0);
      const expiresAtMs = issuedAtMs + ADMIN_SESSION_TTL_MS;
      const adminToken = signHmacToken('vecl_admin_v1', {
        kind: 'admin_v1',
        adminId: staff.staffId,
        role: staff.role,
        staffId: staff.staffId,
        displayName: staff.displayName,
        email: normalizedEmail,
        jti: crypto.randomBytes(12).toString('hex'),
        issuedAtMs,
        expiresAtMs,
      } satisfies AdminSessionTokenPayload);
      return {
        adminToken,
        expiresAtMs,
        role: staff.role,
        staffId: staff.staffId,
        displayName: staff.displayName,
        email: normalizedEmail,
      };
    }
  }

  return null;
}

// ============================================================================
// ONE-DEVICE, ONE-TRIAL REGISTRY (SELF-SERVICE 30-MIN ENFORCEMENT + FINGERPRINT + FIRESTORE)
// ============================================================================

const FIRESTORE_DEVICE_LOCKS_COLLECTION = 'trialDeviceLocks';
const FIRESTORE_SYNC_TIMEOUT_MS = 1500;

export interface FirestoreDeviceLockAdapter {
  findLock: (docKeys: string[]) => Promise<ClaimedFreeTrialDeviceRecord | null>;
  saveLock: (record: ClaimedFreeTrialDeviceRecord) => Promise<void>;
  deleteLock: (docKeys: string[]) => Promise<void>;
}

let customFirestoreDeviceLockAdapter: FirestoreDeviceLockAdapter | null = null;

export function setFirestoreDeviceLockAdapterForTests(
  adapter: FirestoreDeviceLockAdapter | null
): void {
  customFirestoreDeviceLockAdapter = adapter;
}

function normalizeRawDeviceFingerprint(rawFingerprint: string | null | undefined): string | null {
  const clean = (rawFingerprint || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  if (clean.length < 16) return null;
  return hashDeviceFingerprint(clean);
}

function registerClaimedFreeTrialDevice(entry: ClaimedFreeTrialDeviceRecord): void {
  const cleanFpHash =
    typeof entry.deviceFingerprintHash === 'string' && entry.deviceFingerprintHash.length >= 16
      ? entry.deviceFingerprintHash
      : null;
  const normalized: ClaimedFreeTrialDeviceRecord = {
    ...entry,
    deviceFingerprintHash: cleanFpHash,
  };
  claimedFreeTrialDevicesByHash.set(normalized.deviceIdHash, normalized);
  if (cleanFpHash) {
    claimedFingerprintTrialByHash.set(cleanFpHash, normalized.deviceIdHash);
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getDefaultFirestoreDeviceLockAdapter(): FirestoreDeviceLockAdapter {
  return {
    async findLock(docKeys: string[]): Promise<ClaimedFreeTrialDeviceRecord | null> {
      if (docKeys.length === 0) return null;
      try {
        const db = await getAdminFirestore();
        if (!db) return null;
        return await withTimeout(
          (async () => {
            for (const docKey of docKeys) {
              const snap = await db.collection(FIRESTORE_DEVICE_LOCKS_COLLECTION).doc(docKey).get();
              if (snap.exists) {
                const data = snap.data() as Partial<ClaimedFreeTrialDeviceRecord> | undefined;
                if (data && typeof data.deviceIdHash === 'string' && data.deviceIdHash.length >= 16) {
                  return {
                    deviceIdHash: data.deviceIdHash,
                    deviceFingerprintHash:
                      typeof data.deviceFingerprintHash === 'string' ? data.deviceFingerprintHash : null,
                    maskedDeviceId:
                      typeof data.maskedDeviceId === 'string' ? data.maskedDeviceId : 'dev_••••',
                    deviceLabel:
                      typeof data.deviceLabel === 'string' ? data.deviceLabel : 'Workstation',
                    technicianName:
                      typeof data.technicianName === 'string' ? data.technicianName : 'Technician',
                    trialId: typeof data.trialId === 'string' ? data.trialId : 'trial_cloud_lock',
                    claimedAtMs:
                      typeof data.claimedAtMs === 'number' ? data.claimedAtMs : Date.now(),
                    durationHours:
                      typeof data.durationHours === 'number' && VALID_TRIAL_DURATIONS.has(data.durationHours)
                        ? (data.durationHours as TrialDurationHours)
                        : undefined,
                  };
                }
              }
            }
            return null;
          })(),
          FIRESTORE_SYNC_TIMEOUT_MS,
          null
        );
      } catch {
        return null;
      }
    },
    async saveLock(record: ClaimedFreeTrialDeviceRecord): Promise<void> {
      try {
        const db = await getAdminFirestore();
        if (!db) return;
        const docData = {
          deviceIdHash: record.deviceIdHash,
          deviceFingerprintHash: record.deviceFingerprintHash ?? null,
          maskedDeviceId: record.maskedDeviceId,
          deviceLabel: record.deviceLabel,
          technicianName: record.technicianName,
          trialId: record.trialId,
          claimedAtMs: record.claimedAtMs,
          durationHours: record.durationHours ?? SELF_SERVICE_TRIAL_DURATION_HOURS,
        };
        const writes: Promise<unknown>[] = [
          db
            .collection(FIRESTORE_DEVICE_LOCKS_COLLECTION)
            .doc(`dev_${record.deviceIdHash}`)
            .set(docData, { merge: true }),
        ];
        if (record.deviceFingerprintHash) {
          writes.push(
            db
              .collection(FIRESTORE_DEVICE_LOCKS_COLLECTION)
              .doc(`fp_${record.deviceFingerprintHash}`)
              .set(docData, { merge: true })
          );
        }
        await withTimeout(Promise.all(writes).then(() => undefined), FIRESTORE_SYNC_TIMEOUT_MS, undefined);
      } catch {
        // Offline or non-Firebase environments gracefully rely on local durable store + vault
      }
    },
    async deleteLock(docKeys: string[]): Promise<void> {
      if (docKeys.length === 0) return;
      try {
        const db = await getAdminFirestore();
        if (!db) return;
        await withTimeout(
          Promise.all(
            docKeys.map((k) => db.collection(FIRESTORE_DEVICE_LOCKS_COLLECTION).doc(k).delete())
          ).then(() => undefined),
          FIRESTORE_SYNC_TIMEOUT_MS,
          undefined
        );
      } catch {
        // Ignore offline/unavailable cloud delete errors cleanly
      }
    },
  };
}

function resolveFirestoreDeviceLockAdapter(): FirestoreDeviceLockAdapter {
  return customFirestoreDeviceLockAdapter ?? getDefaultFirestoreDeviceLockAdapter();
}

export function getDeviceTrialEligibility(
  deviceId: string,
  deviceFingerprint?: string | null
): DeviceTrialEligibility {
  ensureTrialStoreLoaded();
  const cleanDeviceId = (deviceId || '').trim();
  const fpHash = normalizeRawDeviceFingerprint(deviceFingerprint);
  const hasValidDeviceId = cleanDeviceId.length >= 6;
  const devHash = hasValidDeviceId ? hashDeviceIdentifier(cleanDeviceId) : null;

  if (devHash) {
    const direct = claimedFreeTrialDevicesByHash.get(devHash);
    if (direct) {
      if (fpHash && !direct.deviceFingerprintHash) {
        direct.deviceFingerprintHash = fpHash;
        claimedFingerprintTrialByHash.set(fpHash, direct.deviceIdHash);
        persistTrialStoreToDisk();
      }
      return {
        hasUsedFreeTrial: true,
        claimedAtMs: direct.claimedAtMs,
        maskedDeviceId: direct.maskedDeviceId,
        trialId: direct.trialId,
        matchedBy: 'DEVICE_ID',
      };
    }
  }

  if (fpHash) {
    const linkedDevHash = claimedFingerprintTrialByHash.get(fpHash);
    const fpRecord = linkedDevHash ? claimedFreeTrialDevicesByHash.get(linkedDevHash) : undefined;
    if (fpRecord) {
      return {
        hasUsedFreeTrial: true,
        claimedAtMs: fpRecord.claimedAtMs,
        maskedDeviceId: fpRecord.maskedDeviceId,
        trialId: fpRecord.trialId,
        matchedBy: 'FINGERPRINT',
      };
    }
    for (const entry of claimedFreeTrialDevicesByHash.values()) {
      if (entry.deviceFingerprintHash && entry.deviceFingerprintHash === fpHash) {
        claimedFingerprintTrialByHash.set(fpHash, entry.deviceIdHash);
        return {
          hasUsedFreeTrial: true,
          claimedAtMs: entry.claimedAtMs,
          maskedDeviceId: entry.maskedDeviceId,
          trialId: entry.trialId,
          matchedBy: 'FINGERPRINT',
        };
      }
    }
  }

  // Defense-in-depth fallback for legacy self-service trials before schema v3
  if (devHash) {
    for (const raw of trialsById.values()) {
      const rec = ensureBackfilledRecordHistory(raw);
      if (rec.accountOrigin !== 'SELF_SERVICE') continue;
      if (rec.freeTrialMarkResetAtMs) continue;
      const matchHistory = (rec.deviceHistory || []).some((h) => h.deviceIdHash === devHash);
      if (rec.boundDeviceId === cleanDeviceId || matchHistory) {
        return {
          hasUsedFreeTrial: true,
          claimedAtMs: rec.activatedAtMs ?? rec.createdAtMs,
          maskedDeviceId: maskDeviceIdentifier(cleanDeviceId),
          trialId: rec.trialId,
          matchedBy: 'LEGACY_RECORD',
        };
      }
    }
  }

  return {
    hasUsedFreeTrial: false,
    claimedAtMs: null,
    maskedDeviceId: hasValidDeviceId ? maskDeviceIdentifier(cleanDeviceId) : null,
    trialId: null,
    matchedBy: null,
  };
}

export async function getDeviceTrialEligibilityWithCloudSync(
  deviceId: string,
  deviceFingerprint?: string | null
): Promise<DeviceTrialEligibility> {
  const local = getDeviceTrialEligibility(deviceId, deviceFingerprint);
  if (local.hasUsedFreeTrial) {
    return local;
  }

  const cleanDeviceId = (deviceId || '').trim();
  const devHash = cleanDeviceId.length >= 6 ? hashDeviceIdentifier(cleanDeviceId) : null;
  const fpHash = normalizeRawDeviceFingerprint(deviceFingerprint);

  const lookupKeys: string[] = [];
  if (devHash) lookupKeys.push(`dev_${devHash}`);
  if (fpHash) lookupKeys.push(`fp_${fpHash}`);
  if (lookupKeys.length === 0) {
    return local;
  }

  const cloudRecord = await resolveFirestoreDeviceLockAdapter().findLock(lookupKeys);
  if (cloudRecord) {
    registerClaimedFreeTrialDevice(cloudRecord);
    persistTrialStoreToDisk();
    return {
      hasUsedFreeTrial: true,
      claimedAtMs: cloudRecord.claimedAtMs,
      maskedDeviceId: cloudRecord.maskedDeviceId,
      trialId: cloudRecord.trialId,
      matchedBy: 'FIRESTORE_LOCK',
    };
  }

  return local;
}

export function listClaimedFreeTrialDevices(): ClaimedFreeTrialDeviceRecord[] {
  ensureTrialStoreLoaded();
  return Array.from(claimedFreeTrialDevicesByHash.values()).sort(
    (a, b) => b.claimedAtMs - a.claimedAtMs
  );
}

function collectFirestoreLockKeysToDelete(
  cleanHash: string,
  existing: ClaimedFreeTrialDeviceRecord
): string[] {
  const keys = new Set<string>([`dev_${cleanHash}`]);
  if (existing.deviceFingerprintHash) {
    keys.add(`fp_${existing.deviceFingerprintHash}`);
  }
  for (const [keyHash, rec] of claimedFreeTrialDevicesByHash.entries()) {
    if (
      rec.trialId === existing.trialId ||
      (existing.deviceFingerprintHash && rec.deviceFingerprintHash === existing.deviceFingerprintHash)
    ) {
      keys.add(`dev_${keyHash}`);
      if (rec.deviceFingerprintHash) keys.add(`fp_${rec.deviceFingerprintHash}`);
      claimedFreeTrialDevicesByHash.delete(keyHash);
    }
  }
  for (const [fpHash, targetDevHash] of claimedFingerprintTrialByHash.entries()) {
    if (targetDevHash === cleanHash || fpHash === existing.deviceFingerprintHash) {
      keys.add(`fp_${fpHash}`);
      claimedFingerprintTrialByHash.delete(fpHash);
    }
  }
  return Array.from(keys);
}

export function resetClaimedFreeTrialDevice(
  deviceIdHash: string,
  actor = 'Super Admin',
  nowMs = Date.now()
): { removed: boolean; record: ClaimedFreeTrialDeviceRecord | null } {
  ensureTrialStoreLoaded();
  const cleanHash = (deviceIdHash || '').trim();
  const existing = claimedFreeTrialDevicesByHash.get(cleanHash) || null;
  if (!existing) {
    return { removed: false, record: null };
  }
  claimedFreeTrialDevicesByHash.delete(cleanHash);
  const deletedCloudKeys = collectFirestoreLockKeysToDelete(cleanHash, existing);
  // Stamp matching legacy/self-service trial records so the defense-in-depth fallback respects this Super Admin reset
  for (const raw of trialsById.values()) {
    const rec = ensureBackfilledRecordHistory(raw);
    if (rec.accountOrigin !== 'SELF_SERVICE') continue;
    const matchesBound =
      typeof rec.boundDeviceId === 'string' &&
      rec.boundDeviceId.trim().length > 0 &&
      hashDeviceIdentifier(rec.boundDeviceId.trim()) === cleanHash;
    const matchesHistory = (rec.deviceHistory || []).some((h) => h.deviceIdHash === cleanHash);
    if (rec.trialId === existing.trialId || matchesBound || matchesHistory) {
      rec.freeTrialMarkResetAtMs = nowMs;
      trialsById.set(rec.trialId, rec);
    }
  }
  appendSystemAuditEvent({
    eventType: 'DEVICE_TRIAL_RESET',
    trialId: existing.trialId,
    maskedPin: '••••-FREE',
    timestampMs: nowMs,
    actor,
    deviceLabel: existing.deviceLabel,
    detail: `Super Admin cleared one-trial-per-device mark for ${existing.maskedDeviceId} (${existing.deviceLabel})`,
  });
  persistTrialStoreToDisk(nowMs);
  void resolveFirestoreDeviceLockAdapter().deleteLock(deletedCloudKeys);
  return { removed: true, record: existing };
}

export async function resetClaimedFreeTrialDeviceWithCloudSync(
  deviceIdHash: string,
  actor = 'Super Admin',
  nowMs = Date.now()
): Promise<{ removed: boolean; record: ClaimedFreeTrialDeviceRecord | null }> {
  ensureTrialStoreLoaded();
  const cleanHash = (deviceIdHash || '').trim();
  const existing = claimedFreeTrialDevicesByHash.get(cleanHash) || null;
  if (!existing) {
    return { removed: false, record: null };
  }
  const deletedCloudKeys = collectFirestoreLockKeysToDelete(cleanHash, existing);
  claimedFreeTrialDevicesByHash.delete(cleanHash);
  for (const raw of trialsById.values()) {
    const rec = ensureBackfilledRecordHistory(raw);
    if (rec.accountOrigin !== 'SELF_SERVICE') continue;
    const matchesBound =
      typeof rec.boundDeviceId === 'string' &&
      rec.boundDeviceId.trim().length > 0 &&
      hashDeviceIdentifier(rec.boundDeviceId.trim()) === cleanHash;
    const matchesHistory = (rec.deviceHistory || []).some((h) => h.deviceIdHash === cleanHash);
    if (rec.trialId === existing.trialId || matchesBound || matchesHistory) {
      rec.freeTrialMarkResetAtMs = nowMs;
      trialsById.set(rec.trialId, rec);
    }
  }
  appendSystemAuditEvent({
    eventType: 'DEVICE_TRIAL_RESET',
    trialId: existing.trialId,
    maskedPin: '••••-FREE',
    timestampMs: nowMs,
    actor,
    deviceLabel: existing.deviceLabel,
    detail: `Super Admin cleared one-trial-per-device mark for ${existing.maskedDeviceId} (${existing.deviceLabel})`,
  });
  persistTrialStoreToDisk(nowMs);
  await resolveFirestoreDeviceLockAdapter().deleteLock(deletedCloudKeys);
  return { removed: true, record: existing };
}

// ============================================================================
// 8-DIGIT TRIAL PIN CREATION, REDEMPTION, SINGLE-DEVICE & EXPIRY ENFORCEMENT
// ============================================================================

function formatDurLabel(h: TrialDurationHours): string {
  return h === 0.5
    ? '30m'
    : h === 720
      ? '30d'
      : h === 2160
        ? '3m'
        : h === 4320
          ? '6m'
          : h === 8760
            ? '1y'
            : `${h}h`;
}

export function createTrialPinRecord(params: {
  durationHours: number;
  unusedExpiryHours?: number;
  notes?: string;
  actor?: string;
  accountOrigin?: AccountOrigin;
  issuedByRole?: AccountIssuerRole;
  issuedByActor?: string;
  staffId?: string | null;
  allowDeviceSwitch?: boolean;
  nowMs?: number;
}): {
  plainPin: string;
  formattedPin: string;
  record: PublicTrialPinRecord;
} {
  ensureTrialStoreLoaded();
  const hours = Number(params.durationHours);
  const accountOrigin: AccountOrigin = params.accountOrigin ?? 'STAFF_ISSUED';
  if (accountOrigin === 'SELF_SERVICE') {
    if (hours !== SELF_SERVICE_TRIAL_DURATION_HOURS) {
      throw new Error('Self-service pre-trial duration is strictly 30 minutes (0.5 hours).');
    }
  } else if (!Number.isInteger(hours) || !STAFF_ISSUABLE_DURATIONS.has(hours)) {
    throw new Error(
      'Trial duration must be 3h, 4h, 5h, 6h, 30 days (720h), 3 months (2160h), 6 months (4320h), or 1 year (8760h).'
    );
  }
  const durationHours = hours as TrialDurationHours;
  const nowMs = params.nowMs ?? Date.now();
  const unusedExpiryHours =
    typeof params.unusedExpiryHours === 'number' &&
    Number.isFinite(params.unusedExpiryHours) &&
    params.unusedExpiryHours >= 1 &&
    params.unusedExpiryHours <= 8760
      ? Math.floor(params.unusedExpiryHours)
      : DEFAULT_UNUSED_EXPIRY_HOURS;

  const issuedByRole: AccountIssuerRole =
    params.issuedByRole ?? (accountOrigin === 'SELF_SERVICE' ? 'SELF_SERVICE' : 'SUPER_ADMIN');
  const issuedByActor = sanitizeAuditActor(
    params.issuedByActor ?? params.actor,
    accountOrigin === 'SELF_SERVICE' ? 'Self-Service' : 'Super Admin'
  );
  const allowDeviceSwitch =
    typeof params.allowDeviceSwitch === 'boolean'
      ? params.allowDeviceSwitch
      : accountOrigin === 'STAFF_ISSUED';

  let plainPin = generatePlainTrialPin(durationHours);
  let lookupHash = computePinLookupHash(plainPin);
  while (trialIdByLookupHash.has(lookupHash)) {
    plainPin = generatePlainTrialPin(durationHours);
    lookupHash = computePinLookupHash(plainPin);
  }
  wipedLookupHashesInProcess.delete(lookupHash);

  const salt = crypto.randomBytes(16).toString('hex');
  const scryptHash = derivePinScryptDigest(plainPin, salt);
  const trialId = `trial_${lookupHash.slice(0, 16)}`;
  const cleanNotes = typeof params.notes === 'string' ? params.notes.trim().slice(0, 200) : '';

  const record: TrialPinRecord = {
    trialId,
    maskedPin: `••••-${plainPin.slice(-4)}`,
    pinLookupHash: lookupHash,
    pinSalt: salt,
    pinScryptHash: scryptHash,
    durationHours,
    maxDevices: 1,
    unusedExpiryHours,
    createdAtMs: nowMs,
    unusedExpiresAtMs: nowMs + unusedExpiryHours * 3_600_000,
    activatedAtMs: null,
    expiresAtMs: null,
    revokedAtMs: null,
    revokeReason: null,
    boundDeviceId: null,
    boundDeviceLabel: null,
    lastSeenAtMs: null,
    notes: cleanNotes,
    deviceHistory: [],
    totalActivations: 0,
    accountOrigin,
    issuedByRole,
    issuedByActor,
    allowDeviceSwitch,
    activeSessionId: null,
    sessionVersion: 0,
    lastTakeoverFromLabel: null,
    lastTakeoverAtMs: null,
  };

  trialsById.set(trialId, record);
  trialIdByLookupHash.set(lookupHash, trialId);

  if (params.staffId) {
    const staff = staffIssuersById.get(params.staffId);
    if (staff) {
      staff.issuedCount = (staff.issuedCount ?? 0) + 1;
    }
  }

  appendAuditEvent({
    eventType: 'GENERATED',
    record,
    timestampMs: nowMs,
    actor: issuedByActor,
    detail:
      accountOrigin === 'STAFF_ISSUED'
        ? `Issued ${formatDurLabel(durationHours)} switchable single-session pass by ${issuedByRole} (pickup ${unusedExpiryHours}h)${cleanNotes ? ` — ${cleanNotes}` : ''}`
        : `Issued ${formatDurLabel(durationHours)} single-device self-service trial PIN (pickup ${unusedExpiryHours}h)${cleanNotes ? ` — ${cleanNotes}` : ''}`,
  });
  persistTrialStoreToDisk(nowMs);

  return {
    plainPin,
    formattedPin: formatTrialPin(plainPin),
    record: toPublicTrialPinRecord(record, nowMs),
  };
}

export function signTrialSessionToken(record: TrialPinRecord, nowMs = Date.now()): string {
  const expiresAtMs = record.expiresAtMs ?? nowMs + Math.round(record.durationHours * 3_600_000);
  return signHmacToken('vecl_trial_v1', {
    kind: 'trial_v1',
    trialId: record.trialId,
    deviceId: record.boundDeviceId || '',
    issuedAtMs: nowMs,
    expiresAtMs,
    sessionId: record.activeSessionId ?? undefined,
    sessionVersion: record.sessionVersion ?? 1,
    accountOrigin: record.accountOrigin ?? 'STAFF_ISSUED',
    issuedByRole: record.issuedByRole ?? 'SUPER_ADMIN',
    issuedByActor: record.issuedByActor ?? 'Super Admin',
    allowDeviceSwitch: record.allowDeviceSwitch ?? true,
    maskedPin: record.maskedPin,
    durationHours: record.durationHours,
    unusedExpiryHours: record.unusedExpiryHours,
    createdAtMs: record.createdAtMs,
    unusedExpiresAtMs: record.unusedExpiresAtMs,
    activatedAtMs: record.activatedAtMs ?? nowMs,
    boundDeviceLabel: record.boundDeviceLabel,
    notes: record.notes,
    totalActivations: record.totalActivations ?? 1,
  } satisfies TrialTokenPayload);
}

export async function redeemTrialPin(params: {
  rawPin: string;
  deviceId: string;
  deviceLabel?: string;
  nowMs?: number;
}): Promise<{
  record: PublicTrialPinRecord;
  trialToken: string;
  newlyActivated: boolean;
  tookOverFromLabel: string | null;
  serverNowMs: number;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const normalizedPin = normalizeTrialPin(params.rawPin || '');
  if (!isValidTrialPinFormat(normalizedPin)) {
    throw new Error('INVALID_PIN_FORMAT');
  }

  const deviceId = (params.deviceId || '').trim().slice(0, 128);
  if (!deviceId || deviceId.length < 6) {
    throw new Error('DEVICE_ID_REQUIRED');
  }
  const rawDeviceLabel = (params.deviceLabel || '').trim().slice(0, 120);

  const lookupHash = computePinLookupHash(normalizedPin);
  if (trialRedemptionLocks.has(lookupHash)) {
    throw new Error('REDEMPTION_IN_PROGRESS');
  }
  trialRedemptionLocks.add(lookupHash);

  try {
    ensureTrialStoreLoaded();
    let trialId = trialIdByLookupHash.get(lookupHash);
    let existing = trialId ? trialsById.get(trialId) : undefined;

    // Serverless Cold-Start Rehydration (non-strict preview/dev mode only):
    const allowStatelessPinRehydration =
      !isStrictProductionSecrets() ||
      (process.env.VECL_ALLOW_STATELESS_TRIAL_PIN_REHYDRATION ?? '').trim().toLowerCase() === 'true';

    if (allowStatelessPinRehydration && (!trialId || !existing) && !wipedLookupHashesInProcess.has(lookupHash)) {
      const statelessCheck = verifyStatelessTrialPin(normalizedPin);
      const candidateTrialId = `trial_${lookupHash.slice(0, 16)}`;
      if (
        statelessCheck.valid &&
        statelessCheck.durationHours &&
        !revokedTrialIdsInProcess.has(candidateTrialId)
      ) {
        const reconstructedTrialId = candidateTrialId;
        const alreadyById = trialsById.get(reconstructedTrialId);
        if (alreadyById) {
          trialId = reconstructedTrialId;
          existing = alreadyById;
          trialIdByLookupHash.set(lookupHash, reconstructedTrialId);
        } else {
          const salt = crypto.randomBytes(16).toString('hex');
          const scryptHash = derivePinScryptDigest(normalizedPin, salt);
          const reconstructed: TrialPinRecord = {
            trialId: reconstructedTrialId,
            maskedPin: `••••-${normalizedPin.slice(-4)}`,
            pinLookupHash: lookupHash,
            pinSalt: salt,
            pinScryptHash: scryptHash,
            durationHours: statelessCheck.durationHours,
            maxDevices: 1,
            unusedExpiryHours: DEFAULT_UNUSED_EXPIRY_HOURS,
            createdAtMs: nowMs,
            unusedExpiresAtMs: nowMs + DEFAULT_UNUSED_EXPIRY_HOURS * 3_600_000,
            activatedAtMs: null,
            expiresAtMs: null,
            revokedAtMs: null,
            revokeReason: null,
            boundDeviceId: null,
            boundDeviceLabel: null,
            lastSeenAtMs: null,
            notes: '',
            deviceHistory: [],
            totalActivations: 0,
            accountOrigin: 'STAFF_ISSUED',
            issuedByRole: 'SUPER_ADMIN',
            issuedByActor: 'Super Admin',
            allowDeviceSwitch: true,
            activeSessionId: null,
            sessionVersion: 0,
            lastTakeoverFromLabel: null,
            lastTakeoverAtMs: null,
          };
          trialsById.set(reconstructedTrialId, reconstructed);
          trialIdByLookupHash.set(lookupHash, reconstructedTrialId);
          trialId = reconstructedTrialId;
          existing = reconstructed;
        }
      }
    }

    if (!trialId || !existing) {
      throw new Error('PIN_NOT_FOUND');
    }
    const record = ensureBackfilledRecordHistory(existing);
    trialsById.set(trialId, record);

    if (record.pinSalt && record.pinScryptHash && !record.pinLookupHash.startsWith('imported:')) {
      const candidateHash = derivePinScryptDigest(normalizedPin, record.pinSalt);
      if (!constantTimeHexEquals(candidateHash, record.pinScryptHash)) {
        throw new Error('PIN_NOT_FOUND');
      }
    }

    const status = computeEffectiveTrialStatus(record, nowMs);
    if (status === 'REVOKED') {
      throw new Error('TRIAL_REVOKED');
    }
    if (status === 'EXPIRED') {
      throw new Error(record.activatedAtMs === null ? 'UNUSED_TRIAL_EXPIRED' : 'TRIAL_EXPIRED');
    }

    // Policy Enforcement:
    // - Self-service 4h trial (allowDeviceSwitch === false): strictly bound to original device.
    // - Staff-issued pass (Super Admin / Admin / Professor, allowDeviceSwitch === true):
    //   may log in on a different device, automatically invalidating & logging out the prior device.
    const isDifferentDevice = record.boundDeviceId !== null && record.boundDeviceId !== deviceId;
    if (isDifferentDevice && !record.allowDeviceSwitch) {
      throw new Error('DEVICE_LIMIT_REACHED');
    }

    const wasUnboundBeforeRedeem = record.boundDeviceId === null;
    const previousDeviceLabel = isDifferentDevice ? record.boundDeviceLabel : null;
    let newlyActivated = false;
    if (record.activatedAtMs === null) {
      record.activatedAtMs = nowMs;
      record.expiresAtMs = nowMs + Math.round(record.durationHours * 3_600_000);
      newlyActivated = true;
    }

    // Mint a new active session nonce and bump sessionVersion on first activation, device reset re-bind,
    // or cross-device takeover so the previously active workstation is immediately logged out.
    if (newlyActivated || wasUnboundBeforeRedeem || isDifferentDevice || !record.activeSessionId) {
      record.activeSessionId = crypto.randomBytes(16).toString('hex');
      record.sessionVersion = (record.sessionVersion ?? 0) + 1;
    }

    const resolvedDeviceLabel =
      rawDeviceLabel || (!isDifferentDevice ? record.boundDeviceLabel : null) || 'Technician Workstation';
    if (isDifferentDevice) {
      record.lastTakeoverFromLabel = previousDeviceLabel || 'Previous Workstation';
      record.lastTakeoverAtMs = nowMs;
    }
    record.boundDeviceId = deviceId;
    record.boundDeviceLabel = resolvedDeviceLabel;
    record.lastSeenAtMs = nowMs;
    record.totalActivations = (record.totalActivations ?? 0) + 1;

    // Track cumulative unique devices bound across lifetime (preserved across device switches/resets)
    const devHash = hashDeviceIdentifier(deviceId);
    const maskedDevId = maskDeviceIdentifier(deviceId) || 'dev_••••';
    const history = Array.isArray(record.deviceHistory) ? record.deviceHistory : [];
    const existingDeviceEntry = history.find((item) => item.deviceIdHash === devHash);
    let isNewUniqueDevice = false;
    if (existingDeviceEntry) {
      existingDeviceEntry.lastSeenAtMs = nowMs;
      existingDeviceEntry.activationCount += 1;
      existingDeviceEntry.deviceLabel = resolvedDeviceLabel;
    } else {
      isNewUniqueDevice = true;
      history.push({
        deviceIdHash: devHash,
        maskedDeviceId: maskedDevId,
        deviceLabel: resolvedDeviceLabel,
        firstSeenAtMs: nowMs,
        lastSeenAtMs: nowMs,
        activationCount: 1,
      });
    }
    record.deviceHistory = history;

    if (newlyActivated) {
      appendAuditEvent({
        eventType: 'ACTIVATED',
        record,
        timestampMs: nowMs,
        actor: resolvedDeviceLabel,
        deviceLabel: resolvedDeviceLabel,
        deviceId,
        detail: `Activated ${formatDurLabel(record.durationHours)} window on device #${history.length} (session v${record.sessionVersion})`,
      });
    } else if (isDifferentDevice) {
      appendAuditEvent({
        eventType: 'SESSION_TAKEOVER',
        record,
        timestampMs: nowMs,
        actor: resolvedDeviceLabel,
        deviceLabel: resolvedDeviceLabel,
        deviceId,
        detail: `Switched active session to ${resolvedDeviceLabel} (v${record.sessionVersion}); auto-logged out ${previousDeviceLabel || 'previous workstation'}`,
      });
    } else if (wasUnboundBeforeRedeem) {
      appendAuditEvent({
        eventType: 'DEVICE_BIND',
        record,
        timestampMs: nowMs,
        actor: resolvedDeviceLabel,
        deviceLabel: resolvedDeviceLabel,
        deviceId,
        detail: isNewUniqueDevice
          ? `Bound new workstation (unique device #${history.length}) after device reset`
          : `Re-bound previously seen workstation after device reset`,
      });
    } else {
      appendAuditEvent({
        eventType: 'REVERIFIED',
        record,
        timestampMs: nowMs,
        actor: resolvedDeviceLabel,
        deviceLabel: resolvedDeviceLabel,
        deviceId,
        detail: `Re-verified active session on bound workstation (login #${record.totalActivations})`,
      });
    }

    persistTrialStoreToDisk(nowMs);

    const trialToken = signTrialSessionToken(record, nowMs);

    return {
      record: toPublicTrialPinRecord(record, nowMs),
      trialToken,
      newlyActivated,
      tookOverFromLabel: previousDeviceLabel,
      serverNowMs: nowMs,
    };
  } finally {
    trialRedemptionLocks.delete(lookupHash);
  }
}

/**
 * Self-service trial account registration for technicians on the landing page.
 * Strictly enforced policy rules:
 * 1) Strictly 30-minute (0.5h) duration only (longer durations require Super Admin, Admin, or Professor).
 * 2) One device, one free trial only — permanently marks both workstation ID and browser/hardware
 *    fingerprint (synced to Firestore) so the same device cannot create another free trial.
 * 3) Locked to its registered device (no cross-device switching).
 */
export async function registerSelfServiceTrialPin(params: {
  technicianName: string;
  bayLabel?: string;
  deviceId: string;
  deviceFingerprint?: string | null;
  nowMs?: number;
}): Promise<{
  plainPin: string;
  formattedPin: string;
  record: PublicTrialPinRecord;
  trialToken: string;
  serverNowMs: number;
}> {
  ensureTrialStoreLoaded();
  const nowMs = params.nowMs ?? Date.now();
  const rawTechName = (params.technicianName || '').trim();
  const cleanTechName = rawTechName.length >= 2 ? rawTechName.slice(0, 80) : 'Technician';
  const rawBayLabel = (params.bayLabel || '').trim();
  const cleanBayLabel = rawBayLabel.length >= 2 ? rawBayLabel.slice(0, 80) : 'Workstation Bay';

  const deviceId = (params.deviceId || '').trim().slice(0, 128);
  if (!deviceId || deviceId.length < 6) {
    throw new Error('DEVICE_ID_REQUIRED');
  }

  const devHash = hashDeviceIdentifier(deviceId);
  const fpHash = normalizeRawDeviceFingerprint(params.deviceFingerprint);
  const lockKeys = [`reg:dev:${devHash}`, ...(fpHash ? [`reg:fp:${fpHash}`] : [])];
  if (lockKeys.some((k) => trialRedemptionLocks.has(k))) {
    throw new Error('REDEMPTION_IN_PROGRESS');
  }
  for (const k of lockKeys) trialRedemptionLocks.add(k);

  try {
    // Enforce One Device, One Free Trial Only (workstation ID + browser fingerprint + Firestore lock)
    const eligibility = await getDeviceTrialEligibilityWithCloudSync(
      deviceId,
      params.deviceFingerprint
    );
    if (eligibility.hasUsedFreeTrial) {
      appendSystemAuditEvent({
        eventType: 'DEVICE_TRIAL_BLOCKED',
        trialId: eligibility.trialId || 'device_trial_guard',
        maskedPin: '••••-FREE',
        durationHours: SELF_SERVICE_TRIAL_DURATION_HOURS,
        timestampMs: nowMs,
        actor: `Self-Service (${cleanTechName})`,
        deviceLabel: `${cleanTechName} · ${cleanBayLabel}`,
        deviceId,
        detail: `Blocked duplicate 30m free trial registration on already-marked device ${eligibility.maskedDeviceId || 'dev_••••'}${eligibility.matchedBy === 'FINGERPRINT' || eligibility.matchedBy === 'FIRESTORE_LOCK' ? ` (${eligibility.matchedBy.toLowerCase()})` : ''}`,
      });
      persistTrialStoreToDisk(nowMs);
      throw new Error('DEVICE_TRIAL_ALREADY_USED');
    }

    // Create single-device 30-minute (0.5h) self-service trial PIN record
    const created = createTrialPinRecord({
      durationHours: SELF_SERVICE_TRIAL_DURATION_HOURS,
      notes: `Self-Service: ${cleanTechName} (${cleanBayLabel})`,
      actor: `Self-Service (${cleanTechName})`,
      accountOrigin: 'SELF_SERVICE',
      issuedByRole: 'SELF_SERVICE',
      issuedByActor: `Self-Service (${cleanTechName})`,
      allowDeviceSwitch: false,
      nowMs,
    });

    // Immediately redeem and bind this workstation
    const activated = await redeemTrialPin({
      rawPin: created.plainPin,
      deviceId,
      deviceLabel: `${cleanTechName} · ${cleanBayLabel}`,
      nowMs,
    });

    // Permanently mark this device + browser fingerprint as having claimed its one-time 30m free trial
    const maskedDevId = maskDeviceIdentifier(deviceId) || 'dev_••••';
    const claimedRecord: ClaimedFreeTrialDeviceRecord = {
      deviceIdHash: devHash,
      deviceFingerprintHash: fpHash,
      maskedDeviceId: maskedDevId,
      deviceLabel: `${cleanTechName} · ${cleanBayLabel}`,
      technicianName: cleanTechName,
      trialId: activated.record.trialId,
      claimedAtMs: nowMs,
      durationHours: SELF_SERVICE_TRIAL_DURATION_HOURS,
    };
    registerClaimedFreeTrialDevice(claimedRecord);
    appendSystemAuditEvent({
      eventType: 'DEVICE_TRIAL_MARKED',
      trialId: activated.record.trialId,
      maskedPin: activated.record.maskedPin,
      durationHours: SELF_SERVICE_TRIAL_DURATION_HOURS,
      timestampMs: nowMs,
      actor: `Self-Service (${cleanTechName})`,
      deviceLabel: `${cleanTechName} · ${cleanBayLabel}`,
      deviceId,
      detail: `Marked device ${maskedDevId} as having consumed its one-time 30m free trial`,
    });
    persistTrialStoreToDisk(nowMs);
    await resolveFirestoreDeviceLockAdapter().saveLock(claimedRecord);

    return {
      plainPin: created.plainPin,
      formattedPin: created.formattedPin,
      record: activated.record,
      trialToken: activated.trialToken,
      serverNowMs: activated.serverNowMs,
    };
  } finally {
    for (const k of lockKeys) trialRedemptionLocks.delete(k);
  }
}

export function verifyTrialBearerToken(
  token: string,
  deviceIdHeader?: string,
  nowMs = Date.now()
): {
  valid: boolean;
  record?: TrialPinRecord;
  publicRecord?: PublicTrialPinRecord;
  payload?: TrialTokenPayload;
  replacedByDeviceLabel?: string | null;
  statusCode?: number;
  code?: string;
  error?: string;
} {
  ensureTrialStoreLoaded();
  let verified: { valid: boolean; payload?: TrialTokenPayload; reason?: string };
  try {
    verified = verifyHmacToken<TrialTokenPayload>(token, 'vecl_trial_v1');
  } catch (err: unknown) {
    return {
      valid: false,
      statusCode: 401,
      code: 'INVALID_TOKEN',
      error: err instanceof Error ? err.message : 'Invalid trial access token.',
    };
  }
  if (!verified.valid || !verified.payload || verified.payload.kind !== 'trial_v1') {
    return {
      valid: false,
      statusCode: 401,
      code: 'INVALID_TOKEN',
      error: verified.reason || 'Invalid trial access token.',
    };
  }

  const payload = verified.payload;
  let record = trialsById.get(payload.trialId);

  // Serverless Cold-Start Rehydration:
  // Reconstructs verified token state on cold start; never resurrects a revoked trial.
  if (
    !record &&
    payload.trialId &&
    !revokedTrialIdsInProcess.has(payload.trialId) &&
    payload.deviceId &&
    typeof payload.expiresAtMs === 'number'
  ) {
    const durationHours: TrialDurationHours =
      typeof payload.durationHours === 'number' && VALID_TRIAL_DURATIONS.has(payload.durationHours)
        ? (payload.durationHours as TrialDurationHours)
        : 4;
    const createdAtMs = typeof payload.createdAtMs === 'number' ? payload.createdAtMs : payload.issuedAtMs;
    const activatedAtMs = typeof payload.activatedAtMs === 'number' ? payload.activatedAtMs : payload.issuedAtMs;
    const unusedExpiryHours =
      typeof payload.unusedExpiryHours === 'number' ? payload.unusedExpiryHours : DEFAULT_UNUSED_EXPIRY_HOURS;
    const unusedExpiresAtMs =
      typeof payload.unusedExpiresAtMs === 'number'
        ? payload.unusedExpiresAtMs
        : createdAtMs + unusedExpiryHours * 3_600_000;
    const rehydrated = ensureBackfilledRecordHistory({
      trialId: payload.trialId,
      maskedPin: typeof payload.maskedPin === 'string' && payload.maskedPin ? payload.maskedPin : '••••-TRIAL',
      pinLookupHash: `rehydrated:${payload.trialId}`,
      pinSalt: '',
      pinScryptHash: '',
      durationHours,
      maxDevices: 1,
      unusedExpiryHours,
      createdAtMs,
      unusedExpiresAtMs,
      activatedAtMs,
      expiresAtMs: payload.expiresAtMs,
      revokedAtMs: null,
      revokeReason: null,
      boundDeviceId: payload.deviceId,
      boundDeviceLabel: payload.boundDeviceLabel || 'Technician Workstation',
      lastSeenAtMs: nowMs,
      notes: typeof payload.notes === 'string' ? payload.notes : '',
      totalActivations: typeof payload.totalActivations === 'number' ? payload.totalActivations : 1,
      accountOrigin: payload.accountOrigin,
      issuedByRole: payload.issuedByRole,
      issuedByActor: payload.issuedByActor,
      allowDeviceSwitch: payload.allowDeviceSwitch,
      activeSessionId: payload.sessionId ?? null,
      sessionVersion: payload.sessionVersion ?? 1,
    });
    trialsById.set(payload.trialId, rehydrated);
    record = rehydrated;
    persistTrialStoreToDisk(nowMs);
  }

  if (!record) {
    return {
      valid: false,
      statusCode: 403,
      code: 'TRIAL_REVOKED',
      error: 'Trial PIN session is no longer valid.',
    };
  }

  const normalizedRecord = ensureBackfilledRecordHistory(record);
  trialsById.set(normalizedRecord.trialId, normalizedRecord);
  record = normalizedRecord;

  const status = computeEffectiveTrialStatus(record, nowMs);
  if (status === 'REVOKED') {
    return {
      valid: false,
      statusCode: 403,
      code: 'TRIAL_REVOKED',
      error: `Trial PIN access was revoked${record.revokeReason ? `: ${record.revokeReason}` : '.'}`,
      payload,
    };
  }

  const cleanHeaderDevice = (deviceIdHeader || '').trim();
  // Reject stolen/copied token presented from a different workstation header than the token itself
  if (cleanHeaderDevice && payload.deviceId && cleanHeaderDevice !== payload.deviceId) {
    return {
      valid: false,
      statusCode: 403,
      code: 'DEVICE_LIMIT_REACHED',
      error: 'Single-device token mismatch. Enter your 8-digit PIN on this workstation to sign in.',
      payload,
    };
  }

  // Single Active Session Enforcement (Auto-Logout Device A when Device B takes over)
  const deviceSuperseded = Boolean(record.boundDeviceId && payload.deviceId !== record.boundDeviceId);
  const sessionNonceSuperseded = Boolean(
    record.activeSessionId && payload.sessionId && payload.sessionId !== record.activeSessionId
  );
  const versionSuperseded = Boolean(
    typeof record.sessionVersion === 'number' &&
      record.sessionVersion > 0 &&
      typeof payload.sessionVersion === 'number' &&
      payload.sessionVersion < record.sessionVersion
  );

  if (deviceSuperseded || sessionNonceSuperseded || versionSuperseded) {
    if (record.allowDeviceSwitch) {
      const newerLabel = record.boundDeviceLabel || 'another workstation';
      return {
        valid: false,
        statusCode: 401,
        code: 'SESSION_REPLACED',
        replacedByDeviceLabel: record.boundDeviceLabel,
        error: `This account was signed in on another device (${newerLabel}), so this workstation was automatically logged out.`,
        payload,
      };
    }
    return {
      valid: false,
      statusCode: 403,
      code: 'DEVICE_LIMIT_REACHED',
      error: 'Trial device binding was reset or transferred. Re-enter the trial PIN to bind this workstation.',
      payload,
    };
  }

  if (cleanHeaderDevice && record.boundDeviceId && cleanHeaderDevice !== record.boundDeviceId) {
    return {
      valid: false,
      statusCode: 403,
      code: 'DEVICE_LIMIT_REACHED',
      error: 'Single-device trial limit reached. This 8-digit trial PIN is bound to another workstation.',
      payload,
    };
  }

  if (status === 'EXPIRED' || nowMs >= payload.expiresAtMs) {
    return {
      valid: false,
      statusCode: 403,
      code: 'TRIAL_EXPIRED',
      error:
        'Your trial PIN session has expired. AI tools and exports are locked. Enter a new 8-digit Trial PIN or Staff/Admin PIN to continue.',
      payload,
    };
  }

  record.lastSeenAtMs = nowMs;
  return {
    valid: true,
    record,
    publicRecord: toPublicTrialPinRecord(record, nowMs),
    payload,
  };
}

export function getTrialStatusForDevice(
  deviceId: string,
  bearerToken?: string,
  nowMs = Date.now()
): {
  accessState: 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'TRIAL_REVOKED' | 'SESSION_REPLACED' | 'UNLICENSED';
  hasAccess: boolean;
  trial: PublicTrialPinRecord | null;
  trialToken: string | null;
  replacedByDeviceLabel?: string | null;
  deviceTrialEligibility: DeviceTrialEligibility;
  serverNowMs: number;
} {
  ensureTrialStoreLoaded();
  const cleanDeviceId = (deviceId || '').trim();
  const deviceTrialEligibility = getDeviceTrialEligibility(cleanDeviceId);

  if (bearerToken && bearerToken.startsWith('vecl_trial_v1.')) {
    const check = verifyTrialBearerToken(bearerToken, cleanDeviceId || undefined, nowMs);
    if (check.valid && check.record) {
      return {
        accessState: 'TRIAL_ACTIVE',
        hasAccess: true,
        trial: toPublicTrialPinRecord(check.record, nowMs),
        trialToken: bearerToken,
        replacedByDeviceLabel: null,
        deviceTrialEligibility,
        serverNowMs: nowMs,
      };
    }
    const payloadRec = check.payload ? trialsById.get(check.payload.trialId) : undefined;
    if (check.code === 'SESSION_REPLACED') {
      return {
        accessState: 'SESSION_REPLACED',
        hasAccess: false,
        trial: null,
        trialToken: null,
        replacedByDeviceLabel: check.replacedByDeviceLabel ?? null,
        deviceTrialEligibility,
        serverNowMs: nowMs,
      };
    }
    if (check.code === 'TRIAL_REVOKED') {
      return {
        accessState: 'TRIAL_REVOKED',
        hasAccess: false,
        trial: payloadRec ? toPublicTrialPinRecord(payloadRec, nowMs) : null,
        trialToken: null,
        replacedByDeviceLabel: null,
        deviceTrialEligibility,
        serverNowMs: nowMs,
      };
    }
    if (check.code === 'TRIAL_EXPIRED') {
      return {
        accessState: 'TRIAL_EXPIRED',
        hasAccess: false,
        trial: payloadRec ? toPublicTrialPinRecord(payloadRec, nowMs) : null,
        trialToken: null,
        replacedByDeviceLabel: null,
        deviceTrialEligibility,
        serverNowMs: nowMs,
      };
    }
  }

  if (!cleanDeviceId || cleanDeviceId.length < 6) {
    return {
      accessState: 'UNLICENSED',
      hasAccess: false,
      trial: null,
      trialToken: null,
      replacedByDeviceLabel: null,
      deviceTrialEligibility,
      serverNowMs: nowMs,
    };
  }

  // Find latest activated trial bound strictly to this workstation device ID
  const boundTrials = Array.from(trialsById.values())
    .filter((t) => t.boundDeviceId === cleanDeviceId && t.activatedAtMs !== null)
    .sort((a, b) => (b.activatedAtMs ?? 0) - (a.activatedAtMs ?? 0));

  if (boundTrials.length === 0) {
    return {
      accessState: 'UNLICENSED',
      hasAccess: false,
      trial: null,
      trialToken: null,
      replacedByDeviceLabel: null,
      deviceTrialEligibility,
      serverNowMs: nowMs,
    };
  }

  const latest = boundTrials[0];
  const status = computeEffectiveTrialStatus(latest, nowMs);
  if (status === 'ACTIVE') {
    return {
      accessState: 'TRIAL_ACTIVE',
      // Security: Never mint or return a signed Bearer token from a bare deviceId lookup.
      hasAccess: false,
      trial: toPublicTrialPinRecord(latest, nowMs),
      trialToken: null,
      replacedByDeviceLabel: null,
      deviceTrialEligibility,
      serverNowMs: nowMs,
    };
  }
  if (status === 'REVOKED') {
    return {
      accessState: 'TRIAL_REVOKED',
      hasAccess: false,
      trial: toPublicTrialPinRecord(latest, nowMs),
      trialToken: null,
      replacedByDeviceLabel: null,
      deviceTrialEligibility,
      serverNowMs: nowMs,
    };
  }

  return {
    accessState: 'TRIAL_EXPIRED',
    hasAccess: false,
    trial: toPublicTrialPinRecord(latest, nowMs),
    trialToken: null,
    replacedByDeviceLabel: null,
    deviceTrialEligibility,
    serverNowMs: nowMs,
  };
}

export function listAllTrialPinsForAdmin(nowMs = Date.now()): PublicTrialPinRecord[] {
  ensureTrialStoreLoaded();
  return Array.from(trialsById.values())
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .map((rec) => toPublicTrialPinRecord(rec, nowMs));
}

export function getAdminTrialAuditSnapshot(nowMs = Date.now()): {
  trials: PublicTrialPinRecord[];
  auditLog: TrialAuditEvent[];
  summary: AdminTrialAuditSummary;
  serverNowMs: number;
} {
  ensureTrialStoreLoaded();
  const trials = listAllTrialPinsForAdmin(nowMs);
  let activePins = 0;
  let unusedPins = 0;
  let expiredPins = 0;
  let revokedPins = 0;
  let expiringSoonPins = 0;
  let totalUniqueDevicesUsed = 0;
  let totalActivations = 0;

  for (const t of trials) {
    if (t.status === 'ACTIVE') {
      activePins += 1;
      if (
        t.remainingSeconds !== null &&
        t.remainingSeconds > 0 &&
        t.remainingSeconds < LOW_TIME_WARNING_THRESHOLD_SEC
      ) {
        expiringSoonPins += 1;
      }
    } else if (t.status === 'UNUSED') {
      unusedPins += 1;
    } else if (t.status === 'EXPIRED') {
      expiredPins += 1;
    } else if (t.status === 'REVOKED') {
      revokedPins += 1;
    }
    totalUniqueDevicesUsed += t.totalDevicesUsed;
    totalActivations += t.totalActivations;
  }

  let activeStaffIssuers = 0;
  for (const s of staffIssuersById.values()) {
    if (s.status === 'ACTIVE') activeStaffIssuers += 1;
  }

  return {
    trials,
    auditLog: auditEvents.slice().sort((a, b) => b.timestampMs - a.timestampMs),
    summary: {
      totalPins: trials.length,
      activePins,
      unusedPins,
      expiredPins,
      revokedPins,
      expiringSoonPins,
      totalUniqueDevicesUsed,
      totalActivations,
      markedFreeTrialDevices: claimedFreeTrialDevicesByHash.size,
      activeStaffIssuers,
    },
    serverNowMs: nowMs,
  };
}

export function setTrialPinRevocation(params: {
  trialId: string;
  revoked: boolean;
  reason?: string;
  actor?: string;
  nowMs?: number;
}): PublicTrialPinRecord {
  ensureTrialStoreLoaded();
  const record = trialsById.get(params.trialId);
  if (!record) {
    throw new Error('TRIAL_NOT_FOUND');
  }
  const nowMs = params.nowMs ?? Date.now();
  if (params.revoked) {
    record.revokedAtMs = nowMs;
    record.revokeReason = (params.reason || 'Revoked by administrator').trim().slice(0, 200);
    revokedTrialIdsInProcess.add(record.trialId);
    appendAuditEvent({
      eventType: 'REVOKED',
      record,
      timestampMs: nowMs,
      actor: params.actor || 'Master Admin',
      deviceLabel: record.boundDeviceLabel,
      deviceId: record.boundDeviceId,
      detail: record.revokeReason,
    });
  } else {
    record.revokedAtMs = null;
    record.revokeReason = null;
    revokedTrialIdsInProcess.delete(record.trialId);
    appendAuditEvent({
      eventType: 'RESTORED',
      record,
      timestampMs: nowMs,
      actor: params.actor || 'Master Admin',
      deviceLabel: record.boundDeviceLabel,
      deviceId: record.boundDeviceId,
      detail: 'Trial PIN access restored by administrator',
    });
  }
  persistTrialStoreToDisk();
  return toPublicTrialPinRecord(record, nowMs);
}

export function resetTrialPinDevice(
  trialId: string,
  nowMs = Date.now(),
  actor?: string
): PublicTrialPinRecord {
  ensureTrialStoreLoaded();
  const record = trialsById.get(trialId);
  if (!record) {
    throw new Error('TRIAL_NOT_FOUND');
  }
  const prevDeviceLabel = record.boundDeviceLabel;
  const prevDeviceId = record.boundDeviceId;
  record.boundDeviceId = null;
  record.boundDeviceLabel = null;
  record.activeSessionId = null;
  record.sessionVersion = (record.sessionVersion ?? 0) + 1;
  appendAuditEvent({
    eventType: 'DEVICE_RESET',
    record,
    timestampMs: nowMs,
    actor: actor || 'Super Admin',
    deviceLabel: prevDeviceLabel,
    deviceId: prevDeviceId,
    detail: `Cleared active workstation binding${prevDeviceLabel ? ` from ${prevDeviceLabel}` : ''} (session v${record.sessionVersion}); cumulative history retained`,
  });
  persistTrialStoreToDisk(nowMs);
  return toPublicTrialPinRecord(record, nowMs);
}

// ============================================================================
// HISTORICAL AUDIT & TRIAL PIN CSV RESTORATION
// ============================================================================

const VALID_AUDIT_EVENT_TYPES = new Set<TrialAuditEventType>([
  'GENERATED',
  'ACTIVATED',
  'DEVICE_BIND',
  'SESSION_TAKEOVER',
  'REVERIFIED',
  'DEVICE_RESET',
  'DEVICE_TRIAL_MARKED',
  'DEVICE_TRIAL_BLOCKED',
  'DEVICE_TRIAL_RESET',
  'STAFF_CREATED',
  'STAFF_PIN_ROTATED',
  'STAFF_REVOKED',
  'REVOKED',
  'RESTORED',
  'IMPORTED',
]);

function stripCsvFormulaGuard(raw: string): string {
  const clean = raw.replace(/\0/g, '').trim();
  if (/^'[=+\-@\t]/.test(clean)) {
    return clean.slice(1);
  }
  return clean;
}

function parseRfc4180CsvRows(rawCsv: string): string[][] {
  const text = rawCsv.charCodeAt(0) === 0xfeff ? rawCsv.slice(1) : rawCsv;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += ch;
      }
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }

    if (rows.length > MAX_IMPORT_CSV_ROWS) {
      throw new Error(`INVALID_CSV_SIZE: Exceeds maximum allowed ${MAX_IMPORT_CSV_ROWS} CSV rows.`);
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function parseDurationHoursFromCsv(raw: string): TrialDurationHours | null {
  const clean = stripCsvFormulaGuard(raw).toLowerCase();
  if (!clean) return null;
  if (
    clean === '0.5' ||
    clean === '0.5h' ||
    clean === '30m' ||
    clean === '30min' ||
    clean === '30 mins' ||
    clean === '30 minute' ||
    clean === '30 minutes'
  ) {
    return 0.5;
  }
  if (clean === '3' || clean === '3h' || clean === '3 hours' || clean === '3 hour') return 3;
  if (clean === '4' || clean === '4h' || clean === '4 hours' || clean === '4 hour') return 4;
  if (clean === '5' || clean === '5h' || clean === '5 hours' || clean === '5 hour') return 5;
  if (clean === '6' || clean === '6h' || clean === '6 hours' || clean === '6 hour') return 6;
  if (clean === '720' || clean === '30d' || clean === '30 days' || clean === '30 day') return 720;
  if (clean === '2160' || clean === '3m' || clean === '3 months' || clean === '3 month') return 2160;
  if (clean === '4320' || clean === '6m' || clean === '6 months' || clean === '6 month') return 4320;
  if (clean === '8760' || clean === '1y' || clean === '1 year' || clean === '12 months') return 8760;
  const numeric = Number(clean.replace(/[^\d.]/g, ''));
  if (VALID_TRIAL_DURATIONS.has(numeric)) {
    return numeric as TrialDurationHours;
  }
  return null;
}

function parseOptionalIsoTimestampMs(raw: string): number | null {
  const clean = stripCsvFormulaGuard(raw);
  if (
    !clean ||
    clean.toLowerCase() === 'not activated' ||
    clean.toLowerCase() === 'pending' ||
    clean.toLowerCase() === 'n/a'
  ) {
    return null;
  }
  const ms = Date.parse(clean);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeImportedTrialId(raw: string): string | null {
  const clean = stripCsvFormulaGuard(raw).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return clean.length >= 4 ? clean : null;
}

function normalizeImportedMaskedPin(raw: string): string {
  const clean = stripCsvFormulaGuard(raw);
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `••••-${digits.slice(-4)}`;
  }
  return '••••-0000';
}

function normalizeImportedMaskedDeviceId(raw: string): string | null {
  const clean = stripCsvFormulaGuard(raw);
  if (!clean) return null;
  const tail = clean.replace(/[^a-zA-Z0-9]/g, '').slice(-4);
  if (!tail) return null;
  return `dev_•••${tail}`;
}

export interface AuditCsvImportResult {
  importedEvents: number;
  skippedDuplicateEvents: number;
  importedTrials: number;
  skippedExistingTrials: number;
  skippedInvalidRows: number;
  snapshot: ReturnType<typeof getAdminTrialAuditSnapshot>;
}

export function importHistoricalAuditCsv(params: {
  csvContent: string;
  filename?: string;
  actor?: string;
  nowMs?: number;
}): AuditCsvImportResult {
  ensureTrialStoreLoaded();
  if (typeof params.csvContent !== 'string' || !params.csvContent.trim()) {
    throw new Error('INVALID_CSV_FORMAT: Uploaded CSV file is empty.');
  }
  if (Buffer.byteLength(params.csvContent, 'utf8') > MAX_IMPORT_CSV_BYTES) {
    throw new Error('INVALID_CSV_SIZE: Uploaded CSV exceeds the 1 MB limit.');
  }

  const nowMs = params.nowMs ?? Date.now();
  const rows = parseRfc4180CsvRows(params.csvContent);
  let activeSection: 'NONE' | 'AUDIT_EVENTS' | 'TRIAL_SUMMARY' = 'NONE';
  let headerMap: Record<string, number> = {};
  let recognizedAtLeastOneSection = false;

  const existingEventIds = new Set<string>(auditEvents.map((e) => e.eventId));
  let importedEvents = 0;
  let skippedDuplicateEvents = 0;
  let importedTrials = 0;
  let skippedExistingTrials = 0;
  let skippedInvalidRows = 0;

  const getCell = (r: string[], colName: string): string => {
    const idx = headerMap[colName.toLowerCase()];
    return idx !== undefined && idx < r.length ? r[idx] : '';
  };

  for (const rawRow of rows) {
    const trimmedCols = rawRow.map((c) => c.trim());
    if (trimmedCols.every((c) => c.length === 0)) {
      continue;
    }

    const firstCellUpper = stripCsvFormulaGuard(trimmedCols[0]).toUpperCase();
    if (firstCellUpper.startsWith('VIRTUAL ECU LAB')) {
      continue;
    }
    if (firstCellUpper === 'SECTION 1: SECURITY AUDIT EVENT LOG') {
      activeSection = 'AUDIT_EVENTS';
      headerMap = {};
      continue;
    }
    if (firstCellUpper === 'SECTION 2: TRIAL PIN & USAGE SUMMARY') {
      activeSection = 'TRIAL_SUMMARY';
      headerMap = {};
      continue;
    }

    const lowerCols = trimmedCols.map((c) => stripCsvFormulaGuard(c).toLowerCase());
    if (
      lowerCols.includes('timestamp (iso)') &&
      lowerCols.includes('event id') &&
      lowerCols.includes('event type') &&
      lowerCols.includes('trial id')
    ) {
      activeSection = 'AUDIT_EVENTS';
      headerMap = {};
      lowerCols.forEach((col, idx) => {
        if (col) headerMap[col] = idx;
      });
      recognizedAtLeastOneSection = true;
      continue;
    }

    if (
      lowerCols.includes('trial id') &&
      lowerCols.includes('masked pin') &&
      lowerCols.includes('status') &&
      lowerCols.includes('created at (iso)')
    ) {
      activeSection = 'TRIAL_SUMMARY';
      headerMap = {};
      lowerCols.forEach((col, idx) => {
        if (col) headerMap[col] = idx;
      });
      recognizedAtLeastOneSection = true;
      continue;
    }

    if (activeSection === 'NONE' || Object.keys(headerMap).length === 0) {
      continue;
    }

    if (activeSection === 'AUDIT_EVENTS') {
      const timestampMs = parseOptionalIsoTimestampMs(getCell(trimmedCols, 'timestamp (iso)'));
      const rawEventId = stripCsvFormulaGuard(getCell(trimmedCols, 'event id'))
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
      const rawEventType = stripCsvFormulaGuard(getCell(trimmedCols, 'event type')).toUpperCase();
      const trialId = normalizeImportedTrialId(getCell(trimmedCols, 'trial id'));
      const durationHours = parseDurationHoursFromCsv(getCell(trimmedCols, 'duration window'));

      if (
        timestampMs === null ||
        !rawEventId ||
        !VALID_AUDIT_EVENT_TYPES.has(rawEventType as TrialAuditEventType) ||
        !trialId ||
        durationHours === null
      ) {
        skippedInvalidRows += 1;
        continue;
      }

      if (existingEventIds.has(rawEventId)) {
        skippedDuplicateEvents += 1;
        continue;
      }

      existingEventIds.add(rawEventId);
      auditEvents.push({
        eventId: rawEventId,
        timestampMs,
        eventType: rawEventType as TrialAuditEventType,
        trialId,
        maskedPin: normalizeImportedMaskedPin(getCell(trimmedCols, 'masked pin')),
        durationHours,
        actor: sanitizeAuditActor(stripCsvFormulaGuard(getCell(trimmedCols, 'actor')), 'Admin'),
        deviceLabel:
          stripCsvFormulaGuard(getCell(trimmedCols, 'workstation label')).slice(0, 120) || null,
        maskedDeviceId: normalizeImportedMaskedDeviceId(
          getCell(trimmedCols, 'masked device id')
        ),
        detail: stripCsvFormulaGuard(getCell(trimmedCols, 'detail')).slice(0, 220),
      });
      importedEvents += 1;
      continue;
    }

    if (activeSection === 'TRIAL_SUMMARY') {
      const trialId = normalizeImportedTrialId(getCell(trimmedCols, 'trial id'));
      const durationHours = parseDurationHoursFromCsv(getCell(trimmedCols, 'duration window'));
      const createdAtMs = parseOptionalIsoTimestampMs(getCell(trimmedCols, 'created at (iso)'));
      const statusStr = stripCsvFormulaGuard(getCell(trimmedCols, 'status')).toUpperCase();

      if (!trialId || durationHours === null || createdAtMs === null) {
        skippedInvalidRows += 1;
        continue;
      }

      // Preserve live credentials & bindings when a PIN already exists in the active store
      if (trialsById.has(trialId)) {
        skippedExistingTrials += 1;
        continue;
      }

      const activatedAtMs = parseOptionalIsoTimestampMs(getCell(trimmedCols, 'activated at (iso)'));
      const expiryIsoMs = parseOptionalIsoTimestampMs(
        getCell(trimmedCols, 'expires / pickup by (iso)')
      );
      const rawBoundLabel = stripCsvFormulaGuard(getCell(trimmedCols, 'bound workstation label'));
      const boundDeviceLabel =
        rawBoundLabel && rawBoundLabel.toLowerCase() !== 'unbound'
          ? rawBoundLabel.slice(0, 120)
          : null;
      const uniqueDevicesCount = Math.max(
        0,
        Math.min(50, Math.floor(Number(stripCsvFormulaGuard(getCell(trimmedCols, 'unique devices used'))) || 0))
      );
      const totalActivationsCount = Math.max(
        uniqueDevicesCount,
        Math.floor(Number(stripCsvFormulaGuard(getCell(trimmedCols, 'total activations'))) || 0)
      );
      const revokeReason =
        stripCsvFormulaGuard(getCell(trimmedCols, 'revoke reason')).slice(0, 200) || null;
      const notes = stripCsvFormulaGuard(getCell(trimmedCols, 'notes')).slice(0, 200);

      const isRevoked = statusStr === 'REVOKED';
      const unusedExpiresAtMs =
        activatedAtMs === null && expiryIsoMs !== null
          ? expiryIsoMs
          : createdAtMs + DEFAULT_UNUSED_EXPIRY_HOURS * 3_600_000;
      const expiresAtMs =
        activatedAtMs !== null
          ? expiryIsoMs ?? activatedAtMs + durationHours * 3_600_000
          : null;

      // Historical audit-only entries use a non-SHA256 placeholder hash and are never added to trialIdByLookupHash
      const syntheticHistory: TrialDeviceUsageRecord[] = [];
      for (let d = 0; d < uniqueDevicesCount; d += 1) {
        const isLatest = d === 0;
        syntheticHistory.push({
          deviceIdHash: `imported_hist_${trialId}_${d}`,
          maskedDeviceId: `dev_•••H${String(d + 1).padStart(3, '0')}`,
          deviceLabel:
            isLatest && boundDeviceLabel ? boundDeviceLabel : `Archived Workstation #${d + 1}`,
          firstSeenAtMs: activatedAtMs ?? createdAtMs,
          lastSeenAtMs: expiresAtMs ?? activatedAtMs ?? createdAtMs,
          activationCount:
            isLatest && totalActivationsCount >= uniqueDevicesCount
              ? totalActivationsCount - (uniqueDevicesCount - 1)
              : 1,
        });
      }

      const restoredRecord: TrialPinRecord = {
        trialId,
        maskedPin: normalizeImportedMaskedPin(getCell(trimmedCols, 'masked pin')),
        pinLookupHash: `imported:${trialId}`,
        pinSalt: 'imported_audit_only',
        pinScryptHash: '',
        durationHours,
        maxDevices: 1,
        unusedExpiryHours: Math.max(
          1,
          Math.round((unusedExpiresAtMs - createdAtMs) / 3_600_000) || DEFAULT_UNUSED_EXPIRY_HOURS
        ),
        createdAtMs,
        unusedExpiresAtMs,
        activatedAtMs,
        expiresAtMs,
        revokedAtMs: isRevoked ? (expiresAtMs ?? activatedAtMs ?? createdAtMs) : null,
        revokeReason: isRevoked ? revokeReason || 'Restored as revoked from audit CSV' : null,
        boundDeviceId:
          boundDeviceLabel && !isRevoked && statusStr === 'ACTIVE'
            ? `imported_hist_${trialId}_0`
            : null,
        boundDeviceLabel,
        lastSeenAtMs: activatedAtMs ?? createdAtMs,
        notes,
        deviceHistory: syntheticHistory,
        totalActivations: totalActivationsCount,
      };

      trialsById.set(trialId, restoredRecord);
      importedTrials += 1;
    }
  }

  if (!recognizedAtLeastOneSection) {
    throw new Error(
      'INVALID_CSV_FORMAT: Uploaded file does not contain AutoElectric Lab Pro Security Audit Log or Trial PIN Summary columns.'
    );
  }

  if (importedEvents > 0 || importedTrials > 0) {
    const cleanFilename = (params.filename || 'audit-log.csv')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 80);
    auditEvents.push({
      eventId: `evt_${crypto.randomBytes(6).toString('hex')}`,
      timestampMs: nowMs,
      eventType: 'IMPORTED',
      trialId: 'audit_restore',
      maskedPin: '••••-CSV',
      durationHours: 4,
      actor: sanitizeAuditActor(params.actor, 'Master Admin'),
      deviceLabel: null,
      maskedDeviceId: null,
      detail: `Restored ${importedEvents} audit event(s) and ${importedTrials} historical PIN record(s) from ${cleanFilename}`,
    });
  }

  auditEvents.sort((a, b) => b.timestampMs - a.timestampMs);
  if (auditEvents.length > MAX_AUDIT_LOG_EVENTS) {
    auditEvents.length = MAX_AUDIT_LOG_EVENTS;
  }

  if (importedEvents > 0 || importedTrials > 0) {
    persistTrialStoreToDisk();
  }

  return {
    importedEvents,
    skippedDuplicateEvents,
    importedTrials,
    skippedExistingTrials,
    skippedInvalidRows,
    snapshot: getAdminTrialAuditSnapshot(nowMs),
  };
}

// ============================================================================
// SERVERLESS COLD-START ENCRYPTED REGISTRY VAULT (AES-256-GCM + ZLIB)
// ============================================================================

const VAULT_TOKEN_PREFIX = 'vecl_vault_v1';
const MAX_VAULT_TRIALS = 80;
const MAX_VAULT_AUDIT_EVENTS = 120;
const MAX_VAULT_TOKEN_CHARS = 240_000;
const MAX_VAULT_DECOMPRESSED_BYTES = 512 * 1024;
export const MAX_VAULT_HEADER_BYTES = 8192;

interface EncryptedVaultPayload {
  schemaVersion: 2 | 3;
  updatedAtMs: number;
  trials: TrialPinRecord[];
  auditLog: TrialAuditEvent[];
  claimedFreeTrialDevices?: ClaimedFreeTrialDeviceRecord[];
  staffIssuers?: StaffIssuerRecord[];
}

function deriveRegistryVaultKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`vecl:registry-vault-key:v1:${getHmacSecret()}`, 'utf8')
    .digest();
}

function computeVaultRetentionPriority(rec: TrialPinRecord): number {
  // Never let ephemeral 4-hour self-service trials evict paid commercial licenses or revocation tombstones.
  if (rec.revokedAtMs !== null) return 3;
  if (rec.durationHours > 4) return 2;
  if (rec.accountOrigin === 'STAFF_ISSUED' || !rec.notes.startsWith('Self-Service:')) return 1;
  return 0;
}

export function exportEncryptedRegistryVault(nowMs = Date.now()): string | null {
  ensureTrialStoreLoaded();
  try {
    const key = deriveRegistryVaultKey();
    const sortedTrials = Array.from(trialsById.values())
      .sort((a, b) => {
        const priDiff = computeVaultRetentionPriority(b) - computeVaultRetentionPriority(a);
        if (priDiff !== 0) return priDiff;
        return b.createdAtMs - a.createdAtMs;
      })
      .slice(0, MAX_VAULT_TRIALS);
    const payload: EncryptedVaultPayload = {
      schemaVersion: 3,
      updatedAtMs: nowMs,
      trials: sortedTrials,
      auditLog: auditEvents.slice(0, MAX_VAULT_AUDIT_EVENTS),
      claimedFreeTrialDevices: Array.from(claimedFreeTrialDevicesByHash.values()).slice(0, 200),
      staffIssuers: Array.from(staffIssuersById.values()).slice(0, 100),
    };
    const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(payload), 'utf8'));
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${VAULT_TOKEN_PREFIX}.${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
  } catch {
    return null;
  }
}

export function hydrateRegistryFromVaultToken(
  vaultToken: string | undefined | null,
  nowMs = Date.now()
): { hydratedTrials: number; hydratedEvents: number } {
  ensureTrialStoreLoaded();
  if (!vaultToken || typeof vaultToken !== 'string' || vaultToken.length > MAX_VAULT_TOKEN_CHARS) {
    return { hydratedTrials: 0, hydratedEvents: 0 };
  }
  const parts = vaultToken.trim().split('.');
  if (parts.length !== 4 || parts[0] !== VAULT_TOKEN_PREFIX || !parts[1] || !parts[2] || !parts[3]) {
    return { hydratedTrials: 0, hydratedEvents: 0 };
  }

  try {
    const key = deriveRegistryVaultKey();
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || authTag.length !== 16) {
      return { hydratedTrials: 0, hydratedEvents: 0 };
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const rawJson = zlib
      .inflateRawSync(compressed, { maxOutputLength: MAX_VAULT_DECOMPRESSED_BYTES })
      .toString('utf8');
    const parsed = JSON.parse(rawJson) as Partial<EncryptedVaultPayload>;

    let hydratedTrials = 0;
    let hydratedEvents = 0;
    let hydratedAuxiliary = false;

    if (Array.isArray(parsed.trials)) {
      for (const rawRec of parsed.trials) {
        if (!rawRec || typeof rawRec.trialId !== 'string' || typeof rawRec.pinLookupHash !== 'string') {
          continue;
        }
        if (wipedLookupHashesInProcess.has(rawRec.pinLookupHash)) {
          continue;
        }
        const incoming = ensureBackfilledRecordHistory(rawRec);
        const existing = trialsById.get(incoming.trialId);
        if (!existing) {
          if (revokedTrialIdsInProcess.has(incoming.trialId) && incoming.revokedAtMs === null) {
            incoming.revokedAtMs = nowMs;
            incoming.revokeReason = incoming.revokeReason || 'Revoked by administrator';
          }
          if (incoming.revokedAtMs !== null) {
            revokedTrialIdsInProcess.add(incoming.trialId);
          }
          trialsById.set(incoming.trialId, incoming);
          if (
            !incoming.pinLookupHash.startsWith('imported:') &&
            !incoming.pinLookupHash.startsWith('rehydrated:') &&
            incoming.pinScryptHash
          ) {
            trialIdByLookupHash.set(incoming.pinLookupHash, incoming.trialId);
          }
          hydratedTrials += 1;
        } else {
          let mutated = false;
          if (
            existing.pinLookupHash.startsWith('rehydrated:') &&
            !incoming.pinLookupHash.startsWith('rehydrated:') &&
            incoming.pinSalt &&
            incoming.pinScryptHash
          ) {
            existing.pinLookupHash = incoming.pinLookupHash;
            existing.pinSalt = incoming.pinSalt;
            existing.pinScryptHash = incoming.pinScryptHash;
            trialIdByLookupHash.set(incoming.pinLookupHash, existing.trialId);
            mutated = true;
          }
          // Monotonic revocation: never un-revoke an already-revoked record
          if (incoming.revokedAtMs !== null && existing.revokedAtMs === null) {
            existing.revokedAtMs = incoming.revokedAtMs;
            existing.revokeReason = incoming.revokeReason;
            revokedTrialIdsInProcess.add(existing.trialId);
            mutated = true;
          }
          const incomingVersion = incoming.sessionVersion ?? 0;
          const existingVersion = existing.sessionVersion ?? 0;
          if (incoming.activatedAtMs !== null && existing.activatedAtMs === null) {
            existing.activatedAtMs = incoming.activatedAtMs;
            existing.expiresAtMs = incoming.expiresAtMs;
            existing.boundDeviceId = incoming.boundDeviceId;
            existing.boundDeviceLabel = incoming.boundDeviceLabel;
            existing.activeSessionId = incoming.activeSessionId;
            existing.sessionVersion = Math.max(existingVersion, incomingVersion);
            existing.lastSeenAtMs = incoming.lastSeenAtMs;
            existing.totalActivations = incoming.totalActivations;
            existing.deviceHistory = incoming.deviceHistory;
            mutated = true;
          } else if (
            incomingVersion > existingVersion ||
            (incomingVersion === existingVersion &&
              (incoming.lastSeenAtMs ?? 0) > (existing.lastSeenAtMs ?? 0))
          ) {
            existing.boundDeviceId = incoming.boundDeviceId;
            existing.boundDeviceLabel = incoming.boundDeviceLabel;
            existing.activeSessionId = incoming.activeSessionId;
            existing.sessionVersion = Math.max(existingVersion, incomingVersion);
            existing.lastTakeoverFromLabel = incoming.lastTakeoverFromLabel;
            existing.lastTakeoverAtMs = incoming.lastTakeoverAtMs;
            existing.lastSeenAtMs = incoming.lastSeenAtMs;
            if (incoming.revokedAtMs !== null) {
              existing.revokedAtMs = existing.revokedAtMs ?? incoming.revokedAtMs;
              existing.revokeReason = existing.revokeReason || incoming.revokeReason;
              revokedTrialIdsInProcess.add(existing.trialId);
            }
            existing.totalActivations = Math.max(
              existing.totalActivations ?? 0,
              incoming.totalActivations ?? 0
            );
            mutated = true;
          }
          if (mutated) {
            trialsById.set(existing.trialId, ensureBackfilledRecordHistory(existing));
            hydratedTrials += 1;
          }
        }
      }
    }

    if (Array.isArray(parsed.claimedFreeTrialDevices)) {
      for (const dev of parsed.claimedFreeTrialDevices) {
        if (dev && typeof dev.deviceIdHash === 'string' && !claimedFreeTrialDevicesByHash.has(dev.deviceIdHash)) {
          registerClaimedFreeTrialDevice({ ...dev });
          hydratedAuxiliary = true;
        }
      }
    }

    if (Array.isArray(parsed.staffIssuers)) {
      for (const staff of parsed.staffIssuers) {
        if (
          !staff ||
          typeof staff.staffId !== 'string' ||
          (staff.role !== 'ADMIN' && staff.role !== 'PROFESSOR')
        ) {
          continue;
        }
        const existingStaff = staffIssuersById.get(staff.staffId);
        if (!existingStaff) {
          staffIssuersById.set(staff.staffId, { ...staff });
          hydratedAuxiliary = true;
        } else {
          if (staff.status === 'REVOKED' && existingStaff.status !== 'REVOKED') {
            existingStaff.status = 'REVOKED';
            existingStaff.revokedAtMs = staff.revokedAtMs ?? nowMs;
            existingStaff.revokeReason = staff.revokeReason;
            hydratedAuxiliary = true;
          }
          if ((staff.minSessionIssuedAtMs ?? 0) > (existingStaff.minSessionIssuedAtMs ?? 0)) {
            existingStaff.minSessionIssuedAtMs = staff.minSessionIssuedAtMs;
            existingStaff.pinSalt = staff.pinSalt;
            existingStaff.pinScryptHash = staff.pinScryptHash;
            hydratedAuxiliary = true;
          }
          if ((staff.issuedCount ?? 0) > (existingStaff.issuedCount ?? 0)) {
            existingStaff.issuedCount = staff.issuedCount;
            hydratedAuxiliary = true;
          }
        }
      }
    }

    if (Array.isArray(parsed.auditLog)) {
      const existingIds = new Set(auditEvents.map((e) => e.eventId));
      for (const evt of parsed.auditLog) {
        if (evt && typeof evt.eventId === 'string' && !existingIds.has(evt.eventId)) {
          existingIds.add(evt.eventId);
          auditEvents.push(evt);
          hydratedEvents += 1;
        }
      }
      if (hydratedEvents > 0) {
        auditEvents.sort((a, b) => b.timestampMs - a.timestampMs);
        if (auditEvents.length > MAX_AUDIT_LOG_EVENTS) {
          auditEvents.length = MAX_AUDIT_LOG_EVENTS;
        }
      }
    }

    if (hydratedTrials > 0 || hydratedEvents > 0 || hydratedAuxiliary) {
      persistTrialStoreToDisk(nowMs);
    }

    return { hydratedTrials, hydratedEvents };
  } catch {
    return { hydratedTrials: 0, hydratedEvents: 0 };
  }
}

