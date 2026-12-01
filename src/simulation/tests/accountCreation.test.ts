/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  createTrialPinRecord,
  formatTrialPin,
  getTrialStatusForDevice,
  isValidTrialPinFormat,
  normalizeTrialPin,
  redeemTrialPin,
  registerSelfServiceTrialPin,
  resetTrialStoreForTests,
  setTrialStoreFilePathForTests,
  verifyTrialBearerToken,
} from '../../server/services/trialPinService';
import { createAutoelectricApiApp } from '../../server/createApiApp';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-acct-test-'));
const storePath = path.join(tempDir, 'vecl-trials.test.json');
setTrialStoreFilePathForTests(storePath);

(async () => {
  console.log('--- TEST 1: Direct Self-Service 4-Hour Trial Registration ---');
  resetTrialStoreForTests();

  const deviceId1 = 'test-workstation-bay-01-xyz';
  const reg1 = await registerSelfServiceTrialPin({
    technicianName: 'Ruben Llego',
    bayLabel: 'Bay 1 Engine Diagnostics',
    deviceId: deviceId1,
  });

  assert.ok(reg1.plainPin && reg1.plainPin.length === 8, '8-digit plain PIN generated');
  assert.ok(/^\d{4}-\d{4}$/.test(reg1.formattedPin), 'Formatted PIN matches XXXX-XXXX');
  assert.equal(reg1.record.durationHours, 4, 'Self-service duration is strictly locked to 4 hours');
  assert.equal(reg1.record.status, 'ACTIVE', 'Self-service PIN is immediately activated');
  assert.equal(reg1.record.boundDeviceId, deviceId1, 'PIN is bound to technician workstation');
  assert.ok(reg1.record.notes.includes('Ruben Llego'), 'Technician name saved in audit metadata');
  assert.ok(reg1.trialToken.startsWith('vecl_trial_v1.'), 'Server-signed HMAC session token issued');
  console.log('PASS Test 1: Self-service 4h registration and auto-binding');

  console.log('--- TEST 2: Device-Bound Token Verification ---');
  const tokenCheck = verifyTrialBearerToken(reg1.trialToken, deviceId1);
  assert.equal(tokenCheck.valid, true, 'Bearer token is valid for bound device');
  assert.equal(tokenCheck.publicRecord?.durationHours, 4, 'Token payload retains 4h duration');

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
  assert.equal(coldStartCheck.publicRecord?.durationHours, 4, 'Rehydrated session duration is 4 hours');
  assert.ok(
    (coldStartCheck.publicRecord?.remainingSeconds ?? 0) > 0,
    'Remaining countdown timer is active and preserved'
  );
  console.log('PASS Test 3: Serverless cold-start rehydration across container restarts');

  console.log('--- TEST 4: HTTP API Endpoint (POST /api/autoelectric/trial/register) ---');
  setTrialStoreFilePathForTests(storePath);
  resetTrialStoreForTests();

  const apiApp = createAutoelectricApiApp();
  const server = http.createServer(apiApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 4a: Successful self-service registration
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
    assert.equal(data1.trial.durationHours, 4);
    assert.equal(data1.trial.status, 'ACTIVE');
    assert.ok(data1.trialToken.startsWith('vecl_trial_v1.'));
    assert.ok(data1.trial.notes.includes('Tech Marco'));

    // 4b: Unauthorized duration tampering (e.g. attempting to self-service register 30 days)
    const resBadDur = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VECL-Device-Id': 'http-workstation-bay-03',
      },
      body: JSON.stringify({
        technicianName: 'Attacker',
        bayLabel: 'Unauthorized',
        durationHours: 720, // 30 days
      }),
    });
    assert.equal(resBadDur.status, 403, 'Rejects non-4-hour duration in self-service');
    const badDurData = (await resBadDur.json()) as { code: string };
    assert.equal(badDurData.code, 'DURATION_NOT_PERMITTED');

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
    assert.equal(statusData.trial.durationHours, 4, 'Retains 4-hour lease');

    console.log('PASS Test 4: HTTP endpoint behavior, validation and refresh continuity');
  } finally {
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('\nALL ACCOUNT CREATION & 4-HOUR SELF-SERVICE TESTS PASSED SUCCESSFULLY!');
})().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});
