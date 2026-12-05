/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import crypto from 'node:crypto';

/**
 * Pure cryptographic, formatting, masking, and timing-safe comparison primitives
 * shared by the Trial PIN & Staff RBAC backend service.
 */

export function hashDeviceIdentifier(deviceId: string): string {
  return crypto.createHash('sha256').update(`vecl:dev:v1:${deviceId.trim()}`).digest('hex');
}

export function hashDeviceFingerprint(fingerprint: string): string {
  return crypto
    .createHash('sha256')
    .update(`vecl:fp:v1:${fingerprint.trim().toLowerCase()}`)
    .digest('hex');
}

export function maskDeviceIdentifier(deviceId: string | null | undefined): string | null {
  const clean = (deviceId || '').trim();
  if (!clean) return null;
  if (clean.length <= 6) {
    return `dev_•••${clean.slice(-2)}`;
  }
  return `dev_•••${clean.slice(-4)}`;
}

export function sanitizeAuditActor(actor: string | undefined, fallback = 'Master Admin'): string {
  const clean = (actor || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  return clean || fallback;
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

export function computePinLookupHash(normalizedPin: string): string {
  return crypto.createHash('sha256').update(`vecl:trial-lookup:v1:${normalizedPin}`).digest('hex');
}

export function derivePinScryptDigest(normalizedPin: string, saltHex: string): string {
  return crypto.scryptSync(`vecl:trial:v1:${normalizedPin}`, saltHex, 32).toString('hex');
}

export function constantTimeHexEquals(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function constantTimeUtf8DigestEquals(a: string, b: string): boolean {
  const aDigest = crypto.createHash('sha256').update(a, 'utf8').digest();
  const bDigest = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(aDigest, bDigest);
}

export function isTrivialPinSequence(pin: string): boolean {
  if (/^(\d)\1{7}$/.test(pin)) return true;
  if (pin === '12345678' || pin === '87654321' || pin === '01234567' || pin === '98765432') {
    return true;
  }
  return false;
}

export function computeStatelessPinHmacTag(prefix4: string, secret: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`vecl:stateless-trial-pin:v1:${prefix4}`, 'utf8')
    .digest();
  const num = digest.readUInt32BE(0) % 10000;
  return String(num).padStart(4, '0');
}
