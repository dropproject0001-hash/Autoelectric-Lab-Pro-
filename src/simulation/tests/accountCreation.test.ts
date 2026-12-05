/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  getTrialStatusForDevice,
  redeemTrialPin,
  registerSelfServiceTrialPin,
  reloadTrialStoreFromDisk,
  resetTrialStoreForTests,
  setTrialStoreFilePathForTests,
  verifyTrialBearerToken,
} from '../../server/services/trialPinService';
import {
  computePinLookupHash,
  derivePinScryptDigest,
  hashDeviceIdentifier,
} from '../../server/services/trialPinCrypto';
import {
  formatStaffRoleLabel,
  formatTrialDurationLabel,
} from '../../services/trialPinClientService';
import { createAutoelectricApiApp } from '../../server/createApiApp';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-acct-test-'));
const storePath = path.join(tempDir, 'vecl-trials.test.json');
setTrialStoreFilePathForTests(storePath);

(async () => {
  console.log('--- TEST 1: Direct Self-Service 30-Minute Trial Registration ---');
  resetTrialStoreForTests();

  const deviceId1 = 'test-workstation-bay-01-xyz';
  const reg1 = await registerSelfServiceTrialPin({
    technicianName: 'Ruben Llego',
    bayLabel: 'Bay 1 Engine Diagnostics',
    deviceId: deviceId1,
  });

  assert.ok(reg1.plainPin && reg1.plainPin.length === 8, '8-digit plain PIN generated');
  assert.ok(/^\d{4}-\d{4}$/.test(reg1.formattedPin), 'Formatted PIN matches XXXX-XXXX');
  assert.equal(reg1.record.durationHours, 0.5, 'Self-service duration is strictly locked to 30 minutes (0.5h)');
  assert.equal(
    (reg1.record.expiresAtMs ?? 0) - (reg1.record.activatedAtMs ?? 0),
    1_800_000,
    'Self-service expiry is exactly 1,800,000 ms (30 minutes)'
  );
  assert.equal(reg1.record.status, 'ACTIVE', 'Self-service PIN is immediately activated');
  assert.equal(reg1.record.boundDeviceId, deviceId1, 'PIN is bound to technician workstation');
  assert.ok(reg1.record.notes.includes('Ruben Llego'), 'Technician name saved in audit metadata');
  assert.ok(reg1.trialToken.startsWith('vecl_trial_v1.'), 'Server-signed HMAC session token issued');
  assert.equal(formatTrialDurationLabel(0.5, 'short'), '30m');
  assert.equal(formatTrialDurationLabel(0.5, 'full'), '30 Minutes');
  assert.equal(formatStaffRoleLabel('SELF_SERVICE'), 'Self-Service 30m');
  console.log('PASS Test 1: Self-service 30m registration and auto-binding');

  console.log('--- TEST 2: Device-Bound Token Verification ---');
  const tokenCheck = verifyTrialBearerToken(reg1.trialToken, deviceId1);
  assert.equal(tokenCheck.valid, true, 'Bearer token is valid for bound device');
  assert.equal(tokenCheck.publicRecord?.durationHours, 0.5, 'Token payload retains 30m (0.5h) duration');

  const foreignDeviceCheck = verifyTrialBearerToken(reg1.trialToken, 'foreign-unauthorized-laptop');
  assert.equal(foreignDeviceCheck.valid, false, 'Token fails verification on mismatched device');
  assert.equal(foreignDeviceCheck.code, 'DEVICE_LIMIT_REACHED');
  console.log('PASS Test 2: Hardware/workstation binding validation');

  console.log('--- TEST 3: Serverless Cold-Start Rehydration & Refresh Resilience ---');
  // Simulate serverless cold start: reset process memory and point to empty store
  resetTrialStoreForTests();
  setTrialStoreFilePathForTests(path.join(tempDir, 'empty-nonexistent.json'));

  // Re-verifying the signed token must self-heal and rehydrate the active session!
  const coldStartCheck = verifyTrialBearerToken(reg1.trialToken, deviceId1);
  assert.equal(coldStartCheck.valid, true, 'Cold-started instance successfully rehydrates active session');
  assert.equal(coldStartCheck.publicRecord?.status, 'ACTIVE', 'Rehydrated session remains ACTIVE');
  assert.equal(coldStartCheck.publicRecord?.durationHours, 0.5, 'Rehydrated session duration is 30 minutes (0.5h)');
  assert.ok(
    (coldStartCheck.publicRecord?.remainingSeconds ?? 0) > 0 &&
      (coldStartCheck.publicRecord?.remainingSeconds ?? 0) <= 1800,
    'Remaining countdown timer is active and capped within 30 minutes'
  );
  console.log('PASS Test 3: Serverless cold-start rehydration across container restarts');

  console.log('--- TEST 4: HTTP API Endpoint & Legacy Active 4h Grandfathering ---');
  setTrialStoreFilePathForTests(storePath);
  resetTrialStoreForTests();

  const apiApp = createAutoelectricApiApp();
  const server = http.createServer(apiApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 4a: Successful self-service registration (30m)
    const res1 = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VECL-Device-Id': 'http-workstation-bay-02',
      },
      body: JSON.stringify({
        technicianName: 'Tech Marco',
        bayLabel: 'Bay 2 Scope Cart',
      }),
    });
    assert.equal(res1.status, 201, 'HTTP 201 Created');
    const data1 = (await res1.json()) as {
      status: string;
      plainPin: string;
      formattedPin: string;
      trial: { durationHours: number; status: string; notes: string };
      trialToken: string;
    };
    assert.equal(data1.status, 'SUCCESS');
    assert.equal(data1.trial.durationHours, 0.5);
    assert.equal(data1.trial.status, 'ACTIVE');
    assert.ok(data1.trialToken.startsWith('vecl_trial_v1.'));
    assert.ok(data1.trial.notes.includes('Tech Marco'));

    // 4b: Unauthorized duration tampering (both legacy 4h and 30 days rejected for new self-service claims)
    for (const badHours of [4, 720]) {
      const resBadDur = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-VECL-Device-Id': `http-workstation-bad-${badHours}`,
        },
        body: JSON.stringify({
          technicianName: 'Attacker',
          bayLabel: 'Unauthorized',
          durationHours: badHours,
        }),
      });
      assert.equal(resBadDur.status, 403, `Rejects ${badHours}h duration in self-service`);
      const badDurData = (await resBadDur.json()) as { code: string };
      assert.equal(badDurData.code, 'DURATION_NOT_PERMITTED');
    }

    // 4c: Check active status on browser refresh
    const statusRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${data1.trialToken}`,
        'X-VECL-Device-Id': 'http-workstation-bay-02',
      },
    });
    assert.equal(statusRes.status, 200, 'Status check succeeds on refresh');
    const statusData = (await statusRes.json()) as {
      accessState: string;
      hasAccess: boolean;
      trial: { durationHours: number; status: string };
    };
    assert.equal(statusData.accessState, 'TRIAL_ACTIVE', 'Refreshed session is TRIAL_ACTIVE');
    assert.equal(statusData.hasAccess, true, 'User retains full Pro bench access');
    assert.equal(statusData.trial.durationHours, 0.5, 'Retains 30-minute (0.5h) lease');

    // 4d: Already-active legacy 4-hour free trial stays grandfathered and running full 4h
    const nowMs = Date.now();
    const legacyPin = '44556677';
    const legacySalt = crypto.randomBytes(16).toString('hex');
    const legacyDeviceId = 'legacy-active-4h-device';
    const legacyPayload = {
      schemaVersion: 3,
      updatedAtMs: nowMs,
      trials: [
        {
          trialId: 'trial_legacy_4h_active',
          maskedPin: '••••-6677',
          pinLookupHash: computePinLookupHash(legacyPin),
          pinSalt: legacySalt,
          pinScryptHash: derivePinScryptDigest(legacyPin, legacySalt),
          durationHours: 4,
          maxDevices: 1,
          unusedExpiryHours: 24,
          createdAtMs: nowMs - 600_000,
          unusedExpiresAtMs: nowMs + 86_400_000,
          activatedAtMs: nowMs - 600_000,
          expiresAtMs: nowMs + 3.5 * 3_600_000,
          revokedAtMs: null,
          revokeReason: null,
          boundDeviceId: legacyDeviceId,
          boundDeviceLabel: 'Legacy 4h Bay',
          lastSeenAtMs: nowMs - 60_000,
          notes: 'Legacy Active 4h Free Trial',
          totalActivations: 1,
          accountOrigin: 'SELF_SERVICE',
          issuedByRole: 'SELF_SERVICE',
          issuedByActor: 'Self-Service Technician',
          allowDeviceSwitch: false,
          activeSessionId: 'sess_legacy_4h',
          sessionVersion: 1,
        },
      ],
      auditLog: [],
      claimedFreeTrialDevices: [
        {
          deviceIdHash: hashDeviceIdentifier(legacyDeviceId),
          deviceFingerprintHash: null,
          maskedDeviceId: 'dev_•••vice',
          deviceLabel: 'Legacy 4h Bay',
          technicianName: 'Legacy Tech',
          trialId: 'trial_legacy_4h_active',
          claimedAtMs: nowMs - 600_000,
          durationHours: 4,
        },
      ],
      staffIssuers: [],
      adminCredential: null,
      revokedAdminTokens: [],
      adminSessionMinIssuedAtMs: 0,
    };
    fs.writeFileSync(storePath, JSON.stringify(legacyPayload, null, 2), 'utf8');
    reloadTrialStoreFromDisk();

    const redeemedLegacy = await redeemTrialPin({
      rawPin: legacyPin,
      deviceId: legacyDeviceId,
      deviceLabel: 'Legacy 4h Bay',
      nowMs,
    });
    assert.equal(redeemedLegacy.record.durationHours, 4, 'Legacy active 4h trial keeps 4h duration');
    assert.equal(
      redeemedLegacy.record.expiresAtMs,
      nowMs + 3.5 * 3_600_000,
      'Legacy active 4h trial expiry is never truncated to 30m'
    );
    const legacyStatus = getTrialStatusForDevice(legacyDeviceId, redeemedLegacy.trialToken, nowMs);
    assert.equal(legacyStatus.accessState, 'TRIAL_ACTIVE');
    assert.ok((legacyStatus.trial?.remainingSeconds ?? 0) > 10_000);

    console.log('PASS Test 4: HTTP endpoint behavior, 30m lock, and grandfathered 4h continuity');
  } finally {
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('\nALL ACCOUNT CREATION & 30-MINUTE SELF-SERVICE TESTS PASSED SUCCESSFULLY!');
})().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});
