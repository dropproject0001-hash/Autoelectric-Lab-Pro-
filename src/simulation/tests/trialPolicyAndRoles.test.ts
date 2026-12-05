/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createAutoelectricApiApp } from '../../server/createApiApp';
import {
  createStaffIssuerAccount,
  createTrialPinRecord,
  exportEncryptedRegistryVault,
  type FirestoreDeviceLockAdapter,
  getDeviceTrialEligibility,
  getTrialStatusForDevice,
  hydrateRegistryFromVaultToken,
  listClaimedFreeTrialDevices,
  listStaffIssuerAccounts,
  redeemTrialPin,
  registerSelfServiceTrialPin,
  resetClaimedFreeTrialDevice,
  resetTrialStoreForTests,
  rotateStaffIssuerPin,
  setFirestoreDeviceLockAdapterForTests,
  setStaffIssuerRevocation,
  setTrialStoreFilePathForTests,
  verifyTrialBearerToken,
} from '../../server/services/trialPinService';
import { hashDeviceIdentifier } from '../../server/services/trialPinCrypto';

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

async function startTestServer() {
  const app = createAutoelectricApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

async function main() {
  // 1. One Device, One Free Trial Only (30-Minute Self-Service Cap + Fingerprint + Device Marking + Reset)
  await runTest(
    'Policy 1: One device, one 30m self-service free trial only; marked devices blocked across storage wipes/Incognito but can redeem staff passes and be reset by Super Admin',
    async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-policy-1-'));
      const storePath = path.join(tmpDir, 'trials.json');
      const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
      const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
      process.env.VECL_ADMIN_MASTER_PIN = '61928374';
      process.env.VECL_LICENSE_HMAC_SECRET = 'policy-test-hmac-secret-32-chars-minimum-1234';

      setTrialStoreFilePathForTests(storePath);
      resetTrialStoreForTests();

      const { server, baseUrl } = await startTestServer();
      try {
        const deviceX = 'workstation_device_x_001';
        const deviceXFingerprint = 'vecl_fp_v1_workstation_x_hw_signature_001';
        const deviceY = 'workstation_device_y_002';

        // Before registration, Device X is eligible
        const statusBeforeRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
          headers: {
            'X-VECL-Device-Id': deviceX,
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
        });
        assert.equal(statusBeforeRes.status, 200);
        const statusBefore = (await statusBeforeRes.json()) as {
          accessState: string;
          deviceTrialEligibility: { hasUsedFreeTrial: boolean };
        };
        assert.equal(statusBefore.accessState, 'UNLICENSED');
        assert.equal(statusBefore.deviceTrialEligibility.hasUsedFreeTrial, false);

        // Self-service cannot request anything other than 30 minutes (0.5h), including legacy 4h or 720h
        for (const unauthorizedHours of [4, 720]) {
          const badDurRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-VECL-Device-Id': deviceX,
              'X-VECL-Device-Fingerprint': deviceXFingerprint,
            },
            body: JSON.stringify({
              technicianName: 'Tech One',
              bayLabel: 'Bay 1',
              durationHours: unauthorizedHours,
            }),
          });
          assert.equal(badDurRes.status, 403);
          assert.equal(((await badDurRes.json()) as { code?: string }).code, 'DURATION_NOT_PERMITTED');
        }

        // Fresh Device X registers self-service 30m free trial
        const reg1Res = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': deviceX,
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
          body: JSON.stringify({
            technicianName: 'Tech One',
            bayLabel: 'Bay 1 Diagnostic Cart',
          }),
        });
        assert.equal(reg1Res.status, 201);
        const reg1Body = (await reg1Res.json()) as {
          plainPin: string;
          trialToken: string;
          trial: {
            durationHours: number;
            activatedAtMs: number | null;
            expiresAtMs: number | null;
            accountOrigin: string;
            allowDeviceSwitch: boolean;
            issuedByRole: string;
          };
          deviceTrialEligibility: { hasUsedFreeTrial: boolean; claimedAtMs?: number | null };
        };
        assert.equal(reg1Body.trial.durationHours, 0.5);
        assert.equal(
          (reg1Body.trial.expiresAtMs ?? 0) - (reg1Body.trial.activatedAtMs ?? 0),
          1_800_000
        );
        assert.equal(reg1Body.trial.accountOrigin, 'SELF_SERVICE');
        assert.equal(reg1Body.trial.allowDeviceSwitch, false);
        assert.equal(reg1Body.trial.issuedByRole, 'SELF_SERVICE');
        assert.equal(reg1Body.deviceTrialEligibility.hasUsedFreeTrial, true);
        assert.ok(typeof reg1Body.deviceTrialEligibility.claimedAtMs === 'number');

        // Status endpoint reports deviceTrialEligibility.hasUsedFreeTrial === true
        const statusAfterRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
          headers: {
            Authorization: `Bearer ${reg1Body.trialToken}`,
            'X-VECL-Device-Id': deviceX,
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
        });
        assert.equal(statusAfterRes.status, 200);
        const statusAfter = (await statusAfterRes.json()) as {
          accessState: string;
          deviceTrialEligibility: { hasUsedFreeTrial: boolean };
        };
        assert.equal(statusAfter.accessState, 'TRIAL_ACTIVE');
        assert.equal(statusAfter.deviceTrialEligibility.hasUsedFreeTrial, true);

        // Device X attempts to generate a second self-service trial -> blocked with 403 DEVICE_TRIAL_ALREADY_USED
        const reg2Res = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': deviceX,
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
          body: JSON.stringify({
            technicianName: 'Tech One Retry',
            bayLabel: 'Bay 1',
          }),
        });
        assert.equal(reg2Res.status, 403);
        const reg2Body = (await reg2Res.json()) as {
          code?: string;
          deviceTrialEligibility?: { hasUsedFreeTrial: boolean };
        };
        assert.equal(reg2Body.code, 'DEVICE_TRIAL_ALREADY_USED');
        assert.equal(reg2Body.deviceTrialEligibility?.hasUsedFreeTrial, true);

        // Simulated Incognito / localStorage-wiped window on the SAME device (new deviceId, SAME fingerprint)
        const incognitoStatusRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
          headers: {
            'X-VECL-Device-Id': 'incognito_wiped_device_id_999',
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
        });
        assert.equal(incognitoStatusRes.status, 200);
        const incognitoStatus = (await incognitoStatusRes.json()) as {
          deviceTrialEligibility: { hasUsedFreeTrial: boolean };
        };
        assert.equal(
          incognitoStatus.deviceTrialEligibility.hasUsedFreeTrial,
          true,
          'Incognito / storage-wiped session on same hardware fingerprint must show used free trial'
        );

        const incognitoRegRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': 'incognito_wiped_device_id_999',
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
          body: JSON.stringify({
            technicianName: 'Incognito Bypass Attempt',
            bayLabel: 'Private Window',
          }),
        });
        assert.equal(incognitoRegRes.status, 403);
        assert.equal(
          ((await incognitoRegRes.json()) as { code?: string }).code,
          'DEVICE_TRIAL_ALREADY_USED'
        );

        // Self-service 30m PIN is strictly device-locked: Device Y cannot redeem it
        const foreignRedeemRes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: reg1Body.plainPin,
            deviceId: deviceY,
            deviceLabel: 'Foreign Laptop',
          }),
        });
        assert.equal(foreignRedeemRes.status, 403);
        assert.equal(((await foreignRedeemRes.json()) as { code?: string }).code, 'DEVICE_LIMIT_REACHED');

        // Super Admin logs in and issues a 30-day pass -> Marked Device X CAN STILL redeem staff-issued pass
        const superLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '61928374' }),
        });
        assert.equal(superLoginRes.status, 200);
        const superLogin = (await superLoginRes.json()) as {
          adminToken: string;
          role: string;
        };
        assert.equal(superLogin.role, 'SUPER_ADMIN');

        const staffGenRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/generate`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superLogin.adminToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ durationHours: 720, notes: 'Paid 30-Day Shop Pass' }),
        });
        assert.equal(staffGenRes.status, 201);
        const staffGen = (await staffGenRes.json()) as { plainPin: string };

        const markedRedeemRes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: staffGen.plainPin,
            deviceId: deviceX,
            deviceLabel: 'Bay 1 Diagnostic Cart',
          }),
        });
        assert.equal(markedRedeemRes.status, 200);
        const markedRedeem = (await markedRedeemRes.json()) as {
          trialToken: string;
          trial: { durationHours: number; allowDeviceSwitch: boolean };
        };
        assert.equal(markedRedeem.trial.durationHours, 720);
        assert.equal(markedRedeem.trial.allowDeviceSwitch, true);

        // Super Admin inspects claimed devices list and resets Device X's trial mark (clears both deviceIdHash and fingerprintHash)
        const claimedListRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/claimed-devices`, {
          headers: { Authorization: `Bearer ${superLogin.adminToken}` },
        });
        assert.equal(claimedListRes.status, 200);
        const claimedList = (await claimedListRes.json()) as {
          claimedFreeTrialDevices: Array<{ deviceIdHash: string; claimedAtMs: number }>;
        };
        assert.equal(claimedList.claimedFreeTrialDevices.length, 1);

        const resetMarkRes = await fetch(
          `${baseUrl}/api/autoelectric/trial/admin/claimed-devices/reset`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${superLogin.adminToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              deviceIdHash: claimedList.claimedFreeTrialDevices[0].deviceIdHash,
            }),
          }
        );
        assert.equal(resetMarkRes.status, 200);

        // After reset, Device X (both deviceId & fingerprint) is eligible again and can register a 30m free trial once more
        assert.equal(getDeviceTrialEligibility(deviceX, deviceXFingerprint).hasUsedFreeTrial, false);
        const regAfterResetRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': deviceX,
            'X-VECL-Device-Fingerprint': deviceXFingerprint,
          },
          body: JSON.stringify({
            technicianName: 'Tech One Re-Eligible',
            bayLabel: 'Bay 1',
          }),
        });
        assert.equal(regAfterResetRes.status, 201);
        assert.equal(getDeviceTrialEligibility(deviceX, deviceXFingerprint).hasUsedFreeTrial, true);
      } finally {
        server.close();
        if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
        else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
        if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
        else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
        resetTrialStoreForTests();
        setTrialStoreFilePathForTests(null);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );

  // 1b. Firestore Device Lock Sync & Prior 4h Claim Block Retention
  await runTest(
    'Policy 1b: Firestore device-lock sync survives serverless store wipes, keeps prior 4h device marks blocked, and clears cloud locks on Super Admin reset',
    async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-policy-1b-'));
      const storePath = path.join(tmpDir, 'trials.json');
      const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
      const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
      process.env.VECL_ADMIN_MASTER_PIN = '61928374';
      process.env.VECL_LICENSE_HMAC_SECRET = 'policy-cloud-sync-secret-32-chars-minimum-12';

      // Mock Firestore trialDeviceLocks backend
      const cloudLocks = new Map<string, Record<string, unknown>>();
      const mockAdapter: FirestoreDeviceLockAdapter = {
        async findLock(docKeys) {
          for (const key of docKeys) {
            const doc = cloudLocks.get(key);
            if (doc) {
              return {
                deviceIdHash: String(doc.deviceIdHash || ''),
                deviceFingerprintHash:
                  typeof doc.deviceFingerprintHash === 'string' ? doc.deviceFingerprintHash : null,
                maskedDeviceId: String(doc.maskedDeviceId || 'dev_•••'),
                deviceLabel: String(doc.deviceLabel || 'Workstation'),
                technicianName: String(doc.technicianName || 'Technician'),
                trialId: String(doc.trialId || ''),
                claimedAtMs: Number(doc.claimedAtMs || Date.now()),
                durationHours:
                  typeof doc.durationHours === 'number'
                    ? (doc.durationHours as 0.5 | 4)
                    : undefined,
              };
            }
          }
          return null;
        },
        async saveLock(record) {
          cloudLocks.set(`dev_${record.deviceIdHash}`, { ...record, lockType: 'DEVICE_ID' });
          if (record.deviceFingerprintHash) {
            cloudLocks.set(`fp_${record.deviceFingerprintHash}`, { ...record, lockType: 'FINGERPRINT' });
          }
        },
        async deleteLock(docKeys) {
          for (const key of docKeys) {
            cloudLocks.delete(key);
          }
        },
      };

      setTrialStoreFilePathForTests(storePath);
      resetTrialStoreForTests();
      setFirestoreDeviceLockAdapterForTests(mockAdapter);

      const { server, baseUrl } = await startTestServer();
      try {
        const devCloud = 'cloud_workstation_001';
        const fpCloud = 'vecl_fp_v1_cloud_hw_001';

        // Register once -> writes both local store + Firestore cloudLocks
        const regRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': devCloud,
            'X-VECL-Device-Fingerprint': fpCloud,
          },
          body: JSON.stringify({ technicianName: 'Cloud Tech', bayLabel: 'Bay Cloud' }),
        });
        assert.equal(regRes.status, 201);
        assert.equal(cloudLocks.size, 2, 'Firestore device + fingerprint locks persisted');

        // Simulate fresh ephemeral serverless container (wipe memory & point to empty store)
        resetTrialStoreForTests();
        setTrialStoreFilePathForTests(path.join(tmpDir, 'cold-empty.json'));

        // Even after complete local wipe AND new browser deviceId, Firestore lock + fingerprint blocks repeat trial
        const coldStatusRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
          headers: {
            'X-VECL-Device-Id': 'brand_new_incognito_dev',
            'X-VECL-Device-Fingerprint': fpCloud,
          },
        });
        assert.equal(coldStatusRes.status, 200);
        const coldStatus = (await coldStatusRes.json()) as {
          deviceTrialEligibility: { hasUsedFreeTrial: boolean };
        };
        assert.equal(coldStatus.deviceTrialEligibility.hasUsedFreeTrial, true);

        const coldRegRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': 'brand_new_incognito_dev',
            'X-VECL-Device-Fingerprint': fpCloud,
          },
          body: JSON.stringify({ technicianName: 'Blocked Cold User', bayLabel: 'Incognito' }),
        });
        assert.equal(coldRegRes.status, 403);
        assert.equal(((await coldRegRes.json()) as { code?: string }).code, 'DEVICE_TRIAL_ALREADY_USED');

        // Seed a previously marked legacy 4h device in cloudLocks and verify it remains blocked
        const legacy4hDevice = 'legacy_marked_4h_device_01';
        const legacy4hHash = hashDeviceIdentifier(legacy4hDevice);
        cloudLocks.set(`dev_${legacy4hHash}`, {
          deviceIdHash: legacy4hHash,
          deviceFingerprintHash: null,
          maskedDeviceId: 'dev_•••e_01',
          deviceLabel: 'Legacy 4h Shop PC',
          technicianName: 'Prior Tech',
          trialId: 'trial_prior_4h',
          claimedAtMs: Date.now() - 86_400_000,
          durationHours: 4,
        });
        const legacyRegRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': legacy4hDevice,
          },
          body: JSON.stringify({ technicianName: 'Repeat After 4h', bayLabel: 'Bay Legacy' }),
        });
        assert.equal(legacyRegRes.status, 403);
        assert.equal(((await legacyRegRes.json()) as { code?: string }).code, 'DEVICE_TRIAL_ALREADY_USED');

        // Super Admin reset clears BOTH local mark and Firestore cloudLocks
        const superLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '61928374' }),
        });
        const { adminToken } = (await superLoginRes.json()) as { adminToken: string };
        const devCloudHash = hashDeviceIdentifier(devCloud);
        const resetRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/claimed-devices/reset`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ deviceIdHash: devCloudHash }),
        });
        assert.equal(resetRes.status, 200);
        assert.equal(cloudLocks.has(`dev_${devCloudHash}`), false, 'Cloud dev lock cleared');
        assert.equal(
          Array.from(cloudLocks.keys()).some((k) => k.startsWith('fp_')),
          false,
          'Cloud fingerprint lock cleared'
        );

        // Device can register a 30-minute free trial once more after Super Admin reset
        const reRegRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': devCloud,
            'X-VECL-Device-Fingerprint': fpCloud,
          },
          body: JSON.stringify({ technicianName: 'Cloud Tech Reset', bayLabel: 'Bay Cloud' }),
        });
        assert.equal(reRegRes.status, 201);
        assert.equal(((await reRegRes.json()) as { trial: { durationHours: number } }).trial.durationHours, 0.5);
      } finally {
        server.close();
        setFirestoreDeviceLockAdapterForTests(null);
        if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
        else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
        if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
        else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
        resetTrialStoreForTests();
        setTrialStoreFilePathForTests(null);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );

  // 2. Switchable Multi-Device Single Active Session (Auto-Logout Takeover) + Vault Persistence
  await runTest(
    'Policy 2: Staff-issued accounts (Super Admin, Admin, Professor) allow cross-device login with automatic logout of previous device and vault persistence',
    async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-policy-2-'));
      const storePath = path.join(tmpDir, 'trials.json');
      const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
      const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
      process.env.VECL_ADMIN_MASTER_PIN = '73849516';
      process.env.VECL_LICENSE_HMAC_SECRET = 'policy-takeover-secret-at-least-32-chars-abcd';

      setTrialStoreFilePathForTests(storePath);
      resetTrialStoreForTests();

      const { server, baseUrl } = await startTestServer();
      try {
        const superLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '73849516' }),
        });
        const { adminToken: superToken } = (await superLoginRes.json()) as { adminToken: string };

        // Create an Admin and a Professor issuer account
        const adminStaffRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/staff/create`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            displayName: 'Shop Manager Elena',
            role: 'ADMIN',
            email: 'elena@ramti-shop.example',
          }),
        });
        assert.equal(adminStaffRes.status, 201);
        const adminStaff = (await adminStaffRes.json()) as {
          plainStaffPin: string;
          staff: { staffId: string; role: string };
        };

        const profStaffRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/staff/create`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            displayName: 'Prof. Carlos',
            role: 'PROFESSOR',
            customPin: '24681357',
          }),
        });
        assert.equal(profStaffRes.status, 201);

        // Log in as Professor and issue a 1-year (8760h) pass
        const profLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '2468-1357' }),
        });
        assert.equal(profLoginRes.status, 200);
        const profLogin = (await profLoginRes.json()) as {
          adminToken: string;
          role: string;
          displayName: string;
        };
        assert.equal(profLogin.role, 'PROFESSOR');
        assert.equal(profLogin.displayName, 'Prof. Carlos');

        const genRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/generate`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${profLogin.adminToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ durationHours: 8760, notes: 'Automotive Class Section A' }),
        });
        assert.equal(genRes.status, 201);
        const genBody = (await genRes.json()) as {
          plainPin: string;
          trial: {
            trialId: string;
            durationHours: number;
            issuedByRole: string;
            accountOrigin: string;
            allowDeviceSwitch: boolean;
          };
        };
        assert.equal(genBody.trial.durationHours, 8760);
        assert.equal(genBody.trial.issuedByRole, 'PROFESSOR');
        assert.equal(genBody.trial.accountOrigin, 'STAFF_ISSUED');
        assert.equal(genBody.trial.allowDeviceSwitch, true);

        // Device A activates the pass
        const devARes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: genBody.plainPin,
            deviceId: 'student_laptop_a',
            deviceLabel: 'Lab Bench A',
          }),
        });
        assert.equal(devARes.status, 200);
        const devABody = (await devARes.json()) as {
          trialToken: string;
          newlyActivated: boolean;
          tookOverFromLabel?: string | null;
        };
        assert.equal(devABody.newlyActivated, true);
        assert.equal(devABody.tookOverFromLabel, null);

        // Device A is active
        const statusARes1 = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
          headers: {
            Authorization: `Bearer ${devABody.trialToken}`,
            'X-VECL-Device-Id': 'student_laptop_a',
          },
        });
        assert.equal(statusARes1.status, 200);
        assert.equal(((await statusARes1.json()) as { accessState: string }).accessState, 'TRIAL_ACTIVE');

        // Device B signs in with the SAME pass -> takes over immediately
        const devBRes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: genBody.plainPin,
            deviceId: 'student_laptop_b',
            deviceLabel: 'Lab Bench B',
          }),
        });
        assert.equal(devBRes.status, 200);
        const devBBody = (await devBRes.json()) as {
          trialToken: string;
          newlyActivated: boolean;
          tookOverFromLabel?: string | null;
          trial: { sessionVersion: number; boundDeviceId?: string | null };
        };
        assert.equal(devBBody.newlyActivated, false);
        assert.equal(devBBody.tookOverFromLabel, 'Lab Bench A');
        assert.equal(devBBody.trial.sessionVersion, 2);

        // Device A checks status -> immediately sees SESSION_REPLACED + active workstation label
        const statusARes2 = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
          headers: {
            Authorization: `Bearer ${devABody.trialToken}`,
            'X-VECL-Device-Id': 'student_laptop_a',
          },
        });
        assert.equal(statusARes2.status, 200);
        const statusA2 = (await statusARes2.json()) as {
          accessState: string;
          hasAccess: boolean;
          replacedByDeviceLabel?: string | null;
        };
        assert.equal(statusA2.accessState, 'SESSION_REPLACED');
        assert.equal(statusA2.hasAccess, false);
        assert.equal(statusA2.replacedByDeviceLabel, 'Lab Bench B');

        // Device A calling protected AI endpoint gets 401 SESSION_REPLACED
        const staleAiRes = await fetch(`${baseUrl}/api/autoelectric/gemini-chat`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${devABody.trialToken}`,
            'Content-Type': 'application/json',
            'X-VECL-Device-Id': 'student_laptop_a',
          },
          body: JSON.stringify({ messages: [{ role: 'user', text: 'test' }] }),
        });
        assert.equal(staleAiRes.status, 401);
        const staleAiBody = (await staleAiRes.json()) as {
          code?: string;
          replacedByDeviceLabel?: string | null;
        };
        assert.equal(staleAiBody.code, 'SESSION_REPLACED');
        assert.equal(staleAiBody.replacedByDeviceLabel, 'Lab Bench B');

        // Device C takes over from Device B -> Device B is now SESSION_REPLACED, Device C is active
        const devCRes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pin: genBody.plainPin,
            deviceId: 'student_laptop_c',
            deviceLabel: 'Lab Bench C',
          }),
        });
        assert.equal(devCRes.status, 200);
        const devCBody = (await devCRes.json()) as {
          trialToken: string;
          tookOverFromLabel?: string | null;
          trial: { sessionVersion: number };
        };
        assert.equal(devCBody.tookOverFromLabel, 'Lab Bench B');
        assert.equal(devCBody.trial.sessionVersion, 3);

        const verifyBStale = verifyTrialBearerToken(devBBody.trialToken, 'student_laptop_b');
        assert.equal(verifyBStale.valid, false);
        assert.equal(verifyBStale.code, 'SESSION_REPLACED');
        assert.equal(verifyBStale.replacedByDeviceLabel, 'Lab Bench C');

        const verifyCActive = verifyTrialBearerToken(devCBody.trialToken, 'student_laptop_c');
        assert.equal(verifyCActive.valid, true);

        // Also register a self-service free trial on a separate device so vault carries all 3 registries
        await registerSelfServiceTrialPin({
          technicianName: 'Vault Tech',
          bayLabel: 'Vault Bay',
          deviceId: 'vault_claimed_dev_01',
        });

        // Export encrypted vault and hydrate into cold-started store -> sessionVersion, claimed devices, and staff issuers all survive
        const vaultToken = exportEncryptedRegistryVault();
        assert.ok(vaultToken?.startsWith('vecl_vault_v1.'));

        resetTrialStoreForTests();
        setTrialStoreFilePathForTests(path.join(tmpDir, 'cold-vault.json'));
        hydrateRegistryFromVaultToken(vaultToken);

        // Stale Device B token MUST NOT resurrect after vault hydration
        const verifyBAfterCold = verifyTrialBearerToken(devBBody.trialToken, 'student_laptop_b');
        assert.equal(verifyBAfterCold.valid, false);
        assert.equal(verifyBAfterCold.code, 'SESSION_REPLACED');

        // Active Device C token remains valid
        const verifyCAfterCold = verifyTrialBearerToken(devCBody.trialToken, 'student_laptop_c');
        assert.equal(verifyCAfterCold.valid, true);

        // Claimed free-trial device mark and staff issuers survive vault hydration
        assert.equal(getDeviceTrialEligibility('vault_claimed_dev_01').hasUsedFreeTrial, true);
        assert.equal(listClaimedFreeTrialDevices().length, 1);
        assert.equal(listStaffIssuerAccounts().length, 2);
        assert.ok(adminStaff.plainStaffPin.length === 8);
      } finally {
        server.close();
        if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
        else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
        if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
        else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
        resetTrialStoreForTests();
        setTrialStoreFilePathForTests(null);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );

  // 3. Console Staff RBAC: Super Admin assigns Admin & Professor, PIN rotation, revocation, and Super Admin guards
  await runTest(
    'Policy 3: Console Staff RBAC allows Admin & Professor to issue 4h-1y passes, blocks them from Super Admin governance routes, and enforces immediate PIN rotation & revocation',
    async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aelp-policy-3-'));
      const storePath = path.join(tmpDir, 'trials.json');
      const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
      const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
      process.env.VECL_ADMIN_MASTER_PIN = '84726195';
      process.env.VECL_LICENSE_HMAC_SECRET = 'policy-rbac-secret-at-least-32-chars-minimum-99';

      setTrialStoreFilePathForTests(storePath);
      resetTrialStoreForTests();

      const { server, baseUrl } = await startTestServer();
      try {
        // Super Admin login
        const superLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '84726195' }),
        });
        assert.equal(superLoginRes.status, 200);
        const { adminToken: superToken } = (await superLoginRes.json()) as { adminToken: string };

        // Create Admin & Professor via HTTP
        const createAdminRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/staff/create`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            displayName: 'Lead Admin Maria',
            role: 'ADMIN',
            email: 'maria@shop.example',
          }),
        });
        assert.equal(createAdminRes.status, 201);
        const createdAdmin = (await createAdminRes.json()) as {
          plainStaffPin: string;
          staff: { staffId: string; role: string; displayName: string };
        };

        const createProfRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/staff/create`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            displayName: 'Prof. Reyes',
            role: 'PROFESSOR',
            customPin: '19283746',
          }),
        });
        assert.equal(createProfRes.status, 201);
        const createdProf = (await createProfRes.json()) as {
          plainStaffPin: string;
          staff: { staffId: string; role: string; displayName: string };
        };

        // Admin logs in and checks /admin/me
        const adminLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: createdAdmin.plainStaffPin }),
        });
        assert.equal(adminLoginRes.status, 200);
        const adminLogin = (await adminLoginRes.json()) as {
          adminToken: string;
          role: string;
          displayName: string;
        };
        assert.equal(adminLogin.role, 'ADMIN');
        assert.equal(adminLogin.displayName, 'Lead Admin Maria');

        const adminMeRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/me`, {
          headers: { Authorization: `Bearer ${adminLogin.adminToken}` },
        });
        assert.equal(adminMeRes.status, 200);
        const adminMe = (await adminMeRes.json()) as {
          role: string;
          canManageStaff: boolean;
          canResetDeviceTrialMarks: boolean;
          canIssueExtendedAccounts: boolean;
        };
        assert.equal(adminMe.role, 'ADMIN');
        assert.equal(adminMe.canManageStaff, false);
        assert.equal(adminMe.canResetDeviceTrialMarks, false);
        assert.equal(adminMe.canIssueExtendedAccounts, true);

        // Professor logs in
        const profLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '19283746' }),
        });
        assert.equal(profLoginRes.status, 200);
        const profLogin = (await profLoginRes.json()) as {
          adminToken: string;
          role: string;
        };
        assert.equal(profLogin.role, 'PROFESSOR');

        // Both Admin and Professor can generate durations from 4h up to 1 year (8760h)
        for (const [token, role, hours] of [
          [adminLogin.adminToken, 'ADMIN', 4],
          [adminLogin.adminToken, 'ADMIN', 8760],
          [profLogin.adminToken, 'PROFESSOR', 4],
          [profLogin.adminToken, 'PROFESSOR', 2160],
          [profLogin.adminToken, 'PROFESSOR', 8760],
        ] as const) {
          const genRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/generate`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ durationHours: hours, notes: `${role} ${hours}h` }),
          });
          assert.equal(genRes.status, 201, `${role} should generate ${hours}h pass`);
          const genData = (await genRes.json()) as {
            trial: { issuedByRole: string; durationHours: number; allowDeviceSwitch: boolean };
          };
          assert.equal(genData.trial.issuedByRole, role);
          assert.equal(genData.trial.durationHours, hours);
          assert.equal(genData.trial.allowDeviceSwitch, true);
        }

        // Governance routes must reject Admin & Professor with 403 SUPER_ADMIN_REQUIRED
        const forbiddenChecks: Array<{ method: 'GET' | 'POST'; path: string; body?: Record<string, unknown> }> = [
          { method: 'GET', path: '/api/autoelectric/trial/admin/staff' },
          {
            method: 'POST',
            path: '/api/autoelectric/trial/admin/staff/create',
            body: { displayName: 'Rogue', role: 'ADMIN' },
          },
          {
            method: 'POST',
            path: '/api/autoelectric/trial/admin/staff/rotate-pin',
            body: { staffId: createdProf.staff.staffId },
          },
          {
            method: 'POST',
            path: '/api/autoelectric/trial/admin/staff/revoke',
            body: { staffId: createdProf.staff.staffId, revoked: true },
          },
          { method: 'GET', path: '/api/autoelectric/trial/admin/claimed-devices' },
          {
            method: 'POST',
            path: '/api/autoelectric/trial/admin/claimed-devices/reset',
            body: { deviceIdHash: 'abc123' },
          },
          {
            method: 'POST',
            path: '/api/autoelectric/trial/admin/change-pin',
            body: { currentPin: '84726195', newPin: '99887766' },
          },
          { method: 'POST', path: '/api/autoelectric/trial/admin/revoke-all-sessions' },
        ];

        for (const token of [adminLogin.adminToken, profLogin.adminToken]) {
          for (const check of forbiddenChecks) {
            const res = await fetch(`${baseUrl}${check.path}`, {
              method: check.method,
              headers: {
                Authorization: `Bearer ${token}`,
                ...(check.body ? { 'Content-Type': 'application/json' } : {}),
              },
              ...(check.body ? { body: JSON.stringify(check.body) } : {}),
            });
            assert.equal(res.status, 403, `Expected 403 on ${check.method} ${check.path}`);
            const body = (await res.json()) as { code?: string };
            assert.equal(body.code, 'SUPER_ADMIN_REQUIRED');
          }
        }

        // Super Admin rotates Professor's PIN -> old Professor session token is immediately invalidated
        const rotateRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/staff/rotate-pin`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ staffId: createdProf.staff.staffId }),
        });
        assert.equal(rotateRes.status, 200);
        const rotated = (await rotateRes.json()) as { plainStaffPin: string };
        assert.notEqual(rotated.plainStaffPin, '19283746');

        const staleProfListRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/list`, {
          headers: { Authorization: `Bearer ${profLogin.adminToken}` },
        });
        assert.equal(staleProfListRes.status, 401);

        // Old Professor PIN fails, rotated PIN succeeds
        const oldProfLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: '19283746' }),
        });
        assert.equal(oldProfLoginRes.status, 401);

        const newProfLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: rotated.plainStaffPin }),
        });
        assert.equal(newProfLoginRes.status, 200);

        // Super Admin revokes Admin -> Admin's active token fails immediately and login is rejected
        const revokeAdminRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/staff/revoke`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${superToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ staffId: createdAdmin.staff.staffId, revoked: true }),
        });
        assert.equal(revokeAdminRes.status, 200);

        const revokedAdminListRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/list`, {
          headers: { Authorization: `Bearer ${adminLogin.adminToken}` },
        });
        assert.equal(revokedAdminListRes.status, 401);

        const revokedAdminLoginRes = await fetch(`${baseUrl}/api/autoelectric/trial/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ masterPin: createdAdmin.plainStaffPin }),
        });
        assert.equal(revokedAdminLoginRes.status, 401);

        // Verify direct service helpers also enforce cleanliness (no plaintext PIN persisted on disk)
        const diskRaw = fs.readFileSync(storePath, 'utf8');
        assert.equal(diskRaw.includes(createdAdmin.plainStaffPin), false);
        assert.equal(diskRaw.includes(rotated.plainStaffPin), false);
        assert.equal(diskRaw.includes('19283746'), false);
        assert.equal(typeof createStaffIssuerAccount, 'function');
        assert.equal(typeof rotateStaffIssuerPin, 'function');
        assert.equal(typeof setStaffIssuerRevocation, 'function');
        assert.equal(typeof createTrialPinRecord, 'function');
        assert.equal(typeof redeemTrialPin, 'function');
        assert.equal(typeof getTrialStatusForDevice, 'function');
        assert.equal(typeof resetClaimedFreeTrialDevice, 'function');
      } finally {
        server.close();
        if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
        else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
        if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
        else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
        resetTrialStoreForTests();
        setTrialStoreFilePathForTests(null);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );

  console.log('\nALL TRIAL POLICY, SINGLE-SESSION TAKEOVER & STAFF RBAC TESTS PASSED!');
}

main().catch((err) => {
  console.error('Trial Policy & Roles test suite failed:', err);
  process.exit(1);
});
