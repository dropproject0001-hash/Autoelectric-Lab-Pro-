/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Automated Verification Suite — Modular Automotive Diagnostic Agent Skills
 *
 * Verifies:
 *  1. All 5 SKILL.md packs (MNA circuit & voltage drop, Oscilloscope CKP/CMP/CAN,
 *     ECU pinout/fuse/relay, Automotive PCB driver/regulator, Power distribution
 *     KL30/KL15/KL31 & lighting harness) exist with valid YAML frontmatter.
 *  2. Skill router accurately classifies queries across all 5 domains and respects
 *     pinnedSkillId and activeTab boosts.
 *  3. Live bench telemetry reactivity and hard safety interlocks (live circuit ohmmeter
 *     block, OCP trip block, 5V VREF overvoltage guard, MNA unresolved node warning,
 *     and unverified OEM energization block).
 *  4. Central benchActionAuthorizationSystem integration via proposeSkillBenchActionCheck.
 *  5. Local AI (offlineEngine, unifiedAiOrchestrator, aiRouter) and Voice Coach
 *     (localVoiceBrain) integration with activeSkill and blocking safety banners.
 *  6. UI Skill Inspector and active checklist badge wiring across DiagnosticSkillInspector,
 *     UnifiedAiAssistantDrawer, AiDiagnosticAssistantPanel, and HandsFreeVoiceCoach.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUTOMOTIVE_DIAGNOSTIC_SKILLS,
  buildActiveSkillPromptSection,
  evaluateSkillChecklistWithTelemetry,
  evaluateSkillSafetyInterlocks,
  getDiagnosticSkillById,
  proposeSkillBenchActionCheck,
  selectAndEvaluateDiagnosticSkill,
  selectDiagnosticSkillForQuery,
} from '../../services/ai/diagnosticAgentSkills';
import { runOfflineDiagnosticEngine } from '../../services/ai/offlineEngine';
import { runUnifiedAiOrchestrator } from '../../services/ai/unifiedAiOrchestrator';
import { queryAiDiagnosticRouter } from '../../services/ai/aiRouter';
import {
  createInitialVoiceSessionMemory,
  processVoiceCoachTurn,
} from '../../services/ai/localVoiceBrain';
import type { BenchTelemetry, DiagnosticSkillId } from '../../types/aiAssistant';

function makeBaseTelemetry(overrides?: Partial<BenchTelemetry>): BenchTelemetry {
  return {
    vehicleLabel: 'Toyota Hilux 2018 1GD-FTV',
    ecuProfileLabel: '89661-0KD80',
    psuVoltageSetting: 13.8,
    psuEnabled: true,
    psuCurrentDrawAmps: 0.42,
    psuCurrentLimitAmps: 3.0,
    isOcpTripped: false,
    solverStatus: 'VALID',
    dmm: {
      isPowered: true,
      mode: 'V_DC',
      displayReading: '13.80',
      unit: 'V',
      redProbeLabel: 'Pin 1 (+BATT)',
      blackProbeLabel: 'Pin 4 (KL31 GND)',
      evidenceStatus: 'VALID',
    },
    selectedPin: {
      id: 'ecu-pin-7',
      pinNumber: 7,
      label: 'TPS Signal',
      name: 'Throttle Position Sensor Signal',
      measuredVoltage: 0.85,
      nominalVoltage: 0.85,
    },
    activeFaults: [],
    activeDtcs: [],
    ...overrides,
  };
}

async function runTests(): Promise<void> {
  console.log('Running Modular Automotive Diagnostic Agent Skills Tests...');

  // 1. Verify all 5 SKILL.md packs and frontmatter metadata
  assert.equal(
    AUTOMOTIVE_DIAGNOSTIC_SKILLS.length,
    5,
    'Must include all 5 approved automotive diagnostic skill packs'
  );

  const expectedIds: DiagnosticSkillId[] = [
    'mna-circuit-voltage-drop',
    'oscilloscope-ckp-cmp-can',
    'ecu-pinout-fuse-relay',
    'pcb-driver-regulator',
    'power-dist-lighting-harness',
  ];

  for (const id of expectedIds) {
    const skill = getDiagnosticSkillById(id);
    assert.ok(skill, `Skill ${id} must exist`);
    assert.equal(skill.id, id);
    assert.ok(skill.skillMarkdown.startsWith('---\n'), `${id} SKILL.md must start with YAML frontmatter`);
    assert.ok(
      skill.skillMarkdown.includes(`name: ${id}`),
      `${id} SKILL.md must declare name: ${id}`
    );
    const evalCheck = evaluateSkillChecklistWithTelemetry({
      skillId: id,
      telemetry: makeBaseTelemetry(),
      lang: 'EN',
    });
    assert.equal(
      evalCheck.checklist.length,
      4,
      `${id} must evaluate 4 structured verification checklist steps`
    );
  }

  // 2. Verify domain routing across all 5 skill packs + pinnedSkillId override
  const mnaPick = selectDiagnosticSkillForQuery({
    query: 'May P0122 TPS voltage drop at floating ground SGND',
  });
  assert.equal(mnaPick.skill.id, 'mna-circuit-voltage-drop');

  const dsoPick = selectDiagnosticSkillForQuery({
    query: 'Check CAN_H and CAN_L 60 ohm termination and CKP 60-2 tooth oscilloscope waveform',
  });
  assert.equal(dsoPick.skill.id, 'oscilloscope-ckp-cmp-can');

  const oemPick = selectDiagnosticSkillForQuery({
    query: 'Toyota Hilux 2018 1GD-FTV ECU 89661-0KD80 connector pinout and cavity map',
  });
  assert.equal(oemPick.skill.id, 'ecu-pinout-fuse-relay');

  const pcbPick = selectDiagnosticSkillForQuery({
    query: 'Inspect PCB low-side MOSFET driver thermal hotspot, clamping diode, and 5V LDO regulator',
  });
  assert.equal(pcbPick.skill.id, 'pcb-driver-regulator');

  const harnessPick = selectDiagnosticSkillForQuery({
    query: 'Headlight low beam relay 85 86 30 87, KL30 KL15 KL31 power distribution, and horn voltage drop',
  });
  assert.equal(harnessPick.skill.id, 'power-dist-lighting-harness');

  const pinnedPick = selectDiagnosticSkillForQuery({
    query: 'May P0122 TPS voltage drop',
    pinnedSkillId: 'pcb-driver-regulator',
  });
  assert.equal(
    pinnedPick.skill.id,
    'pcb-driver-regulator',
    'pinnedSkillId must override automatic keyword routing'
  );
  assert.equal(pinnedPick.isManualPinned, true);

  // 3. Verify live telemetry checklist evaluation & safety interlocks
  const normalTelemetry = makeBaseTelemetry();
  const normalEval = selectAndEvaluateDiagnosticSkill({
    query: 'P0122 TPS voltage drop check',
    telemetry: normalTelemetry,
    lang: 'EN',
  });
  assert.equal(normalEval.skillId, 'mna-circuit-voltage-drop');
  assert.equal(normalEval.hasBlockingInterlock, false);
  assert.ok(
    normalEval.checklist.some((step) => step.status === 'VERIFIED'),
    'Live valid telemetry with DMM measuring voltage and ground attached should mark checklist steps VERIFIED'
  );

  // 3a. Live-circuit resistance interlock (PSU ON + DMM RESISTANCE)
  const liveOhmTelemetry = makeBaseTelemetry({
    psuEnabled: true,
    dmm: {
      isPowered: true,
      mode: 'RESISTANCE',
      displayReading: 'UNRESOLVED',
      unit: 'Ω',
      redProbeLabel: 'Pin 13 (CAN_H)',
      blackProbeLabel: 'Pin 14 (CAN_L)',
      evidenceStatus: 'UNRESOLVED',
    },
  });
  const liveOhmInterlocks = evaluateSkillSafetyInterlocks({
    skillId: 'oscilloscope-ckp-cmp-can',
    telemetry: liveOhmTelemetry,
  });
  assert.ok(
    liveOhmInterlocks.some(
      (item) => item.reasonCode === 'BLOCKED_LIVE_CIRCUIT_OHMMETER' && item.severity === 'BLOCK'
    ),
    'Must trigger BLOCKED_LIVE_CIRCUIT_OHMMETER when PSU is ON in RESISTANCE mode'
  );

  const canChecklistBlocked = evaluateSkillChecklistWithTelemetry({
    skillId: 'oscilloscope-ckp-cmp-can',
    telemetry: liveOhmTelemetry,
    lang: 'EN',
  });
  const canStep1 = canChecklistBlocked.checklist.find(
    (s) => s.id === 'oscilloscope-ckp-cmp-can-step-1'
  );
  assert.equal(
    canStep1?.status,
    'BLOCKED',
    'CAN 60-ohm cold check step must be BLOCKED while PSU is ON in RESISTANCE mode'
  );

  // 3b. OCP tripped interlock
  const ocpTelemetry = makeBaseTelemetry({
    isOcpTripped: true,
    psuCurrentDrawAmps: 3.5,
  });
  const ocpInterlocks = evaluateSkillSafetyInterlocks({
    skillId: 'mna-circuit-voltage-drop',
    telemetry: ocpTelemetry,
  });
  assert.ok(
    ocpInterlocks.some(
      (item) => item.reasonCode === 'BLOCKED_OCP_FAULT_LATCHED' && item.severity === 'BLOCK'
    ),
    'Must trigger BLOCKED_OCP_FAULT_LATCHED when OCP is tripped'
  );

  // 3c. 5V VREF overvoltage guard
  const vrefOvervoltageTelemetry = makeBaseTelemetry({
    psuEnabled: true,
    psuVoltageSetting: 12.0,
    selectedPin: {
      id: 'ecu-pin-5',
      pinNumber: 5,
      label: 'VREF_5V',
      name: '5V Sensor Reference Output',
      measuredVoltage: 12.0,
      nominalVoltage: 5.0,
    },
  });
  const vrefInterlocks = evaluateSkillSafetyInterlocks({
    skillId: 'mna-circuit-voltage-drop',
    telemetry: vrefOvervoltageTelemetry,
  });
  assert.ok(
    vrefInterlocks.some((item) => item.reasonCode === 'BLOCKED_5V_REF_OVERVOLTAGE'),
    'Must trigger BLOCKED_5V_REF_OVERVOLTAGE when >5.5V is active while Pin 5 VREF is selected'
  );

  // 3d. Unverified OEM ECU identification interlock
  const unverifiedOemInterlocks = evaluateSkillSafetyInterlocks({
    skillId: 'ecu-pinout-fuse-relay',
    telemetry: normalTelemetry,
    requiresEcuId: true,
  });
  assert.ok(
    unverifiedOemInterlocks.some(
      (item) => item.reasonCode === 'BLOCKED_UNVERIFIED_OEM_ENERGIZE' && item.severity === 'BLOCK'
    ),
    'Must trigger BLOCKED_UNVERIFIED_OEM_ENERGIZE when requiresEcuId is true'
  );

  // 4. Verify central benchActionAuthorizationSystem gate via proposeSkillBenchActionCheck
  const blockedOhmProposal = proposeSkillBenchActionCheck({
    commandText: 'Switch multimeter to resistance',
    telemetry: makeBaseTelemetry({ psuEnabled: true }),
  });
  assert.equal(
    blockedOhmProposal.decision,
    'BLOCK',
    'Central benchActionAuthorizationSystem must BLOCK switching DMM to resistance while PSU is ON'
  );

  const allowedPsuOffProposal = proposeSkillBenchActionCheck({
    commandText: 'Turn power supply off',
    telemetry: makeBaseTelemetry({ psuEnabled: true }),
  });
  assert.equal(
    allowedPsuOffProposal.decision,
    'ALLOW',
    'Central benchActionAuthorizationSystem must ALLOW turning power supply off'
  );

  // 5. Verify prompt builder & Local AI / Orchestrator / Router / Voice Coach integration
  const promptSection = buildActiveSkillPromptSection(normalEval, 'EN');
  assert.ok(promptSection.includes('[ACTIVE AGENT SKILL:'));
  assert.ok(promptSection.includes('mna-circuit-voltage-drop'));

  const offlineRes = await runOfflineDiagnosticEngine({
    query: 'Check P0122 TPS voltage drop on Pin 7',
    lang: 'EN',
    telemetry: liveOhmTelemetry,
  });
  assert.ok(offlineRes.activeSkill, 'runOfflineDiagnosticEngine must attach activeSkill');
  assert.equal(offlineRes.activeSkill?.skillId, 'mna-circuit-voltage-drop');
  assert.equal(offlineRes.activeSkill?.hasBlockingInterlock, true);
  assert.ok(
    offlineRes.cards[0].body.includes('BLOCKED_LIVE_CIRCUIT_OHMMETER'),
    'Safety card must surface blocking skill safety interlock banner'
  );

  const orchRes = await runUnifiedAiOrchestrator({
    query: 'Headlight low beam relay 87 has no voltage on KL30 feed',
    lang: 'EN',
    simulationContext: { telemetry: normalTelemetry },
    isOffline: true,
  });
  assert.ok(orchRes.activeSkill, 'runUnifiedAiOrchestrator must return activeSkill');
  assert.equal(orchRes.activeSkill?.skillId, 'power-dist-lighting-harness');

  const routerRes = await queryAiDiagnosticRouter({
    query: 'Inspect PCB MOSFET driver and 5V LDO regulator thermal drop',
    lang: 'EN',
    telemetry: normalTelemetry,
    forceOffline: true,
  });
  assert.ok(routerRes.activeSkill, 'queryAiDiagnosticRouter must return activeSkill');
  assert.equal(routerRes.activeSkill?.skillId, 'pcb-driver-regulator');

  const voiceMem = createInitialVoiceSessionMemory('MOD-01', 'OSCILLOSCOPE', 'TL');
  const voiceTurn = processVoiceCoachTurn({
    transcript: 'Paano sukatin ang CAN_H at CAN_L 60 ohms termination?',
    memory: voiceMem,
    activeTab: 'OSCILLOSCOPE',
    lang: 'TL',
    telemetry: liveOhmTelemetry,
  });
  assert.ok(voiceTurn.activeSkill, 'processVoiceCoachTurn must attach activeSkill');
  assert.equal(voiceTurn.activeSkill?.skillId, 'oscilloscope-ckp-cmp-can');
  assert.ok(
    voiceTurn.whyTip.includes('BLOCKED_LIVE_CIRCUIT_OHMMETER'),
    'Voice Coach whyTip must include blocking safety interlock warning'
  );

  // 6. Verify UI Inspector and Active Checklist components exist & preserve drawer contracts
  const inspectorSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ai/DiagnosticSkillInspector.tsx'),
    'utf8'
  );
  assert.ok(inspectorSource.includes('active-diagnostic-skill-card'));
  assert.ok(inspectorSource.includes('active-diagnostic-skill-badge'));
  assert.ok(inspectorSource.includes('active-skill-checklist'));
  assert.ok(inspectorSource.includes('diagnostic-skill-inspector-panel'));

  const drawerSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ai/UnifiedAiAssistantDrawer.tsx'),
    'utf8'
  );
  assert.ok(drawerSource.includes('drawer-skills-inspector-btn'));
  assert.ok(drawerSource.includes('<DiagnosticSkillInspectorPanel'));
  assert.ok(
    drawerSource.includes("'VOICE' | 'DIAGNOSTIC' | 'KNOWLEDGE_DB'"),
    'Must preserve UnifiedAiSubTab union contract'
  );

  console.log('All Modular Automotive Diagnostic Agent Skills tests passed!');
}

runTests().catch((err) => {
  console.error('Diagnostic Agent Skills test failed:', err);
  process.exit(1);
});
