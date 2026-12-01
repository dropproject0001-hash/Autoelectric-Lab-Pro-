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
  createTrialPinRecord,
  exportEncryptedRegistryVault,
  generatePlainTrialPin,
  getAdminTrialAuditSnapshot,
  hydrateRegistryFromVaultToken,
  MAX_VAULT_HEADER_BYTES,
  redeemTrialPin,
  registerSelfServiceTrialPin,
  resetTrialStoreForTests,
  setTrialPinRevocation,
  setTrialStoreFilePathForTests,
} from '../../server/services/trialPinService';
import {
  loadPersistedAdminSessionToken,
  savePersistedAdminSessionToken,
} from '../../services/trialFirestoreSyncService';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(err);
  }
}

async function main() {
  console.log('\n=== GITHUB SECURITY, VAULT & CI HARDENING REGRESSION SUITE ===');
  const root = process.cwd();

  await runTest('Public trial endpoints NEVER return registryVaultToken or honor public vault headers', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vecl-gh-hardening-pub-'));
    const prevMasterPin = process.env.VECL_ADMIN_MASTER_PIN;
    const prevStrict = process.env.VECL_STRICT_PRODUCTION_SECRETS;
    process.env.VECL_ADMIN_MASTER_PIN = '991122334455';
    process.env.VECL_STRICT_PRODUCTION_SECRETS = 'false';

    setTrialStoreFilePathForTests(path.join(tmpDir, 'trials.json'));
    resetTrialStoreForTests();

    const app = createAutoelectricApiApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Seed an admin-issued commercial PIN so vault is non-empty
      const commercial = createTrialPinRecord({ durationHours: 720, notes: 'VIP Shop Customer' });
      const vaultToken = exportEncryptedRegistryVault();
      assert.ok(vaultToken?.startsWith('vecl_vault_v1.'));

      // 1. Unauthenticated GET /trial/status must NOT leak registryVaultToken
      const statusRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
        method: 'GET',
        headers: { 'X-VECL-Device-Id': 'anon-probe-device-01' },
      });
      assert.equal(statusRes.status, 200);
      const statusBody = (await statusRes.json()) as Record<string, unknown>;
      assert.equal('registryVaultToken' in statusBody, false, 'GET /trial/status must never leak registryVaultToken');

      // 2. POST /trial/register must NOT leak registryVaultToken
      const regRes = await fetch(`${baseUrl}/api/autoelectric/trial/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VECL-Device-Id': 'self-reg-dev-01' },
        body: JSON.stringify({ technicianName: 'Tech One', bayLabel: 'Bay 1' }),
      });
      assert.equal(regRes.status, 201);
      const regBody = (await regRes.json()) as Record<string, unknown>;
      assert.equal('registryVaultToken' in regBody, false, 'POST /trial/register must never leak registryVaultToken');

      // 3. POST /trial/redeem must NOT leak registryVaultToken
      const redeemRes = await fetch(`${baseUrl}/api/autoelectric/trial/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-VECL-Device-Id': 'redeem-dev-01' },
        body: JSON.stringify({ pin: commercial.plainPin, deviceId: 'redeem-dev-01' }),
      });
      assert.equal(redeemRes.status, 200);
      const redeemBody = (await redeemRes.json()) as Record<string, unknown>;
      assert.equal('registryVaultToken' in redeemBody, false, 'POST /trial/redeem must never leak registryVaultToken');

      // 4. Authenticated GET /trial/status must ALSO never leak registryVaultToken
      const authedStatusRes = await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${String(redeemBody.trialToken)}`,
          'X-VECL-Device-Id': 'redeem-dev-01',
        },
      });
      assert.equal(authedStatusRes.status, 200);
      const authedStatusBody = (await authedStatusRes.json()) as Record<string, unknown>;
      assert.equal(authedStatusBody.hasAccess, true);
      assert.equal('registryVaultToken' in authedStatusBody, false);

      // 5. Public GET /trial/status must ignore untrusted X-VECL-Trial-Vault headers on cold start
      setTrialStoreFilePathForTests(path.join(tmpDir, 'cold-empty.json'));
      resetTrialStoreForTests();
      await fetch(`${baseUrl}/api/autoelectric/trial/status`, {
        method: 'GET',
        headers: {
          'X-VECL-Device-Id': 'anon-probe-device-02',
          'X-VECL-Trial-Vault': vaultToken || '',
        },
      });
      assert.equal(
        getAdminTrialAuditSnapshot().trials.length,
        0,
        'Unauthenticated /trial/status must never hydrate server registry from X-VECL-Trial-Vault'
      );
    } finally {
      if (prevMasterPin === undefined) delete process.env.VECL_ADMIN_MASTER_PIN;
      else process.env.VECL_ADMIN_MASTER_PIN = prevMasterPin;
      if (prevStrict === undefined) delete process.env.VECL_STRICT_PRODUCTION_SECRETS;
      else process.env.VECL_STRICT_PRODUCTION_SECRETS = prevStrict;
      server.close();
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('Vault hydration is monotonic on revocations and cannot resurrect revoked trials', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vecl-gh-hardening-rev-'));
    const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
    process.env.VECL_LICENSE_HMAC_SECRET = 'test-hmac-secret-at-least-32-characters-long-1234';
    setTrialStoreFilePathForTests(path.join(tmpDir, 'trials.json'));
    resetTrialStoreForTests();

    try {
      const created = createTrialPinRecord({ durationHours: 720, notes: 'Revoke Target', nowMs: 1_000_000 });
      await redeemTrialPin({
        rawPin: created.plainPin,
        deviceId: 'dev-revoke-01',
        nowMs: 1_005_000,
      });

      // Capture a vault snapshot with a LATER lastSeenAtMs while still active (un-revoked)
      await redeemTrialPin({
        rawPin: created.plainPin,
        deviceId: 'dev-revoke-01',
        nowMs: 1_050_000,
      });
      const preRevokeVaultWithNewerLastSeen = exportEncryptedRegistryVault(1_050_000);
      assert.ok(preRevokeVaultWithNewerLastSeen);

      // Admin revokes the trial (revokedAtMs = 1_010_000; note lastSeenAtMs in preRevokeVault is 1_050_000)
      setTrialPinRevocation({
        trialId: created.record.trialId,
        revoked: true,
        reason: 'Chargeback',
        nowMs: 1_060_000,
      });

      // Replay the un-revoked snapshot -> MUST remain REVOKED
      hydrateRegistryFromVaultToken(preRevokeVaultWithNewerLastSeen, 1_070_000);
      const afterSnap = getAdminTrialAuditSnapshot(1_070_000);
      const rec = afterSnap.trials.find((t) => t.trialId === created.record.trialId);
      assert.equal(rec?.status, 'REVOKED', 'Replaying pre-revocation vault must NEVER clear revokedAtMs');
    } finally {
      if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
      else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('85 self-service 4h trials cannot evict paid 365-day commercial licenses or revocations from vault', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vecl-gh-hardening-evict-'));
    const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
    process.env.VECL_LICENSE_HMAC_SECRET = 'test-hmac-secret-at-least-32-characters-long-5678';
    setTrialStoreFilePathForTests(path.join(tmpDir, 'trials.json'));
    resetTrialStoreForTests();

    try {
      const annual = createTrialPinRecord({
        durationHours: 8760,
        notes: 'Paid 365-Day Shop Subscription',
        nowMs: 1_000_000,
      });
      const revokedRec = createTrialPinRecord({
        durationHours: 4,
        notes: 'Abuse Revoked',
        nowMs: 1_000_100,
      });
      setTrialPinRevocation({
        trialId: revokedRec.record.trialId,
        revoked: true,
        reason: 'Policy violation',
        nowMs: 1_000_200,
      });

      // Flood 85 newer self-service 4-hour trials
      for (let i = 0; i < 85; i++) {
        await registerSelfServiceTrialPin({
          technicianName: `SelfTech ${i}`,
          bayLabel: `Bay ${i}`,
          deviceId: `self-flood-dev-${i}`,
          nowMs: 2_000_000 + i * 1000,
        });
      }

      const vault = exportEncryptedRegistryVault(3_000_000);
      assert.ok(vault?.startsWith('vecl_vault_v1.'));

      // Hydrate into a fresh cold-started store (reset memory first, then simulate new process path)
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(path.join(tmpDir, 'cold.json'));
      hydrateRegistryFromVaultToken(vault, 3_000_000);

      const snap = getAdminTrialAuditSnapshot(3_000_000);
      assert.ok(
        snap.trials.some((t) => t.trialId === annual.record.trialId && t.durationHours === 8760),
        'Paid 365-day commercial trial must be retained despite 85 newer self-service trials'
      );
      assert.ok(
        snap.trials.some((t) => t.trialId === revokedRec.record.trialId && t.status === 'REVOKED'),
        'Revoked tombstone record must be retained despite 85 newer self-service trials'
      );
    } finally {
      if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
      else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('Strict production mode blocks stateless 8-digit PIN fabrication on cold start', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vecl-gh-hardening-strict-'));
    const prevSecret = process.env.VECL_LICENSE_HMAC_SECRET;
    const prevStrict = process.env.VECL_STRICT_PRODUCTION_SECRETS;
    const prevAllowStateless = process.env.VECL_ALLOW_STATELESS_TRIAL_PIN_REHYDRATION;
    process.env.VECL_LICENSE_HMAC_SECRET = 'strict-prod-hmac-secret-at-least-32-chars-abcdef';
    process.env.VECL_STRICT_PRODUCTION_SECRETS = 'true';
    delete process.env.VECL_ALLOW_STATELESS_TRIAL_PIN_REHYDRATION;

    setTrialStoreFilePathForTests(path.join(tmpDir, 'empty-prod.json'));
    resetTrialStoreForTests();

    try {
      // Generate a syntactically valid 8-digit PIN with valid 4-digit HMAC tag, WITHOUT storing it in DB
      const unissuedPin = generatePlainTrialPin(8760);
      await assert.rejects(
        () =>
          redeemTrialPin({
            rawPin: unissuedPin,
            deviceId: 'attacker-workstation-01',
          }),
        /PIN_NOT_FOUND/,
        'Strict production must reject unissued PINs even if their 4-digit stateless tag matches'
      );
    } finally {
      if (prevSecret === undefined) delete process.env.VECL_LICENSE_HMAC_SECRET;
      else process.env.VECL_LICENSE_HMAC_SECRET = prevSecret;
      if (prevStrict === undefined) delete process.env.VECL_STRICT_PRODUCTION_SECRETS;
      else process.env.VECL_STRICT_PRODUCTION_SECRETS = prevStrict;
      if (prevAllowStateless === undefined) delete process.env.VECL_ALLOW_STATELESS_TRIAL_PIN_REHYDRATION;
      else process.env.VECL_ALLOW_STATELESS_TRIAL_PIN_REHYDRATION = prevAllowStateless;
      resetTrialStoreForTests();
      setTrialStoreFilePathForTests(null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await runTest('Admin session tokens are never persisted in IndexedDB & vault header cap is <= 8 KB', async () => {
    await savePersistedAdminSessionToken('vecl_admin_v1.fake.sig');
    const restored = await loadPersistedAdminSessionToken();
    assert.equal(restored, null, 'Admin session token must never be restored from IndexedDB');
    assert.ok(MAX_VAULT_HEADER_BYTES <= 8192, 'Vault HTTP header cap must stay safely below 16 KB limits');
  });

  await runTest('Config alignment: vercel.json security headers, strict tsconfig, unified Firestore DB & CI workflow', () => {
    const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const rootRule = vercelCfg.headers?.find((h) => h.source === '/(.*)');
    const headerKeys = new Set((rootRule?.headers || []).map((h) => h.key));
    for (const required of [
      'Strict-Transport-Security',
      'X-Content-Type-Options',
      'X-Frame-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'Content-Security-Policy',
      'Cross-Origin-Opener-Policy',
    ]) {
      assert.ok(headerKeys.has(required), `vercel.json /(.*) missing security header: ${required}`);
    }

    const tsconfig = JSON.parse(fs.readFileSync(path.join(root, 'tsconfig.json'), 'utf8')) as {
      compilerOptions?: { strict?: boolean };
    };
    assert.equal(tsconfig.compilerOptions?.strict, true, 'tsconfig.json must enable strict: true');

    const expectedDb = 'ai-studio-virtualeculaboem-a394a24c-3180-4bd9-8d2e-ad856ade7828';
    const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')) as {
      firestore?: { database?: string };
    };
    const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    const stdScript = fs.readFileSync(path.join(root, 'scripts/standardize-firebase-config.mjs'), 'utf8');
    assert.equal(firebaseJson.firestore?.database, expectedDb);
    assert.ok(pkgJson.scripts?.['rules:deploy']?.includes(expectedDb), 'package.json rules:deploy must target unified DB');
    assert.ok(stdScript.includes(expectedDb), 'standardize-firebase-config.mjs must target unified DB');
    assert.ok(fs.existsSync(path.join(root, '.github/workflows/ci.yml')), 'GitHub Actions CI workflow must exist');
  });

  console.log(`\nGitHub Security & CI Hardening Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
