/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { resolveFirebaseProjectId } from '../server/services/firebaseAuthMiddleware';

let cachedAdminAuth: Auth | null = null;
let cachedAdminFirestore: Firestore | null = null;
let firestoreInitAttempted = false;

function resolveServerFirestoreDatabaseId(): string | undefined {
  const fromEnv = (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    ''
  ).trim();
  if (fromEnv && fromEnv !== '(default)') {
    return fromEnv;
  }
  try {
    const appletCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(appletCfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(appletCfgPath, 'utf8')) as {
        firestoreDatabaseId?: string;
      };
      const id = (cfg?.firestoreDatabaseId || '').trim();
      if (id && id !== '(default)') return id;
    }
  } catch {
    // Ignore optional config file read errors
  }
  try {
    const firebaseJsonPath = path.resolve(process.cwd(), 'firebase.json');
    if (fs.existsSync(firebaseJsonPath)) {
      const cfg = JSON.parse(fs.readFileSync(firebaseJsonPath, 'utf8')) as {
        firestore?: { database?: string };
      };
      const id = (cfg?.firestore?.database || '').trim();
      if (id && id !== '(default)') return id;
    }
  } catch {
    // Ignore optional firebase.json read errors
  }
  return undefined;
}

function hasFirebaseAdminRuntimeHints(): boolean {
  return Boolean(
    resolveFirebaseProjectId() ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      process.env.FIREBASE_CONFIG ||
      process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS
  );
}

/**
 * Lazily loads `firebase-admin` on demand instead of at module boot.
 * Prevents `jwks-rsa -> require('jose')` ERR_REQUIRE_ESM crashes on Node 20
 * serverless cold starts for routes that do not require Firebase Admin.
 */
export async function getAdminAuth(): Promise<Auth> {
  if (cachedAdminAuth) return cachedAdminAuth;

  const [{ getApp, getApps, initializeApp }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/auth'),
  ]);

  const resolvedProjectId =
    resolveFirebaseProjectId() || process.env.GOOGLE_CLOUD_PROJECT || undefined;

  const adminApp = getApps().length
    ? getApp()
    : initializeApp(resolvedProjectId ? { projectId: resolvedProjectId } : undefined);

  cachedAdminAuth = getAuth(adminApp);
  return cachedAdminAuth;
}

/**
 * Lazily loads Firebase Admin Firestore for server-authoritative persistence
 * (such as single-device free-trial locks). Returns null gracefully when Firebase
 * project configuration or runtime credentials are unavailable (e.g. offline/tests).
 */
export async function getAdminFirestore(): Promise<Firestore | null> {
  if (cachedAdminFirestore) return cachedAdminFirestore;
  if (firestoreInitAttempted || !hasFirebaseAdminRuntimeHints()) {
    return null;
  }
  firestoreInitAttempted = true;
  try {
    const [{ getApp, getApps, initializeApp }, { getFirestore }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/firestore'),
    ]);

    const resolvedProjectId =
      resolveFirebaseProjectId() || process.env.GOOGLE_CLOUD_PROJECT || undefined;
    if (!resolvedProjectId && !process.env.FIRESTORE_EMULATOR_HOST) {
      return null;
    }

    const adminApp = getApps().length
      ? getApp()
      : initializeApp(resolvedProjectId ? { projectId: resolvedProjectId } : undefined);

    const databaseId = resolveServerFirestoreDatabaseId();
    cachedAdminFirestore = databaseId ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);
    return cachedAdminFirestore;
  } catch {
    return null;
  }
}
