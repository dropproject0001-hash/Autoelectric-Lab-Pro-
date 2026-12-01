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

export type TrialDurationHours = 3 | 4 | 5 | 6 | 720 | 2160 | 4320 | 8760;
export type TrialPinStatus = 'UNUSED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED';
export type TrialAuditEventType =
  | 'GENERATED'
  | 'ACTIVATED'
  | 'DEVICE_BIND'
  | 'REVERIFIED'
  | 'DEVICE_RESET'
  | 'REVOKED'
  | 'RESTORED'
  | 'IMPORTED';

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
}

export type PublicTrialPinRecord = Omit<
  TrialPinRecord,
  'pinLookupHash' | 'pinSalt' | 'pinScryptHash' | 'deviceHistory' | 'totalActivations'
> & {
  status: TrialPinStatus;
  remainingSeconds: number | null;
  totalDevicesUsed: number;
  totalActivations: number;
  usageHistory: PublicTrialDeviceUsage[];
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
  jti: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

interface RevokedAdminTokenEntry {
  jti: string;
  expiresAtMs: number;
}

interface DurableTrialStorePayload {
  schemaVersion: 1 | 2;
  updatedAtMs: number;
  trials: TrialPinRecord[];
  auditLog?: TrialAuditEvent[];
  adminCredential: AdminPinCredentialRecord | null;
  revokedAdminTokens?: RevokedAdminTokenEntry[];
  adminSessionMinIssuedAtMs?: number;
}

const ORDERED_TRIAL_DURATIONS: readonly TrialDurationHours[] = [
  3, 4, 5, 6, 720, 2160, 4320, 8760,
] as const;
const VALID_TRIAL_DURATIONS = new Set<number>(ORDERED_TRIAL_DURATIONS);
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

function hashDeviceIdentifier(deviceId: string): string {
  return crypto.createHash('sha256').update(`vecl:dev:v1:${deviceId.trim()}`).digest('hex');
}

function maskDeviceIdentifier(deviceId: string | null | undefined): string | null {
  const clean = (deviceId || '').trim();
  if (!clean) return null;
  if (clean.length <= 6) {
    return `dev_•••${clean.slice(-2)}`;
  }
  return `dev_•••${clean.slice(-4)}`;
}

function sanitizeAuditActor(actor: string | undefined, fallback = 'Master Admin'): string {
  const clean = (actor || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  return clean || fallback;
}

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

  return {
    ...rec,
    maxDevices: 1,
    deviceHistory: normalizedHistory,
    totalActivations,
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
      schemaVersion: 2,
      updatedAtMs: nowMs,
      trials: Array.from(trialsById.values()),
      auditLog: auditEvents.slice(0, MAX_AUDIT_LOG_EVENTS),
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
  revokedTrialIdsInProcess.clear();
  auditEvents.length = 0;
  trialRedemptionLocks.clear();
  trialAttemptBuckets.clear();
  adminAttemptBuckets.clear();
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

export function normalizeTrialPin(rawPin: string): string {
  return rawPin.replace(/[\s-]+/g, '').trim();
}

export function formatTrialPin(digits: string): string {
  const norm = normalizeTrialPin(digits);
  if (norm.length !== 8) return norm;
  return `${norm.slice(0, 4)}-${norm.slice(4, 8)}`;
}

export function isValidTrialPinFormat(rawPin: string): boolean {
  return /^\d{8}$/.test(normalizeTrialPin(rawPin));
}

function computePinLookupHash(normalizedPin: string): string {
  return crypto.createHash('sha256').update(`vecl:trial-lookup:v1:${normalizedPin}`).digest('hex');
}

function derivePinScryptDigest(normalizedPin: string, saltHex: string): string {
  return crypto.scryptSync(`vecl:trial:v1:${normalizedPin}`, saltHex, 32).toString('hex');
}

function constantTimeHexEquals(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function constantTimeUtf8DigestEquals(a: string, b: string): boolean {
  const aDigest = crypto.createHash('sha256').update(a, 'utf8').digest();
  const bDigest = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(aDigest, bDigest);
}

function isTrivialPinSequence(pin: string): boolean {
  if (/^(\d)\1{7}$/.test(pin)) return true;
  if (pin === '12345678' || pin === '87654321' || pin === '01234567' || pin === '98765432') {
    return true;
  }
  return false;
}

function computeStatelessPinHmacTag(prefix4: string, secret: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`vecl:stateless-trial-pin:v1:${prefix4}`, 'utf8')
    .digest();
  const num = digest.readUInt32BE(0) % 10000;
  return String(num).padStart(4, '0');
}

export function generatePlainTrialPin(durationHours: TrialDurationHours = 4): string {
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
      const d4 = String((durIdx + seed3Num) % 8);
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
  if (!Number.isInteger(seed3Num) || seed3Num < 100 || !Number.isInteger(d4Num) || d4Num < 0 || d4Num > 7) {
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
      error: 'Admin session was revoked or signed out. Re-enter the Master Admin PIN.',
    };
  }
  return { valid: true, payload: verified.payload };
}

// ============================================================================
// 8-DIGIT TRIAL PIN CREATION, REDEMPTION, SINGLE-DEVICE & EXPIRY ENFORCEMENT
// ============================================================================

function formatDurLabel(h: TrialDurationHours): string {
  return h === 720 ? '30d' : h === 2160 ? '3m' : h === 4320 ? '6m' : h === 8760 ? '1y' : `${h}h`;
}

export function createTrialPinRecord(params: {
  durationHours: number;
  unusedExpiryHours?: number;
  notes?: string;
  actor?: string;
  nowMs?: number;
}): {
  plainPin: string;
  formattedPin: string;
  record: PublicTrialPinRecord;
} {
  ensureTrialStoreLoaded();
  const hours = Number(params.durationHours);
  if (!Number.isInteger(hours) || !VALID_TRIAL_DURATIONS.has(hours)) {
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
  };

  trialsById.set(trialId, record);
  trialIdByLookupHash.set(lookupHash, trialId);
  appendAuditEvent({
    eventType: 'GENERATED',
    record,
    timestampMs: nowMs,
    actor: params.actor || 'Master Admin',
    detail: `Issued ${formatDurLabel(durationHours)} single-device Pro trial PIN (pickup ${unusedExpiryHours}h)${cleanNotes ? ` — ${cleanNotes}` : ''}`,
  });
  persistTrialStoreToDisk();

  return {
    plainPin,
    formattedPin: formatTrialPin(plainPin),
    record: toPublicTrialPinRecord(record, nowMs),
  };
}

export function signTrialSessionToken(record: TrialPinRecord, nowMs = Date.now()): string {
  const expiresAtMs = record.expiresAtMs ?? nowMs + record.durationHours * 3_600_000;
  return signHmacToken('vecl_trial_v1', {
    kind: 'trial_v1',
    trialId: record.trialId,
    deviceId: record.boundDeviceId || '',
    issuedAtMs: nowMs,
    expiresAtMs,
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
  const deviceLabel = (params.deviceLabel || 'Technician Workstation').trim().slice(0, 120);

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
    // Disabled by default in strict production mode because 8-digit PINs only hold a 4-digit (~13.3-bit)
    // HMAC tag, which must not allow stateless PIN minting without durable server storage.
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

    // Strict Single-Device Limit (maxDevices = 1)
    if (record.boundDeviceId !== null && record.boundDeviceId !== deviceId) {
      throw new Error('DEVICE_LIMIT_REACHED');
    }

    const wasUnboundBeforeRedeem = record.boundDeviceId === null;
    let newlyActivated = false;
    if (record.activatedAtMs === null) {
      record.activatedAtMs = nowMs;
      record.expiresAtMs = nowMs + record.durationHours * 3_600_000;
      newlyActivated = true;
    }

    const resolvedDeviceLabel = deviceLabel || record.boundDeviceLabel || 'Technician Workstation';
    record.boundDeviceId = deviceId;
    record.boundDeviceLabel = resolvedDeviceLabel;
    record.lastSeenAtMs = nowMs;
    record.totalActivations = (record.totalActivations ?? 0) + 1;

    // Track cumulative unique devices bound across lifetime (preserved across device resets)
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
        detail: `Activated ${formatDurLabel(record.durationHours)} trial window & bound device #${history.length}`,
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

    persistTrialStoreToDisk();

    const trialToken = signTrialSessionToken(record, nowMs);

    return {
      record: toPublicTrialPinRecord(record, nowMs),
      trialToken,
      newlyActivated,
      serverNowMs: nowMs,
    };
  } finally {
    trialRedemptionLocks.delete(lookupHash);
  }
}

/**
 * Self-service trial account registration for technicians on the landing page.
 * Strictly locked to a 4-hour complimentary trial pass (per system business rules).
 * Extended commercial durations (3h, 5h, 6h, 30d, 90d, 180d, 365d) remain
 * exclusive to Master Admins via the admin console.
 */
export async function registerSelfServiceTrialPin(params: {
  technicianName: string;
  bayLabel?: string;
  deviceId: string;
  nowMs?: number;
}): Promise<{
  plainPin: string;
  formattedPin: string;
  record: PublicTrialPinRecord;
  trialToken: string;
  serverNowMs: number;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const rawTechName = (params.technicianName || '').trim();
  const cleanTechName = rawTechName.length >= 2 ? rawTechName.slice(0, 80) : 'Technician';
  const rawBayLabel = (params.bayLabel || '').trim();
  const cleanBayLabel = rawBayLabel.length >= 2 ? rawBayLabel.slice(0, 80) : 'Workstation Bay';

  const deviceId = (params.deviceId || '').trim().slice(0, 128);
  if (!deviceId || deviceId.length < 6) {
    throw new Error('DEVICE_ID_REQUIRED');
  }

  // Create single-device 4-hour trial PIN record (locked strictly to 4 hours per business rules)
  const created = createTrialPinRecord({
    durationHours: 4,
    notes: `Self-Service: ${cleanTechName} (${cleanBayLabel})`,
    actor: `Self-Service (${cleanTechName})`,
    nowMs,
  });

  // Immediately redeem and bind this workstation to avoid double-handling
  const activated = await redeemTrialPin({
    rawPin: created.plainPin,
    deviceId,
    deviceLabel: `${cleanTechName} · ${cleanBayLabel}`,
    nowMs,
  });

  return {
    plainPin: created.plainPin,
    formattedPin: created.formattedPin,
    record: activated.record,
    trialToken: activated.trialToken,
    serverNowMs: activated.serverNowMs,
  };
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
  // When a Vercel serverless instance spins down and cold-starts, trialsById in memory is empty,
  // but the client's HMAC-SHA256 signed vecl_trial_v1 token is cryptographically verified.
  // Never rehydrate a trial ID that has an active revocation tombstone in this process.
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

  const cleanHeaderDevice = (deviceIdHeader || '').trim();
  if (cleanHeaderDevice && record.boundDeviceId && cleanHeaderDevice !== record.boundDeviceId) {
    return {
      valid: false,
      statusCode: 403,
      code: 'DEVICE_LIMIT_REACHED',
      error: 'Single-device trial limit reached. This 8-digit trial PIN is bound to another workstation.',
    };
  }

  if (record.boundDeviceId && payload.deviceId !== record.boundDeviceId) {
    return {
      valid: false,
      statusCode: 403,
      code: 'DEVICE_LIMIT_REACHED',
      error: 'Trial device binding was reset or transferred. Re-enter the trial PIN to bind this workstation.',
    };
  }

  const status = computeEffectiveTrialStatus(record, nowMs);
  if (status === 'REVOKED') {
    return {
      valid: false,
      statusCode: 403,
      code: 'TRIAL_REVOKED',
      error: `Trial PIN access was revoked${record.revokeReason ? `: ${record.revokeReason}` : '.'}`,
    };
  }

  if (status === 'EXPIRED' || nowMs >= payload.expiresAtMs) {
    return {
      valid: false,
      statusCode: 403,
      code: 'TRIAL_EXPIRED',
      error:
        'Your trial PIN session has expired. AI tools and exports are locked. Enter a new 8-digit Trial PIN or Master Admin PIN to continue.',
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
  accessState: 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'TRIAL_REVOKED' | 'UNLICENSED';
  hasAccess: boolean;
  trial: PublicTrialPinRecord | null;
  trialToken: string | null;
  serverNowMs: number;
} {
  ensureTrialStoreLoaded();
  const cleanDeviceId = (deviceId || '').trim();

  if (bearerToken && bearerToken.startsWith('vecl_trial_v1.')) {
    const check = verifyTrialBearerToken(bearerToken, cleanDeviceId || undefined, nowMs);
    if (check.valid && check.record) {
      return {
        accessState: 'TRIAL_ACTIVE',
        hasAccess: true,
        trial: toPublicTrialPinRecord(check.record, nowMs),
        trialToken: bearerToken,
        serverNowMs: nowMs,
      };
    }
    const payloadRec = check.payload ? trialsById.get(check.payload.trialId) : undefined;
    if (check.code === 'TRIAL_REVOKED') {
      return {
        accessState: 'TRIAL_REVOKED',
        hasAccess: false,
        trial: payloadRec ? toPublicTrialPinRecord(payloadRec, nowMs) : null,
        trialToken: null,
        serverNowMs: nowMs,
      };
    }
    if (check.code === 'TRIAL_EXPIRED') {
      return {
        accessState: 'TRIAL_EXPIRED',
        hasAccess: false,
        trial: payloadRec ? toPublicTrialPinRecord(payloadRec, nowMs) : null,
        trialToken: null,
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
      serverNowMs: nowMs,
    };
  }

  const latest = boundTrials[0];
  const status = computeEffectiveTrialStatus(latest, nowMs);
  if (status === 'ACTIVE') {
    return {
      accessState: 'TRIAL_ACTIVE',
      // Security: Never mint or return a signed Bearer token from a bare deviceId lookup.
      // Active session recovery requires presenting a valid Bearer token or HttpOnly session cookie.
      hasAccess: false,
      trial: toPublicTrialPinRecord(latest, nowMs),
      trialToken: null,
      serverNowMs: nowMs,
    };
  }
  if (status === 'REVOKED') {
    return {
      accessState: 'TRIAL_REVOKED',
      hasAccess: false,
      trial: toPublicTrialPinRecord(latest, nowMs),
      trialToken: null,
      serverNowMs: nowMs,
    };
  }

  return {
    accessState: 'TRIAL_EXPIRED',
    hasAccess: false,
    trial: toPublicTrialPinRecord(latest, nowMs),
    trialToken: null,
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
  appendAuditEvent({
    eventType: 'DEVICE_RESET',
    record,
    timestampMs: nowMs,
    actor: actor || 'Master Admin',
    deviceLabel: prevDeviceLabel,
    deviceId: prevDeviceId,
    detail: `Cleared single-device lock${prevDeviceLabel ? ` from ${prevDeviceLabel}` : ''}; cumulative history retained`,
  });
  persistTrialStoreToDisk();
  return toPublicTrialPinRecord(record, nowMs);
}

// ============================================================================
// HISTORICAL AUDIT & TRIAL PIN CSV RESTORATION
// ============================================================================

const VALID_AUDIT_EVENT_TYPES = new Set<TrialAuditEventType>([
  'GENERATED',
  'ACTIVATED',
  'DEVICE_BIND',
  'REVERIFIED',
  'DEVICE_RESET',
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
  if (clean === '3' || clean === '3h' || clean === '3 hours' || clean === '3 hour') return 3;
  if (clean === '4' || clean === '4h' || clean === '4 hours' || clean === '4 hour') return 4;
  if (clean === '5' || clean === '5h' || clean === '5 hours' || clean === '5 hour') return 5;
  if (clean === '6' || clean === '6h' || clean === '6 hours' || clean === '6 hour') return 6;
  if (clean === '720' || clean === '30d' || clean === '30 days' || clean === '30 day') return 720;
  if (clean === '2160' || clean === '3m' || clean === '3 months' || clean === '3 month') return 2160;
  if (clean === '4320' || clean === '6m' || clean === '6 months' || clean === '6 month') return 4320;
  if (clean === '8760' || clean === '1y' || clean === '1 year' || clean === '12 months') return 8760;
  const numeric = Number(clean.replace(/[^\d]/g, ''));
  if (Number.isInteger(numeric) && VALID_TRIAL_DURATIONS.has(numeric)) {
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
  schemaVersion: 2;
  updatedAtMs: number;
  trials: TrialPinRecord[];
  auditLog: TrialAuditEvent[];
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
  if (!rec.notes.startsWith('Self-Service:')) return 1;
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
      schemaVersion: 2,
      updatedAtMs: nowMs,
      trials: sortedTrials,
      auditLog: auditEvents.slice(0, MAX_VAULT_AUDIT_EVENTS),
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
          // Monotonic revocation: a vault merge may propagate a revocation, but must NEVER un-revoke
          // an already-revoked record (prevents stale/replayed vault snapshots from resurrecting access).
          if (incoming.revokedAtMs !== null && existing.revokedAtMs === null) {
            existing.revokedAtMs = incoming.revokedAtMs;
            existing.revokeReason = incoming.revokeReason;
            revokedTrialIdsInProcess.add(existing.trialId);
            mutated = true;
          }
          if (incoming.activatedAtMs !== null && existing.activatedAtMs === null) {
            existing.activatedAtMs = incoming.activatedAtMs;
            existing.expiresAtMs = incoming.expiresAtMs;
            existing.boundDeviceId = incoming.boundDeviceId;
            existing.boundDeviceLabel = incoming.boundDeviceLabel;
            existing.lastSeenAtMs = incoming.lastSeenAtMs;
            existing.totalActivations = incoming.totalActivations;
            existing.deviceHistory = incoming.deviceHistory;
            mutated = true;
          } else if ((incoming.lastSeenAtMs ?? 0) > (existing.lastSeenAtMs ?? 0)) {
            existing.boundDeviceId = incoming.boundDeviceId;
            existing.boundDeviceLabel = incoming.boundDeviceLabel;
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

    if (hydratedTrials > 0 || hydratedEvents > 0) {
      persistTrialStoreToDisk(nowMs);
    }

    return { hydratedTrials, hydratedEvents };
  } catch {
    return { hydratedTrials: 0, hydratedEvents: 0 };
  }
}

