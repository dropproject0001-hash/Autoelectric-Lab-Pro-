/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  BenchTelemetry,
  BilingualLang,
  DiagnosticSkillChecklistItem,
  DiagnosticSkillDomain,
  DiagnosticSkillEvaluation,
  DiagnosticSkillId,
  DiagnosticSkillSafetyInterlock,
  DiagnosticSkillStepStatus,
} from '../../types/aiAssistant';
import {
  authorizeBenchAction,
  buildBenchActionProposalFromCommand,
  type BenchAuthorizationEvaluation,
  type BenchSafetyStateSnapshot,
} from '../benchActionAuthorizationSystem';

export interface DiagnosticSkillDefinition {
  id: DiagnosticSkillId;
  name: string;
  shortBadge: string;
  domain: DiagnosticSkillDomain;
  version: string;
  summaryEN: string;
  summaryTL: string;
  description: string;
  triggers: string[];
  keywordWeights: Array<{ pattern: RegExp; weight: number }>;
  preferredTabs: string[];
  requiredInstruments: string[];
  authoritativeStores: string[];
  procedureGuidelinesEN: string[];
  procedureGuidelinesTL: string[];
  skillMarkdown: string;
}

export const AUTOMOTIVE_DIAGNOSTIC_SKILLS: readonly DiagnosticSkillDefinition[] = [
  {
    id: 'mna-circuit-voltage-drop',
    name: 'MNA Circuit Fault & Voltage-Drop Isolation',
    shortBadge: 'MNA Voltage-Drop',
    domain: 'CIRCUIT_MNA',
    version: '1.0.0',
    summaryEN:
      'Modified Nodal Analysis branch isolation for open circuits, short-to-ground, short-to-VBAT, 5V VREF stability, and SGND return integrity.',
    summaryTL:
      'Pagsusuri ng MNA circuit para sa putol na wire, short-to-ground, short-to-VBAT, 5V VREF, at malinis na SGND return.',
    description:
      'Diagnose automotive ECU sensor/actuator circuit faults using Modified Nodal Analysis, differential voltage-drop testing, and cold resistance isolation.',
    triggers: [
      'voltage drop',
      'open circuit',
      'short to ground',
      'short to vbat',
      'vref',
      'sgnd',
      'tps',
      'p0122',
      'p0123',
      'ohms',
      'resistance',
      'continuity',
      'dmm',
      'ocp',
      'mna',
    ],
    keywordWeights: [
      { pattern: /\b(?:voltage\s*drop|mna|nodal|branch\s*current|floating\s*node|unresolved)\b/i, weight: 3.4 },
      { pattern: /\b(?:p0122|p0123|p0642|p0643|tps|vref|sgnd|pin\s*5|pin\s*6|pin\s*7)\b/i, weight: 3.2 },
      { pattern: /\b(?:short[_\s-]*to[_\s-]*(?:gnd|ground|vbat)|open[_\s-]*circuit|high[_\s-]*resistance|ocp)\b/i, weight: 2.9 },
      { pattern: /\b(?:ohm|ohms|resistance|continuity|multimeter|dmm|probe|v_dc)\b/i, weight: 2.2 },
    ],
    preferredTabs: ['BENCH_LAB'],
    requiredInstruments: ['Digital Multimeter (V_DC / OHMS)', 'Bench PSU + OCP Monitor', 'MNA Nodal Solver'],
    authoritativeStores: ['MNA Circuit Solver', 'Universal Trainer Reference', 'Curated Bench DB', 'OEM Catalog'],
    procedureGuidelinesEN: [
      'Confirm PSU is OFF before any OHMS or CONTINUITY check.',
      'Measure SGND / KL31 ground offset (< 0.10V) before condemning sensors or ECU ADC inputs.',
      'Verify 5V VREF rail (4.90V–5.10V) and never apply >5.5V to 5V reference pins.',
      'Treat UNRESOLVED/NON_FINITE MNA nodes as missing ground reference—never invent 0.00V.',
    ],
    procedureGuidelinesTL: [
      'Siguraduhing naka-OFF ang Bench PSU bago mag-OHMS o Continuity test.',
      'Sukatin muna ang SGND / KL31 ground offset (< 0.10V) bago magpalit ng sensor o ECU.',
      'I-verify ang 5V VREF (4.90V–5.10V) at huwag maglagay ng >5.5V sa 5V sensor pins.',
      'Kapag UNRESOLVED ang MNA node, ibalik muna ang ground reference—huwag hulaan na 0.00V.',
    ],
    skillMarkdown: `---
name: mna-circuit-voltage-drop
version: 1.0.0
domain: CIRCUIT_MNA
standard: Agent Skills v1
safety_gate: benchActionAuthorizationSystem
---

# MNA Circuit Fault & Voltage-Drop Isolation

## Preconditions & Safety Interlocks
1. **BLOCKED_LIVE_CIRCUIT_OHMMETER**: Never switch DMM to RESISTANCE or CONTINUITY while Bench PSU output is ON.
2. **BLOCKED_5V_REF_OVERVOLTAGE**: Never apply >5.5V (VBAT/KL30/KL15) to Pin 5 (VREF_5V) or 5V ratiometric sensor lines.
3. **BLOCKED_OCP_FAULT_LATCHED**: Do not raise current limit or re-energize while Over-Current Protection is tripped.
4. **UNRESOLVED_MNA_NODES**: If MNA reports singular or floating nodes, display UNRESOLVED and restore KL31/SGND continuity first.

## Verification Checklist
1. Confirm safe power state (PSU OFF for resistance/continuity; controlled 12.6V PSU ON for voltage drop).
2. Measure KL31 / SGND ground return offset against Battery Negative (< 0.10V).
3. Verify regulated 5V VREF rail (4.90V–5.10V DC) and confirm MNA solver convergence.
4. Isolate branch open circuit, high resistance, or short-to-ground/VBAT using targeted DMM probes.
`,
  },
  {
    id: 'oscilloscope-ckp-cmp-can',
    name: 'Oscilloscope CKP / CMP / CAN Waveform Analysis',
    shortBadge: 'Scope Waveform & CAN',
    domain: 'OSCILLOSCOPE_SIGNAL',
    version: '1.0.0',
    summaryEN:
      'Time-domain DSO analysis for CKP/CMP 4-stroke sync, inductive injector flyback, ignition coil dwell, and ISO 11898 CAN differential bus symmetry.',
    summaryTL:
      'Pagsusuri sa Oscilloscope ng CKP/CMP timing sync, injector flyback spike, ignition dwell, at 60-Ohm CAN_H/CAN_L differential bus.',
    description:
      'Analyze automotive waveforms, frequency/duty-cycle metrics, and CAN bus physical layer resistance & differential mirror signals.',
    triggers: [
      'oscilloscope',
      'waveform',
      'scope',
      'dso',
      'ckp',
      'cmp',
      'crankshaft',
      'camshaft',
      'injector',
      'flyback',
      'ignition',
      'can',
      'can_h',
      'can_l',
      '60 ohm',
      'u0001',
      'p0335',
      'p0340',
      'frequency',
      'duty cycle',
    ],
    keywordWeights: [
      { pattern: /\b(?:oscilloscope|dso|waveform|timebase|volt\/div|trigger|flyback|dwell)\b/i, weight: 3.6 },
      { pattern: /\b(?:ckp|cmp|crankshaft|camshaft|can[_\s-]*h|can[_\s-]*l|can\s*bus|u0001|p0335|p0340)\b/i, weight: 3.3 },
      { pattern: /\b(?:60\s*ohm|120\s*ohm|termination|injector|inductive|frequency|duty\s*cycle|hz)\b/i, weight: 2.6 },
    ],
    preferredTabs: ['OSCILLOSCOPE'],
    requiredInstruments: ['Dual-Channel DSO-4000 Oscilloscope', 'Digital Multimeter (Cold 60Ω / Frequency)', 'RPM Emulator'],
    authoritativeStores: ['OEM Oscilloscope Waveforms (118+)', 'ISO 11898 CAN Reference', 'MNA Signal Telemetry'],
    procedureGuidelinesEN: [
      'De-energize PSU before checking 60Ω parallel CAN termination across Pin 13 (CAN_H) and Pin 14 (CAN_L).',
      'Anchor oscilloscope ground lead strictly to KL31 / SGND to prevent false floating traces.',
      'Check CKP (RPM/60 Hz) vs CMP (RPM/120 Hz) synchronization and injector inductive flyback spike (>= 55V healthy).',
      'Always distinguish SIMULATED MNA/DSO waveforms from captured physical workshop waveforms.',
    ],
    procedureGuidelinesTL: [
      'I-OFF muna ang PSU bago sukatin ang 60Ω parallel CAN termination sa Pin 13 (CAN_H) at Pin 14 (CAN_L).',
      'Ikabit ang ground clamp ng oscilloscope sa KL31 / SGND para malinis at totoo ang trace.',
      'I-check ang CKP vs CMP sync at injector inductive flyback spike (>= 55V kung healthy).',
      'Laging tandaan na ang virtual DSO traces ay SIMULATED reference at hindi pisikal na sasakyan.',
    ],
    skillMarkdown: `---
name: oscilloscope-ckp-cmp-can
version: 1.0.0
domain: OSCILLOSCOPE_SIGNAL
standard: Agent Skills v1
safety_gate: benchActionAuthorizationSystem
---

# Oscilloscope CKP / CMP / CAN Waveform Analysis

## Preconditions & Safety Interlocks
1. **BLOCKED_LIVE_CIRCUIT_OHMMETER**: Turn PSU OFF before measuring 60Ω / 120Ω CAN bus termination resistance.
2. **SIMULATED_VS_PHYSICAL_SEPARATION**: Label every virtual DSO trace as SIMULATED; do not use synthetic traces as proof of physical ECU wiring.
3. **UNRESOLVED_MNA_NODES**: Restore ground reference before interpreting scope amplitude or DC offset.

## Verification Checklist
1. Confirm CAN cold termination (~60Ω normal, ~120Ω open leg) with PSU OFF or verify DSO ground clip on KL31.
2. Verify active PSU output and RPM signal generation without OCP trip.
3. Measure CAN_H (2.5V–3.5V) / CAN_L (2.5V–1.5V) symmetry or CKP/CMP/INJ_1 timing cadence.
4. Overlay and compare live trace against verified OEM reference waveforms in the Oscilloscope drawer.
`,
  },
  {
    id: 'ecu-pinout-fuse-relay',
    name: 'ECU Pinout, Fuse & Relay Verification',
    shortBadge: 'ECU Pinout & Fuse',
    domain: 'ECU_PINOUT_FUSE',
    version: '1.0.0',
    summaryEN:
      'Zero-fabrication OEM verification workflow requiring exact vehicle/market/ECU part identification before energizing or mapping cavity assignments.',
    summaryTL:
      'Ligtas na pag-verify ng OEM ECU pinout, fuse, at relay kung saan bawal manghula kapag kulang ang vehicle at ECU part number.',
    description:
      'Verify ECU connector pinouts, fuse assignments, and relay locations across OEM catalogs, FuseBox.info, StartMyCar, and PH Bracket records.',
    triggers: [
      'pinout',
      'pin',
      'connector',
      'cavity',
      'fuse',
      'relay',
      'ecu',
      'ecm',
      'pcm',
      'part number',
      '89661',
      '37820',
      '23710',
      'toyota',
      'honda',
      'ford',
      'mitsubishi',
      'nissan',
      'isuzu',
      'suzuki',
      'hilux',
      'ranger',
      'everest',
      'vios',
      'city',
      'civic',
      'xpander',
      'montero',
    ],
    keywordWeights: [
      { pattern: /\b(?:pinout|connector|cavity|ecu\s*id|part\s*number|89661|37820|23710)\b/i, weight: 3.6 },
      { pattern: /\b(?:fuse\s*box|fuse|relay\s*location|wiring\s*diagram|oem)\b/i, weight: 2.8 },
      { pattern: /\b(?:toyota|honda|ford|mitsubishi|nissan|isuzu|suzuki|hilux|ranger|everest|vios|civic|city|xpander|montero|fortuner|innova|navara|d-max)\b/i, weight: 2.4 },
    ],
    preferredTabs: ['PINOUTS', 'REPAIR_GUIDE'],
    requiredInstruments: ['Verified OEM Connector Map', 'Fuse/Relay Diagram Lookup', 'DMM Continuity / Voltage'],
    authoritativeStores: ['Verified OEM Catalog', 'PH OEM Bracket (2000-2026)', 'FuseBox.info', 'StartMyCar', 'ECU Pinout Registry'],
    procedureGuidelinesEN: [
      'Confirm Make, Model, Year, Engine, Market (e.g., PH vs USDM), and exact ECU Part Number before energizing.',
      'Never invent factory cavity numbers, wire colors, or fuse ratings; label partial/low-rating records as unverified leads.',
      'Verify connector keying and front/back-probe pin numbering orientation before powering KL30/KL15.',
      'Cross-check fuse ratings and relay coil/contact pins against the applicable vehicle dataset.',
    ],
    procedureGuidelinesTL: [
      'Kumpirmahin muna ang Make, Model, Year, Engine, Market (hal. PH vs US), at ECU Part Number bago mag-energize.',
      'Huwag mag-imbento ng pin number, wire color, o fuse rating; markahan bilang unverified lead ang partial records.',
      'I-check ang connector orientation (harness side vs ECU header) bago maglagay ng KL30/KL15 power.',
      'I-cross-check ang fuse ratings at relay pins sa tamang vehicle dataset sa Pinouts/Repair Guides.',
    ],
    skillMarkdown: `---
name: ecu-pinout-fuse-relay
version: 1.0.0
domain: ECU_PINOUT_FUSE
standard: Agent Skills v1
safety_gate: benchActionAuthorizationSystem
---

# ECU Pinout, Fuse & Relay Verification

## Preconditions & Safety Interlocks
1. **BLOCKED_UNVERIFIED_OEM_ENERGIZE**: Do not energize bench power on an unverified OEM vehicle profile lacking ECU part number & orientation confirmation.
2. **ZERO_FABRICATION_GATE**: Refuse to guess ECU pin numbers, wire colors, or factory voltage specs when authoritative records are missing.
3. **MARKET_APPLICABILITY_CHECK**: Guard against USDM vs ASEAN/PH harness mismatches (e.g., T6 Ranger/Everest vs US Ranger).

## Verification Checklist
1. Confirm exact vehicle identity (Make, Model, Year, Engine, Market) and ECU Part Number.
2. Verify connector cavity numbering orientation (wire side vs ECU header) before probing.
3. Inspect fuse assignment & relay control/load circuits with PSU OFF before live voltage checks.
4. Validate pin readings strictly against verified OEM / FuseBox / StartMyCar provenance.
`,
  },
  {
    id: 'pcb-driver-regulator',
    name: 'Automotive PCB Driver & Regulator Inspection',
    shortBadge: 'PCB Driver & LDO',
    domain: 'PCB_HARDWARE',
    version: '1.0.0',
    summaryEN:
      'Component-level ECU PCB diagnostic workflow for 5V LDO regulators, MOSFET/IGBT injector & coil drivers, TVS diodes, and current-limited bench power-up.',
    summaryTL:
      'Pagsusuri sa loob ng ECU PCB: 5V LDO regulator, MOSFET/IGBT injector/coil drivers, TVS diodes, at ligtas na current-limited power-up.',
    description:
      'Inspect automotive ECU circuit boards, decode SMD markings, check shorted rails cold, and clamp PSU current limit before controlled bench testing.',
    triggers: [
      'pcb',
      'board',
      'mosfet',
      'igbt',
      'driver',
      'regulator',
      'ldo',
      'tle',
      'bts',
      'tvs',
      'diode',
      'capacitor',
      'solder',
      'trace',
      'hotspot',
      'burn',
      'eeprom',
      'mcu',
      'smd',
      'scanner',
    ],
    keywordWeights: [
      { pattern: /\b(?:pcb|printed\s*circuit|smd|solder|trace|hotspot|eeprom|mcu)\b/i, weight: 3.6 },
      { pattern: /\b(?:mosfet|igbt|injector\s*driver|coil\s*driver|ldo|5v\s*regulator|tle\d+|bts\d+|tvs\s*diode)\b/i, weight: 3.4 },
      { pattern: /\b(?:bench\s*current\s*limit|diode\s*mode|shorted\s*rail|thermal)\b/i, weight: 2.5 },
    ],
    preferredTabs: ['PCB_SCANNER'],
    requiredInstruments: ['PCB Visual Scanner / Magnifier', 'DMM (OHMS / DIODE Cold Test)', 'Current-Limited Bench PSU (<= 2.5A)'],
    authoritativeStores: ['ECU PCB Components Catalog (SMD/Drivers)', 'MNA Thermal & Current Telemetry'],
    procedureGuidelinesEN: [
      'Keep Bench PSU OFF during visual inspection and cold OHMS/DIODE rail-to-ground shorts testing.',
      'Clamp Bench PSU current limit safely (<= 2.5A) before powering a suspected damaged ECU PCB.',
      'Verify 5V LDO regulator input (KL30/KL15) vs output (5.00V) before condemning MCU logic.',
      'Isolate suspect injector/ignition low-side drivers by checking drain-to-source continuity cold.',
    ],
    procedureGuidelinesTL: [
      'Panatilihing naka-OFF ang PSU habang nag-iinspeksyon ng PCB traces, thermal burns, at cold OHMS/DIODE shorts test.',
      'I-clamp ang Bench PSU current limit (<= 2.5A) bago mag-power up ng pinaghihinalaang sirang ECU board.',
      'I-check muna ang 5V LDO regulator input vs 5.00V output bago pagdudahan ang MCU.',
      'I-test ang MOSFET/IGBT driver drain-to-source continuity habang malamig at walang power ang board.',
    ],
    skillMarkdown: `---
name: pcb-driver-regulator
version: 1.0.0
domain: PCB_HARDWARE
standard: Agent Skills v1
safety_gate: benchActionAuthorizationSystem
---

# Automotive PCB Driver & Regulator Inspection

## Preconditions & Safety Interlocks
1. **BLOCKED_LIVE_CIRCUIT_OHMMETER**: Never measure PCB trace resistance or diode junction drops with Bench PSU energized.
2. **CURRENT_CLAMP_RECOMMENDATION**: Keep PSU current limit <= 2.5A on initial power-up of suspect ECU boards to prevent trace lifting.
3. **BLOCKED_OCP_FAULT_LATCHED**: If OCP trips on power-up, turn PSU OFF and re-check KL30/5V rails cold for shorted TVS/capacitors/drivers.

## Verification Checklist
1. De-energize PSU and perform visual PCB inspection for burnt drivers, lifted traces, or cracked solder joints.
2. Test KL30, KL15, and 5V LDO output rails to KL31 ground in OHMS/DIODE mode while PSU is OFF.
3. Set safe Bench PSU current limit (<= 2.5A) prior to controlled energization.
4. Verify 5V regulator stability and cross-reference SMD component markings in the PCB Scanner.
`,
  },
  {
    id: 'power-dist-lighting-harness',
    name: 'Power Distribution (KL30 / KL15 / KL31) & Lighting Harness',
    shortBadge: 'Power & Lighting',
    domain: 'POWER_LIGHTING',
    version: '1.0.0',
    summaryEN:
      'End-to-end vehicle electrical harness workflow covering KL30/KL15/KL31 rails, main/secondary fuses, relay contacts, headlights, brake/tail, turn/hazard, and horn circuits.',
    summaryTL:
      'Kumpletong pagsusuri ng KL30/KL15/KL31 power distribution, fuses, relays, headlight, tail/brake light, signal/hazard flasher, at horn circuit.',
    description:
      'Trace automotive power distribution, switch-to-relay control coils, load voltage drop, and overcurrent faults across the unified vehicle harness.',
    triggers: [
      'kl30',
      'kl15',
      'kl31',
      'power distribution',
      'headlight',
      'low beam',
      'high beam',
      'dimmer',
      'taillight',
      'tail light',
      'brake light',
      'stop lamp',
      'turn signal',
      'hazard',
      'flasher',
      'horn',
      'lighting',
      'harness',
      'battery',
      'ignition switch',
    ],
    keywordWeights: [
      { pattern: /\b(?:headlight|low\s*beam|high\s*beam|dimmer|taillight|tail\s*light|brake\s*light|turn\s*signal|hazard|flasher|horn|lighting\s*harness)\b/i, weight: 3.6 },
      { pattern: /\b(?:kl\s*30|kl\s*15|kl\s*31|power\s*distribution|ignition\s*switch|relay\s*contact|main\s*fuse)\b/i, weight: 3.2 },
      { pattern: /\b(?:battery\s*supply|ground\s*distribution|load\s*current)\b/i, weight: 2.4 },
    ],
    preferredTabs: ['BENCH_LAB', 'PINOUTS'],
    requiredInstruments: ['Digital Multimeter (V_DC Voltage Drop)', 'Bench PSU + Current Draw Readout', '3D Vehicle Harness Twin'],
    authoritativeStores: ['MNA Harness Topology', 'Universal Vehicle Harness Spec', 'FuseBox.info'],
    procedureGuidelinesEN: [
      'Never jumper +12V KL30/KL15 directly to KL31 ground; verify load resistance before energizing relays.',
      'Check battery KL30 constant supply, KL15 ignition feed, and KL31 chassis ground return first.',
      'Measure voltage drop across fuse holders, relay power contacts (30->87), and switch-to-ground control legs.',
      'Monitor live current draw against fuse & PSU current limit to catch shorted lamp/horn loads early.',
    ],
    procedureGuidelinesTL: [
      'Huwag direktang i-jumper ang +12V KL30/KL15 sa KL31 ground; i-check muna ang load resistance.',
      'Unahin ang KL30 constant battery supply, KL15 ignition feed, at KL31 chassis ground return.',
      'Sukatin ang voltage drop sa fuse, relay contacts (30->87), at control switch papuntang load.',
      'Bantayan ang current draw sa PSU para agad mahuli ang shorted bulb socket o horn coil bago mag-trip ang OCP.',
    ],
    skillMarkdown: `---
name: power-dist-lighting-harness
version: 1.0.0
domain: POWER_LIGHTING
standard: Agent Skills v1
safety_gate: benchActionAuthorizationSystem
---

# Power Distribution (KL30 / KL15 / KL31) & Lighting Harness

## Preconditions & Safety Interlocks
1. **BLOCKED_DIRECT_VBAT_TO_GND_SHORT**: Direct jumpers between KL30/KL15 (+12V) and KL31 ground are strictly prohibited.
2. **BLOCKED_OCP_FAULT_LATCHED**: Clear any shorted headlight, brake/tail, flasher, or horn load before re-enabling PSU output.
3. **BLOCKED_LIVE_CIRCUIT_OHMMETER**: Turn PSU OFF before testing fuse or harness coil continuity.

## Verification Checklist
1. Confirm KL30 constant battery rail, KL15 ignition switch feed, and KL31 chassis ground return.
2. Verify main/secondary fuse continuity (PSU OFF) and relay coil activation click/current.
3. Measure voltage drop across relay contacts (30 to 87) and active load (headlight, brake/tail, signal, horn).
4. Confirm total harness current draw stays stable within PSU current limit without OCP trip.
`,
  },
] as const;

export function getDiagnosticSkillById(
  skillId: DiagnosticSkillId
): DiagnosticSkillDefinition | undefined {
  return AUTOMOTIVE_DIAGNOSTIC_SKILLS.find((s) => s.id === skillId);
}

export interface SelectDiagnosticSkillInput {
  query: string;
  telemetry?: Partial<BenchTelemetry>;
  activeTab?: string;
  pinnedSkillId?: DiagnosticSkillId | null;
}

export interface SelectedDiagnosticSkillMatch {
  skill: DiagnosticSkillDefinition;
  confidence: number;
  reason: string;
  isManualPinned: boolean;
}

export function selectDiagnosticSkillForQuery(
  input: SelectDiagnosticSkillInput
): SelectedDiagnosticSkillMatch {
  if (input.pinnedSkillId) {
    const pinned = getDiagnosticSkillById(input.pinnedSkillId);
    if (pinned) {
      return {
        skill: pinned,
        confidence: 1.0,
        reason: `Pinned manually by technician (${pinned.shortBadge})`,
        isManualPinned: true,
      };
    }
  }

  const q = (input.query || '').trim().toLowerCase();
  const scores = new Map<DiagnosticSkillId, { score: number; matchedSignals: string[] }>();
  for (const s of AUTOMOTIVE_DIAGNOSTIC_SKILLS) {
    scores.set(s.id, { score: 0, matchedSignals: [] });
  }

  // 1. Query pattern scoring
  for (const skill of AUTOMOTIVE_DIAGNOSTIC_SKILLS) {
    const entry = scores.get(skill.id)!;
    for (const rule of skill.keywordWeights) {
      const m = q.match(rule.pattern);
      if (m) {
        entry.score += rule.weight;
        entry.matchedSignals.push(m[0]);
      }
    }
  }

  // 2. Live telemetry & active tab context nudges
  const tab = (input.activeTab || '').toUpperCase();
  if (tab === 'OSCILLOSCOPE') {
    const e = scores.get('oscilloscope-ckp-cmp-can')!;
    e.score += 0.9;
    e.matchedSignals.push('Oscilloscope view');
  } else if (tab === 'PCB_SCANNER') {
    const e = scores.get('pcb-driver-regulator')!;
    e.score += 0.9;
    e.matchedSignals.push('PCB Scanner view');
  } else if (tab === 'PINOUTS') {
    const e = scores.get('ecu-pinout-fuse-relay')!;
    e.score += 0.7;
    e.matchedSignals.push('Pinouts view');
  }

  const dmmMode = (input.telemetry?.dmm?.mode || '').toUpperCase();
  if (dmmMode === 'RESISTANCE' || dmmMode === 'CONTINUITY') {
    scores.get('mna-circuit-voltage-drop')!.score += 0.5;
  } else if (dmmMode === 'DIODE') {
    scores.get('pcb-driver-regulator')!.score += 0.5;
  } else if (dmmMode === 'FREQUENCY') {
    scores.get('oscilloscope-ckp-cmp-can')!.score += 0.6;
  }

  if (input.telemetry?.activeDtcs?.some((d) => /^U0|^P0335|^P0340/i.test(d.code))) {
    const e = scores.get('oscilloscope-ckp-cmp-can')!;
    e.score += 1.1;
    e.matchedSignals.push('Active signal/CAN DTC');
  }
  if (input.telemetry?.activeDtcs?.some((d) => /^P0122|^P0123|^P0642|^P0643/i.test(d.code))) {
    const e = scores.get('mna-circuit-voltage-drop')!;
    e.score += 1.0;
    e.matchedSignals.push('Active VREF/TPS DTC');
  }
  if (input.telemetry?.isOcpTripped || (input.telemetry?.activeFaults?.length ?? 0) > 0) {
    scores.get('mna-circuit-voltage-drop')!.score += 0.55;
  }

  let bestSkill = AUTOMOTIVE_DIAGNOSTIC_SKILLS[0];
  let bestScore = -1;
  let bestSignals: string[] = [];

  for (const skill of AUTOMOTIVE_DIAGNOSTIC_SKILLS) {
    const entry = scores.get(skill.id)!;
    if (entry.score > bestScore) {
      bestScore = entry.score;
      bestSkill = skill;
      bestSignals = entry.matchedSignals;
    }
  }

  const confidence =
    bestScore <= 0
      ? 0.62
      : Number(Math.min(0.98, 0.65 + bestScore * 0.08).toFixed(2));

  const reason =
    bestSignals.length > 0
      ? `Matched signals: ${Array.from(new Set(bestSignals)).slice(0, 3).join(', ')}`
      : `Defaulted to ${bestSkill.shortBadge} from active bench state`;

  return {
    skill: bestSkill,
    confidence,
    reason,
    isManualPinned: false,
  };
}

export function evaluateSkillSafetyInterlocks(params: {
  skillId: DiagnosticSkillId;
  telemetry?: Partial<BenchTelemetry>;
  requiresEcuId?: boolean;
}): DiagnosticSkillSafetyInterlock[] {
  const { telemetry, skillId, requiresEcuId } = params;
  const interlocks: DiagnosticSkillSafetyInterlock[] = [];

  const psuOn = Boolean(telemetry?.psuEnabled);
  const psuVolts = telemetry?.psuVoltageSetting ?? 0;
  const psuLimit = telemetry?.psuCurrentLimitAmps ?? 3.0;
  const ocpTripped = Boolean(telemetry?.isOcpTripped);
  const dmmMode = String(telemetry?.dmm?.mode || 'V_DC').toUpperCase();
  const isOhmsOrContOrDiode =
    dmmMode === 'RESISTANCE' || dmmMode === 'CONTINUITY' || dmmMode === 'DIODE' || dmmMode === 'OHMS';
  const solverUnresolved =
    telemetry?.solverStatus === 'UNRESOLVED' ||
    telemetry?.solverStatus === 'UNSTABLE' ||
    telemetry?.solverStatus === 'NON_FINITE';

  // 1. Live-circuit ohmmeter / continuity block (matches benchActionAuthorizationSystem rule #5)
  if (psuOn && isOhmsOrContOrDiode) {
    interlocks.push({
      id: 'interlock-live-ohmmeter',
      severity: 'BLOCK',
      reasonCode: 'BLOCKED_LIVE_CIRCUIT_OHMMETER',
      triggered: true,
      messageEN: `Safety Block: PSU is ON (${psuVolts.toFixed(1)}V) while DMM is in ${dmmMode} mode. Switch PSU OFF before measuring resistance/continuity.`,
      messageTL: `Safety Block: Naka-ON ang PSU (${psuVolts.toFixed(1)}V) habang naka-${dmmMode} mode ang DMM. I-OFF muna ang PSU bago magsukat ng resistance o continuity.`,
    });
  }

  // 2. Active OCP trip lockout (matches rule #6)
  if (ocpTripped) {
    interlocks.push({
      id: 'interlock-ocp-latched',
      severity: 'BLOCK',
      reasonCode: 'BLOCKED_OCP_FAULT_LATCHED',
      triggered: true,
      messageEN:
        'Safety Block: Over-Current Protection (OCP) is tripped. Isolate and remove the short-to-ground before re-energizing or raising current limit.',
      messageTL:
        'Safety Block: Naka-trip ang Over-Current Protection (OCP). Alisin muna ang short-to-ground bago i-ON ulit ang PSU o itaas ang current limit.',
    });
  }

  // 3. 5V VREF overvoltage guard (matches rule #2)
  const selectedPinId = String(telemetry?.selectedPin?.id || '').toLowerCase();
  const selectedPinLabel = String(telemetry?.selectedPin?.label || '').toLowerCase();
  const touchingVref =
    selectedPinId === 'ecu-pin-5' ||
    selectedPinLabel.includes('vref') ||
    selectedPinLabel.includes('5v');
  if (psuOn && touchingVref && psuVolts > 5.5) {
    interlocks.push({
      id: 'interlock-vref-overvoltage',
      severity: 'CAUTION',
      reasonCode: 'BLOCKED_5V_REF_OVERVOLTAGE',
      triggered: true,
      messageEN: `5V VREF Guard: Selected ${telemetry?.selectedPin?.label || 'Pin 5 (VREF_5V)'} is a 5V rail while PSU is at ${psuVolts.toFixed(1)}V. Never feed >5.5V directly into VREF.`,
      messageTL: `5V VREF Guard: Ang ${telemetry?.selectedPin?.label || 'Pin 5 (VREF_5V)'} ay 5V rail lang habang ${psuVolts.toFixed(1)}V ang PSU. Bawal mag-direct jumper ng >5.5V sa VREF.`,
    });
  }

  // 4. Unresolved MNA node / floating ground caution
  if (solverUnresolved) {
    interlocks.push({
      id: 'interlock-unresolved-mna',
      severity: 'CAUTION',
      reasonCode: 'UNRESOLVED_MNA_NODES',
      triggered: true,
      messageEN: `MNA Solver Warning (${telemetry?.solverStatus}): Floating node or missing KL31/SGND reference detected. Readings remain UNRESOLVED until ground continuity is restored.`,
      messageTL: `Babala sa MNA Solver (${telemetry?.solverStatus}): May floating node o nawawalang KL31/SGND ground. Mananatiling UNRESOLVED ang reading hanggang maibalik ang ground.`,
    });
  }

  // 5. Skill-specific safety interlocks
  if (skillId === 'ecu-pinout-fuse-relay' && requiresEcuId) {
    interlocks.push({
      id: 'interlock-unverified-oem-ecu',
      severity: 'BLOCK',
      reasonCode: 'BLOCKED_UNVERIFIED_OEM_ENERGIZE',
      triggered: true,
      messageEN:
        'OEM Zero-Guessing Gate: Exact vehicle year/engine and ECU part number are required before energizing or confirming OEM cavity assignments.',
      messageTL:
        'OEM Zero-Guessing Gate: Kailangan muna ng eksaktong sasakyan/taon/makina at ECU part number bago mag-energize o magkumpirma ng OEM pinout.',
    });
  }

  if (skillId === 'pcb-driver-regulator' && psuOn && psuLimit > 3.5) {
    interlocks.push({
      id: 'interlock-pcb-current-clamp',
      severity: 'CAUTION',
      reasonCode: 'PCB_CURRENT_CLAMP_RECOMMENDED',
      triggered: true,
      messageEN: `PCB Protection Advisory: Current limit is ${psuLimit.toFixed(1)}A. Clamp PSU current <= 2.5A when testing damaged ECU PCB rails.`,
      messageTL: `Babala sa PCB: Ang current limit ay ${psuLimit.toFixed(1)}A. I-clamp muna sa <= 2.5A kapag nagte-test ng pinaghihinalaang sirang ECU board.`,
    });
  }

  if (skillId === 'power-dist-lighting-harness' && (telemetry?.activeFaults?.some((f) => f.faultType === 'SHORT_TO_GND') ?? false)) {
    interlocks.push({
      id: 'interlock-harness-dead-short',
      severity: 'CAUTION',
      reasonCode: 'BLOCKED_DIRECT_VBAT_TO_GND_SHORT',
      triggered: true,
      messageEN:
        'Harness Short Advisory: Active SHORT_TO_GND fault detected on bench harness. Clear load short before closing KL30/KL15 relay contacts.',
      messageTL:
        'Babala sa Harness: May aktibong SHORT_TO_GND fault sa harness. Alisin muna ang short bago isara ang KL30/KL15 relay contacts.',
    });
  }

  return interlocks;
}

function resolveStepStatus(
  manualChecked: boolean,
  autoStatus: DiagnosticSkillStepStatus
): DiagnosticSkillStepStatus {
  if (autoStatus === 'BLOCKED') return 'BLOCKED';
  if (autoStatus === 'VERIFIED' || manualChecked) return 'VERIFIED';
  return autoStatus;
}

export interface EvaluateSkillChecklistInput {
  skillId: DiagnosticSkillId;
  telemetry?: Partial<BenchTelemetry>;
  lang?: BilingualLang;
  requiresEcuId?: boolean;
  manualCompletedStepIds?: string[] | Set<string>;
  isManualPinned?: boolean;
  matchConfidence?: number;
  matchReason?: string;
}

export function evaluateSkillChecklistWithTelemetry(
  input: EvaluateSkillChecklistInput
): DiagnosticSkillEvaluation {
  const skill = getDiagnosticSkillById(input.skillId) ?? AUTOMOTIVE_DIAGNOSTIC_SKILLS[0];
  const lang: BilingualLang = input.lang ?? 'EN';
  const telemetry = input.telemetry;
  const manualSet =
    input.manualCompletedStepIds instanceof Set
      ? input.manualCompletedStepIds
      : new Set(input.manualCompletedStepIds ?? []);

  const safetyInterlocks = evaluateSkillSafetyInterlocks({
    skillId: skill.id,
    telemetry,
    requiresEcuId: input.requiresEcuId,
  });

  const psuOn = Boolean(telemetry?.psuEnabled);
  const psuVolts = telemetry?.psuVoltageSetting ?? 0;
  const psuLimit = telemetry?.psuCurrentLimitAmps ?? 3.0;
  const psuDraw = telemetry?.psuCurrentDrawAmps ?? 0;
  const ocpTripped = Boolean(telemetry?.isOcpTripped);
  const dmmPowered = Boolean(telemetry?.dmm?.isPowered);
  const dmmMode = String(telemetry?.dmm?.mode || 'V_DC').toUpperCase();
  const dmmReading = telemetry?.dmm?.displayReading ? `${telemetry.dmm.displayReading} ${telemetry.dmm.unit || ''}`.trim() : 'No reading';
  const redLabel = telemetry?.dmm?.redProbeLabel || 'Unattached';
  const blackLabel = telemetry?.dmm?.blackProbeLabel || 'Unattached';
  const solverValid = telemetry?.solverStatus ? telemetry.solverStatus === 'VALID' : true;
  const activeFaultCount = telemetry?.activeFaults?.length ?? 0;
  const activeDtcList = telemetry?.activeDtcs?.map((d) => d.code) ?? [];

  const liveBlockLiveOhm = safetyInterlocks.some((i) => i.reasonCode === 'BLOCKED_LIVE_CIRCUIT_OHMMETER');
  const liveOcpBlock = safetyInterlocks.some((i) => i.reasonCode === 'BLOCKED_OCP_FAULT_LATCHED');

  let checklist: DiagnosticSkillChecklistItem[] = [];

  if (skill.id === 'mna-circuit-voltage-drop') {
    const isColdCheck = dmmMode === 'RESISTANCE' || dmmMode === 'CONTINUITY';
    const step1Auto: DiagnosticSkillStepStatus = liveBlockLiveOhm || liveOcpBlock
      ? 'BLOCKED'
      : isColdCheck && !psuOn
        ? 'VERIFIED'
        : psuOn && !ocpTripped && psuVolts >= 11.5 && psuVolts <= 15.0
          ? 'VERIFIED'
          : 'PENDING';

    const groundAttached = /gnd|ground|kl31|sgnd/i.test(blackLabel);
    const step2Auto: DiagnosticSkillStepStatus = !solverValid
      ? 'CAUTION'
      : dmmPowered && groundAttached && dmmMode === 'V_DC'
        ? 'VERIFIED'
        : 'PENDING';

    const vrefReading = telemetry?.selectedPin?.id === 'ecu-pin-5' ? telemetry?.selectedPin?.measuredVoltage : null;
    const step3Auto: DiagnosticSkillStepStatus =
      typeof vrefReading === 'number' && vrefReading >= 4.85 && vrefReading <= 5.15 && solverValid
        ? 'VERIFIED'
        : !solverValid
          ? 'CAUTION'
          : 'PENDING';

    const step4Auto: DiagnosticSkillStepStatus =
      dmmPowered && (activeFaultCount > 0 || activeDtcList.length > 0) && solverValid
        ? 'VERIFIED'
        : 'PENDING';

    checklist = [
      {
        id: `${skill.id}-step-1`,
        stepNumber: 1,
        titleEN: 'Verify Safe Bench Power State',
        titleTL: 'Kumpirmahin ang Ligtas na Power State',
        detailEN: 'PSU OFF before OHMS/Continuity; or stable 12.6V PSU ON without OCP trip for voltage checks.',
        detailTL: 'I-OFF ang PSU bago mag-OHMS/Continuity; o i-ON sa 12.6V nang walang OCP trip para sa voltage test.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-1`), step1Auto),
        telemetryEvidence: `PSU ${psuOn ? `ON ${psuVolts.toFixed(1)}V` : 'OFF'} · DMM ${dmmMode}${ocpTripped ? ' · OCP TRIP' : ''}`,
        safetyReasonCode: liveBlockLiveOhm
          ? 'BLOCKED_LIVE_CIRCUIT_OHMMETER'
          : liveOcpBlock
            ? 'BLOCKED_OCP_FAULT_LATCHED'
            : undefined,
        actionPrompt: 'Diagnose my current bench',
        actionTab: 'BENCH_LAB',
        benchActionCommand: psuOn && isColdCheck ? 'Turn power supply off' : undefined,
      },
      {
        id: `${skill.id}-step-2`,
        stepNumber: 2,
        titleEN: 'Reference KL31 / SGND Ground Offset',
        titleTL: 'I-check ang KL31 / SGND Ground Return',
        detailEN: 'Place Black probe on KL31 Chassis GND or SGND and confirm offset < 0.10V.',
        detailTL: 'Ilagay ang Black probe sa KL31 Chassis GND o SGND at tiyaking mababa sa 0.10V ang drop.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-2`), step2Auto),
        telemetryEvidence: `Black: ${blackLabel} · Solver: ${telemetry?.solverStatus || 'VALID'}`,
        actionPrompt: 'Attach black probe to ground',
        actionTab: 'BENCH_LAB',
        benchActionCommand: 'Attach black probe to ground',
      },
      {
        id: `${skill.id}-step-3`,
        stepNumber: 3,
        titleEN: 'Confirm 5V VREF Rail Regulation',
        titleTL: 'I-verify ang 5V VREF Regulated Rail',
        detailEN: 'Measure Pin 5 (VREF_5V) between 4.90V and 5.10V DC; never exceed 5.5V.',
        detailTL: 'Sukatin ang Pin 5 (VREF_5V) sa 4.90V–5.10V DC; bawal lumampas sa 5.5V.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-3`), step3Auto),
        telemetryEvidence:
          typeof vrefReading === 'number'
            ? `VREF_5V = ${vrefReading.toFixed(2)}V`
            : `DMM: ${redLabel} (${dmmReading})`,
        actionPrompt: 'How do I check 5V VREF on Pin 5?',
        actionTab: 'BENCH_LAB',
      },
      {
        id: `${skill.id}-step-4`,
        stepNumber: 4,
        titleEN: 'Isolate Branch Fault or Voltage Drop',
        titleTL: 'I-isolate ang Fault o Voltage Drop',
        detailEN: 'Probe suspect sensor/actuator pin and match voltage/resistance against MNA branch state.',
        detailTL: 'I-probe ang pinaghihinalaang pin at ihambing sa MNA branch reading at active DTCs.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-4`), step4Auto),
        telemetryEvidence: `DMM = ${dmmReading} · Faults: ${activeFaultCount} · DTCs: ${activeDtcList.join(', ') || 'None'}`,
        actionPrompt: activeDtcList[0] ? `Diagnose ${activeDtcList[0]}` : 'Diagnose my current bench',
        actionTab: 'BENCH_LAB',
      },
    ];
  } else if (skill.id === 'oscilloscope-ckp-cmp-can') {
    const isColdOhms = dmmMode === 'RESISTANCE' || dmmMode === 'CONTINUITY';
    const step1Auto: DiagnosticSkillStepStatus = liveBlockLiveOhm
      ? 'BLOCKED'
      : !psuOn && isColdOhms
        ? 'VERIFIED'
        : dmmPowered && /gnd|kl31|sgnd/i.test(blackLabel)
          ? 'VERIFIED'
          : 'PENDING';
    const step2Auto: DiagnosticSkillStepStatus = liveOcpBlock
      ? 'BLOCKED'
      : psuOn && !ocpTripped && solverValid
        ? 'VERIFIED'
        : 'PENDING';
    const step3Auto: DiagnosticSkillStepStatus =
      psuOn && solverValid && (/can|ckp|cmp|inj/i.test(redLabel) || dmmMode === 'FREQUENCY')
        ? 'VERIFIED'
        : 'PENDING';
    const step4Auto: DiagnosticSkillStepStatus =
      activeDtcList.some((c) => /^U0|^P0335|^P0340/i.test(c)) && psuOn ? 'CAUTION' : 'PENDING';

    checklist = [
      {
        id: `${skill.id}-step-1`,
        stepNumber: 1,
        titleEN: 'Cold 60Ω CAN Check / Scope Ground Reference',
        titleTL: 'Cold 60Ω CAN Check / Scope Ground Reference',
        detailEN: 'With PSU OFF, verify ~60Ω across Pin 13/14 CAN_H–CAN_L; anchor scope ground to KL31.',
        detailTL: 'Habang naka-OFF ang PSU, i-verify ang ~60Ω sa Pin 13/14 at ikabit ang ground sa KL31.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-1`), step1Auto),
        telemetryEvidence: `PSU ${psuOn ? 'ON' : 'OFF'} · DMM ${dmmMode} (${dmmReading})`,
        safetyReasonCode: liveBlockLiveOhm ? 'BLOCKED_LIVE_CIRCUIT_OHMMETER' : undefined,
        actionPrompt: 'How to test CAN Bus 60 Ohm?',
        actionTab: 'OSCILLOSCOPE',
      },
      {
        id: `${skill.id}-step-2`,
        stepNumber: 2,
        titleEN: 'Verify Active PSU & RPM Signal Sync',
        titleTL: 'I-verify ang Live PSU at RPM Sync',
        detailEN: 'Confirm PSU is ON without OCP trip so CKP/CMP/Injector traces synchronize.',
        detailTL: 'Siguraduhing naka-ON ang PSU at walang OCP trip para mag-sync ang CKP/CMP/Injector traces.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-2`), step2Auto),
        telemetryEvidence: `PSU ${psuOn ? `${psuVolts.toFixed(1)}V / ${psuDraw.toFixed(2)}A` : 'OFF'}`,
        safetyReasonCode: liveOcpBlock ? 'BLOCKED_OCP_FAULT_LATCHED' : undefined,
        actionPrompt: 'Open oscilloscope',
        actionTab: 'OSCILLOSCOPE',
      },
      {
        id: `${skill.id}-step-3`,
        stepNumber: 3,
        titleEN: 'Inspect Waveform Amplitude & Symmetry',
        titleTL: 'Suriin ang Waveform Amplitude at Symmetry',
        detailEN: 'Confirm CAN_H (2.5V–3.5V) vs CAN_L (2.5V–1.5V) mirror or injector flyback (>= 55V).',
        detailTL: 'Tingnan ang CAN_H/CAN_L mirror symmetry o injector inductive flyback spike (>= 55V).',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-3`), step3Auto),
        telemetryEvidence: `Red: ${redLabel} · Reading: ${dmmReading}`,
        actionPrompt: 'Compare CKP and CMP waveform sync',
        actionTab: 'OSCILLOSCOPE',
      },
      {
        id: `${skill.id}-step-4`,
        stepNumber: 4,
        titleEN: 'Cross-Check OEM Reference Waveforms',
        titleTL: 'Ihambing sa OEM Reference Waveforms',
        detailEN: 'Validate trace against 118+ OEM reference guides (labeled SIMULATED vs physical scope).',
        detailTL: 'Ihambing sa OEM Oscilloscope library (tandaan ang SIMULATED vs physical scope capture).',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-4`), step4Auto),
        telemetryEvidence: `DTCs: ${activeDtcList.join(', ') || 'None'}`,
        actionTab: 'OSCILLOSCOPE',
      },
    ];
  } else if (skill.id === 'ecu-pinout-fuse-relay') {
    const hasVehicleAndEcu = Boolean(
      telemetry?.vehicleLabel && telemetry?.ecuProfileLabel && !input.requiresEcuId
    );
    const step1Auto: DiagnosticSkillStepStatus = input.requiresEcuId
      ? 'BLOCKED'
      : hasVehicleAndEcu
        ? 'VERIFIED'
        : 'PENDING';
    const step2Auto: DiagnosticSkillStepStatus = input.requiresEcuId
      ? 'BLOCKED'
      : telemetry?.selectedPin
        ? 'VERIFIED'
        : 'PENDING';
    const step3Auto: DiagnosticSkillStepStatus = liveBlockLiveOhm
      ? 'BLOCKED'
      : !psuOn && (dmmMode === 'RESISTANCE' || dmmMode === 'CONTINUITY')
        ? 'VERIFIED'
        : 'PENDING';
    const step4Auto: DiagnosticSkillStepStatus =
      !input.requiresEcuId && dmmPowered && telemetry?.selectedPin ? 'VERIFIED' : 'PENDING';

    checklist = [
      {
        id: `${skill.id}-step-1`,
        stepNumber: 1,
        titleEN: 'Confirm Vehicle, Market & ECU Part Number',
        titleTL: 'Kumpirmahin ang Sasakyan, Market at ECU Part#',
        detailEN: 'Verify exact Make/Model/Year/Engine and ECU Part Number before reading pin specifications.',
        detailTL: 'I-verify muna ang eksaktong Make/Model/Year/Engine at ECU Part Number bago mag-pin check.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-1`), step1Auto),
        telemetryEvidence: `${telemetry?.vehicleLabel || 'Unselected'} · ${telemetry?.ecuProfileLabel || 'No ECU'}`,
        safetyReasonCode: input.requiresEcuId ? 'BLOCKED_UNVERIFIED_OEM_ENERGIZE' : undefined,
        actionTab: 'PINOUTS',
      },
      {
        id: `${skill.id}-step-2`,
        stepNumber: 2,
        titleEN: 'Verify Connector Orientation & Cavity Map',
        titleTL: 'I-verify ang Connector Orientation at Cavity Map',
        detailEN: 'Confirm wire-harness view vs ECU header view before probing or energizing pins.',
        detailTL: 'Tiyakin ang tama at eksaktong pin numbering direction bago mag-probe o mag-energize.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-2`), step2Auto),
        telemetryEvidence: telemetry?.selectedPin
          ? `Pin ${telemetry.selectedPin.pinNumber} (${telemetry.selectedPin.label})`
          : 'No pin selected',
        actionTab: 'PINOUTS',
      },
      {
        id: `${skill.id}-step-3`,
        stepNumber: 3,
        titleEN: 'Inspect Upstream Fuse & Relay Feed (Cold)',
        titleTL: 'I-check ang Fuse at Relay Feed (PSU OFF)',
        detailEN: 'Check fuse continuity and relay coil ohms with PSU OFF before energized voltage testing.',
        detailTL: 'Sukatin ang fuse continuity at relay coil ohms habang naka-OFF ang PSU.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-3`), step3Auto),
        telemetryEvidence: `PSU ${psuOn ? 'ON' : 'OFF'} · DMM ${dmmMode}`,
        safetyReasonCode: liveBlockLiveOhm ? 'BLOCKED_LIVE_CIRCUIT_OHMMETER' : undefined,
        actionTab: 'REPAIR_GUIDE',
      },
      {
        id: `${skill.id}-step-4`,
        stepNumber: 4,
        titleEN: 'Match Pin Values to Authoritative Records',
        titleTL: 'Ihambing ang Pin Reading sa Verified OEM DB',
        detailEN: 'Compare live measurement strictly against verified OEM, FuseBox, or StartMyCar records.',
        detailTL: 'Ihambing ang reading sa verified OEM, FuseBox, o StartMyCar dataset (walang hula).',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-4`), step4Auto),
        telemetryEvidence: `DMM = ${dmmReading} on ${redLabel}`,
        actionTab: 'PINOUTS',
      },
    ];
  } else if (skill.id === 'pcb-driver-regulator') {
    const coldOk = !psuOn && (dmmMode === 'RESISTANCE' || dmmMode === 'CONTINUITY' || dmmMode === 'DIODE');
    const step1Auto: DiagnosticSkillStepStatus = !psuOn ? 'VERIFIED' : 'PENDING';
    const step2Auto: DiagnosticSkillStepStatus = liveBlockLiveOhm
      ? 'BLOCKED'
      : coldOk && dmmPowered
        ? 'VERIFIED'
        : 'PENDING';
    const step3Auto: DiagnosticSkillStepStatus = liveOcpBlock
      ? 'BLOCKED'
      : psuLimit <= 2.5
        ? 'VERIFIED'
        : 'CAUTION';
    const step4Auto: DiagnosticSkillStepStatus =
      psuOn && !ocpTripped && psuLimit <= 3.0 && solverValid ? 'VERIFIED' : 'PENDING';

    checklist = [
      {
        id: `${skill.id}-step-1`,
        stepNumber: 1,
        titleEN: 'De-Energize & Visual Hotspot Inspection',
        titleTL: 'I-OFF ang PSU at Visual PCB Inspection',
        detailEN: 'Turn PSU OFF and inspect SMD MOSFET/IGBT drivers, TVS diodes, and electrolytic caps.',
        detailTL: 'Patayin ang PSU at inspeksyunin ang SMD MOSFET/IGBT drivers, TVS diodes, at solder joints.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-1`), step1Auto),
        telemetryEvidence: `PSU ${psuOn ? `ON ${psuVolts.toFixed(1)}V` : 'OFF (Safe)'}`,
        actionTab: 'PCB_SCANNER',
      },
      {
        id: `${skill.id}-step-2`,
        stepNumber: 2,
        titleEN: 'Cold Rail & Driver Shorts Check (OHMS/DIODE)',
        titleTL: 'Cold Rail at Driver Shorts Check (OHMS/DIODE)',
        detailEN: 'Measure KL30-to-KL31 and 5V LDO-to-ground resistance/diode drop with PSU OFF.',
        detailTL: 'Sukatin ang KL30-to-KL31 at 5V LDO-to-ground habang naka-OFF ang PSU.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-2`), step2Auto),
        telemetryEvidence: `DMM ${dmmMode} · ${dmmReading}`,
        safetyReasonCode: liveBlockLiveOhm ? 'BLOCKED_LIVE_CIRCUIT_OHMMETER' : undefined,
        actionTab: 'PCB_SCANNER',
      },
      {
        id: `${skill.id}-step-3`,
        stepNumber: 3,
        titleEN: 'Clamp Bench PSU Current Limit (<= 2.5A)',
        titleTL: 'I-clamp ang PSU Current Limit (<= 2.5A)',
        detailEN: 'Limit bench current before power-up so shorted PCB traces or LDOs do not burn.',
        detailTL: 'Limitahan ang bench current sa <= 2.5A bago i-ON ang board para hindi masunog ang traces.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-3`), step3Auto),
        telemetryEvidence: `Current Limit = ${psuLimit.toFixed(1)}A${ocpTripped ? ' · OCP TRIP' : ''}`,
        safetyReasonCode: liveOcpBlock ? 'BLOCKED_OCP_FAULT_LATCHED' : undefined,
        actionTab: 'BENCH_LAB',
      },
      {
        id: `${skill.id}-step-4`,
        stepNumber: 4,
        titleEN: 'Verify 5V LDO & Decode PCB Component Specs',
        titleTL: 'I-verify ang 5V LDO at PCB Component Specs',
        detailEN: 'Confirm 5.00V LDO output and decode part markings in the ECU PCB Component Scanner.',
        detailTL: 'Kumpirmahin ang 5.00V LDO output at i-decode ang SMD markings sa PCB Scanner.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-4`), step4Auto),
        telemetryEvidence: `Draw = ${psuDraw.toFixed(2)}A · Solver ${telemetry?.solverStatus || 'VALID'}`,
        actionTab: 'PCB_SCANNER',
      },
    ];
  } else {
    // power-dist-lighting-harness
    const hasShortFault = Boolean(telemetry?.activeFaults?.some((f) => f.faultType === 'SHORT_TO_GND'));
    const step1Auto: DiagnosticSkillStepStatus =
      psuOn && !ocpTripped && psuVolts >= 11.8 && solverValid ? 'VERIFIED' : !solverValid ? 'CAUTION' : 'PENDING';
    const step2Auto: DiagnosticSkillStepStatus = liveBlockLiveOhm
      ? 'BLOCKED'
      : (!psuOn && (dmmMode === 'CONTINUITY' || dmmMode === 'RESISTANCE')) || (psuOn && !ocpTripped)
        ? 'VERIFIED'
        : 'PENDING';
    const step3Auto: DiagnosticSkillStepStatus =
      dmmPowered && dmmMode === 'V_DC' && psuOn ? 'VERIFIED' : 'PENDING';
    const step4Auto: DiagnosticSkillStepStatus = liveOcpBlock || hasShortFault
      ? 'BLOCKED'
      : psuOn && !ocpTripped && psuDraw <= psuLimit
        ? 'VERIFIED'
        : 'PENDING';

    checklist = [
      {
        id: `${skill.id}-step-1`,
        stepNumber: 1,
        titleEN: 'Verify KL30, KL15 & KL31 Supply Integrity',
        titleTL: 'I-check ang KL30, KL15 at KL31 Supply Rails',
        detailEN: 'Confirm constant battery KL30, ignition-switched KL15, and solid KL31 chassis ground.',
        detailTL: 'Kumpirmahin ang KL30 battery rail, KL15 ignition feed, at KL31 chassis ground.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-1`), step1Auto),
        telemetryEvidence: `PSU ${psuOn ? `${psuVolts.toFixed(1)}V` : 'OFF'} · Solver ${telemetry?.solverStatus || 'VALID'}`,
        actionTab: 'BENCH_LAB',
      },
      {
        id: `${skill.id}-step-2`,
        stepNumber: 2,
        titleEN: 'Check Main/Secondary Fuses & Relay Coils',
        titleTL: 'I-check ang Fuses at Relay Coil Circuits',
        detailEN: 'Test fuse continuity with PSU OFF, then verify relay coil energization.',
        detailTL: 'I-check ang fuse continuity habang OFF ang PSU, tapos i-verify ang relay coil.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-2`), step2Auto),
        telemetryEvidence: `DMM ${dmmMode} · ${dmmReading}`,
        safetyReasonCode: liveBlockLiveOhm ? 'BLOCKED_LIVE_CIRCUIT_OHMMETER' : undefined,
        actionTab: 'PINOUTS',
      },
      {
        id: `${skill.id}-step-3`,
        stepNumber: 3,
        titleEN: 'Measure Switch & Load Voltage Drop (V_DC)',
        titleTL: 'Sukatin ang Voltage Drop sa Switch at Load',
        detailEN: 'Measure across relay contacts (30→87) and headlight, tail/brake, signal, or horn load.',
        detailTL: 'Sukatin ang voltage drop sa relay contacts (30→87) at headlight, brake, flasher, o horn.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-3`), step3Auto),
        telemetryEvidence: `Red: ${redLabel} · Black: ${blackLabel} (${dmmReading})`,
        actionTab: 'BENCH_LAB',
      },
      {
        id: `${skill.id}-step-4`,
        stepNumber: 4,
        titleEN: 'Verify Safe Load Current Draw (No Short/OCP)',
        titleTL: 'Tiyaking Ligtas ang Load Current (Walang Short)',
        detailEN: 'Ensure harness current remains within PSU/fuse limit and clear any SHORT_TO_GND fault.',
        detailTL: 'Siguraduhing hindi lalagpas sa current limit at walang aktibong SHORT_TO_GND fault.',
        status: resolveStepStatus(manualSet.has(`${skill.id}-step-4`), step4Auto),
        telemetryEvidence: `Draw ${psuDraw.toFixed(2)}A / ${psuLimit.toFixed(1)}A · Faults: ${activeFaultCount}`,
        safetyReasonCode: liveOcpBlock ? 'BLOCKED_OCP_FAULT_LATCHED' : hasShortFault ? 'BLOCKED_DIRECT_VBAT_TO_GND_SHORT' : undefined,
        actionTab: 'BENCH_LAB',
      },
    ];
  }

  const verifiedCount = checklist.filter((c) => c.status === 'VERIFIED').length;
  const hasBlockingInterlock = safetyInterlocks.some((i) => i.triggered && i.severity === 'BLOCK');

  return {
    skillId: skill.id,
    name: skill.name,
    shortBadge: skill.shortBadge,
    domain: skill.domain,
    version: skill.version,
    summaryEN: lang === 'EN' ? skill.summaryEN : skill.summaryEN,
    summaryTL: skill.summaryTL,
    matchConfidence: input.matchConfidence ?? 0.9,
    matchReason: input.matchReason ?? `Selected ${skill.shortBadge}`,
    isManualPinned: Boolean(input.isManualPinned),
    requiredInstruments: [...skill.requiredInstruments],
    authoritativeStores: [...skill.authoritativeStores],
    safetyInterlocks,
    hasBlockingInterlock,
    checklist,
    verifiedCount,
    totalSteps: checklist.length,
    skillMarkdown: skill.skillMarkdown,
  };
}

export function selectAndEvaluateDiagnosticSkill(params: {
  query: string;
  telemetry?: Partial<BenchTelemetry>;
  lang?: BilingualLang;
  activeTab?: string;
  pinnedSkillId?: DiagnosticSkillId | null;
  requiresEcuId?: boolean;
  manualCompletedStepIds?: string[] | Set<string>;
}): DiagnosticSkillEvaluation {
  const matched = selectDiagnosticSkillForQuery({
    query: params.query,
    telemetry: params.telemetry,
    activeTab: params.activeTab,
    pinnedSkillId: params.pinnedSkillId,
  });

  return evaluateSkillChecklistWithTelemetry({
    skillId: matched.skill.id,
    telemetry: params.telemetry,
    lang: params.lang,
    requiresEcuId: params.requiresEcuId,
    manualCompletedStepIds: params.manualCompletedStepIds,
    isManualPinned: matched.isManualPinned,
    matchConfidence: matched.confidence,
    matchReason: matched.reason,
  });
}

export function buildActiveSkillPromptSection(
  skillEval: DiagnosticSkillEvaluation,
  lang: BilingualLang = 'EN'
): string {
  const def = getDiagnosticSkillById(skillEval.skillId);
  const rules =
    lang === 'TL'
      ? def?.procedureGuidelinesTL || []
      : def?.procedureGuidelinesEN || [];
  const activeAlerts = skillEval.safetyInterlocks
    .filter((i) => i.triggered)
    .map((i) => `[${i.severity}:${i.reasonCode}] ${lang === 'TL' ? i.messageTL : i.messageEN}`);

  const checklistSummary = skillEval.checklist
    .map(
      (step) =>
        `${step.stepNumber}. [${step.status}] ${lang === 'TL' ? step.titleTL : step.titleEN}${step.telemetryEvidence ? ` (${step.telemetryEvidence})` : ''}`
    )
    .join('\n');

  return [
    `[ACTIVE AGENT SKILL: ${skillEval.name} (${skillEval.skillId} v${skillEval.version})]`,
    rules.length > 0 ? `Procedural Rules:\n- ${rules.join('\n- ')}` : '',
    activeAlerts.length > 0 ? `LIVE SAFETY INTERLOCKS:\n${activeAlerts.join('\n')}` : '',
    `Live Checklist (${skillEval.verifiedCount}/${skillEval.totalSteps} verified):\n${checklistSummary}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Routes any bench-control action proposed by a Diagnostic Skill checklist step through
 * the central Bench Action Authorization System (ALLOW / CONFIRM / BLOCK).
 */
export function proposeSkillBenchActionCheck(params: {
  commandText: string;
  telemetry?: Partial<BenchTelemetry>;
  originChannel?: 'TEXT_ASSISTANT' | 'VOICE_COMMAND';
  ecuStatus?: BenchSafetyStateSnapshot['ecuStatus'];
  hasVerifiedPinoutMap?: boolean;
  orientationConfirmed?: boolean;
}): BenchAuthorizationEvaluation {
  const proposal = buildBenchActionProposalFromCommand({
    originChannel: params.originChannel ?? 'TEXT_ASSISTANT',
    commandText: params.commandText,
  });

  const snapshot: BenchSafetyStateSnapshot = {
    environmentMode: 'SIMULATION_MODE',
    psuOutputEnabled: Boolean(params.telemetry?.psuEnabled),
    psuVoltageSetting: params.telemetry?.psuVoltageSetting ?? 0,
    psuCurrentLimitAmps: params.telemetry?.psuCurrentLimitAmps ?? 3.0,
    psuCurrentDrawAmps: params.telemetry?.psuCurrentDrawAmps ?? 0,
    ocpTripped: Boolean(params.telemetry?.isOcpTripped),
    dmmMode: String(params.telemetry?.dmm?.mode || 'V_DC'),
    ecuStatus: params.ecuStatus,
    hasVerifiedPinoutMap: params.hasVerifiedPinoutMap,
    orientationConfirmed: params.orientationConfirmed,
  };

  return authorizeBenchAction(proposal, snapshot);
}
