/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, firebaseAuth } from '../lib/firebase';
import type { ClientTrialPinRecord } from './trialPinClientService';

const IDB_DB_NAME = 'vecl_trial_persistence_v1';
const IDB_STORE_NAME = 'kv';
const KEY_ACTIVE_TRIAL_TOKEN = 'active_trial_token_v1';
const KEY_REGISTRY_VAULT_TOKEN = 'registry_vault_token_v1';
const KEY_ADMIN_SESSION_TOKEN = 'admin_session_token_v1';
const KEY_FREE_TRIAL_CLAIM_HINT = 'free_trial_claim_hint_v1';

let memoryVaultToken: string | null = null;

function openTrialIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE_NAME)) {
          database.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetString(key: string): Promise<string | null> {
  const database = await openTrialIdb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        database.close();
        resolve(typeof req.result === 'string' && req.result.trim() ? req.result.trim() : null);
      };
      req.onerror = () => {
        database.close();
        resolve(null);
      };
    } catch {
      database.close();
      resolve(null);
    }
  });
}

async function idbSetString(key: string, value: string | null): Promise<void> {
  const database = await openTrialIdb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      if (value && value.trim()) {
        store.put(value.trim(), key);
      } else {
        store.delete(key);
      }
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    } catch {
      database.close();
      resolve();
    }
  });
}

export async function loadPersistedTrialSessionToken(): Promise<string | null> {
  return idbGetString(KEY_ACTIVE_TRIAL_TOKEN);
}

export async function savePersistedTrialSessionToken(token: string | null): Promise<void> {
  await idbSetString(KEY_ACTIVE_TRIAL_TOKEN, token);
}

export async function loadPersistedFreeTrialClaimHint(): Promise<string | null> {
  return idbGetString(KEY_FREE_TRIAL_CLAIM_HINT);
}

export async function savePersistedFreeTrialClaimHint(hintJson: string | null): Promise<void> {
  await idbSetString(KEY_FREE_TRIAL_CLAIM_HINT, hintJson);
}

/**
 * Security: Master Admin bearer tokens must remain strictly in RAM and NEVER persist in IndexedDB.
 * Proactively clears any legacy stored admin session token from IndexedDB and returns null.
 */
export async function loadPersistedAdminSessionToken(): Promise<string | null> {
  await idbSetString(KEY_ADMIN_SESSION_TOKEN, null);
  return null;
}

export async function savePersistedAdminSessionToken(_token: string | null): Promise<void> {
  await idbSetString(KEY_ADMIN_SESSION_TOKEN, null);
}

export function getCachedRegistryVaultToken(): string | null {
  return memoryVaultToken;
}

export async function loadPersistedRegistryVaultToken(): Promise<string | null> {
  if (memoryVaultToken) {
    return memoryVaultToken;
  }
  const fromIdb = await idbGetString(KEY_REGISTRY_VAULT_TOKEN);
  if (fromIdb) {
    memoryVaultToken = fromIdb;
    return fromIdb;
  }
  const fromFirestore = await fetchRegistryVaultFromFirestore();
  if (fromFirestore) {
    memoryVaultToken = fromFirestore;
    await idbSetString(KEY_REGISTRY_VAULT_TOKEN, fromFirestore);
    return fromFirestore;
  }
  return null;
}

export interface SaveRegistryVaultOptions {
  partial?: boolean;
}

const MAX_FIRESTORE_VAULT_TOKEN_LENGTH = 240_000;

export async function savePersistedRegistryVaultToken(
  vaultToken: string | null | undefined,
  trials?: ClientTrialPinRecord[],
  options?: SaveRegistryVaultOptions
): Promise<void> {
  if (
    !vaultToken ||
    typeof vaultToken !== 'string' ||
    !vaultToken.startsWith('vecl_vault_v1.') ||
    vaultToken.trim().length > MAX_FIRESTORE_VAULT_TOKEN_LENGTH
  ) {
    return;
  }
  const clean = vaultToken.trim();
  memoryVaultToken = clean;
  await idbSetString(KEY_REGISTRY_VAULT_TOKEN, clean);
  await syncRegistryVaultToFirestore(clean, trials, options);
}

export async function fetchRegistryVaultFromFirestore(): Promise<string | null> {
  const currentUser = firebaseAuth?.currentUser;
  if (!db || !currentUser || !currentUser.emailVerified) {
    return null;
  }
  try {
    const vaultRef = doc(db, 'users', currentUser.uid, 'trialRegistryVaults', 'primary');
    const snap = await getDoc(vaultRef);
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data() as { encryptedVaultToken?: unknown } | undefined;
    if (
      data &&
      typeof data.encryptedVaultToken === 'string' &&
      data.encryptedVaultToken.startsWith('vecl_vault_v1.')
    ) {
      return data.encryptedVaultToken.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export async function syncRegistryVaultToFirestore(
  encryptedVaultToken: string,
  trials?: ClientTrialPinRecord[],
  options?: SaveRegistryVaultOptions
): Promise<boolean> {
  const currentUser = firebaseAuth?.currentUser;
  if (!db || !currentUser || !currentUser.emailVerified) {
    return false;
  }
  // Never truncate an AES-GCM ciphertext: slicing corrupts the authenticated payload permanently.
  if (
    !encryptedVaultToken ||
    !encryptedVaultToken.startsWith('vecl_vault_v1.') ||
    encryptedVaultToken.length > MAX_FIRESTORE_VAULT_TOKEN_LENGTH
  ) {
    return false;
  }

  try {
    const uid = currentUser.uid;
    const vaultRef = doc(db, 'users', uid, 'trialRegistryVaults', 'primary');
    const existingSnap = await getDoc(vaultRef);
    const trialList = Array.isArray(trials) ? trials : [];
    const existingData = existingSnap.exists()
      ? (existingSnap.data() as { trialCount?: number; activeCount?: number } | undefined)
      : undefined;
    const computedTrialCount = Math.min(500, trialList.length);
    const computedActiveCount = Math.min(
      500,
      trialList.filter((t) => t && t.status === 'ACTIVE').length
    );
    const trialCount =
      options?.partial && typeof existingData?.trialCount === 'number'
        ? Math.max(existingData.trialCount, computedTrialCount)
        : computedTrialCount;
    const activeCount =
      options?.partial && typeof existingData?.activeCount === 'number'
        ? Math.max(0, Math.min(500, existingData.activeCount))
        : computedActiveCount;

    if (!existingSnap.exists()) {
      await setDoc(vaultRef, {
        id: 'primary',
        ownerId: uid,
        encryptedVaultToken,
        trialCount,
        activeCount,
        schemaVersion: 3,
        vaultUpdatedAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        vaultRef,
        {
          encryptedVaultToken,
          trialCount,
          activeCount,
          schemaVersion: 3,
          vaultUpdatedAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    if (trialList.length > 0) {
      for (const trial of trialList.slice(0, 20)) {
        if (!trial || typeof trial.trialId !== 'string') continue;
        const safeId = trial.trialId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
        if (!safeId) continue;
        const trialRef = doc(db, 'users', uid, 'trialPinRegistry', safeId);
        const snap = await getDoc(trialRef);
        const baseFields = {
          maskedPin: (trial.maskedPin || '••••-0000').slice(0, 32),
          durationHours: trial.durationHours,
          status: trial.status,
          unusedExpiryHours: Math.max(1, Math.min(8760, Math.floor(trial.unusedExpiryHours || 72))),
          trialCreatedAtMs: Math.max(0, Number(trial.createdAtMs || Date.now())),
          unusedExpiresAtMs: Math.max(0, Number(trial.unusedExpiresAtMs || Date.now())),
          activatedAtMs: trial.activatedAtMs ?? null,
          expiresAtMs: trial.expiresAtMs ?? null,
          revokedAtMs: trial.revokedAtMs ?? null,
          revokeReason: trial.revokeReason ? trial.revokeReason.slice(0, 200) : null,
          boundDeviceLabel: trial.boundDeviceLabel ? trial.boundDeviceLabel.slice(0, 120) : null,
          accountOrigin: trial.accountOrigin ?? 'STAFF_ISSUED',
          issuedByRole: trial.issuedByRole ?? 'SUPER_ADMIN',
          issuedByActor: trial.issuedByActor ? trial.issuedByActor.slice(0, 120) : null,
          allowDeviceSwitch: Boolean(trial.allowDeviceSwitch),
          sessionVersion: Math.max(0, Math.min(1000000, Math.floor(trial.sessionVersion || 0))),
          lastTakeoverFromLabel: trial.lastTakeoverFromLabel
            ? trial.lastTakeoverFromLabel.slice(0, 120)
            : null,
          lastTakeoverAtMs: trial.lastTakeoverAtMs ?? null,
          notes: (trial.notes || '').slice(0, 200),
          totalDevicesUsed: Math.max(0, Math.min(100, Math.floor(trial.totalDevicesUsed || 0))),
          totalActivations: Math.max(0, Math.min(10000, Math.floor(trial.totalActivations || 0))),
          updatedAt: serverTimestamp(),
        };
        if (!snap.exists()) {
          await setDoc(trialRef, {
            id: safeId,
            ownerId: uid,
            ...baseFields,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        } else {
          await setDoc(trialRef, baseFields, { merge: true }).catch(() => {});
        }
      }
    }

    return true;
  } catch {
    return false;
  }
}
