/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  getVerifiedAuthUser,
  isFirebaseConfigured,
} from '../lib/firebase';
import type { IndustryCareerTrackId } from '../data/academy/academyStandardsAndQuizzes';
import {
  createDefaultAcademicProfile,
  gradeAndRecordModuleQuiz,
  mergeAcademicProfiles,
  recordHintRevealed,
  recordLabModuleVerified,
  recordLabStepCaptured,
  setSelectedIndustryTrack,
  type AcademySyncStatus,
  type QuizSubmissionResult,
  type StudentAcademicProfile,
  type StudentModuleProgressRecord,
} from '../utils/academy/academyJourneyEngine';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const LOCAL_STORAGE_KEY_PREFIX = 'autoelectric_academy_progress_v1';
const VALID_TRACK_IDS: ReadonlySet<IndustryCareerTrackId> = new Set([
  'HYBRID_FULL',
  'TESDA_NC_II_III',
  'ASE_A6_L1',
  'OEM_DIAGNOSTIC',
]);

export interface AcademyProgressSnapshot {
  profile: StudentAcademicProfile;
  syncStatus: AcademySyncStatus;
  lastSyncedAtMs: number | null;
  lastSyncError: string | null;
  activeUserId: string | null;
}

type AcademyProgressListener = (snapshot: AcademyProgressSnapshot) => void;

const listeners = new Set<AcademyProgressListener>();

let state: AcademyProgressSnapshot = {
  profile: createDefaultAcademicProfile(),
  syncStatus: 'LOCAL_ONLY',
  lastSyncedAtMs: null,
  lastSyncError: null,
  activeUserId: null,
};

let hasHydratedLocal = false;
let cloudSyncInFlight: Promise<void> | null = null;
let knownRemoteDocExistsByUid = new Map<string, boolean>();

function storageKeyForUser(uid: string | null): string {
  return uid ? `${LOCAL_STORAGE_KEY_PREFIX}:${uid}` : `${LOCAL_STORAGE_KEY_PREFIX}:guest`;
}

function sanitizeModuleRecord(
  moduleId: string,
  raw: unknown
): StudentModuleProgressRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const exerciseCode =
    typeof r.exerciseCode === 'string' && r.exerciseCode.length <= 24
      ? r.exerciseCode
      : 'LAB-00';
  const totalSteps =
    typeof r.totalSteps === 'number' && Number.isFinite(r.totalSteps)
      ? Math.max(1, Math.min(20, Math.round(r.totalSteps)))
      : 2;
  const capturedStepCount =
    typeof r.capturedStepCount === 'number' && Number.isFinite(r.capturedStepCount)
      ? Math.max(0, Math.min(totalSteps, Math.round(r.capturedStepCount)))
      : 0;
  const bestQuizScorePct =
    typeof r.bestQuizScorePct === 'number' && Number.isFinite(r.bestQuizScorePct)
      ? Math.max(0, Math.min(100, Math.round(r.bestQuizScorePct)))
      : 0;
  const quizAttempts =
    typeof r.quizAttempts === 'number' && Number.isFinite(r.quizAttempts)
      ? Math.max(0, Math.min(500, Math.round(r.quizAttempts)))
      : 0;
  const hintsRevealedCount =
    typeof r.hintsRevealedCount === 'number' && Number.isFinite(r.hintsRevealedCount)
      ? Math.max(0, Math.min(200, Math.round(r.hintsRevealedCount)))
      : 0;
  const labCompleted = Boolean(r.labCompleted) || capturedStepCount >= totalSteps;
  const quizPassed = Boolean(r.quizPassed) || bestQuizScorePct >= 67;
  const labCompletedAtMs =
    typeof r.labCompletedAtMs === 'number' && Number.isFinite(r.labCompletedAtMs)
      ? r.labCompletedAtMs
      : null;
  const lastQuizAtMs =
    typeof r.lastQuizAtMs === 'number' && Number.isFinite(r.lastQuizAtMs)
      ? r.lastQuizAtMs
      : null;
  const lastTouchedAtMs =
    typeof r.lastTouchedAtMs === 'number' && Number.isFinite(r.lastTouchedAtMs)
      ? r.lastTouchedAtMs
      : Date.now();

  return {
    moduleId,
    exerciseCode,
    capturedStepCount,
    totalSteps,
    labCompleted,
    labCompletedAtMs,
    quizAttempts,
    bestQuizScorePct,
    quizPassed,
    lastQuizAtMs,
    hintsRevealedCount,
    lastTouchedAtMs,
  };
}

function sanitizeAcademicProfile(raw: unknown): StudentAcademicProfile {
  const fallback = createDefaultAcademicProfile();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const rawTrack = obj.selectedTrackId as IndustryCareerTrackId;
  const selectedTrackId = VALID_TRACK_IDS.has(rawTrack) ? rawTrack : 'HYBRID_FULL';
  const rawModules =
    (obj.modules && typeof obj.modules === 'object'
      ? obj.modules
      : obj.moduleRecords && typeof obj.moduleRecords === 'object'
        ? obj.moduleRecords
        : {}) as Record<string, unknown>;

  const modules: Record<string, StudentModuleProgressRecord> = {};
  for (const [key, val] of Object.entries(rawModules).slice(0, 24)) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(key)) continue;
    const clean = sanitizeModuleRecord(key, val);
    if (clean) modules[key] = clean;
  }

  const updatedAtMs =
    typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs)
      ? obj.updatedAtMs
      : typeof obj.profileUpdatedAtMs === 'number' && Number.isFinite(obj.profileUpdatedAtMs)
        ? obj.profileUpdatedAtMs
        : Date.now();

  return {
    schemaVersion: 1,
    selectedTrackId,
    modules,
    updatedAtMs,
  };
}

function readLocalProfile(uid: string | null): StudentAcademicProfile {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultAcademicProfile();
  }
  try {
    const guestRaw = window.localStorage.getItem(storageKeyForUser(null));
    const guestProfile = guestRaw ? sanitizeAcademicProfile(JSON.parse(guestRaw)) : null;
    if (!uid) return guestProfile ?? createDefaultAcademicProfile();

    const userRaw = window.localStorage.getItem(storageKeyForUser(uid));
    const userProfile = userRaw ? sanitizeAcademicProfile(JSON.parse(userRaw)) : null;
    if (userProfile && guestProfile) {
      return mergeAcademicProfiles(userProfile, guestProfile);
    }
    return userProfile ?? guestProfile ?? createDefaultAcademicProfile();
  } catch {
    return createDefaultAcademicProfile();
  }
}

function writeLocalProfile(uid: string | null, profile: StudentAcademicProfile): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const serialized = JSON.stringify(profile);
    window.localStorage.setItem(storageKeyForUser(uid), serialized);
    if (!uid) {
      window.localStorage.setItem(storageKeyForUser(null), serialized);
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function emit(): void {
  for (const listener of listeners) {
    listener(state);
  }
}

function ensureLocalHydrated(): void {
  if (hasHydratedLocal) return;
  hasHydratedLocal = true;
  const verified = getVerifiedAuthUser();
  const uid = verified.authenticated && verified.emailVerified ? verified.user?.uid ?? null : null;
  state = {
    ...state,
    profile: readLocalProfile(uid),
    activeUserId: uid,
  };
}

export function getAcademyProgressSnapshot(): AcademyProgressSnapshot {
  ensureLocalHydrated();
  return state;
}

export function subscribeAcademyProgress(listener: AcademyProgressListener): () => void {
  ensureLocalHydrated();
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

function buildFirestorePayload(
  uid: string,
  profile: StudentAcademicProfile,
  isCreate: boolean
): Record<string, unknown> {
  const moduleRecords: Record<string, Record<string, unknown>> = {};
  let completedCount = 0;

  for (const [key, rec] of Object.entries(profile.modules).slice(0, 24)) {
    if (rec.labCompleted) completedCount += 1;
    moduleRecords[key] = {
      moduleId: rec.moduleId,
      exerciseCode: rec.exerciseCode,
      capturedStepCount: rec.capturedStepCount,
      totalSteps: rec.totalSteps,
      labCompleted: rec.labCompleted,
      labCompletedAtMs: rec.labCompletedAtMs ?? 0,
      quizAttempts: rec.quizAttempts,
      bestQuizScorePct: rec.bestQuizScorePct,
      quizPassed: rec.quizPassed,
      lastQuizAtMs: rec.lastQuizAtMs ?? 0,
      hintsRevealedCount: rec.hintsRevealedCount,
      lastTouchedAtMs: rec.lastTouchedAtMs,
    };
  }

  const base: Record<string, unknown> = {
    id: 'profile',
    ownerId: uid,
    schemaVersion: 1,
    selectedTrackId: profile.selectedTrackId,
    moduleRecords,
    completedCount,
    profileUpdatedAtMs: profile.updatedAtMs,
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    base.createdAt = serverTimestamp();
  }
  return base;
}

async function persistProfileToCloud(uid: string, profile: StudentAcademicProfile): Promise<void> {
  if (!isFirebaseConfigured || !db) return;
  const docPath = `users/${uid}/academyProgress/profile`;
  const ref = doc(db, 'users', uid, 'academyProgress', 'profile');

  try {
    let docExists = knownRemoteDocExistsByUid.get(uid);
    if (docExists === undefined) {
      try {
        const snap = await getDoc(ref);
        docExists = snap.exists();
        knownRemoteDocExistsByUid.set(uid, docExists);
      } catch (readErr) {
        handleFirestoreError(readErr, OperationType.GET, docPath);
      }
    }

    if (docExists) {
      const payload = buildFirestorePayload(uid, profile, false);
      try {
        await updateDoc(ref, {
          selectedTrackId: payload.selectedTrackId,
          moduleRecords: payload.moduleRecords,
          completedCount: payload.completedCount,
          profileUpdatedAtMs: payload.profileUpdatedAtMs,
          updatedAt: payload.updatedAt,
        });
      } catch (updateErr) {
        handleFirestoreError(updateErr, OperationType.UPDATE, docPath);
      }
    } else {
      const payload = buildFirestorePayload(uid, profile, true);
      try {
        await setDoc(ref, payload);
        knownRemoteDocExistsByUid.set(uid, true);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, docPath);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    state = {
      ...state,
      syncStatus: 'SYNC_ATTENTION',
      lastSyncError: message,
    };
    emit();
    return;
  }

  state = {
    ...state,
    syncStatus: 'CLOUD_SYNCED',
    lastSyncedAtMs: Date.now(),
    lastSyncError: null,
  };
  emit();
}

export async function syncAcademyProgressWithCloud(): Promise<void> {
  ensureLocalHydrated();
  const verified = getVerifiedAuthUser();
  if (!verified.authenticated || !verified.emailVerified || !verified.user?.uid) {
    state = {
      ...state,
      activeUserId: null,
      syncStatus: 'LOCAL_ONLY',
      lastSyncError: null,
    };
    emit();
    return;
  }

  const uid = verified.user.uid;
  if (!isFirebaseConfigured || !db) {
    state = {
      ...state,
      activeUserId: uid,
      syncStatus: 'LOCAL_ONLY',
      lastSyncError: null,
    };
    emit();
    return;
  }

  if (cloudSyncInFlight) return cloudSyncInFlight;

  const localProfile = mergeAcademicProfiles(state.profile, readLocalProfile(uid));
  state = {
    ...state,
    profile: localProfile,
    activeUserId: uid,
    syncStatus: 'SYNCING',
    lastSyncError: null,
  };
  emit();

  cloudSyncInFlight = (async () => {
    const docPath = `users/${uid}/academyProgress/profile`;
    const ref = doc(db, 'users', uid, 'academyProgress', 'profile');
    try {
      let merged = localProfile;
      let exists = false;
      try {
        const snap = await getDoc(ref);
        exists = snap.exists();
        knownRemoteDocExistsByUid.set(uid, exists);
        if (exists) {
          const remoteProfile = sanitizeAcademicProfile(snap.data());
          merged = mergeAcademicProfiles(localProfile, remoteProfile);
        }
      } catch (readErr) {
        handleFirestoreError(readErr, OperationType.GET, docPath);
      }

      writeLocalProfile(uid, merged);
      state = {
        ...state,
        profile: merged,
        activeUserId: uid,
      };
      emit();

      // Write back merged profile if remote doesn't exist yet or local had newer/additional progress
      if (!exists || Object.keys(merged.modules).length > 0 || merged.selectedTrackId !== 'HYBRID_FULL') {
        await persistProfileToCloud(uid, merged);
      } else {
        state = {
          ...state,
          syncStatus: 'CLOUD_SYNCED',
          lastSyncedAtMs: Date.now(),
          lastSyncError: null,
        };
        emit();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      state = {
        ...state,
        syncStatus: 'SYNC_ATTENTION',
        lastSyncError: message,
      };
      emit();
    } finally {
      cloudSyncInFlight = null;
    }
  })();

  return cloudSyncInFlight;
}

function commitProfileUpdate(nextProfile: StudentAcademicProfile): void {
  ensureLocalHydrated();
  const verified = getVerifiedAuthUser();
  const uid = verified.authenticated && verified.emailVerified ? verified.user?.uid ?? null : null;

  writeLocalProfile(uid, nextProfile);
  state = {
    ...state,
    profile: nextProfile,
    activeUserId: uid,
    syncStatus: uid && isFirebaseConfigured && db ? 'SYNCING' : 'LOCAL_ONLY',
    lastSyncError: null,
  };
  emit();

  if (uid && isFirebaseConfigured && db) {
    void persistProfileToCloud(uid, nextProfile);
  }
}

export function updateSelectedIndustryTrack(trackId: IndustryCareerTrackId): void {
  ensureLocalHydrated();
  const next = setSelectedIndustryTrack(state.profile, trackId);
  if (next === state.profile) return;
  commitProfileUpdate(next);
}

export function syncCapturedLabProgress(
  moduleId: string,
  exerciseCode: string,
  capturedStepCount: number,
  totalSteps: number
): void {
  ensureLocalHydrated();
  const next = recordLabStepCaptured(
    state.profile,
    moduleId,
    exerciseCode,
    capturedStepCount,
    totalSteps
  );
  commitProfileUpdate(next);
}

export function markLabModuleVerified(
  moduleId: string,
  exerciseCode: string,
  totalSteps: number
): void {
  ensureLocalHydrated();
  const next = recordLabModuleVerified(state.profile, moduleId, exerciseCode, totalSteps);
  commitProfileUpdate(next);
}

export function trackCoachingHintRevealed(
  moduleId: string,
  exerciseCode: string,
  totalSteps: number
): void {
  ensureLocalHydrated();
  const next = recordHintRevealed(state.profile, moduleId, exerciseCode, totalSteps);
  commitProfileUpdate(next);
}

export function submitModuleKnowledgeQuiz(
  moduleId: string,
  answersByQuestionId: Record<string, number>
): QuizSubmissionResult {
  ensureLocalHydrated();
  const result = gradeAndRecordModuleQuiz(state.profile, moduleId, answersByQuestionId);
  commitProfileUpdate(result.updatedProfile);
  return result;
}
