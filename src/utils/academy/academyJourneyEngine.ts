/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { ACADEMY_CURRICULUM_MODULES, type LabModule } from '../../data/academy/universityCurriculum';
import {
  ACADEMY_COMPETENCY_DOMAINS,
  getModuleAcademicMeta,
  getModuleQuizQuestions,
  getModulesForIndustryTrack,
  type CompetencyDomainId,
  type IndustryCareerTrackId,
} from '../../data/academy/academyStandardsAndQuizzes';

export type AcademySyncStatus =
  | 'LOCAL_ONLY'
  | 'SYNCING'
  | 'CLOUD_SYNCED'
  | 'SYNC_ATTENTION';

export interface StudentModuleProgressRecord {
  moduleId: string;
  exerciseCode: string;
  capturedStepCount: number;
  totalSteps: number;
  labCompleted: boolean;
  labCompletedAtMs: number | null;
  quizAttempts: number;
  bestQuizScorePct: number;
  quizPassed: boolean;
  lastQuizAtMs: number | null;
  hintsRevealedCount: number;
  lastTouchedAtMs: number;
}

export interface StudentAcademicProfile {
  schemaVersion: 1;
  selectedTrackId: IndustryCareerTrackId;
  modules: Record<string, StudentModuleProgressRecord>;
  updatedAtMs: number;
}

export interface DomainMasterySummary {
  domainId: CompetencyDomainId;
  axisLabel: string;
  title: string;
  description: string;
  masteryPct: number;
  handsOnPct: number;
  quizPct: number;
  completedModules: number;
  totalModules: number;
}

export interface StandardReadinessSummary {
  id: 'TESDA_NC_II' | 'TESDA_NC_III' | 'ASE_A6_L1' | 'OEM_TIER_1_3';
  label: string;
  badge: string;
  readinessPct: number;
  completedModules: number;
  totalModules: number;
  remainingExerciseCodes: string[];
}

export interface PrerequisiteStatus {
  met: boolean;
  missingModuleIds: string[];
  missingExerciseCodes: string[];
}

export interface AdaptiveRecommendation {
  module: LabModule;
  suggestedAction: 'RESUME_LAB' | 'START_LAB' | 'TAKE_QUIZ' | 'REVIEW_MASTERY';
  targetDomainId: CompetencyDomainId;
  targetDomainTitle: string;
  reasonEn: string;
  reasonTl: string;
  allTrackCompleted: boolean;
  prerequisiteStatus: PrerequisiteStatus;
}

export interface QuizQuestionFeedback {
  questionId: string;
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanationEn: string;
  explanationTl: string;
}

export interface QuizSubmissionResult {
  moduleId: string;
  correctCount: number;
  totalQuestions: number;
  scorePct: number;
  passed: boolean;
  feedback: QuizQuestionFeedback[];
  updatedProfile: StudentAcademicProfile;
}

export const QUIZ_PASSING_SCORE_PCT = 67;
export const HANDS_ON_LAB_WEIGHT = 0.7;
export const KNOWLEDGE_QUIZ_WEIGHT = 0.3;

export function createDefaultAcademicProfile(nowMs = Date.now()): StudentAcademicProfile {
  return {
    schemaVersion: 1,
    selectedTrackId: 'HYBRID_FULL',
    modules: {},
    updatedAtMs: nowMs,
  };
}

function getOrInitModuleRecord(
  profile: StudentAcademicProfile,
  moduleId: string,
  exerciseCode: string,
  totalSteps: number,
  nowMs: number
): StudentModuleProgressRecord {
  const existing = profile.modules[moduleId];
  if (existing) {
    return {
      ...existing,
      totalSteps: Math.max(existing.totalSteps, totalSteps),
    };
  }
  return {
    moduleId,
    exerciseCode,
    capturedStepCount: 0,
    totalSteps: Math.max(1, totalSteps),
    labCompleted: false,
    labCompletedAtMs: null,
    quizAttempts: 0,
    bestQuizScorePct: 0,
    quizPassed: false,
    lastQuizAtMs: null,
    hintsRevealedCount: 0,
    lastTouchedAtMs: nowMs,
  };
}

export function setSelectedIndustryTrack(
  profile: StudentAcademicProfile,
  trackId: IndustryCareerTrackId,
  nowMs = Date.now()
): StudentAcademicProfile {
  if (profile.selectedTrackId === trackId) return profile;
  return {
    ...profile,
    selectedTrackId: trackId,
    updatedAtMs: nowMs,
  };
}

export function recordLabStepCaptured(
  profile: StudentAcademicProfile,
  moduleId: string,
  exerciseCode: string,
  capturedStepCount: number,
  totalSteps: number,
  nowMs = Date.now()
): StudentAcademicProfile {
  const safeTotal = Math.max(1, totalSteps);
  const clampedCaptured = Math.max(0, Math.min(safeTotal, Math.round(capturedStepCount)));
  const base = getOrInitModuleRecord(profile, moduleId, exerciseCode, safeTotal, nowMs);
  const nextCaptured = Math.max(base.capturedStepCount, clampedCaptured);
  const completedNow = base.labCompleted || nextCaptured >= safeTotal;

  const updatedRecord: StudentModuleProgressRecord = {
    ...base,
    capturedStepCount: nextCaptured,
    totalSteps: safeTotal,
    labCompleted: completedNow,
    labCompletedAtMs: completedNow ? base.labCompletedAtMs ?? nowMs : null,
    lastTouchedAtMs: nowMs,
  };

  return {
    ...profile,
    modules: {
      ...profile.modules,
      [moduleId]: updatedRecord,
    },
    updatedAtMs: nowMs,
  };
}

export function recordLabModuleVerified(
  profile: StudentAcademicProfile,
  moduleId: string,
  exerciseCode: string,
  totalSteps: number,
  nowMs = Date.now()
): StudentAcademicProfile {
  return recordLabStepCaptured(profile, moduleId, exerciseCode, totalSteps, totalSteps, nowMs);
}

export function recordHintRevealed(
  profile: StudentAcademicProfile,
  moduleId: string,
  exerciseCode: string,
  totalSteps: number,
  nowMs = Date.now()
): StudentAcademicProfile {
  const base = getOrInitModuleRecord(profile, moduleId, exerciseCode, totalSteps, nowMs);
  return {
    ...profile,
    modules: {
      ...profile.modules,
      [moduleId]: {
        ...base,
        hintsRevealedCount: Math.min(200, base.hintsRevealedCount + 1),
        lastTouchedAtMs: nowMs,
      },
    },
    updatedAtMs: nowMs,
  };
}

export function gradeAndRecordModuleQuiz(
  profile: StudentAcademicProfile,
  moduleId: string,
  answersByQuestionId: Record<string, number>,
  nowMs = Date.now()
): QuizSubmissionResult {
  const mod = ACADEMY_CURRICULUM_MODULES.find((m) => m.id === moduleId);
  const questions = getModuleQuizQuestions(moduleId);
  const exerciseCode = mod?.exerciseCode ?? getModuleAcademicMeta(moduleId).exerciseCode;
  const totalSteps = mod?.steps.length ?? 2;

  let correctCount = 0;
  const feedback: QuizQuestionFeedback[] = questions.map((q) => {
    const selectedIndex =
      typeof answersByQuestionId[q.id] === 'number' ? answersByQuestionId[q.id] : -1;
    const isCorrect = selectedIndex === q.correctIndex;
    if (isCorrect) correctCount += 1;
    return {
      questionId: q.id,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect,
      explanationEn: q.explanationEn,
      explanationTl: q.explanationTl,
    };
  });

  const totalQuestions = questions.length;
  const scorePct =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const passed = scorePct >= QUIZ_PASSING_SCORE_PCT;

  const base = getOrInitModuleRecord(profile, moduleId, exerciseCode, totalSteps, nowMs);
  const bestQuizScorePct = Math.max(base.bestQuizScorePct, scorePct);

  const updatedProfile: StudentAcademicProfile = {
    ...profile,
    modules: {
      ...profile.modules,
      [moduleId]: {
        ...base,
        quizAttempts: base.quizAttempts + 1,
        bestQuizScorePct,
        quizPassed: base.quizPassed || bestQuizScorePct >= QUIZ_PASSING_SCORE_PCT,
        lastQuizAtMs: nowMs,
        lastTouchedAtMs: nowMs,
      },
    },
    updatedAtMs: nowMs,
  };

  return {
    moduleId,
    correctCount,
    totalQuestions,
    scorePct,
    passed,
    feedback,
    updatedProfile,
  };
}

/**
 * Monotonic, conflict-free merge of local and remote academic profiles.
 * Never drops a completed lab or reduces a student's best quiz score.
 */
export function mergeAcademicProfiles(
  localProfile: StudentAcademicProfile,
  remoteProfile: StudentAcademicProfile
): StudentAcademicProfile {
  const allModuleIds = new Set([
    ...Object.keys(localProfile.modules),
    ...Object.keys(remoteProfile.modules),
  ]);

  const mergedModules: Record<string, StudentModuleProgressRecord> = {};
  for (const moduleId of allModuleIds) {
    const a = localProfile.modules[moduleId];
    const b = remoteProfile.modules[moduleId];
    if (a && !b) {
      mergedModules[moduleId] = { ...a };
      continue;
    }
    if (!a && b) {
      mergedModules[moduleId] = { ...b };
      continue;
    }
    if (!a || !b) continue;

    const totalSteps = Math.max(a.totalSteps, b.totalSteps, 1);
    const capturedStepCount = Math.min(
      totalSteps,
      Math.max(a.capturedStepCount, b.capturedStepCount)
    );
    const labCompleted = a.labCompleted || b.labCompleted || capturedStepCount >= totalSteps;
    const bestQuizScorePct = Math.max(a.bestQuizScorePct, b.bestQuizScorePct);
    const completedTimestamps = [a.labCompletedAtMs, b.labCompletedAtMs].filter(
      (t): t is number => typeof t === 'number' && Number.isFinite(t)
    );
    const quizTimestamps = [a.lastQuizAtMs, b.lastQuizAtMs].filter(
      (t): t is number => typeof t === 'number' && Number.isFinite(t)
    );

    mergedModules[moduleId] = {
      moduleId,
      exerciseCode: a.exerciseCode || b.exerciseCode,
      capturedStepCount,
      totalSteps,
      labCompleted,
      labCompletedAtMs:
        completedTimestamps.length > 0 ? Math.min(...completedTimestamps) : null,
      quizAttempts: Math.max(a.quizAttempts, b.quizAttempts),
      bestQuizScorePct,
      quizPassed: a.quizPassed || b.quizPassed || bestQuizScorePct >= QUIZ_PASSING_SCORE_PCT,
      lastQuizAtMs: quizTimestamps.length > 0 ? Math.max(...quizTimestamps) : null,
      hintsRevealedCount: Math.max(a.hintsRevealedCount, b.hintsRevealedCount),
      lastTouchedAtMs: Math.max(a.lastTouchedAtMs, b.lastTouchedAtMs),
    };
  }

  const newerTrack =
    remoteProfile.updatedAtMs > localProfile.updatedAtMs
      ? remoteProfile.selectedTrackId
      : localProfile.selectedTrackId;

  return {
    schemaVersion: 1,
    selectedTrackId: newerTrack,
    modules: mergedModules,
    updatedAtMs: Math.max(localProfile.updatedAtMs, remoteProfile.updatedAtMs),
  };
}

function buildExternalCompletedSet(codes?: readonly string[]): Set<string> {
  return new Set((codes ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean));
}

export function isModuleLabCompleted(
  mod: LabModule,
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): boolean {
  const rec = profile.modules[mod.id];
  if (rec?.labCompleted) return true;
  const externalSet = buildExternalCompletedSet(externallyCompletedCodes);
  return externalSet.has(mod.exerciseCode.toUpperCase());
}

export function getModuleMasteryPct(
  mod: LabModule,
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): { masteryPct: number; handsOnPct: number; quizPct: number } {
  const rec = profile.modules[mod.id];
  const labCompleted = isModuleLabCompleted(mod, profile, externallyCompletedCodes);
  const totalSteps = Math.max(1, mod.steps.length);
  const handsOnRatio = labCompleted
    ? 1
    : Math.min(1, (rec?.capturedStepCount ?? 0) / totalSteps);
  const quizRatio = Math.min(1, Math.max(0, (rec?.bestQuizScorePct ?? 0) / 100));

  const handsOnPct = Math.round(handsOnRatio * 100);
  const quizPct = Math.round(quizRatio * 100);
  const masteryPct = Math.round(
    (handsOnRatio * HANDS_ON_LAB_WEIGHT + quizRatio * KNOWLEDGE_QUIZ_WEIGHT) * 100
  );

  return { masteryPct, handsOnPct, quizPct };
}

export function computeDomainMastery(
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): DomainMasterySummary[] {
  return ACADEMY_COMPETENCY_DOMAINS.map((domain) => {
    const domainModules = ACADEMY_CURRICULUM_MODULES.filter(
      (mod) => getModuleAcademicMeta(mod.id).domainId === domain.id
    );
    if (domainModules.length === 0) {
      return {
        domainId: domain.id,
        axisLabel: domain.axisLabel,
        title: domain.title,
        description: domain.description,
        masteryPct: 0,
        handsOnPct: 0,
        quizPct: 0,
        completedModules: 0,
        totalModules: 0,
      };
    }

    let masterySum = 0;
    let handsOnSum = 0;
    let quizSum = 0;
    let completedModules = 0;

    for (const mod of domainModules) {
      const m = getModuleMasteryPct(mod, profile, externallyCompletedCodes);
      masterySum += m.masteryPct;
      handsOnSum += m.handsOnPct;
      quizSum += m.quizPct;
      if (isModuleLabCompleted(mod, profile, externallyCompletedCodes)) {
        completedModules += 1;
      }
    }

    return {
      domainId: domain.id,
      axisLabel: domain.axisLabel,
      title: domain.title,
      description: domain.description,
      masteryPct: Math.round(masterySum / domainModules.length),
      handsOnPct: Math.round(handsOnSum / domainModules.length),
      quizPct: Math.round(quizSum / domainModules.length),
      completedModules,
      totalModules: domainModules.length,
    };
  });
}

export function computeStandardReadiness(
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): StandardReadinessSummary[] {
  const buckets: Array<{
    id: StandardReadinessSummary['id'];
    label: string;
    badge: string;
    modules: readonly LabModule[];
  }> = [
    {
      id: 'TESDA_NC_II',
      label: 'TESDA Automotive Electrical NC II',
      badge: 'NC II',
      modules: ACADEMY_CURRICULUM_MODULES.filter(
        (m) => getModuleAcademicMeta(m.id).standards.tesdaLevel === 'NC II'
      ),
    },
    {
      id: 'TESDA_NC_III',
      label: 'TESDA Automotive Electrical NC III',
      badge: 'NC III',
      modules: ACADEMY_CURRICULUM_MODULES.filter(
        (m) => getModuleAcademicMeta(m.id).standards.tesdaLevel === 'NC III'
      ),
    },
    {
      id: 'ASE_A6_L1',
      label: 'ASE A6 Electrical & L1 Engine Performance',
      badge: 'ASE A6/L1',
      modules: getModulesForIndustryTrack('ASE_A6_L1'),
    },
    {
      id: 'OEM_TIER_1_3',
      label: 'OEM Dealership Diagnostic Specialist (L1–L3)',
      badge: 'OEM L1–L3',
      modules: getModulesForIndustryTrack('OEM_DIAGNOSTIC'),
    },
  ];

  return buckets.map((bucket) => {
    const total = bucket.modules.length;
    if (total === 0) {
      return {
        id: bucket.id,
        label: bucket.label,
        badge: bucket.badge,
        readinessPct: 0,
        completedModules: 0,
        totalModules: 0,
        remainingExerciseCodes: [],
      };
    }

    let masterySum = 0;
    let completedModules = 0;
    const remainingExerciseCodes: string[] = [];

    for (const mod of bucket.modules) {
      const m = getModuleMasteryPct(mod, profile, externallyCompletedCodes);
      masterySum += m.masteryPct;
      if (isModuleLabCompleted(mod, profile, externallyCompletedCodes)) {
        completedModules += 1;
      } else {
        remainingExerciseCodes.push(mod.exerciseCode);
      }
    }

    return {
      id: bucket.id,
      label: bucket.label,
      badge: bucket.badge,
      readinessPct: Math.round(masterySum / total),
      completedModules,
      totalModules: total,
      remainingExerciseCodes,
    };
  });
}

export function getPrerequisiteStatus(
  moduleId: string,
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): PrerequisiteStatus {
  const meta = getModuleAcademicMeta(moduleId);
  const missingModuleIds: string[] = [];
  const missingExerciseCodes: string[] = [];

  for (const prereqId of meta.prerequisiteModuleIds) {
    const prereqMod = ACADEMY_CURRICULUM_MODULES.find((m) => m.id === prereqId);
    if (!prereqMod) continue;
    if (!isModuleLabCompleted(prereqMod, profile, externallyCompletedCodes)) {
      missingModuleIds.push(prereqId);
      missingExerciseCodes.push(prereqMod.exerciseCode);
    }
  }

  return {
    met: missingModuleIds.length === 0,
    missingModuleIds,
    missingExerciseCodes,
  };
}

function tierRank(level: LabModule['level']): number {
  if (level === 'LEVEL_1_BEGINNER') return 1;
  if (level === 'LEVEL_2_INTERMEDIATE') return 2;
  return 3;
}

export function computeAdaptiveRecommendation(
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): AdaptiveRecommendation {
  const trackModules = getModulesForIndustryTrack(profile.selectedTrackId);
  const pool = trackModules.length > 0 ? trackModules : ACADEMY_CURRICULUM_MODULES;
  const domainSummaries = computeDomainMastery(profile, externallyCompletedCodes);
  const domainById = new Map(domainSummaries.map((d) => [d.domainId, d]));

  // 1. Prioritize an in-progress lab (partially captured steps, not yet completed)
  const inProgress = pool.find((mod) => {
    const rec = profile.modules[mod.id];
    const done = isModuleLabCompleted(mod, profile, externallyCompletedCodes);
    return !done && (rec?.capturedStepCount ?? 0) > 0;
  });

  if (inProgress) {
    const meta = getModuleAcademicMeta(inProgress.id);
    const domain = domainById.get(meta.domainId) ?? domainSummaries[0];
    const rec = profile.modules[inProgress.id];
    return {
      module: inProgress,
      suggestedAction: 'RESUME_LAB',
      targetDomainId: meta.domainId,
      targetDomainTitle: domain.title,
      reasonEn: `You already captured ${rec?.capturedStepCount ?? 0}/${inProgress.steps.length} bench measurements here—finish this lab to lock in ${meta.standards.tesdaCode} / ${meta.standards.aseCode} hands-on credit.`,
      reasonTl: `May ${rec?.capturedStepCount ?? 0}/${inProgress.steps.length} captured steps ka na rito—tapusin ang lab na ito para ma-lock ang ${meta.standards.tesdaCode} / ${meta.standards.aseCode} credit.`,
      allTrackCompleted: false,
      prerequisiteStatus: getPrerequisiteStatus(inProgress.id, profile, externallyCompletedCodes),
    };
  }

  // 2. Uncompleted labs with all prerequisites satisfied, ranked by lowest domain mastery then tier
  const uncompleted = pool.filter(
    (mod) => !isModuleLabCompleted(mod, profile, externallyCompletedCodes)
  );

  if (uncompleted.length > 0) {
    const unlocked = uncompleted.filter(
      (mod) => getPrerequisiteStatus(mod.id, profile, externallyCompletedCodes).met
    );
    const candidates = unlocked.length > 0 ? unlocked : uncompleted;

    const sorted = [...candidates].sort((a, b) => {
      const metaA = getModuleAcademicMeta(a.id);
      const metaB = getModuleAcademicMeta(b.id);
      const tierDiff = tierRank(a.level) - tierRank(b.level);
      if (tierDiff !== 0) return tierDiff;
      const domA = domainById.get(metaA.domainId)?.masteryPct ?? 0;
      const domB = domainById.get(metaB.domainId)?.masteryPct ?? 0;
      if (domA !== domB) return domA - domB;
      return a.exerciseCode.localeCompare(b.exerciseCode);
    });

    const chosen = sorted[0];
    const meta = getModuleAcademicMeta(chosen.id);
    const domain = domainById.get(meta.domainId) ?? domainSummaries[0];
    return {
      module: chosen,
      suggestedAction: 'START_LAB',
      targetDomainId: meta.domainId,
      targetDomainTitle: domain.title,
      reasonEn: `Recommended next to strengthen ${domain.title} (${domain.masteryPct}% mastery) and advance ${meta.standards.tesdaCode} · ${meta.standards.aseCode}.`,
      reasonTl: `Susunod na inirerekomenda para palakasin ang ${domain.title} (${domain.masteryPct}% mastery) para sa ${meta.standards.tesdaCode} · ${meta.standards.aseCode}.`,
      allTrackCompleted: false,
      prerequisiteStatus: getPrerequisiteStatus(chosen.id, profile, externallyCompletedCodes),
    };
  }

  // 3. All hands-on labs in track are done — recommend any unpassed knowledge check quiz
  const needsQuiz = pool.find((mod) => !profile.modules[mod.id]?.quizPassed);
  if (needsQuiz) {
    const meta = getModuleAcademicMeta(needsQuiz.id);
    const domain = domainById.get(meta.domainId) ?? domainSummaries[0];
    return {
      module: needsQuiz,
      suggestedAction: 'TAKE_QUIZ',
      targetDomainId: meta.domainId,
      targetDomainTitle: domain.title,
      reasonEn: `Hands-on lab verified! Pass the ${needsQuiz.exerciseCode} knowledge check to raise ${domain.title} mastery to 100%.`,
      reasonTl: `Tapos na ang hands-on lab! Ipasa ang ${needsQuiz.exerciseCode} knowledge check para umabot sa 100% ang ${domain.title} mastery.`,
      allTrackCompleted: false,
      prerequisiteStatus: { met: true, missingModuleIds: [], missingExerciseCodes: [] },
    };
  }

  // 4. Everything in track completed + quiz passed
  const capstone = pool[pool.length - 1];
  const meta = getModuleAcademicMeta(capstone.id);
  const domain = domainById.get(meta.domainId) ?? domainSummaries[0];
  return {
    module: capstone,
    suggestedAction: 'REVIEW_MASTERY',
    targetDomainId: meta.domainId,
    targetDomainTitle: domain.title,
    reasonEn: 'All labs and knowledge checks in this track are verified. Review your competency transcript or switch to another certification track.',
    reasonTl: 'Kumpleto at verified na lahat ng lab at quiz sa track na ito. Tingnan ang Mastery transcript o lumipat sa ibang track.',
    allTrackCompleted: true,
    prerequisiteStatus: { met: true, missingModuleIds: [], missingExerciseCodes: [] },
  };
}

export type MasteryRadarMode = 'COMBINED' | 'TESDA' | 'ASE_A6';

export interface MasteryRadarAxisPoint {
  id: string;
  axisLabel: string;
  title: string;
  description: string;
  standardCode: string;
  masteryPct: number;
  handsOnPct: number;
  quizPct: number;
  completedModules: number;
  totalModules: number;
}

const TESDA_RADAR_BUCKETS: ReadonlyArray<{
  id: string;
  axisLabel: string;
  title: string;
  description: string;
  standardCode: string;
  moduleIds: readonly string[];
}> = [
  {
    id: 'tesda-power-gnd',
    axisLabel: 'Power & GND',
    title: 'TESDA NC II · Power Feeds & Ground Drop',
    description: 'KL30/KL15 supply verification, cold ground continuity, and loaded ground voltage drop.',
    standardCode: 'TESDA NC II · EL1/EL5',
    moduleIds: ['univ-l1-01-psu-safety-ground', 'univ-l2-09-ground-voltage-drop'],
  },
  {
    id: 'tesda-vref-sensors',
    axisLabel: '5V & Sensors',
    title: 'TESDA NC II · 5V VREF & TPS Diagnostics',
    description: 'Shared 5V reference regulator drop (P0642) and potentiometer signal fault isolation (P0122).',
    standardCode: 'TESDA NC II · EL2/EL4',
    moduleIds: ['univ-l1-02-vref-circuit-drop', 'univ-l1-04-tps-low-p0122'],
  },
  {
    id: 'tesda-continuity',
    axisLabel: 'Open / Short',
    title: 'TESDA NC II · Harness Continuity & Shorts',
    description: 'PSU-OFF isolation of open harness conductors (OL) vs. dead shorts-to-ground (< 5 Ω).',
    standardCode: 'TESDA NC II · EL3',
    moduleIds: ['univ-l1-03-open-vs-short-continuity'],
  },
  {
    id: 'tesda-ems-actuators',
    axisLabel: 'EMS & Relays',
    title: 'TESDA NC III · EMS Sync, Injectors & Relays',
    description: 'CKP/CMP crank sync loss, low-side fuel injector PWM switching, and main EFI relay control.',
    standardCode: 'TESDA NC III · EMS1–3',
    moduleIds: [
      'univ-l2-05-ckp-sensor-no-pulse',
      'univ-l2-06-injector-pwm-open',
      'univ-l2-08-main-relay-control',
    ],
  },
  {
    id: 'tesda-can-ecu',
    axisLabel: 'CAN & ECU',
    title: 'TESDA NC III · CAN-Bus & Internal ECU Faults',
    description: '60 Ω CAN termination, dominant bus shorts, internal 5V LDO shorts, and cold MOSFET diode drop.',
    standardCode: 'TESDA NC III · NET/ECU',
    moduleIds: [
      'univ-l2-07-can-60ohm-termination',
      'univ-l3-10-can-short-bus-drop',
      'univ-l3-11-ecu-ldo-regulator-short',
      'univ-l3-12-mosfet-cold-diode-drop',
    ],
  },
];

const ASE_A6_RADAR_BUCKETS: ReadonlyArray<{
  id: string;
  axisLabel: string;
  title: string;
  description: string;
  standardCode: string;
  moduleIds: readonly string[];
}> = [
  {
    id: 'ase-a6-gen-vdrop',
    axisLabel: 'A6 Gen & V-Drop',
    title: 'ASE A6-A · General Electrical & Voltage Drop',
    description: 'PSU-OFF resistance checks, open vs. short isolation, and loaded ground voltage drop testing.',
    standardCode: 'ASE A6-A1/A2/A3',
    moduleIds: [
      'univ-l1-01-psu-safety-ground',
      'univ-l1-03-open-vs-short-continuity',
      'univ-l2-09-ground-voltage-drop',
    ],
  },
  {
    id: 'ase-a6-sensors',
    axisLabel: 'A6 5V Sensors',
    title: 'ASE A6-A · 5V VREF & Analog Sensor Circuits',
    description: 'Regulated 5.0 V reference rail stability and potentiometer sensor diagnostic workflows.',
    standardCode: 'ASE A6-A4/A5',
    moduleIds: ['univ-l1-02-vref-circuit-drop', 'univ-l1-04-tps-low-p0122'],
  },
  {
    id: 'ase-a6-relays',
    axisLabel: 'A6 Relays',
    title: 'ASE A6-F · Low-Side Relay & Power Distribution',
    description: 'Switched ignition wake-up (KL15) and ECU low-side main EFI relay control circuits.',
    standardCode: 'ASE A6-F2',
    moduleIds: ['univ-l2-08-main-relay-control'],
  },
  {
    id: 'ase-a6-can',
    axisLabel: 'A6 CAN Bus',
    title: 'ASE A6-H / L1-C · High-Speed CAN Diagnostics',
    description: 'ISO 11898 60 Ω dual-termination verification, recessive bias, and dominant bus-off shorts.',
    standardCode: 'ASE A6-H1 · L1-C4',
    moduleIds: ['univ-l2-07-can-60ohm-termination', 'univ-l3-10-can-short-bus-drop'],
  },
  {
    id: 'ase-l1-drivers',
    axisLabel: 'L1 PCM Drivers',
    title: 'ASE L1 · Crank Sync, PWM Drivers & Cold Checks',
    description: 'CKP synchronization, injector PWM drivers, internal 5V LDO rails, and MOSFET diode drop.',
    standardCode: 'ASE L1-A3/A6/B2/B5',
    moduleIds: [
      'univ-l2-05-ckp-sensor-no-pulse',
      'univ-l2-06-injector-pwm-open',
      'univ-l3-11-ecu-ldo-regulator-short',
      'univ-l3-12-mosfet-cold-diode-drop',
    ],
  },
];

function aggregateBucketsToRadar(
  buckets: ReadonlyArray<{
    id: string;
    axisLabel: string;
    title: string;
    description: string;
    standardCode: string;
    moduleIds: readonly string[];
  }>,
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): MasteryRadarAxisPoint[] {
  const byId = new Map(ACADEMY_CURRICULUM_MODULES.map((m) => [m.id, m]));
  return buckets.map((b) => {
    const mods = b.moduleIds
      .map((id) => byId.get(id))
      .filter((m): m is LabModule => Boolean(m));
    if (mods.length === 0) {
      return {
        id: b.id,
        axisLabel: b.axisLabel,
        title: b.title,
        description: b.description,
        standardCode: b.standardCode,
        masteryPct: 0,
        handsOnPct: 0,
        quizPct: 0,
        completedModules: 0,
        totalModules: 0,
      };
    }

    let masterySum = 0;
    let handsOnSum = 0;
    let quizSum = 0;
    let completedModules = 0;

    for (const mod of mods) {
      const m = getModuleMasteryPct(mod, profile, externallyCompletedCodes);
      masterySum += m.masteryPct;
      handsOnSum += m.handsOnPct;
      quizSum += m.quizPct;
      if (isModuleLabCompleted(mod, profile, externallyCompletedCodes)) {
        completedModules += 1;
      }
    }

    return {
      id: b.id,
      axisLabel: b.axisLabel,
      title: b.title,
      description: b.description,
      standardCode: b.standardCode,
      masteryPct: Math.round(masterySum / mods.length),
      handsOnPct: Math.round(handsOnSum / mods.length),
      quizPct: Math.round(quizSum / mods.length),
      completedModules,
      totalModules: mods.length,
    };
  });
}

/**
 * Computes switchable Recharts Radar datasets across Combined 5-Domain,
 * TESDA NC II–III Competency Units, and ASE A6 / L1 Task Areas.
 */
export function computeStandardRadarData(
  mode: MasteryRadarMode,
  profile: StudentAcademicProfile,
  externallyCompletedCodes?: readonly string[]
): MasteryRadarAxisPoint[] {
  if (mode === 'TESDA') {
    return aggregateBucketsToRadar(TESDA_RADAR_BUCKETS, profile, externallyCompletedCodes);
  }
  if (mode === 'ASE_A6') {
    return aggregateBucketsToRadar(ASE_A6_RADAR_BUCKETS, profile, externallyCompletedCodes);
  }

  return computeDomainMastery(profile, externallyCompletedCodes).map((d) => ({
    id: d.domainId,
    axisLabel: d.axisLabel,
    title: d.title,
    description: d.description,
    standardCode: 'HYBRID · TESDA + ASE A6',
    masteryPct: d.masteryPct,
    handsOnPct: d.handsOnPct,
    quizPct: d.quizPct,
    completedModules: d.completedModules,
    totalModules: d.totalModules,
  }));
}

/**
 * Determines whether the active lab guidance strip should automatically display
 * the module-completion Knowledge-Check Quiz prompt banner.
 */
export function shouldPromptModuleCompletionQuiz(params: {
  moduleId: string;
  capturedStepCount: number;
  totalSteps: number;
  profile: StudentAcademicProfile;
  dismissedModuleIds?: ReadonlySet<string>;
}): boolean {
  const { moduleId, capturedStepCount, totalSteps, profile, dismissedModuleIds } = params;
  if (totalSteps <= 0 || capturedStepCount < totalSteps) return false;
  if (dismissedModuleIds?.has(moduleId)) return false;
  if (getModuleQuizQuestions(moduleId).length === 0) return false;
  return !profile.modules[moduleId]?.quizPassed;
}

