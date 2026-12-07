/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { LabGuidanceStep } from '../universityLabCurriculum';
import { ACADEMY_CURRICULUM_MODULES, type LabModule } from './universityCurriculum';

export type IndustryCareerTrackId =
  | 'HYBRID_FULL'
  | 'TESDA_NC_II_III'
  | 'ASE_A6_L1'
  | 'OEM_DIAGNOSTIC';

export type CompetencyDomainId =
  | 'SAFETY_GROUNDING'
  | 'VREF_SENSORS'
  | 'ACTUATORS_PWM'
  | 'CAN_NETWORKS'
  | 'ECU_INTERNAL_COLD';

export interface IndustryCareerTrackMeta {
  id: IndustryCareerTrackId;
  shortLabel: string;
  title: string;
  benchmarkCode: string;
  summary: string;
  moduleIds: readonly string[];
}

export interface CompetencyDomainMeta {
  id: CompetencyDomainId;
  axisLabel: string;
  title: string;
  description: string;
}

export interface ModuleIndustryStandardMapping {
  tesdaCode: string;
  tesdaLevel: 'NC II' | 'NC III';
  aseCode: string;
  aseArea: string;
  oemTier: 'OEM L1' | 'OEM L2' | 'OEM L3';
}

export interface StepCoachingGuide {
  whyWeTestEn: string;
  whyWeTestTl: string;
  level1Concept: string;
  level2ProbeSetup: string;
  level3Isolation: string;
}

export interface AcademyModuleAcademicMeta {
  moduleId: string;
  exerciseCode: string;
  domainId: CompetencyDomainId;
  estimatedMinutes: number;
  prerequisiteModuleIds: readonly string[];
  standards: ModuleIndustryStandardMapping;
  careerTracks: readonly IndustryCareerTrackId[];
  stepCoachingByStepId: Readonly<Record<string, Partial<StepCoachingGuide>>>;
}

export interface AcademyQuizQuestion {
  id: string;
  promptEn: string;
  promptTl: string;
  options: readonly [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanationEn: string;
  explanationTl: string;
}

export const ACADEMY_COMPETENCY_DOMAINS: readonly CompetencyDomainMeta[] = [
  {
    id: 'SAFETY_GROUNDING',
    axisLabel: 'Safety & GND',
    title: 'Bench Safety & Grounding Integrity',
    description: 'PSU-OFF cold resistance verification, KL30/KL15 power feeds, and loaded ground voltage drop.',
  },
  {
    id: 'VREF_SENSORS',
    axisLabel: '5V & Sensors',
    title: '5V Reference & Sensor Diagnostics',
    description: '5V VREF regulator stability, analog TPS/MAP/ECT signal isolation, and open vs. short checks.',
  },
  {
    id: 'ACTUATORS_PWM',
    axisLabel: 'Actuators & PWM',
    title: 'Actuator Drivers & PWM Control',
    description: 'CKP/CMP trigger dependencies, low-side fuel injector PWM switching, and main EFI relay control.',
  },
  {
    id: 'CAN_NETWORKS',
    axisLabel: 'CAN-Bus',
    title: 'CAN-Bus & Vehicle Networking',
    description: 'ISO 11898 60Ω dual-termination measurement, recessive 2.5V bias, and dominant short isolation.',
  },
  {
    id: 'ECU_INTERNAL_COLD',
    axisLabel: 'ECU Internal',
    title: 'ECU Power Rail & Cold Semiconductor Checks',
    description: 'Internal 5V LDO short-to-ground isolation and cold diode-drop verification of MOSFET/IGBT stages.',
  },
];

export const ACADEMY_INDUSTRY_TRACKS: readonly IndustryCareerTrackMeta[] = [
  {
    id: 'HYBRID_FULL',
    shortLabel: 'Hybrid Full Track',
    title: 'Hybrid TESDA NC II–III · ASE A6 · OEM Master Path',
    benchmarkCode: 'TESDA + ASE A6 + OEM',
    summary:
      'Complete 12-module progression uniting Philippine TESDA automotive electrical competencies, ASE A6/L1 task areas, and OEM dealer diagnostic tiers.',
    moduleIds: ACADEMY_CURRICULUM_MODULES.map((m) => m.id),
  },
  {
    id: 'TESDA_NC_II_III',
    shortLabel: 'TESDA NC II–III',
    title: 'TESDA Automotive Electrical Servicing (NC II → NC III)',
    benchmarkCode: 'TESDA AUTO-EL NC II/III',
    summary:
      'Focused on Philippine workshop serviceability: battery/ignition feeds, ground voltage drop, sensor harness testing, EFI relay & injector control, and CAN-bus troubleshooting.',
    moduleIds: [
      'univ-l1-01-psu-safety-ground',
      'univ-l1-02-vref-circuit-drop',
      'univ-l1-03-open-vs-short-continuity',
      'univ-l1-04-tps-low-p0122',
      'univ-l2-05-ckp-sensor-no-pulse',
      'univ-l2-06-injector-pwm-open',
      'univ-l2-07-can-60ohm-termination',
      'univ-l2-08-main-relay-control',
      'univ-l2-09-ground-voltage-drop',
    ],
  },
  {
    id: 'ASE_A6_L1',
    shortLabel: 'ASE A6 / L1',
    title: 'ASE A6 Electrical Systems & L1 Advanced Engine Performance',
    benchmarkCode: 'ASE A6 · L1',
    summary:
      'Structured around ASE A6 general electrical diagnosis, sensor/actuator circuit integrity, voltage-drop testing, and L1 network & PCM driver isolation.',
    moduleIds: [
      'univ-l1-01-psu-safety-ground',
      'univ-l1-02-vref-circuit-drop',
      'univ-l1-03-open-vs-short-continuity',
      'univ-l1-04-tps-low-p0122',
      'univ-l2-05-ckp-sensor-no-pulse',
      'univ-l2-06-injector-pwm-open',
      'univ-l2-07-can-60ohm-termination',
      'univ-l2-09-ground-voltage-drop',
      'univ-l3-10-can-short-bus-drop',
      'univ-l3-11-ecu-ldo-regulator-short',
    ],
  },
  {
    id: 'OEM_DIAGNOSTIC',
    shortLabel: 'OEM Tech L1–L3',
    title: 'OEM Dealership Diagnostic Specialist (Level 1 → Master)',
    benchmarkCode: 'OEM L1–L3',
    summary:
      'Emphasizes factory-discipline cold checks, CAN transceiver fault tree isolation, internal LDO rail diagnostics, and semiconductor diode-drop verification.',
    moduleIds: [
      'univ-l1-01-psu-safety-ground',
      'univ-l1-02-vref-circuit-drop',
      'univ-l2-06-injector-pwm-open',
      'univ-l2-07-can-60ohm-termination',
      'univ-l2-08-main-relay-control',
      'univ-l2-09-ground-voltage-drop',
      'univ-l3-10-can-short-bus-drop',
      'univ-l3-11-ecu-ldo-regulator-short',
      'univ-l3-12-mosfet-cold-diode-drop',
    ],
  },
];

export const ACADEMY_MODULE_ACADEMIC_META: Readonly<Record<string, AcademyModuleAcademicMeta>> = {
  'univ-l1-01-psu-safety-ground': {
    moduleId: 'univ-l1-01-psu-safety-ground',
    exerciseCode: 'LAB-01',
    domainId: 'SAFETY_GROUNDING',
    estimatedMinutes: 12,
    prerequisiteModuleIds: [],
    standards: {
      tesdaCode: 'TESDA NC II · UOC-EL1',
      tesdaLevel: 'NC II',
      aseCode: 'ASE A6-A1',
      aseArea: 'General Electrical System Diagnosis',
      oemTier: 'OEM L1',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {
      'l1-01-s1': {
        whyWeTestEn:
          'Measuring ground resistance with the power supply OFF protects the multimeter ohmmeter circuit from live current and confirms a low-impedance return path (< 2 Ω) before powering the ECU.',
        whyWeTestTl:
          'Sinusukat muna ang ground resistance habang OFF ang PSU para hindi masira ang DMM at masigurong mababa (< 2 Ω) ang return path bago lagyan ng 12V ang ECU.',
        level1Concept: 'Never measure resistance (Ω) on a live circuit—external voltage corrupts ohmmeter readings and can blow the meter fuse.',
        level2ProbeSetup: 'Confirm PSU Output is OFF, set DMM to Resistance (Ω), Red (+) on Pin 1 (KL31 GND), Black (-) on PSU GND.',
        level3Isolation: 'If resistance exceeds 2 Ω with PSU OFF, inspect the ground harness jumper for a cut wire or loose terminal.',
      },
      'l1-01-s2': {
        whyWeTestEn:
          'KL30 is the constant battery feed supplying ECU keep-alive memory and internal regulators; confirming ~12.6 V verifies power reaches the ECU connector under stable supply.',
        whyWeTestTl:
          'Ang KL30 ang tuloy-tuloy na battery supply para sa ECU memory at regulators; ang ~12.6 V ay nagpapatunay na maayos ang power feed papasok sa ECU.',
        level1Concept: 'Voltage is always measured in parallel across the target pin and a known-good chassis/PSU ground.',
        level2ProbeSetup: 'Turn PSU Output ON at ~12.6 V, switch DMM to DC Volts (V), Red (+) to Pin 3 (KL30), Black (-) to PSU GND.',
        level3Isolation: 'If KL30 reads near 0 V while PSU is ON, check the KL30 jumper continuity or look for an active open-circuit fault.',
      },
      'l1-01-s3': {
        whyWeTestEn:
          'KL15 is the ignition-switched wake-up feed that commands the ECU power-management IC to energize the 5V regulator and main relay driver.',
        whyWeTestTl:
          'Ang KL15 ang ignition-switched wake-up line na nagpapaandar sa internal 5V regulator at main relay ng ECU.',
        level1Concept: 'An ECU with good KL30 but missing KL15 remains asleep—no 5V VREF and no scanner communication.',
        level2ProbeSetup: 'Keep PSU ON and DMM on DC Volts (V); move Red (+) probe to Pin 4 (KL15) while Black (-) stays on PSU GND.',
        level3Isolation: 'If KL15 is below 11.5 V, verify ignition switch state and inspect the KL15 wire for excessive series resistance.',
      },
    },
  },
  'univ-l1-02-vref-circuit-drop': {
    moduleId: 'univ-l1-02-vref-circuit-drop',
    exerciseCode: 'LAB-02',
    domainId: 'VREF_SENSORS',
    estimatedMinutes: 15,
    prerequisiteModuleIds: ['univ-l1-01-psu-safety-ground'],
    standards: {
      tesdaCode: 'TESDA NC II · UOC-EL2',
      tesdaLevel: 'NC II',
      aseCode: 'ASE A6-A4',
      aseArea: '5V Reference & Sensor Feed Diagnosis',
      oemTier: 'OEM L1',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {
      'l1-02-s1': {
        whyWeTestEn:
          'Always validate the 12V battery feed first—an under-voltage KL30 input can starve the internal 5V linear regulator and mimic a VREF short.',
        whyWeTestTl:
          'Unahin laging i-verify ang 12V KL30 supply dahil kapag kulang ang battery voltage, babagsak din ang 5V regulator output.',
        level1Concept: 'Rule of power-tree diagnostics: verify upstream battery voltage before condemning downstream regulated rails.',
        level2ProbeSetup: 'PSU ON, DMM set to DC Volts (V), Red (+) on Pin 3 (KL30), Black (-) on PSU GND.',
        level3Isolation: 'Once KL30 confirms ~12.6 V, any drop on Pin 5 VREF points directly to the 5V rail or a shorted 5V sensor.',
      },
      'l1-02-s2': {
        whyWeTestEn:
          'A shorted sensor or harness on the shared 5V VREF bus triggers internal current limiting inside the ECU, collapsing the rail well below 4.75 V and setting DTC P0642.',
        whyWeTestTl:
          'Kapag may short sa shared 5V VREF bus, bumabagsak ang boltahe sa ilalim ng 4.75 V dahil sa current limiter ng ECU at lumalabas ang P0642.',
        level1Concept: 'Multiple sensors (TPS, MAP, APP) often share one 5V regulator—one shorted sensor drags the entire rail down.',
        level2ProbeSetup: 'PSU ON, DMM in DC Volts (V), probe Pin 5 (VREF 5V) with Red (+) and PSU GND with Black (-).',
        level3Isolation: 'A collapsed VREF reading (< 1.5 V) confirms P0642; unplug sensors one by one in the field to isolate which branch restores 5.0 V.',
      },
    },
  },
  'univ-l1-03-open-vs-short-continuity': {
    moduleId: 'univ-l1-03-open-vs-short-continuity',
    exerciseCode: 'LAB-03',
    domainId: 'VREF_SENSORS',
    estimatedMinutes: 14,
    prerequisiteModuleIds: ['univ-l1-01-psu-safety-ground'],
    standards: {
      tesdaCode: 'TESDA NC II · UOC-EL3',
      tesdaLevel: 'NC II',
      aseCode: 'ASE A6-A2',
      aseArea: 'Open, Short & Continuity Isolation',
      oemTier: 'OEM L1',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1'],
    stepCoachingByStepId: {
      'l1-03-s1': {
        whyWeTestEn:
          'Distinguishing an open circuit (OL / infinite Ω) from a short-to-ground (< 5 Ω) prevents replacing good sensors when the real fault is a broken harness conductor.',
        whyWeTestTl:
          'Ang pagtukoy ng pagkakaiba ng Open Circuit (OL) at Short-to-Ground (< 5 Ω) ay pumipigil sa maling palit ng sensor kapag wire lang pala ang putol.',
        level1Concept: 'An open wire interrupts current flow completely, so the ohmmeter reports Overload (OL) or Megaohms.',
        level2ProbeSetup: 'Switch PSU OFF first! Set DMM to Continuity or Resistance (Ω) and probe the MAP signal pin against its harness path.',
        level3Isolation: 'An OL reading confirms a broken conductor or unplugged terminal rather than a ground short.',
      },
      'l1-03-s2': {
        whyWeTestEn:
          'An unintended low-resistance path to chassis ground pins an NTC/analog sensor signal to ~0 V, fooling the ECU into reading extreme temperature or pressure.',
        whyWeTestTl:
          'Kapag naka-short sa ground ang signal wire, nagiging ~0 V ito at napagkakamalan ng ECU na sobrang init (ECT) o maling reading.',
        level1Concept: 'A dead short to ground measures near 0 Ω between the signal line and chassis ground with the ECU unpowered.',
        level2ProbeSetup: 'Keep PSU OFF, set DMM to Resistance (Ω), Red (+) on Pin 9 (ECT_SIG), Black (-) on PSU GND.',
        level3Isolation: 'Resistance near 0–5 Ω to ground confirms a pinched wire or internally shorted thermistor.',
      },
    },
  },
  'univ-l1-04-tps-low-p0122': {
    moduleId: 'univ-l1-04-tps-low-p0122',
    exerciseCode: 'LAB-04',
    domainId: 'VREF_SENSORS',
    estimatedMinutes: 15,
    prerequisiteModuleIds: ['univ-l1-02-vref-circuit-drop', 'univ-l1-03-open-vs-short-continuity'],
    standards: {
      tesdaCode: 'TESDA NC II · UOC-EL4',
      tesdaLevel: 'NC II',
      aseCode: 'ASE A6-A5',
      aseArea: 'Potentiometer Sensor Circuit Diagnosis',
      oemTier: 'OEM L1',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1'],
    stepCoachingByStepId: {},
  },
  'univ-l2-05-ckp-sensor-no-pulse': {
    moduleId: 'univ-l2-05-ckp-sensor-no-pulse',
    exerciseCode: 'LAB-05',
    domainId: 'ACTUATORS_PWM',
    estimatedMinutes: 16,
    prerequisiteModuleIds: ['univ-l1-02-vref-circuit-drop'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-EMS1',
      tesdaLevel: 'NC III',
      aseCode: 'ASE L1-A3',
      aseArea: 'Crankshaft Position & Synchronization',
      oemTier: 'OEM L2',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1'],
    stepCoachingByStepId: {},
  },
  'univ-l2-06-injector-pwm-open': {
    moduleId: 'univ-l2-06-injector-pwm-open',
    exerciseCode: 'LAB-06',
    domainId: 'ACTUATORS_PWM',
    estimatedMinutes: 18,
    prerequisiteModuleIds: ['univ-l2-05-ckp-sensor-no-pulse'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-EMS2',
      tesdaLevel: 'NC III',
      aseCode: 'ASE L1-B2',
      aseArea: 'Low-Side Injector Driver & PWM Control',
      oemTier: 'OEM L2',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {},
  },
  'univ-l2-07-can-60ohm-termination': {
    moduleId: 'univ-l2-07-can-60ohm-termination',
    exerciseCode: 'LAB-07',
    domainId: 'CAN_NETWORKS',
    estimatedMinutes: 16,
    prerequisiteModuleIds: ['univ-l1-03-open-vs-short-continuity'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-NET1',
      tesdaLevel: 'NC III',
      aseCode: 'ASE A6-H1',
      aseArea: 'High-Speed CAN Bus Integrity (ISO 11898)',
      oemTier: 'OEM L2',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {
      'l2-07-s1': {
        whyWeTestEn:
          'High-speed CAN uses two 120 Ω terminating resistors wired in parallel at opposite ends of the twisted pair; by parallel resistance math (120 || 120 = 60 Ω), a 120 Ω reading instantly proves one branch is open.',
        whyWeTestTl:
          'May dalawang 120 Ω terminating resistor sa magkabilang dulo ng CAN bus (120 || 120 = 60 Ω); kapag 120 Ω ang basa habang OFF ang PSU, ibig sabihin may putol na linya o nakahiwalay na module.',
        level1Concept: 'Parallel resistors divide resistance: two 120 Ω terminators equal 60 Ω when intact, or 120 Ω if one terminator is disconnected.',
        level2ProbeSetup: 'Verify PSU Output is OFF! Set DMM to Resistance (Ω), Red (+) on CAN_H (Pin 13), Black (-) on CAN_L (Pin 14).',
        level3Isolation: '60 Ω = healthy backbone; 120 Ω = open bus or missing module terminator; < 5 Ω = CAN_H shorted to CAN_L.',
      },
    },
  },
  'univ-l2-08-main-relay-control': {
    moduleId: 'univ-l2-08-main-relay-control',
    exerciseCode: 'LAB-08',
    domainId: 'ACTUATORS_PWM',
    estimatedMinutes: 14,
    prerequisiteModuleIds: ['univ-l1-01-psu-safety-ground', 'univ-l1-03-open-vs-short-continuity'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-EMS3',
      tesdaLevel: 'NC III',
      aseCode: 'ASE A6-F2',
      aseArea: 'Relay Low-Side Control Circuits',
      oemTier: 'OEM L2',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {},
  },
  'univ-l2-09-ground-voltage-drop': {
    moduleId: 'univ-l2-09-ground-voltage-drop',
    exerciseCode: 'LAB-09',
    domainId: 'SAFETY_GROUNDING',
    estimatedMinutes: 15,
    prerequisiteModuleIds: ['univ-l1-01-psu-safety-ground'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-EL5',
      tesdaLevel: 'NC III',
      aseCode: 'ASE A6-A3',
      aseArea: 'Voltage Drop & High-Resistance Grounding',
      oemTier: 'OEM L2',
    },
    careerTracks: ['HYBRID_FULL', 'TESDA_NC_II_III', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {},
  },
  'univ-l3-10-can-short-bus-drop': {
    moduleId: 'univ-l3-10-can-short-bus-drop',
    exerciseCode: 'LAB-10',
    domainId: 'CAN_NETWORKS',
    estimatedMinutes: 20,
    prerequisiteModuleIds: ['univ-l2-07-can-60ohm-termination'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-NET2',
      tesdaLevel: 'NC III',
      aseCode: 'ASE L1-C4',
      aseArea: 'CAN Bus Dominant Short & Bus-Off Isolation',
      oemTier: 'OEM L3',
    },
    careerTracks: ['HYBRID_FULL', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {},
  },
  'univ-l3-11-ecu-ldo-regulator-short': {
    moduleId: 'univ-l3-11-ecu-ldo-regulator-short',
    exerciseCode: 'LAB-11',
    domainId: 'ECU_INTERNAL_COLD',
    estimatedMinutes: 20,
    prerequisiteModuleIds: ['univ-l1-02-vref-circuit-drop', 'univ-l2-09-ground-voltage-drop'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-ECU1',
      tesdaLevel: 'NC III',
      aseCode: 'ASE L1-A6',
      aseArea: 'Internal 5V LDO Regulator Fault Isolation',
      oemTier: 'OEM L3',
    },
    careerTracks: ['HYBRID_FULL', 'ASE_A6_L1', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {},
  },
  'univ-l3-12-mosfet-cold-diode-drop': {
    moduleId: 'univ-l3-12-mosfet-cold-diode-drop',
    exerciseCode: 'LAB-12',
    domainId: 'ECU_INTERNAL_COLD',
    estimatedMinutes: 22,
    prerequisiteModuleIds: ['univ-l2-06-injector-pwm-open', 'univ-l3-11-ecu-ldo-regulator-short'],
    standards: {
      tesdaCode: 'TESDA NC III · UOC-ECU2',
      tesdaLevel: 'NC III',
      aseCode: 'ASE L1-B5',
      aseArea: 'Ignition/Injector MOSFET Cold Diode-Drop Diagnostics',
      oemTier: 'OEM L3',
    },
    careerTracks: ['HYBRID_FULL', 'OEM_DIAGNOSTIC'],
    stepCoachingByStepId: {},
  },
};

export const ACADEMY_MODULE_QUIZZES: Readonly<Record<string, readonly AcademyQuizQuestion[]>> = {
  'univ-l1-01-psu-safety-ground': [
    {
      id: 'q-l1-01-1',
      promptEn: 'Why must the bench power supply be switched OFF before performing a KL31 ground resistance check?',
      promptTl: 'Bakit kailangang naka-OFF ang power supply bago magsukat ng KL31 ground resistance?',
      options: [
        'To increase the voltage reading on the ECU connector',
        'To prevent live current from corrupting ohmmeter measurements or damaging the meter',
        'To force the ECU into limp-home mode',
        'To discharge the CAN-bus terminating resistors',
      ],
      correctIndex: 1,
      explanationEn: 'An ohmmeter injects a tiny test current; external circuit voltage distorts the reading and risks blowing the DMM fuse or input stage.',
      explanationTl: 'Gumagamit ng maliit na test current ang ohmmeter; masisira o magkakamali ang basa kapag may live voltage sa circuit.',
    },
    {
      id: 'q-l1-01-2',
      promptEn: 'What distinguishes Terminal 30 (KL30) from Terminal 15 (KL15) on an automotive ECU harness?',
      promptTl: 'Ano ang pinagkaiba ng Terminal 30 (KL30) at Terminal 15 (KL15) sa ECU harness?',
      options: [
        'KL30 is constant battery +12V; KL15 is ignition-switched +12V wake-up',
        'KL30 is chassis ground; KL15 is 5V sensor reference',
        'KL30 is CAN High; KL15 is CAN Low',
        'KL30 only energizes while cranking; KL15 is constant battery power',
      ],
      correctIndex: 0,
      explanationEn: 'DIN 72552 defines KL30 as constant battery positive and KL15 as ignition-switched positive that wakes up the ECU.',
      explanationTl: 'Sa DIN 72552 standard, ang KL30 ay constant battery +12V at ang KL15 ay ignition-switched +12V na gumigising sa ECU.',
    },
    {
      id: 'q-l1-01-3',
      promptEn: 'During a cold ground integrity test between ECU Pin 1 (KL31) and PSU GND, what reading indicates a healthy low-impedance ground?',
      promptTl: 'Sa cold ground test sa pagitan ng ECU Pin 1 (KL31) at PSU GND, anong reading ang nagpapakita ng maayos na ground?',
      options: ['Greater than 120 Ω', 'Exactly 5.0 V', 'Less than 2 Ω (ideally near 0.1–0.5 Ω)', 'OL (Overload)'],
      correctIndex: 2,
      explanationEn: 'A clean power ground path should measure very close to 0 Ω (< 2 Ω including lead resistance).',
      explanationTl: 'Ang maayos na power ground ay dapat malapit sa 0 Ω (< 2 Ω kasama ang probe lead resistance).',
    },
  ],
  'univ-l1-02-vref-circuit-drop': [
    {
      id: 'q-l1-02-1',
      promptEn: 'DTC P0642 ("Sensor Reference Voltage A Circuit Low") is stored. What is the nominal healthy voltage on Pin 5 (5V VREF)?',
      promptTl: 'May naka-store na DTC P0642. Ano ang normal na boltahe ng maayos na Pin 5 (5V VREF)?',
      options: ['12.6 V ± 0.5 V', '5.0 V ± 0.25 V', '2.5 V ± 0.1 V', '0.5 V ± 0.1 V'],
      correctIndex: 1,
      explanationEn: 'Automotive 5V sensor reference rails are tightly regulated near 5.00 V (typically 4.75–5.25 V).',
      explanationTl: 'Ang automotive 5V VREF ay mahigpit na naka-regulate sa 5.00 V (karaniwang 4.75–5.25 V).',
    },
    {
      id: 'q-l1-02-2',
      promptEn: 'Why can a single shorted MAP sensor cause TPS and APP sensors to also report low voltage simultaneously?',
      promptTl: 'Bakit nadadamay ang TPS at APP sensor kapag nag-short ang isang MAP sensor?',
      options: [
        'Because they share the same 5V VREF regulator rail inside the ECU',
        'Because MAP sensors control the alternator voltage regulator',
        'Because TPS and MAP communicate over high-speed CAN',
        'Because the main relay disconnects KL30 when MAP fails',
      ],
      correctIndex: 0,
      explanationEn: 'Multiple 3-wire sensors share a common current-limited 5V VREF rail; one short pulls down the entire shared supply.',
      explanationTl: 'Iisa lang ang pinagkukunan nilang 5V VREF regulator bus kaya kapag may isang nag-short, bagsak ang buong rail.',
    },
    {
      id: 'q-l1-02-3',
      promptEn: 'Before condemning an ECU for low 5V VREF, what upstream check must you confirm first?',
      promptTl: 'Bago hatulan na sira ang ECU dahil mababa ang 5V VREF, ano muna ang dapat i-check?',
      options: [
        'Injector pulse frequency at 3000 RPM',
        'Stable 12V battery/ignition feeds (KL30/KL15) and unplugging external 5V sensors',
        'Alternator ripple in AC millivolts only',
        'CAN termination resistance across Pins 6 and 14',
      ],
      correctIndex: 1,
      explanationEn: 'Verify ECU power/ground first, then disconnect shared 5V sensors one by one to separate an external harness/sensor short from an internal ECU LDO failure.',
      explanationTl: 'Siguraduhin munang buo ang 12V supply at hugutin isa-isa ang mga 5V sensor para malaman kung external short o internal ECU fault ito.',
    },
  ],
  'univ-l1-03-open-vs-short-continuity': [
    {
      id: 'q-l1-03-1',
      promptEn: 'What does a multimeter displaying "OL" during a cold continuity check across a sensor wire indicate?',
      promptTl: 'Ano ang ibig sabihin ng "OL" sa DMM habang nagsusukat ng continuity sa sensor wire?',
      options: [
        'Dead short to chassis ground',
        'Open circuit (infinite resistance / broken conductor)',
        'Normal 60 Ω bus termination',
        'Excessive battery voltage',
      ],
      correctIndex: 1,
      explanationEn: 'OL (Over Limit / Open Loop) means resistance exceeds the meter range, indicating a broken wire or disconnected pin.',
      explanationTl: 'Ang OL ay nangangahulugang Open Loop o putol ang koneksyon ng wire.',
    },
    {
      id: 'q-l1-03-2',
      promptEn: 'With the ECU unpowered and connector unplugged, an ECT signal wire measures 0.3 Ω to chassis ground. What fault is present?',
      promptTl: 'Habang OFF ang ECU at nakahugot ang connector, 0.3 Ω ang sukat ng ECT signal wire papuntang ground. Anong fault ito?',
      options: ['Open circuit', 'Short-to-ground', 'Normal pull-up resistance', 'High-resistance corrosion'],
      correctIndex: 1,
      explanationEn: 'An isolated signal wire should read OL to chassis ground; 0.3 Ω proves a direct short-to-ground in the harness.',
      explanationTl: 'Dapat OL sa ground ang nakahiwalay na signal wire; ang 0.3 Ω ay malinaw na short-to-ground.',
    },
    {
      id: 'q-l1-03-3',
      promptEn: 'Why does a short-to-ground on an NTC coolant temperature sensor trigger DTC P0117 (Circuit Low)?',
      promptTl: 'Bakit naglalabas ng DTC P0117 (Circuit Low) kapag naka-short sa ground ang NTC coolant sensor?',
      options: [
        'The signal voltage is pulled to ~0 V, below the ECU minimum threshold',
        'The sensor sends 12 V directly into the ECU ADC pin',
        'It doubles the 5V VREF regulator voltage to 10 V',
        'It opens the main EFI relay coil',
      ],
      correctIndex: 0,
      explanationEn: 'Pulling the voltage divider signal node straight to 0 V drops the ADC reading below the ~0.15 V diagnostic floor, flagging P0117.',
      explanationTl: 'Hinihila nito ang signal voltage pababa sa ~0 V, mas mababa sa minimum limit ng ECU kaya lumalabas ang P0117.',
    },
  ],
  'univ-l1-04-tps-low-p0122': [
    {
      id: 'q-l1-04-1',
      promptEn: 'In a healthy 3-wire potentiometer TPS (Key ON, closed throttle), what signal voltage is typically expected on TPS_SIG?',
      promptTl: 'Sa maayos na 3-wire TPS (Key ON, sarado ang throttle), anong boltahe ang karaniwang inaasahan sa TPS_SIG?',
      options: ['0.00 V exactly', 'Approximately 0.45 V – 0.90 V', '5.00 V exactly', '12.6 V'],
      correctIndex: 1,
      explanationEn: 'Closed-throttle TPS rests around 0.5–0.9 V so the ECU can distinguish normal idle from a 0 V short/open fault (P0122).',
      explanationTl: 'Nasa ~0.5–0.9 V ang closed throttle upang maiba ito ng ECU sa 0 V short o open fault (P0122).',
    },
    {
      id: 'q-l1-04-2',
      promptEn: 'TPS 5V VREF measures 5.00 V and sensor ground is good, yet TPS_SIG stays stuck at 0.05 V even at wide-open throttle. What is the most likely fault?',
      promptTl: 'Buo ang 5.00 V VREF at ground ng TPS, pero nakapako sa 0.05 V ang TPS_SIG kahit naka-full throttle. Ano ang pinakamalapit na sira?',
      options: [
        'Open/shorted TPS signal wire or failed internal TPS wiper',
        'Failed alternator rectifier diode',
        'Missing 120 Ω CAN terminator',
        'Clogged fuel injector #1',
      ],
      correctIndex: 0,
      explanationEn: 'Since supply and ground are verified good, a permanently low signal points to the TPS signal wire (short to GND or open with pull-down) or a faulty sensor wiper.',
      explanationTl: 'Dahil buo ang 5V at ground, nasa TPS signal wire o mismong internal wiper ng sensor ang problema.',
    },
    {
      id: 'q-l1-04-3',
      promptEn: 'What diagnostic discipline prevents condemning a healthy TPS when P0122 is caused by a 5V VREF collapse?',
      promptTl: 'Anong hakbang ang pumipigil sa maling pagpalit ng TPS kung 5V VREF collapse pala ang sanhi ng P0122?',
      options: [
        'Always verify 5.0 V on the VREF pin before testing the TPS signal pin',
        'Spray contact cleaner on the throttle body first',
        'Clear DTCs without measuring voltage',
        'Increase bench PSU voltage to 15 V',
      ],
      correctIndex: 0,
      explanationEn: 'Without 5V VREF input, a potentiometer wiper can only output 0 V—verifying VREF first avoids unnecessary parts replacement.',
      explanationTl: 'Kung walang 5V VREF, siguradong 0 V din ang output ng TPS—kaya laging i-check muna ang 5V VREF.',
    },
  ],
  'univ-l2-05-ckp-sensor-no-pulse': [
    {
      id: 'q-l2-05-1',
      promptEn: 'Why does a lost Crankshaft Position (CKP) signal (DTC P0335) cause zero fuel injector pulses while cranking?',
      promptTl: 'Bakit nawawalan ng fuel injector pulse habang nag-crank kapag walang signal ang CKP sensor (DTC P0335)?',
      options: [
        'The ECU relies on CKP RPM/position pulses to synchronize and enable injector & ignition firing',
        'CKP directly powers the fuel pump through its signal wire',
        'CKP supplies the 12V battery feed to the injectors',
        'CKP sets the 60 Ω CAN termination impedance',
      ],
      correctIndex: 0,
      explanationEn: 'Without valid CKP tooth/gap synchronization, the ECU cannot calculate engine speed or TDC timing and inhibits fuel/spark for safety.',
      explanationTl: 'Kailangan ng ECU ang CKP pulse para malaman ang RPM at timing; kung wala ito, hinihinto nito ang injector at ignition.',
    },
    {
      id: 'q-l2-05-2',
      promptEn: 'Before replacing a CKP sensor for a crank no-pulse condition, what power-rail check should be verified on a Hall-effect CKP circuit?',
      promptTl: 'Bago palitan ang Hall-effect CKP sensor sa crank no-pulse, ano muna ang dapat i-check sa circuit?',
      options: [
        'Verify 5V/12V sensor supply and clean sensor ground at the connector',
        'Measure fuel tank pressure',
        'Disconnect the battery while cranking',
        'Check tail-light fuse continuity',
      ],
      correctIndex: 0,
      explanationEn: 'Hall-effect CKP sensors contain active electronics that cannot generate a square wave without valid supply voltage and ground.',
      explanationTl: 'Active electronic ang Hall-effect CKP kaya hindi ito makakagawa ng pulse kung kulang ang supply voltage o ground.',
    },
    {
      id: 'q-l2-05-3',
      promptEn: 'On a 60-2 reluctor wheel, what is the purpose of the two missing teeth?',
      promptTl: 'Sa 60-2 crankshaft trigger wheel, para saan ang dalawang nawawalang ngipin (missing teeth)?',
      options: [
        'To reduce flywheel weight',
        'To give the ECU a Top Dead Center (TDC) index reference once per revolution',
        'To lower CKP sensor resistance',
        'To ventilate the crankshaft seal',
      ],
      correctIndex: 1,
      explanationEn: 'The extended gap created by the missing teeth marks a known crankshaft angle so the ECU synchronizes cylinder #1 TDC.',
      explanationTl: 'Nagsisilbi itong index marker kada ikot ng crankshaft upang malaman ng ECU ang eksaktong posisyon ng TDC.',
    },
  ],
  'univ-l2-06-injector-pwm-open': [
    {
      id: 'q-l2-06-1',
      promptEn: 'How does an automotive ECU typically switch a standard port fuel injector coil?',
      promptTl: 'Paano karaniwang pinapagana ng ECU ang isang standard fuel injector coil?',
      options: [
        'Low-side switching: constant +12V feed from main relay, ECU pulses the ground path',
        'High-side AC voltage from the CAN bus',
        'Constant 5V VREF applied directly to the coil',
        'Direct mechanical cable from the throttle pedal',
      ],
      correctIndex: 0,
      explanationEn: 'Standard MPI injectors receive +12V on one terminal while an internal ECU low-side MOSFET pulls the control pin to ground for precise pulse widths.',
      explanationTl: 'May +12V galing main relay ang isang dulo, at ang ECU ang nagbibigay ng pulsed ground (low-side switching).',
    },
    {
      id: 'q-l2-06-2',
      promptEn: 'With engine cranking/running and CKP active, what does a constant 0 Hz frequency and missing control pulse on Injector #1 (DTC P0201) indicate?',
      promptTl: 'May CKP signal at umiikot ang makina pero 0 Hz at walang pulse sa Injector #1 (P0201). Ano ang ipinapakita nito?',
      options: [
        'Normal idle operation',
        'An open injector coil/wire or failed ECU low-side injector driver stage',
        'A shorted 5V MAP sensor',
        'Excessive alternator charging voltage',
      ],
      correctIndex: 1,
      explanationEn: 'P0201 flags an open/malfunctioning cylinder #1 injector circuit—either an open coil/harness or an inactive ECU driver.',
      explanationTl: 'Ang P0201 ay nagpapahiwatig ng putol na injector coil/wiring o sirang low-side driver sa loob ng ECU.',
    },
    {
      id: 'q-l2-06-3',
      promptEn: 'What causes the sharp inductive voltage spike (typically 40–60 V) seen on an oscilloscope when the ECU turns a fuel injector OFF?',
      promptTl: 'Ano ang sanhi ng mataas na voltage spike (40–60 V) sa oscilloscope kapag pinatay ng ECU ang fuel injector?',
      options: [
        'Battery overcharging',
        'Collapsing magnetic field inside the injector solenoid coil (inductive flyback)',
        'CAN-bus differential switching',
        '5V regulator overshoot',
      ],
      correctIndex: 1,
      explanationEn: 'When low-side current stops abruptly, the solenoid coil’s collapsing magnetic field induces a positive flyback spike—confirming coil continuity and switching.',
      explanationTl: 'Ang biglang paghinto ng kuryente sa solenoid coil ay nagpapabagsak sa magnetic field, na lumilikha ng inductive flyback spike.',
    },
  ],
  'univ-l2-07-can-60ohm-termination': [
    {
      id: 'q-l2-07-1',
      promptEn: 'Two 120 Ω terminating resistors are connected in parallel across a healthy ISO 11898 High-Speed CAN bus. What cold resistance should you read between CAN_H and CAN_L?',
      promptTl: 'May dalawang 120 Ω terminator na naka-parallel sa High-Speed CAN bus. Ano ang tamang cold resistance sa pagitan ng CAN_H at CAN_L?',
      options: ['240 Ω', '120 Ω', '60 Ω (± ~5 Ω)', '0 Ω'],
      correctIndex: 2,
      explanationEn: 'R_total = (120 × 120) / (120 + 120) = 60 Ω. This prevents high-frequency signal reflections on the 500 kbps bus.',
      explanationTl: 'Sa parallel formula, (120 × 120) / (120 + 120) = 60 Ω; ito ang pumipigil sa signal reflection sa 500 kbps CAN bus.',
    },
    {
      id: 'q-l2-07-2',
      promptEn: 'With PSU OFF, your ohmmeter reads 120 Ω between CAN_H and CAN_L. What does this immediately tell you?',
      promptTl: 'Habang OFF ang PSU, 120 Ω ang basa ng ohmmeter sa CAN_H at CAN_L. Ano ang ibig sabihin nito?',
      options: [
        'The bus is completely healthy',
        'One of the two 120 Ω terminating branches is open or disconnected',
        'CAN_H is shorted directly to CAN_L',
        'Battery voltage is too high',
      ],
      correctIndex: 1,
      explanationEn: 'Seeing only one 120 Ω resistor proves the second terminating module or the backbone wiring leading to it is open.',
      explanationTl: 'Isang 120 Ω terminator lang ang nakikita ng meter, ibig sabihin putol ang backbone wire o nakahiwalay ang kabilang module.',
    },
    {
      id: 'q-l2-07-3',
      promptEn: 'When the High-Speed CAN bus is powered ON and idle (recessive state), what nominal DC bias voltage should appear on CAN_H and CAN_L?',
      promptTl: 'Kapag naka-ON ang High-Speed CAN bus sa idle/recessive state, ano ang nominal na DC voltage ng CAN_H at CAN_L?',
      options: [
        'CAN_H ≈ 2.5 V and CAN_L ≈ 2.5 V',
        'CAN_H ≈ 12.6 V and CAN_L ≈ 0 V',
        'CAN_H ≈ 5.0 V and CAN_L ≈ 0 V',
        'Both lines at 0.0 V',
      ],
      correctIndex: 0,
      explanationEn: 'In recessive state both CAN lines float near ~2.5 V (differential ≈ 0 V); during active traffic CAN_H pulses up toward ~3.5 V and CAN_L pulses down toward ~1.5 V.',
      explanationTl: 'Sa recessive state, parehong nasa ~2.5 V ang CAN_H at CAN_L (sumasayaw sa ~2.6–2.8 V at ~2.2–2.4 V kapag may traffic).',
    },
  ],
  'univ-l2-08-main-relay-control': [
    {
      id: 'q-l2-08-1',
      promptEn: 'When the driver turns the ignition ON (KL15 active), how does the ECU energize a low-side controlled Main EFI Relay (MRELAY)?',
      promptTl: 'Kapag naka-ON ang ignition (KL15), paano pinaaandar ng ECU ang low-side controlled Main EFI Relay?',
      options: [
        'By pulling the MRELAY control pin close to ground (< 1.0 V)',
        'By sending 500 kbps CAN frames to the relay coil',
        'By applying 5V VREF to the relay load contacts',
        'By opening KL30 battery power',
      ],
      correctIndex: 0,
      explanationEn: 'A low-side driver completes the relay coil path to ground, dropping the control pin from ~12 V down near 0 V so current flows through the coil.',
      explanationTl: 'Hinihila ng ECU driver ang MRELAY control pin pababa sa ground (< 1 V) upang dumaan ang kuryente sa relay coil.',
    },
    {
      id: 'q-l2-08-2',
      promptEn: 'What does DTC P0685 indicate during bench diagnostics?',
      promptTl: 'Ano ang ibig sabihin ng DTC P0685 sa diagnostics?',
      options: [
        'ECM/PCM Power Relay Control Circuit Open',
        'Throttle Position Sensor High Input',
        'CAN Bus Off Performance',
        'Coolant Temperature Sensor Low',
      ],
      correctIndex: 0,
      explanationEn: 'P0685 specifically monitors the Main Relay (ECM/PCM power relay) control circuit for open or driver command mismatch.',
      explanationTl: 'Ang P0685 ay tumutukoy sa sira o open circuit sa Main Relay (ECM/PCM power relay) control line.',
    },
    {
      id: 'q-l2-08-3',
      promptEn: 'If KL15 ignition feed to the ECU is missing (0 V), what should you expect on the MRELAY low-side control output?',
      promptTl: 'Kung walang KL15 ignition feed (0 V) papasok sa ECU, ano ang mangyayari sa MRELAY control output?',
      options: [
        'The ECU stays asleep and will not ground the MRELAY pin',
        'The ECU permanently shorts KL30 to ground',
        'The relay switches at 500 Hz PWM',
        '5V VREF doubles to 10 V',
      ],
      correctIndex: 0,
      explanationEn: 'KL15 wakes the ECU logic; without it, the processor never commands the main relay driver ON.',
      explanationTl: 'Kailangan ng ECU ang KL15 para magising; kung wala ito, hindi niya ia-activate ang MRELAY driver.',
    },
  ],
  'univ-l2-09-ground-voltage-drop': [
    {
      id: 'q-l2-09-1',
      promptEn: 'Why can a corroded ECU ground wire pass a basic buzzer continuity test yet still cause severe voltage drop under load?',
      promptTl: 'Bakit nakakapasa minsan sa simpleng continuity buzzer ang may kalawang na ground wire pero bumabagsak ang boltahe kapag may load?',
      options: [
        'A single intact copper strand conducts DMM test microamps, but high resistance drops huge voltage (V = I × R) under real load current',
        'Continuity buzzers measure AC frequency instead of resistance',
        'Corroded wires only fail when the ignition is OFF',
        'Ground wires do not follow Ohm’s law',
      ],
      correctIndex: 0,
      explanationEn: 'By Ohm’s law (V = I × R), even 5 Ω of hidden corrosion drops 2.5 V at just 0.5 A—enough to trigger P0562 and skew sensor grounds.',
      explanationTl: 'Ayon sa Ohm’s law (V = I × R), kahit 5 Ω lang ang kalawang, babagsak agad ng 2.5 V sa 0.5 A na load current.',
    },
    {
      id: 'q-l2-09-2',
      promptEn: 'How do you connect a DMM to perform a loaded voltage-drop test across an ECU ground path?',
      promptTl: 'Paano ikinakabit ang DMM para sa loaded voltage-drop test sa ECU ground path?',
      options: [
        'Set DMM to DC Volts, circuit ON under load, Red (+) at ECU ground pin and Black (-) at battery/PSU negative post',
        'Set DMM to Ohms with power ON and probes in series',
        'Unplug the ECU and measure AC Amps',
        'Connect both probes to KL30',
      ],
      correctIndex: 0,
      explanationEn: 'Measuring DC voltage directly between the ECU ground pin and battery negative while energized reveals exact voltage lost across the ground conductor.',
      explanationTl: 'Ilagay sa DC Volts habang may load: Red (+) sa ECU ground pin at Black (-) sa battery/PSU negative para makita ang eksaktong voltage drop.',
    },
    {
      id: 'q-l2-09-3',
      promptEn: 'What maximum loaded voltage drop is generally acceptable across a healthy automotive ECU power ground circuit?',
      promptTl: 'Ano ang karaniwang pinakamataas na katanggap-tanggap na loaded voltage drop sa maayos na ECU power ground?',
      options: ['Up to 3.0 V', 'Less than 0.1 V – 0.2 V (100–200 mV)', 'Exactly 5.0 V', 'Between 1.5 V and 2.5 V'],
      correctIndex: 1,
      explanationEn: 'Industry standards (ASE A6 / OEM) specify ≤ 0.1 V–0.2 V max drop on critical ECU power grounds to prevent sensor offset and resets.',
      explanationTl: 'Sa ASE A6 at OEM standard, dapat ≤ 0.1 V–0.2 V lang ang voltage drop sa kritikal na ECU ground.',
    },
  ],
  'univ-l3-10-can-short-bus-drop': [
    {
      id: 'q-l3-10-1',
      promptEn: 'On a live High-Speed CAN bus suffering a hard short-to-ground on CAN_H (DTC U0073), what voltage will CAN_H measure?',
      promptTl: 'Sa High-Speed CAN bus na may short-to-ground sa CAN_H (DTC U0073), ano ang boltaheng mababasa sa CAN_H?',
      options: ['Collapsed near 0.0 V instead of ~2.5 V', 'Elevated to 12.6 V', 'Steady 5.0 V', 'Normal 2.6 V'],
      correctIndex: 0,
      explanationEn: 'A short-to-ground clamps CAN_H near 0 V, destroying the differential voltage swing and halting all bus communication (U0073 Bus Off).',
      explanationTl: 'Hinihila ng short-to-ground ang CAN_H pababa sa ~0 V kaya nasisira ang differential signal at humihinto ang komunikasyon (U0073).',
    },
    {
      id: 'q-l3-10-2',
      promptEn: 'After observing 0 V on CAN_H with PSU ON, what is the safest next step to confirm a hard ground short?',
      promptTl: 'Pagkatapos makita ang 0 V sa CAN_H habang ON ang PSU, ano ang pinakaligtas na kasunod na test?',
      options: [
        'Switch PSU OFF and measure resistance from CAN_H to chassis/PSU GND',
        'Apply 12 V directly to CAN_H to burn off the short',
        'Jump CAN_H to 5V VREF',
        'Measure resistance while keeping PSU ON at 14 V',
      ],
      correctIndex: 0,
      explanationEn: 'Always power down before ohmmeter checks; reading < 5 Ω between CAN_H and ground confirms a physical short to ground.',
      explanationTl: 'Laging i-OFF muna ang PSU bago magsukat ng Ohms; ang < 5 Ω sa ground ay kumpirmasyon ng physical short.',
    },
    {
      id: 'q-l3-10-3',
      promptEn: 'In a vehicle with 8 modules on the CAN star connector, how do OEM technicians quickly isolate which branch holds a CAN_H short-to-ground?',
      promptTl: 'Sa sasakyang may 8 module sa CAN junction connector, paano mabilis mahahanap kung aling sangay ang may CAN_H short-to-ground?',
      options: [
        'Watch ohmmeter/voltage while disconnecting branch splices or modules one by one until the short clears',
        'Replace the ECM first without disconnecting anything',
        'Remove both 120 Ω terminators permanently',
        'Swap the battery with a higher-CCA unit',
      ],
      correctIndex: 0,
      explanationEn: 'Dividing the network at the junction comb/star connector isolates the shorted branch in minutes without cutting wires.',
      explanationTl: 'Sa pamamagitan ng paghugot isa-isa sa CAN junction comb habang nakabantay sa meter, agad matutukoy ang may short na sangay.',
    },
  ],
  'univ-l3-11-ecu-ldo-regulator-short': [
    {
      id: 'q-l3-11-1',
      promptEn: 'You unplugged every external 5V sensor from the ECU harness, yet Pin 5 (5V VREF) still measures < 5 Ω to ground with PSU OFF. Where is the fault?',
      promptTl: 'Nakahugot na lahat ng external 5V sensor pero < 5 Ω pa rin sa ground ang Pin 5 (5V VREF) habang OFF ang PSU. Nasaan ang sira?',
      options: [
        'Inside the ECU (shorted internal 5V LDO regulator, protection TVS diode, or decoupling capacitor) or in the remaining harness stub',
        'Inside the unplugged TPS sensor',
        'Low fuel pressure in the rail',
        'Normal healthy 5V LDO impedance',
      ],
      correctIndex: 0,
      explanationEn: 'Once external loads are isolated, a dead short remaining on the ECU pin proves an internal PCB short (LDO/TVS/cap) or shorted harness segment.',
      explanationTl: 'Kapag nakahiwalay na ang lahat ng external sensor at may short pa rin, nasa loob na ng ECU PCB (LDO/TVS/capacitor) o sa naiwang harness ang short.',
    },
    {
      id: 'q-l3-11-2',
      promptEn: 'Why do multiple DTCs (P0642, P0122, P0107) often appear simultaneously when the internal 5V LDO rail shorts?',
      promptTl: 'Bakit sabay-sabay na lumalabas ang P0642, P0122, at P0107 kapag nag-short ang internal 5V LDO rail?',
      options: [
        'Every sensor fed by that 5V LDO drops to ~0 V, triggering low-input faults across all dependent circuits',
        'Because OBD-II scanners always print three random codes',
        'Because the CAN bus runs on 12 V',
        'Because the starter motor draws too much current',
      ],
      correctIndex: 0,
      explanationEn: 'Recognizing a shared-rail failure pattern stops technicians from replacing TPS and MAP sensors when the single root cause is the 5V LDO.',
      explanationTl: 'Dahil iisang 5V LDO ang nagpapagana sa mga sensor na ito, sabay-sabay silang babagsak sa 0 V kapag nag-short ang rail.',
    },
    {
      id: 'q-l3-11-3',
      promptEn: 'Why is bench current limiting (e.g., 1.0–1.5 A) critical when powering an ECU suspected of an internal 5V rail short?',
      promptTl: 'Bakit mahalaga ang bench current limit (hal. 1.0–1.5 A) kapag pinaandar ang ECU na hinihinalang may internal 5V short?',
      options: [
        'To prevent runaway current from burning multilayer PCB copper traces while diagnosing',
        'To boost 5V VREF output to 12 V',
        'To speed up CAN baud rate',
        'To erase immobilizer keys',
      ],
      correctIndex: 0,
      explanationEn: 'A current-limited bench PSU protects delicate PCB traces and lets technicians safely locate hot shorted components with thermal inspection.',
      explanationTl: 'Pinoprotektahan ng current limit ang mga manipis na PCB copper trace upang hindi masunog habang naghahanap ng shorted component.',
    },
  ],
  'univ-l3-12-mosfet-cold-diode-drop': [
    {
      id: 'q-l3-12-1',
      promptEn: 'During a cold diode-drop test on a healthy ECU driver pin (PSU OFF, DMM in Diode mode, Red on GND, Black on signal/driver pin), what forward drop is typical for a silicon ESD/body diode?',
      promptTl: 'Sa cold diode-drop test sa maayos na ECU pin (PSU OFF, Diode mode, Red sa GND, Black sa pin), ano ang karaniwang silicon junction drop?',
      options: ['0.000 V (dead short)', 'Approximately 0.40 V – 0.75 V', '5.00 V', '12.6 V'],
      correctIndex: 1,
      explanationEn: 'Healthy silicon PN junctions and MOSFET intrinsic body diodes show ~0.40–0.75 V forward drop when reverse-probed (Red on GND, Black on pin).',
      explanationTl: 'Ang maayos na silicon ESD/body diode ay nagpapakita ng ~0.40–0.75 V forward drop kapag naka-Red sa GND at Black sa pin.',
    },
    {
      id: 'q-l3-12-2',
      promptEn: 'Why do OEM board-level technicians compare a suspect ignition driver pin (Pin 11 IGN_1) against a known-good reference pin in Diode mode?',
      promptTl: 'Bakit ikinukumpara ng board-level technician ang pinaghihinalaang IGN_1 driver pin sa maayos na reference pin gamit ang Diode mode?',
      options: [
        'To detect shorted (~0.00 V) or open (OL) MOSFET/IGBT silicon junctions safely without energizing the board',
        'To reprogram the ECU flash memory',
        'To calibrate throttle idle angle',
        'To measure battery cold cranking amps',
      ],
      correctIndex: 0,
      explanationEn: 'Cold diode-drop comparison immediately catches blown low-side MOSFETs/IGBTs (0.00–0.05 V shorted drain-to-source or OL open bond wire) with zero power risk.',
      explanationTl: 'Agad nitong nahuhuli ang shorted (~0.00 V) o putol (OL) na MOSFET/IGBT driver nang hindi na kailangang lagyan ng kuryente ang ECU.',
    },
    {
      id: 'q-l3-12-3',
      promptEn: 'An ignition coil driver pin reads 0.01 V in Diode mode in both probe polarities with the ECU unplugged. What is the failure mode?',
      promptTl: 'Nagbasa ng 0.01 V sa Diode mode kahit baligtarin ang probe sa nakahugot na ECU ignition driver pin. Ano ang sira nito?',
      options: [
        'Normal MOSFET gate threshold',
        'Internally shorted ignition IGBT/MOSFET (drain/collector fused to ground)',
        'Open primary ignition fuse',
        'Weak crankshaft sensor magnet',
      ],
      correctIndex: 1,
      explanationEn: 'Near-zero voltage drop in both directions proves the semiconductor junction has failed shorted to ground, which would overheat the ignition coil if energized.',
      explanationTl: 'Ang ~0.01 V sa parehong polarity ay patunay na shorted sa ground ang MOSFET/IGBT at masusunog nito ang ignition coil kapag pinaandar.',
    },
  ],
};

export function getModuleAcademicMeta(moduleId: string): AcademyModuleAcademicMeta {
  const existing = ACADEMY_MODULE_ACADEMIC_META[moduleId];
  if (existing) return existing;
  return {
    moduleId,
    exerciseCode: 'LAB-00',
    domainId: 'SAFETY_GROUNDING',
    estimatedMinutes: 15,
    prerequisiteModuleIds: [],
    standards: {
      tesdaCode: 'TESDA NC II · GEN',
      tesdaLevel: 'NC II',
      aseCode: 'ASE A6',
      aseArea: 'General Electrical Diagnosis',
      oemTier: 'OEM L1',
    },
    careerTracks: ['HYBRID_FULL'],
    stepCoachingByStepId: {},
  };
}

export function getModuleQuizQuestions(moduleId: string): readonly AcademyQuizQuestion[] {
  return ACADEMY_MODULE_QUIZZES[moduleId] ?? [];
}

/**
 * Resolves a complete, deterministic 3-tier coaching & Why-We-Test guide for any step
 * in any of the 12 verified university lab modules.
 */
export function resolveStepCoachingGuide(
  moduleId: string,
  step: LabGuidanceStep
): StepCoachingGuide {
  const meta = ACADEMY_MODULE_ACADEMIC_META[moduleId];
  const override = meta?.stepCoachingByStepId[step.id];

  const defaultWhyEn =
    step.requiredPsuState === 'OFF'
      ? `Measuring ${step.focusPinLabel} with the Power Supply OFF (${step.dmmModeDisplay}) isolates physical wiring continuity, termination impedance, or semiconductor junctions without live current interfering with the meter.`
      : `Testing ${step.focusPinLabel} under live power (${step.dmmModeDisplay}) confirms how the circuit behaves under operating bias and reveals voltage drop, regulator collapse, or missing driver switching against ${step.expectedReadingLabel}.`;

  const defaultWhyTl =
    step.requiredPsuState === 'OFF'
      ? `Sinusukat ang ${step.focusPinLabel} habang OFF ang Power Supply (${step.dmmModeDisplay}) para ligtas na masuri ang wire continuity, resistance, o semiconductor junction nang walang live current.`
      : `Tine-test ang ${step.focusPinLabel} habang ON ang Power Supply (${step.dmmModeDisplay}) para makita ang totoong galaw ng circuit sa ilalim ng load at ihambing sa ${step.expectedReadingLabel}.`;

  const defaultLevel1 =
    step.requiredPsuState === 'OFF'
      ? `Cold-check discipline: switch PSU Output OFF before taking any ${step.dmmModeDisplay} reading so external voltage cannot corrupt the measurement.`
      : `Live-circuit rule: verify upstream power and ground stability first, then compare ${step.focusPinLabel} against the expected range (${step.expectedReadingLabel}).`;

  const defaultLevel2 = `Set DMM to ${step.dmmModeDisplay}, verify PSU is ${step.requiredPsuState}, place Red (+) on ${step.redProbeLabel} and Black (-) on ${step.blackProbeLabel}.`;

  const defaultLevel3 = `Expected criteria: ${step.expectedReadingLabel} (${step.toleranceLabel}). If the live MNA reading falls outside tolerance, check harness continuity on ${step.focusPinLabel}, inspect active faults, and confirm PSU state before locking evidence.`;

  return {
    whyWeTestEn: override?.whyWeTestEn ?? defaultWhyEn,
    whyWeTestTl: override?.whyWeTestTl ?? defaultWhyTl,
    level1Concept: override?.level1Concept ?? defaultLevel1,
    level2ProbeSetup: override?.level2ProbeSetup ?? defaultLevel2,
    level3Isolation: override?.level3Isolation ?? defaultLevel3,
  };
}

export function getModulesForIndustryTrack(trackId: IndustryCareerTrackId): readonly LabModule[] {
  const track = ACADEMY_INDUSTRY_TRACKS.find((t) => t.id === trackId);
  if (!track || trackId === 'HYBRID_FULL') return ACADEMY_CURRICULUM_MODULES;
  const set = new Set(track.moduleIds);
  return ACADEMY_CURRICULUM_MODULES.filter((m) => set.has(m.id));
}
