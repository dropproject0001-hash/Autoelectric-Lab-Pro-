/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { buildUnifiedApiHeaders } from './trialPinClientService';
import type { AccessCapabilityMode } from '../context/TrialAccessContext';

export type AcademyRoleId =
  | 'ADMINISTRATOR'
  | 'INSTRUCTOR'
  | 'TECHNICIAN'
  | 'STUDENT_TRAINEE';

export interface AcademyPermissions {
  role: AcademyRoleId;
  roleLabel: string;
  roleBadgeTone: 'amber' | 'cyan' | 'emerald' | 'slate';
  allowedCurriculumTiers: Array<'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'>;
  canLaunchBenchAssessments: boolean;
  canAccessProtectedRepairGuides: boolean;
  canUseInstructorQrVerifier: boolean;
  canConfigureTutorialGenerator: boolean;
  canManageUsersAndPins: boolean;
  serverVerified: boolean;
}

/**
 * Derives baseline Academy RBAC permissions from authenticated session state,
 * while backend `/api/autoelectric/academy/access-profile` enforces authoritative
 * server-side verification for protected actions.
 */
export function resolveAcademyPermissionsClientFallback(params: {
  isMasterAdminOrOwner: boolean;
  isAdminUnlocked: boolean;
  isSignedInWithGoogle: boolean;
  accessMode: AccessCapabilityMode;
  trialDurationHours?: number | null;
}): AcademyPermissions {
  if (params.isMasterAdminOrOwner || params.isAdminUnlocked) {
    return {
      role: 'ADMINISTRATOR',
      roleLabel: 'Administrator',
      roleBadgeTone: 'amber',
      allowedCurriculumTiers: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
      canLaunchBenchAssessments: true,
      canAccessProtectedRepairGuides: true,
      canUseInstructorQrVerifier: true,
      canConfigureTutorialGenerator: true,
      canManageUsersAndPins: true,
      serverVerified: false,
    };
  }

  // Verified Google Faculty / Long-duration (>= 720h / 30d+) Pro Pass unlocks Instructor tools
  if (
    params.isSignedInWithGoogle ||
    (params.accessMode === 'TRIAL_ACTIVE' && (params.trialDurationHours ?? 0) >= 720)
  ) {
    return {
      role: 'INSTRUCTOR',
      roleLabel: 'Instructor / Lead Tech',
      roleBadgeTone: 'cyan',
      allowedCurriculumTiers: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
      canLaunchBenchAssessments: true,
      canAccessProtectedRepairGuides: true,
      canUseInstructorQrVerifier: true,
      canConfigureTutorialGenerator: true,
      canManageUsersAndPins: false,
      serverVerified: false,
    };
  }

  // Standard 5h–6h shop technician bench pass
  if (params.accessMode === 'TRIAL_ACTIVE' && (params.trialDurationHours ?? 0) >= 5) {
    return {
      role: 'TECHNICIAN',
      roleLabel: 'Certified Technician',
      roleBadgeTone: 'emerald',
      allowedCurriculumTiers: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
      canLaunchBenchAssessments: true,
      canAccessProtectedRepairGuides: true,
      canUseInstructorQrVerifier: false,
      canConfigureTutorialGenerator: false,
      canManageUsersAndPins: false,
      serverVerified: false,
    };
  }

  // Short-window (3h–4h) student practical lab PIN or trainee session
  return {
    role: 'STUDENT_TRAINEE',
    roleLabel: 'Student / Trainee',
    roleBadgeTone: 'slate',
    allowedCurriculumTiers: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    canLaunchBenchAssessments: params.accessMode === 'TRIAL_ACTIVE',
    canAccessProtectedRepairGuides: false,
    canUseInstructorQrVerifier: false,
    canConfigureTutorialGenerator: false,
    canManageUsersAndPins: false,
    serverVerified: false,
  };
}

/**
 * Queries the backend authorization layer (`/api/autoelectric/academy/access-profile`)
 * so role permissions are enforced by server-verified tokens (Admin HMAC, Trial PIN, Firebase RS256)
 * rather than relying exclusively on frontend state.
 */
export async function fetchServerVerifiedAcademyPermissions(
  fallback: AcademyPermissions
): Promise<AcademyPermissions> {
  try {
    const headers = await buildUnifiedApiHeaders();
    const res = await fetch('/api/autoelectric/academy/access-profile', {
      method: 'GET',
      headers,
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<AcademyPermissions> & { status?: string };
    if (data && data.role && Array.isArray(data.allowedCurriculumTiers)) {
      return {
        role: data.role,
        roleLabel: data.roleLabel || fallback.roleLabel,
        roleBadgeTone: data.roleBadgeTone || fallback.roleBadgeTone,
        allowedCurriculumTiers: data.allowedCurriculumTiers,
        canLaunchBenchAssessments: Boolean(data.canLaunchBenchAssessments),
        canAccessProtectedRepairGuides: Boolean(data.canAccessProtectedRepairGuides),
        canUseInstructorQrVerifier: Boolean(data.canUseInstructorQrVerifier),
        canConfigureTutorialGenerator: Boolean(data.canConfigureTutorialGenerator),
        canManageUsersAndPins: Boolean(data.canManageUsersAndPins),
        serverVerified: true,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}
