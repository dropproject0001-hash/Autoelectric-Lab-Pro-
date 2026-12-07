/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { ACADEMY_CURRICULUM_MODULES } from '../../data/academy/universityCurriculum';
import {
  ACADEMY_COMPETENCY_DOMAINS,
  ACADEMY_INDUSTRY_TRACKS,
  ACADEMY_MODULE_ACADEMIC_META,
  ACADEMY_MODULE_QUIZZES,
  getModuleAcademicMeta,
  resolveStepCoachingGuide,
} from '../../data/academy/academyStandardsAndQuizzes';
import {
  computeAdaptiveRecommendation,
  computeDomainMastery,
  computeStandardRadarData,
  computeStandardReadiness,
  createDefaultAcademicProfile,
  getPrerequisiteStatus,
  gradeAndRecordModuleQuiz,
  mergeAcademicProfiles,
  recordHintRevealed,
  recordLabModuleVerified,
  recordLabStepCaptured,
  setSelectedIndustryTrack,
  shouldPromptModuleCompletionQuiz,
} from './academyJourneyEngine';
import {
  BENCH_CIRCUIT_THEORY_BY_PIN_ID,
  GENERAL_BENCH_THEORY,
  resolveBenchCircuitTheory,
} from '../../data/academy/benchCircuitTheory';
import { DEFAULT_ECU_PINS } from '../../simulation/ecu/BenchCircuitSolver';

test('Every university lab module has complete industry standards metadata, valid prerequisites, 3+ quiz questions, and step coaching', () => {
  assert.equal(ACADEMY_CURRICULUM_MODULES.length, 12);
  const idSet = new Set(ACADEMY_CURRICULUM_MODULES.map((m) => m.id));

  for (const mod of ACADEMY_CURRICULUM_MODULES) {
    const meta = ACADEMY_MODULE_ACADEMIC_META[mod.id];
    assert.ok(meta, `Missing academic metadata for ${mod.id}`);
    assert.equal(meta.exerciseCode, mod.exerciseCode);
    assert.ok(meta.estimatedMinutes >= 10 && meta.estimatedMinutes <= 30);
    assert.ok(meta.standards.tesdaCode.startsWith('TESDA'));
    assert.ok(meta.standards.aseCode.startsWith('ASE'));
    assert.ok(meta.standards.oemTier.startsWith('OEM'));

    for (const prereq of meta.prerequisiteModuleIds) {
      assert.ok(idSet.has(prereq), `Unknown prerequisite ${prereq} on ${mod.id}`);
      assert.notEqual(prereq, mod.id, `Self prerequisite on ${mod.id}`);
    }

    const quiz = ACADEMY_MODULE_QUIZZES[mod.id];
    assert.ok(quiz && quiz.length >= 3, `Expected >= 3 quiz questions for ${mod.id}`);
    for (const q of quiz) {
      assert.equal(q.options.length, 4);
      assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3);
      assert.ok(q.explanationEn.length > 15);
      assert.ok(q.explanationTl.length > 15);
    }

    for (const step of mod.steps) {
      const coaching = resolveStepCoachingGuide(mod.id, step);
      assert.ok(coaching.whyWeTestEn.length > 20);
      assert.ok(coaching.whyWeTestTl.length > 20);
      assert.ok(coaching.level1Concept.length > 15);
      assert.ok(coaching.level2ProbeSetup.length > 15);
      assert.ok(coaching.level3Isolation.length > 15);
    }
  }

  // Verify acyclic prerequisite DAG
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string) => {
    assert.ok(!visiting.has(id), `Cycle detected in prerequisites at ${id}`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const p of getModuleAcademicMeta(id).prerequisiteModuleIds) {
      visit(p);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const mod of ACADEMY_CURRICULUM_MODULES) visit(mod.id);
});

test('Weighted mastery math enforces 70% hands-on MNA lab weight and 30% quiz weight', () => {
  let profile = createDefaultAcademicProfile(1000);
  const lab1 = ACADEMY_CURRICULUM_MODULES[0]; // LAB-01 in SAFETY_GROUNDING
  const lab9 = ACADEMY_CURRICULUM_MODULES.find((m) => m.exerciseCode === 'LAB-09')!; // LAB-09 in SAFETY_GROUNDING

  // Pass quiz for BOTH modules in SAFETY_GROUNDING without doing hands-on labs
  for (const mod of [lab1, lab9]) {
    const answers: Record<string, number> = {};
    for (const q of ACADEMY_MODULE_QUIZZES[mod.id]) {
      answers[q.id] = q.correctIndex;
    }
    const result = gradeAndRecordModuleQuiz(profile, mod.id, answers, 2000);
    assert.equal(result.scorePct, 100);
    assert.equal(result.passed, true);
    profile = result.updatedProfile;
  }

  const afterQuizOnly = computeDomainMastery(profile);
  const safetyAfterQuiz = afterQuizOnly.find((d) => d.domainId === 'SAFETY_GROUNDING')!;
  assert.equal(safetyAfterQuiz.quizPct, 100);
  assert.equal(safetyAfterQuiz.handsOnPct, 0);
  assert.equal(safetyAfterQuiz.masteryPct, 30, 'Quizzes alone must cap domain mastery at 30%');
  assert.equal(safetyAfterQuiz.completedModules, 0);

  // Now complete hands-on labs for both modules
  profile = recordLabModuleVerified(profile, lab1.id, lab1.exerciseCode, lab1.steps.length, 3000);
  profile = recordLabModuleVerified(profile, lab9.id, lab9.exerciseCode, lab9.steps.length, 4000);

  const afterBoth = computeDomainMastery(profile);
  const safetyFull = afterBoth.find((d) => d.domainId === 'SAFETY_GROUNDING')!;
  assert.equal(safetyFull.masteryPct, 100);
  assert.equal(safetyFull.completedModules, 2);
});

test('Adaptive recommendation engine prioritizes in-progress labs, satisfies prerequisites, and adapts to industry track', () => {
  let profile = createDefaultAcademicProfile(1000);

  // Brand-new student -> LAB-01 (no prerequisites, Level 1)
  const firstRec = computeAdaptiveRecommendation(profile);
  assert.equal(firstRec.module.exerciseCode, 'LAB-01');
  assert.equal(firstRec.suggestedAction, 'START_LAB');
  assert.equal(firstRec.prerequisiteStatus.met, true);

  // Partial progress on LAB-02 -> should resume LAB-02 immediately
  profile = recordLabStepCaptured(profile, 'univ-l1-02-vref-circuit-drop', 'LAB-02', 1, 3, 2000);
  const resumeRec = computeAdaptiveRecommendation(profile);
  assert.equal(resumeRec.module.exerciseCode, 'LAB-02');
  assert.equal(resumeRec.suggestedAction, 'RESUME_LAB');

  // Complete LAB-01 and LAB-02, switch to OEM Diagnostic track
  profile = recordLabModuleVerified(profile, 'univ-l1-01-psu-safety-ground', 'LAB-01', 3, 3000);
  profile = recordLabModuleVerified(profile, 'univ-l1-02-vref-circuit-drop', 'LAB-02', 3, 4000);
  profile = setSelectedIndustryTrack(profile, 'OEM_DIAGNOSTIC', 5000);

  const oemRec = computeAdaptiveRecommendation(profile);
  assert.ok(
    ACADEMY_INDUSTRY_TRACKS.find((t) => t.id === 'OEM_DIAGNOSTIC')!.moduleIds.includes(
      oemRec.module.id
    ),
    'Recommended module must belong to selected OEM Diagnostic track'
  );
  assert.equal(oemRec.suggestedAction, 'START_LAB');

  // Prerequisite status check on LAB-12 before completing LAB-06 and LAB-11
  const prereq12 = getPrerequisiteStatus('univ-l3-12-mosfet-cold-diode-drop', profile);
  assert.equal(prereq12.met, false);
  assert.deepEqual(prereq12.missingExerciseCodes, ['LAB-06', 'LAB-11']);
});

test('Monotonic profile merge preserves completions and highest quiz scores from both local and cloud copies', () => {
  let local = createDefaultAcademicProfile(1000);
  local = recordLabModuleVerified(local, 'univ-l1-01-psu-safety-ground', 'LAB-01', 3, 2000);
  local = recordHintRevealed(local, 'univ-l1-02-vref-circuit-drop', 'LAB-02', 3, 2500);
  local = setSelectedIndustryTrack(local, 'TESDA_NC_II_III', 3000);

  let remote = createDefaultAcademicProfile(1000);
  remote = recordLabStepCaptured(remote, 'univ-l1-02-vref-circuit-drop', 'LAB-02', 2, 3, 2200);
  const answers: Record<string, number> = {};
  for (const q of ACADEMY_MODULE_QUIZZES['univ-l1-01-psu-safety-ground']) {
    answers[q.id] = q.correctIndex;
  }
  remote = gradeAndRecordModuleQuiz(remote, 'univ-l1-01-psu-safety-ground', answers, 4000).updatedProfile;
  remote = setSelectedIndustryTrack(remote, 'ASE_A6_L1', 5000);

  const merged = mergeAcademicProfiles(local, remote);
  assert.equal(merged.selectedTrackId, 'ASE_A6_L1', 'Newer track selection wins');
  assert.equal(merged.modules['univ-l1-01-psu-safety-ground'].labCompleted, true);
  assert.equal(merged.modules['univ-l1-01-psu-safety-ground'].bestQuizScorePct, 100);
  assert.equal(merged.modules['univ-l1-02-vref-circuit-drop'].capturedStepCount, 2);
  assert.equal(merged.modules['univ-l1-02-vref-circuit-drop'].hintsRevealedCount, 1);

  const standards = computeStandardReadiness(merged);
  assert.equal(standards.length, 4);
  assert.equal(ACADEMY_COMPETENCY_DOMAINS.length, 5);
  assert.ok(standards.find((s) => s.id === 'TESDA_NC_II')!.readinessPct > 0);
});

test('Switchable Mastery Radar computes 5 valid 0..100 axes across COMBINED, TESDA, and ASE_A6 modes', () => {
  let profile = createDefaultAcademicProfile(1000);
  profile = recordLabModuleVerified(profile, 'univ-l1-03-open-vs-short-continuity', 'LAB-03', 2, 2000);
  const qAnswers: Record<string, number> = {};
  for (const q of ACADEMY_MODULE_QUIZZES['univ-l1-03-open-vs-short-continuity']) {
    qAnswers[q.id] = q.correctIndex;
  }
  profile = gradeAndRecordModuleQuiz(profile, 'univ-l1-03-open-vs-short-continuity', qAnswers, 3000).updatedProfile;

  for (const mode of ['COMBINED', 'TESDA', 'ASE_A6'] as const) {
    const axes = computeStandardRadarData(mode, profile);
    assert.equal(axes.length, 5, `Expected 5 radar axes for ${mode}`);
    for (const axis of axes) {
      assert.ok(axis.masteryPct >= 0 && axis.masteryPct <= 100);
      assert.ok(axis.handsOnPct >= 0 && axis.handsOnPct <= 100);
      assert.ok(axis.quizPct >= 0 && axis.quizPct <= 100);
    }
  }

  const tesdaAxes = computeStandardRadarData('TESDA', profile);
  const continuityAxis = tesdaAxes.find((a) => a.id === 'tesda-continuity')!;
  assert.equal(continuityAxis.masteryPct, 100);

  const aseAxes = computeStandardRadarData('ASE_A6', profile);
  const genAxis = aseAxes.find((a) => a.id === 'ase-a6-gen-vdrop')!;
  assert.ok(genAxis.masteryPct >= 33 && genAxis.masteryPct <= 34);
});

test('Module-completion auto-prompt logic triggers strictly when all steps are captured and quiz not yet passed', () => {
  let profile = createDefaultAcademicProfile(1000);
  const modId = 'univ-l1-01-psu-safety-ground';

  assert.equal(
    shouldPromptModuleCompletionQuiz({
      moduleId: modId,
      capturedStepCount: 2,
      totalSteps: 3,
      profile,
    }),
    false
  );

  assert.equal(
    shouldPromptModuleCompletionQuiz({
      moduleId: modId,
      capturedStepCount: 3,
      totalSteps: 3,
      profile,
    }),
    true
  );

  assert.equal(
    shouldPromptModuleCompletionQuiz({
      moduleId: modId,
      capturedStepCount: 3,
      totalSteps: 3,
      profile,
      dismissedModuleIds: new Set([modId]),
    }),
    false
  );

  const answers: Record<string, number> = {};
  for (const q of ACADEMY_MODULE_QUIZZES[modId]) {
    answers[q.id] = q.correctIndex;
  }
  profile = gradeAndRecordModuleQuiz(profile, modId, answers, 2000).updatedProfile;

  assert.equal(
    shouldPromptModuleCompletionQuiz({
      moduleId: modId,
      capturedStepCount: 3,
      totalSteps: 3,
      profile,
    }),
    false
  );
});

test('Dynamic Bench Circuit Theory resolves accurate Why-We-Test entries for all 16 ECU pins, sensor terminals, and fallback state', () => {
  assert.equal(Object.keys(BENCH_CIRCUIT_THEORY_BY_PIN_ID).length, 16);
  assert.equal(resolveBenchCircuitTheory(null).key, GENERAL_BENCH_THEORY.key);

  for (const pin of DEFAULT_ECU_PINS) {
    const theory = resolveBenchCircuitTheory(pin.id, DEFAULT_ECU_PINS);
    assert.equal(theory.key, pin.id);
    assert.ok(theory.whyWeTestEn.length > 30);
    assert.ok(theory.whyWeTestTl.length > 30);
    assert.ok(theory.expectedBenchWindow.length > 5);
    assert.ok(theory.relatedExerciseCode.startsWith('LAB-'));
  }

  assert.equal(resolveBenchCircuitTheory('tps-sig', DEFAULT_ECU_PINS).key, 'ecu-pin-7');
  assert.equal(resolveBenchCircuitTheory('map-sig', DEFAULT_ECU_PINS).key, 'ecu-pin-8');
  assert.equal(resolveBenchCircuitTheory('ect-sig', DEFAULT_ECU_PINS).key, 'ecu-pin-9');
  assert.equal(resolveBenchCircuitTheory('inj-ctrl', DEFAULT_ECU_PINS).key, 'ecu-pin-10');
});

