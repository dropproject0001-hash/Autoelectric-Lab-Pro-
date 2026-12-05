/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Universal Offline Automotive SMD & Passive Marking Decoder.
 * Decodes 3-digit, 4-digit, EIA-96 1% precision resistors, infix/trailing-unit codes
 * (4K7, 4K7J, 22R, 100R, 4N7, 4U7), low-ohm current-sense shunts (R010, 0R05, R005F,
 * L010, M005, 028, 005), SMD capacitors & EIA-535 tantalums (104K, 226C, 226E),
 * SMD power inductors (100uH, 4R7, 2R2, 100, 470, 221), SMD fuses, and common automotive
 * AEC-Q100 SOT-23 / SOD-123 / SMA / SMB / SMC semiconductor top-markings.
 */

export type SmdDecodedKind =
  | 'SMD_RESISTOR_3DIGIT'
  | 'SMD_RESISTOR_4DIGIT'
  | 'SMD_RESISTOR_EIA96'
  | 'SMD_RESISTOR_INFIX'
  | 'SMD_SHUNT_RESISTOR'
  | 'SMD_CAPACITOR_CODE'
  | 'SMD_INDUCTOR_CODE'
  | 'SMD_FUSE_MARKING'
  | 'SMD_SEMICONDUCTOR_MARKING';

export interface SmdResistanceWindow {
  nominalOhms: number;
  minOhms: number;
  maxOhms: number;
  tolerancePercent: number;
  formattedMin: string;
  formattedNominal: string;
  formattedMax: string;
  formattedRange: string;
}

export interface SmdShuntVoltageDropPoint {
  amps: number;
  millivolts: number;
  watts: number;
  formatted: string;
}

export interface SmdDecodedMatch {
  kind: SmdDecodedKind;
  code: string;
  title: string;
  decodedValue: string;
  toleranceOrRating: string;
  packageHint: string;
  automotiveRole: string;
  benchDmmTarget: string;
  proTip: string;
  numericOhms?: number;
  numericFarads?: number;
  numericHenries?: number;
  toleranceWindow?: SmdResistanceWindow;
  shuntVoltageDrops?: SmdShuntVoltageDropPoint[];
  confidence: number;
  /** Set when board context (refDes prefix / package) promoted or demoted this reading. */
  contextNote?: string;
}

/**
 * Optional board context. When the scanner knows the reference designator or package
 * of the part being decoded, ambiguous codes (e.g. "226" = 22 µF cap vs 22 MΩ resistor,
 * "4R7" = 4.7 µH inductor vs 4.7 Ω resistor, "702" = 2N7002 MOSFET vs 7 kΩ resistor)
 * are ranked deterministically instead of guessing.
 */
export interface SmdDecodeContext {
  /** Silkscreen reference designator, e.g. "R701", "C844", "L201", "Q402", "D301", "F101". */
  refDes?: string;
  /** Package or body hint, e.g. "1206", "2512 shunt", "tantalum case A", "shielded inductor", "SOT-23". */
  packageHint?: string;
}

// Complete standard EIA-96 1% precision resistor mantissa table (01..96)
const EIA96_MANTISSA: Record<string, number> = {
  '01': 100, '02': 102, '03': 105, '04': 107, '05': 110, '06': 113, '07': 115, '08': 118,
  '09': 121, '10': 124, '11': 127, '12': 130, '13': 133, '14': 137, '15': 140, '16': 143,
  '17': 147, '18': 150, '19': 154, '20': 158, '21': 162, '22': 165, '23': 169, '24': 174,
  '25': 178, '26': 182, '27': 187, '28': 191, '29': 196, '30': 200, '31': 205, '32': 210,
  '33': 215, '34': 221, '35': 226, '36': 232, '37': 237, '38': 243, '39': 249, '40': 255,
  '41': 261, '42': 267, '43': 274, '44': 280, '45': 287, '46': 294, '47': 301, '48': 309,
  '49': 316, '50': 324, '51': 332, '52': 340, '53': 348, '54': 357, '55': 365, '56': 374,
  '57': 383, '58': 392, '59': 402, '60': 412, '61': 422, '62': 432, '63': 442, '64': 453,
  '65': 464, '66': 475, '67': 487, '68': 499, '69': 511, '70': 523, '71': 536, '72': 549,
  '73': 562, '74': 576, '75': 590, '76': 604, '77': 619, '78': 634, '79': 649, '80': 665,
  '81': 681, '82': 698, '83': 715, '84': 732, '85': 750, '86': 768, '87': 787, '88': 806,
  '89': 825, '90': 845, '91': 866, '92': 887, '93': 909, '94': 931, '95': 953, '96': 976,
};

const EIA96_MULTIPLIER: Record<string, number> = {
  Z: 0.001,
  Y: 0.01,
  R: 0.01,
  X: 0.1,
  S: 0.1,
  A: 1,
  B: 10,
  H: 10,
  C: 100,
  D: 1_000,
  E: 10_000,
  F: 100_000,
};

// Standard EIA/IEC tolerance letters used as a trailing suffix on passive codes
const TOLERANCE_LETTERS: Record<string, { label: string; percent: number }> = {
  F: { label: '±1%', percent: 1 },
  G: { label: '±2%', percent: 2 },
  J: { label: '±5%', percent: 5 },
  K: { label: '±10%', percent: 10 },
  M: { label: '±20%', percent: 20 },
};

// Tantalum case-voltage letters (EIA-535 style).
// Note: 'E' is handled specially to distinguish 25 V (uppercase E) vs 2.5 V (lowercase e).
const TANTALUM_VOLTAGE_LETTERS: Record<string, number> = {
  G: 4,
  J: 6.3,
  A: 10,
  C: 16,
  D: 20,
  V: 35,
};

// Common Littelfuse / Bussmann 0603/1206 SMD chip fuse alpha markings (only used in F/PF fuse context)
const SMD_FUSE_ALPHA_TABLE: Record<string, { amps: number; note: string }> = {
  A: { amps: 0.25, note: '250 mA Fast-Acting SMD Chip Fuse' },
  B: { amps: 0.375, note: '375 mA Fast-Acting SMD Chip Fuse' },
  C: { amps: 0.5, note: '500 mA Fast-Acting SMD Chip Fuse' },
  D: { amps: 0.75, note: '750 mA Fast-Acting SMD Chip Fuse' },
  H: { amps: 1.0, note: '1.0 A Fast-Acting SMD Chip Fuse' },
  K: { amps: 1.5, note: '1.5 A Fast-Acting SMD Chip Fuse' },
  N: { amps: 2.0, note: '2.0 A Fast-Acting SMD Chip Fuse' },
  O: { amps: 2.5, note: '2.5 A Fast-Acting SMD Chip Fuse' },
  P: { amps: 3.0, note: '3.0 A Fast-Acting SMD Chip Fuse' },
  R: { amps: 3.5, note: '3.5 A Fast-Acting SMD Chip Fuse' },
  S: { amps: 4.0, note: '4.0 A Fast-Acting SMD Chip Fuse' },
  T: { amps: 5.0, note: '5.0 A Fast-Acting SMD Chip Fuse' },
  U: { amps: 6.0, note: '6.0 A Fast-Acting SMD Chip Fuse' },
  V: { amps: 7.0, note: '7.0 A Fast-Acting SMD Chip Fuse' },
  W: { amps: 8.0, note: '8.0 A Fast-Acting SMD Chip Fuse' },
  X: { amps: 10.0, note: '10 A High-Current SMD Fuse' },
  Y: { amps: 12.0, note: '12 A High-Current SMD Fuse' },
  Z: { amps: 15.0, note: '15 A High-Current SMD Fuse' },
};

const COMMON_POWER_INDUCTOR_UH = new Set([
  1, 1.5, 2.2, 3.3, 4.7, 6.8, 10, 15, 22, 33, 47, 68, 100, 150, 220, 330, 470, 680,
]);

const CAP_REF_PREFIXES = new Set(['C', 'EC', 'CE', 'TC']);
const RES_REF_PREFIXES = new Set(['R', 'RS', 'SH', 'RN', 'RP', 'RT']);
const IND_REF_PREFIXES = new Set(['L', 'FB', 'CH', 'FL', 'T']);
const SEMI_REF_PREFIXES = new Set(['Q', 'D', 'ZD', 'TVS', 'CR', 'VR', 'TR', 'FET', 'IGBT', 'U', 'IC']);
const FUSE_REF_PREFIXES = new Set(['F', 'PF', 'PTC', 'FU']);

interface AutomotiveSmdSemiconductorEntry {
  markings: string[];
  partNumber: string;
  packageHint: string;
  rating: string;
  automotiveRole: string;
  benchDmmTarget: string;
  proTip: string;
}

// Verified high-frequency automotive ECU SOT-23 / SOD-123 / SMA / SMB / SMC top markings
const AUTOMOTIVE_SMD_SEMICONDUCTOR_DB: AutomotiveSmdSemiconductorEntry[] = [
  {
    markings: ['A7', 'A7W', 'A7S', 'JE'],
    partNumber: 'BAV99 (Dual Series Switching/Clamp Diode)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '70V / 215mA dual series',
    automotiveRole: 'ECU ADC sensor input ESD/overvoltage clamp (TPS, MAP, CKP, ECT to 5V & GND)',
    benchDmmTarget: 'Diode mode: Pin 1→3 = 0.55–0.70V, Pin 3→2 = 0.55–0.70V; OL in reverse',
    proTip: 'If a 5V sensor input is stuck at 0V or 5V after a harness short, BAV99 on the ADC input is frequently shorted internally.',
  },
  {
    markings: ['A4', 'A4W', 'W1P', 'JJ'],
    partNumber: 'BAV70 (Dual Common-Cathode Switching Diode)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '70V / 215mA common cathode',
    automotiveRole: 'ECU wake-up OR-ing logic (IGN15 + BATT/Wake signal combining)',
    benchDmmTarget: 'Diode mode: Pin 1→3 and Pin 2→3 = 0.55–0.70V; OL reverse',
    proTip: 'Failed open BAV70 prevents ECU ignition wake-up even when Pin 15 has full 12V.',
  },
  {
    markings: ['A6', 'A6W', 'A6S', 'BAS16'],
    partNumber: 'BAS16 (High-Speed Switching Diode)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '75V / 215mA fast silicon switching diode',
    automotiveRole: 'ECU digital logic clamping, ignition sense isolation, and relay coil snubber assist',
    benchDmmTarget: 'Diode mode: Pin 1 (Anode)→Pin 3 (Cathode) = 0.55–0.70V; OL reverse (Pin 2 NC)',
    proTip: 'Very common across Bosch ME/EDC and Continental ECUs; verify Pin 2 is open-circuit so you do not mistake it for a BAV99.',
  },
  {
    markings: ['KL4', 'WV4', 'L44', 'JV'],
    partNumber: 'BAT54S (Dual Series Schottky Barrier Diode)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '30V / 200mA low-Vf Schottky',
    automotiveRole: 'Fast ADC/MCU clamping & reverse-polarity sensor input protection',
    benchDmmTarget: 'Diode mode: 0.22–0.38V forward drop per diode (lower than standard silicon 0.65V)',
    proTip: 'Do not confuse BAT54S 0.28V forward drop with a shorted silicon diode — Schottky junctions naturally read ~0.25–0.35V.',
  },
  {
    markings: ['1AM', '1A', 'AM'],
    partNumber: 'MMBT3904 (NPN Small-Signal Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '40V / 200mA NPN BJT',
    automotiveRole: 'Low-current ECU signal inverter, LED/MIL buffer, pull-down stage',
    benchDmmTarget: 'Diode mode: Base(1)→Emitter(2) = 0.60–0.72V, Base(1)→Collector(3) = 0.60–0.72V; C↔E = OL',
    proTip: 'Always test C-E both ways in diode mode; shorted C-E pulls down logic lines permanently.',
  },
  {
    markings: ['1F', '1G', '1E', 'BC847'],
    partNumber: 'BC847A/B/C (45V NPN General-Purpose Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '45V / 100mA NPN BJT (AEC-Q101)',
    automotiveRole: 'Bosch/Siemens/Continental ECU wake-up logic, pull-down driver, and watchdog reset buffer',
    benchDmmTarget: 'Diode mode: Base(1)→Emitter(2) = 0.60–0.72V, Base(1)→Collector(3) = 0.60–0.72V; C↔E = OL',
    proTip: 'Suffix letter indicates hFE gain group: 1E = BC847A, 1F = BC847B, 1G = BC847C. Match the gain group in analog circuits.',
  },
  {
    markings: ['3F', '3G', '3E', 'BC857'],
    partNumber: 'BC857A/B/C (45V PNP General-Purpose Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '45V / 100mA PNP BJT (AEC-Q101)',
    automotiveRole: 'High-side ECU wake-up latch, 12V-to-5V ignition sense translation, and reset inverter',
    benchDmmTarget: 'Diode mode: Emitter(2)→Base(1) = 0.60–0.72V, Collector(3)→Base(1) = 0.60–0.72V; C↔E = OL',
    proTip: '3E = BC857A, 3F = BC857B, 3G = BC857C. Place BLACK lead on Base(1) and RED lead on E/C to measure forward drop.',
  },
  {
    markings: ['1P', 'K1P', 'MMBT2222A'],
    partNumber: 'MMBT2222A (600mA NPN Switching Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '40V / 600mA NPN BJT',
    automotiveRole: 'Medium-current relay pre-driver, tachometer output buffer, and diagnostic lamp switch',
    benchDmmTarget: 'Diode mode: Base(1)→Emitter(2) = 0.60–0.72V, Base(1)→Collector(3) = 0.60–0.72V; C↔E = OL',
    proTip: 'Check base series resistor if MMBT2222A fails shorted — excessive base current often scorches the adjacent 1k–10k resistor.',
  },
  {
    markings: ['2A', '2AM', '2F'],
    partNumber: 'MMBT3906 / MMBT2907 (PNP Small-Signal Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '40V–60V / 200–600mA PNP BJT',
    automotiveRole: 'High-side logic level shifter, main relay wake-up driver stage',
    benchDmmTarget: 'Diode mode: Emitter(2)→Base(1) = 0.60–0.72V, Collector(3)→Base(1) = 0.60–0.72V',
    proTip: 'In PNP transistors, place RED probe on Emitter/Collector and BLACK probe on Base to read forward junction drop.',
  },
  {
    markings: ['702', '7002', 'K72', 'S72'],
    partNumber: '2N7002 (N-Channel Logic-Level SMD MOSFET)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '60V / 300mA N-Ch MOSFET',
    automotiveRole: 'ECU K-Line / LIN / logic level-shifting & low-current pull-down switch',
    benchDmmTarget: 'Diode mode: Source(2)→Drain(3) body diode = 0.50–0.70V; Gate(1) isolated (>1MΩ)',
    proTip: 'ESD-sensitive gate: if Gate-Source reads <100Ω, the MOSFET is punctured and must be replaced.',
  },
  {
    markings: ['J1', 'S138', 'BSS138'],
    partNumber: 'BSS138 (50V Logic-Level N-Channel MOSFET)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '50V / 220mA N-Ch MOSFET (low Vgs(th) ~1.3V)',
    automotiveRole: '3.3V↔5V bidirectional SPI/I2C/LIN level translator & MCU enable switch',
    benchDmmTarget: 'Diode mode: Source(2)→Drain(3) body diode = 0.55–0.72V; Gate(1) isolated (>1MΩ)',
    proTip: 'Because BSS138 has a lower gate threshold than 2N7002, substituting a 2N7002 on a 3.3V MCU rail can fail to turn fully ON.',
  },
  {
    markings: ['Y1', 'J3Y'],
    partNumber: 'SS8050 / S8050 (High-Current NPN Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '25V–40V / 1.5A NPN BJT',
    automotiveRole: 'Small relay coil / buzzer / solenoid pre-driver on automotive modules',
    benchDmmTarget: 'Diode mode: B→E = 0.62–0.72V, B→C = 0.62–0.72V; C↔E = OL',
    proTip: 'Check the adjacent freewheeling diode when replacing a blown SS8050 — an open flyback diode kills replacement BJTs.',
  },
  {
    markings: ['431', '431A', 'TL431'],
    partNumber: 'TL431 (Precision Programmable Shunt Voltage Reference)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '2.5V–36V / 100mA (±0.5% / ±1% reference)',
    automotiveRole: 'ECU switch-mode buck/boost voltage feedback reference & overvoltage crowbar monitor',
    benchDmmTarget: 'Diode mode: Anode→Cathode = 0.55–0.72V; powered Reference pin regulates to 2.495V ±1%',
    proTip: 'When an ECU 5V or boost rail drifts way high/low, check the feedback divider resistors around TL431 before condemning the PWM controller.',
  },
  {
    markings: ['GEZ', 'BEZ', 'KEZ', 'LEZ'],
    partNumber: 'SMBJ18A / SMBJ24A / SMCJ24A (600W–1500W Automotive TVS Diode)',
    packageHint: 'DO-214AA (SMB) / DO-214AB (SMC)',
    rating: '18V–24V standoff / 600W–1500W load-dump clamp',
    automotiveRole: 'Primary ECU Kl.30 / Kl.15 reverse-battery & alternator load-dump protection',
    benchDmmTarget: 'Diode mode: 0.45–0.65V forward, OL reverse (unidirectional). <2Ω both ways = DEAD SHORT',
    proTip: 'After a jump-start reverse polarity event, this TVS sacrifices itself as a dead short to protect the 5V regulator & MCU. Desolder it to check if the board short clears.',
  },
  {
    markings: ['SMBJ24CA', 'SMCJ24CA', 'DFZ', 'EFZ'],
    partNumber: 'SMBJ24CA / SMCJ24CA (Bidirectional 24V Automotive TVS Diode)',
    packageHint: 'DO-214AA (SMB) / DO-214AB (SMC)',
    rating: '24V standoff / Bidirectional 600W–1500W surge clamp',
    automotiveRole: '24V commercial/12V dual-battery ECU surge clamp & inductive load transient absorber',
    benchDmmTarget: 'Diode mode: OL BOTH directions when healthy (bidirectional). <5Ω either direction = SHORTED',
    proTip: 'Bidirectional TVS diodes have NO cathode stripe and legitimately read OL in both directions on a standard DMM.',
  },
  {
    markings: ['B340', 'B340A', 'SS34', 'SK34'],
    partNumber: 'SS34 / B340A (3A 40V Schottky Barrier Rectifier)',
    packageHint: 'DO-214AC (SMA) / DO-214AA (SMB)',
    rating: '40V / 3.0A low-Vf Schottky',
    automotiveRole: 'ECU Kl.30/Kl.15 series reverse-polarity blocking diode & buck converter catch diode',
    benchDmmTarget: 'Diode mode: 0.18–0.32V forward, OL reverse',
    proTip: 'If ECU has 12V on the connector pin but 0V at the main bulk capacitor, check SS34/B340A for open circuit or lifted solder fillet.',
  },
  {
    markings: ['B540C', 'B560C', 'SS54', 'SS56', 'SK54'],
    partNumber: 'B540C / B560C / SS54 (5A 40V–60V High-Current Schottky Rectifier)',
    packageHint: 'DO-214AB (SMC)',
    rating: '40V–60V / 5.0A low-Vf Schottky',
    automotiveRole: 'Main ECU VBAT reverse-polarity protection & GDI/diesel injector boost converter catch diode',
    benchDmmTarget: 'Diode mode: 0.16–0.30V forward, OL reverse; verify <50 mV drop delta under bench load',
    proTip: 'A shorted B540C/SS54 across a buck/boost stage pulls VBAT down immediately and causes rapid PCB scorching near the power inductor.',
  },
  {
    markings: ['M7', 'S1M', '1N4007'],
    partNumber: 'M7 / S1M (1A 1000V General-Purpose Rectifier Diode)',
    packageHint: 'DO-214AC (SMA)',
    rating: '1000V / 1.0A silicon rectifier',
    automotiveRole: 'Solenoid/relay coil flyback clamping & auxiliary 12V feed isolation',
    benchDmmTarget: 'Diode mode: 0.50–0.65V forward, OL reverse',
    proTip: 'A shorted M7 across a relay coil will immediately blow the ECU main fuse or overheat the low-side driver IC.',
  },
  {
    markings: ['T4', '1N4148W', 'W1', 'T6'],
    partNumber: '1N4148W / BAV16W (Fast Switching Signal Diode)',
    packageHint: 'SOD-123 (2-pin)',
    rating: '75V–100V / 150–300mA fast signal diode',
    automotiveRole: 'ECU signal steering, charge-pump, and fast gate-discharge path',
    benchDmmTarget: 'Diode mode: 0.55–0.70V forward, OL reverse',
    proTip: 'Verify cathode band orientation before reflowing SOD-123 diodes.',
  },
  {
    markings: ['PESD', 'NUP2105', '2105', 'CAN24'],
    partNumber: 'NUP2105L / PESD1CAN (Dual Bidirectional CAN Bus ESD/TVS Array)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '24V dual bidirectional CAN-H/CAN-L TVS',
    automotiveRole: 'Protects TJA1050/TJA1042 CAN transceiver pins against 24V jump-start & ESD',
    benchDmmTarget: 'Diode mode: OL both ways between Pin 1/2 and Pin 3 (GND) when healthy; <500Ω = leaked/shorted',
    proTip: 'A leaky NUP2105L drags CAN-H or CAN-L to ground and causes U0001/U0100 even when the TJA1050 transceiver is good. Always test NUP2105L before replacing the CAN IC.',
  },
];

export function formatOhms(ohms: number): string {
  if (!Number.isFinite(ohms) || ohms < 0) return 'N/A';
  if (ohms === 0) return '0 Ω (Jumper)';
  if (ohms < 1) return `${(ohms * 1000).toFixed(ohms * 1000 < 10 ? 1 : 0)} mΩ (${ohms.toFixed(3)} Ω)`;
  if (ohms < 1000) return `${Number(ohms.toFixed(2))} Ω`;
  if (ohms < 1_000_000) return `${Number((ohms / 1000).toFixed(2))} kΩ`;
  return `${Number((ohms / 1_000_000).toFixed(2))} MΩ`;
}

export function formatOhmsCompact(ohms: number): string {
  if (!Number.isFinite(ohms) || ohms < 0) return 'N/A';
  if (ohms === 0) return '0 Ω';
  if (ohms < 1) {
    const mOhm = ohms * 1000;
    return `${Number(mOhm.toFixed(mOhm < 10 ? 2 : 1))} mΩ`;
  }
  if (ohms < 1000) return `${Number(ohms.toFixed(2))} Ω`;
  if (ohms < 1_000_000) return `${Number((ohms / 1000).toFixed(3))} kΩ`;
  return `${Number((ohms / 1_000_000).toFixed(3))} MΩ`;
}

export function formatCapacitance(pf: number): string {
  if (!Number.isFinite(pf) || pf <= 0) return 'N/A';
  if (pf < 1000) return `${Number(pf.toFixed(1))} pF`;
  if (pf < 1_000_000) return `${Number((pf / 1000).toFixed(2))} nF`;
  return `${Number((pf / 1_000_000).toFixed(2))} µF`;
}

export function formatInductance(microHenries: number): string {
  if (!Number.isFinite(microHenries) || microHenries <= 0) return 'N/A';
  if (microHenries < 1) return `${Number((microHenries * 1000).toFixed(1))} nH`;
  if (microHenries < 1000) return `${Number(microHenries.toFixed(2))} µH`;
  return `${Number((microHenries / 1000).toFixed(2))} mH`;
}

export function buildResistanceWindow(
  nominalOhms: number,
  tolerancePercent: number
): SmdResistanceWindow | undefined {
  if (!Number.isFinite(nominalOhms) || nominalOhms <= 0) return undefined;
  if (!Number.isFinite(tolerancePercent) || tolerancePercent <= 0) return undefined;
  const minOhms = nominalOhms * (1 - tolerancePercent / 100);
  const maxOhms = nominalOhms * (1 + tolerancePercent / 100);
  const formattedMin = formatOhmsCompact(minOhms);
  const formattedNominal = formatOhmsCompact(nominalOhms);
  const formattedMax = formatOhmsCompact(maxOhms);
  return {
    nominalOhms,
    minOhms,
    maxOhms,
    tolerancePercent,
    formattedMin,
    formattedNominal,
    formattedMax,
    formattedRange: `${formattedMin} – ${formattedMax} (±${tolerancePercent}%)`,
  };
}

export function buildShuntVoltageDrops(shuntOhms: number): SmdShuntVoltageDropPoint[] | undefined {
  if (!Number.isFinite(shuntOhms) || shuntOhms <= 0 || shuntOhms > 1.0) return undefined;
  const checkpoints = [0.5, 1, 2, 5, 10];
  return checkpoints.map((amps) => {
    const millivolts = amps * shuntOhms * 1000;
    const watts = amps * amps * shuntOhms;
    const mvText = millivolts < 10 ? millivolts.toFixed(2) : millivolts.toFixed(1);
    return {
      amps,
      millivolts,
      watts,
      formatted: `${amps} A → ${mvText} mV`,
    };
  });
}

/**
 * Pure Ohm's-law calculator for live ECU bench current measurement across a decoded shunt resistor.
 * Returns current in Amps and thermal power dissipation in Watts.
 */
export function calculateShuntCurrentFromMillivolts(
  millivolts: number,
  shuntOhms: number
): { amps: number; watts: number } | null {
  if (!Number.isFinite(millivolts) || !Number.isFinite(shuntOhms)) return null;
  if (millivolts < 0 || shuntOhms <= 0) return null;
  const volts = millivolts / 1000;
  const amps = volts / shuntOhms;
  const watts = volts * amps;
  return { amps, watts };
}

interface ParsedContextHints {
  capCtx: boolean;
  resCtx: boolean;
  indCtx: boolean;
  semiCtx: boolean;
  fuseCtx: boolean;
  shuntPkg: boolean;
  label: string;
}

function contextHints(ctx: SmdDecodeContext): ParsedContextHints {
  const refUpper = (ctx.refDes || '').trim().toUpperCase();
  const prefix = refUpper.match(/^[A-Z]+/)?.[0] ?? '';
  const pkg = (ctx.packageHint || '').toLowerCase();

  const rawCap = CAP_REF_PREFIXES.has(prefix) || /tantalum|mlcc|electrolytic|capacitor|film/.test(pkg);
  const rawRes = RES_REF_PREFIXES.has(prefix) || /resistor|shunt/.test(pkg);
  const rawInd = IND_REF_PREFIXES.has(prefix) || /inductor|choke|ferrite|coil|drum|shielded/.test(pkg);
  const rawSemi =
    SEMI_REF_PREFIXES.has(prefix) ||
    /sot-?23|sod-?123|sma|smb|smc|do-?214|diode|mosfet|transistor|tvs|schottky|bjt|ic/.test(pkg);
  const rawFuse = FUSE_REF_PREFIXES.has(prefix) || /fuse|ptc|polyfuse/.test(pkg);
  const shuntPkg = /shunt|2512|2010|kelvin|current.?sense/.test(pkg) || prefix === 'RS' || prefix === 'SH';

  const familyCount = [rawCap, rawRes, rawInd, rawSemi, rawFuse].filter(Boolean).length;
  // If refDes explicitly sets one family, trust refDes even when packageHint is generic (e.g. "1206")
  const refCap = CAP_REF_PREFIXES.has(prefix);
  const refRes = RES_REF_PREFIXES.has(prefix);
  const refInd = IND_REF_PREFIXES.has(prefix);
  const refSemi = SEMI_REF_PREFIXES.has(prefix);
  const refFuse = FUSE_REF_PREFIXES.has(prefix);

  const label = refUpper || (ctx.packageHint || '').trim();

  if (refCap || refRes || refInd || refSemi || refFuse) {
    return {
      capCtx: refCap,
      resCtx: refRes,
      indCtx: refInd,
      semiCtx: refSemi,
      fuseCtx: refFuse,
      shuntPkg,
      label,
    };
  }

  return {
    capCtx: familyCount === 1 && rawCap,
    resCtx: familyCount === 1 && rawRes,
    indCtx: familyCount === 1 && rawInd,
    semiCtx: familyCount === 1 && rawSemi,
    fuseCtx: familyCount === 1 && rawFuse,
    shuntPkg,
    label,
  };
}

function makeInductorMatch(params: {
  code: string;
  uH: number;
  tolLabel: string;
  confidence: number;
  contextNote?: string;
}): SmdDecodedMatch {
  const { code, uH, tolLabel, confidence, contextNote } = params;
  const formatted = formatInductance(uH);
  const isPowerChoke = uH >= 1 && uH <= 470;
  return {
    kind: 'SMD_INDUCTOR_CODE',
    code,
    title: isPowerChoke
      ? `SMD Power Inductor / Buck Choke (${formatted})`
      : `SMD RF / Filter Inductor (${formatted})`,
    decodedValue: formatted,
    toleranceOrRating: `${tolLabel || '±20%'} (Shielded Power / Ferrite SMD)`,
    packageHint: isPowerChoke ? 'Shielded Power Choke (CDRH / 4×4–10×10mm)' : '0603 / 0805 / 1210 SMD Inductor',
    automotiveRole: isPowerChoke
      ? 'ECU 5V/3.3V buck regulator energy-storage choke, GDI/diesel injector boost coil, or VBAT Pi-filter'
      : 'CAN/LIN EMI common-mode filtering, RF suppression, or ADC analog rail decoupling',
    benchDmmTarget: `LCR meter (100 kHz, out-of-circuit): ${formatted} ${tolLabel || '±20%'}; Power-OFF DMM DCR: < 0.5 Ω (OL = open winding)`,
    proTip:
      'A standard DMM reads low Ohms (< 0.5 Ω) across a healthy power inductor — use an LCR meter to detect shorted turns (inductance drops >30%) and inspect the ferrite core for hairline cracks or heat discoloration.',
    numericHenries: uH * 1e-6,
    confidence,
    contextNote,
  };
}

/**
 * Decodes any automotive SMD marking code (resistors, shunts, EIA-96, infix/trailing-unit,
 * capacitors & EIA-535 tantalums, SMD power inductors, fuses, and AEC-Q100 semiconductor
 * top-markings) into actionable bench diagnostics with deterministic context ranking.
 */
export function decodeSmdComponentMarking(
  rawInput: string,
  context: SmdDecodeContext = {}
): SmdDecodedMatch[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  // Preserve original lowercase trailing 'e' hint before upper-casing (EIA-535 2.5V vs 25V tantalum)
  const hasLowerTrailingE = /^\d{3}e$/.test(trimmed.replace(/\s+/g, ''));

  // Normalize micro sign before upper-casing (µ would otherwise become Greek capital MU)
  const clean = trimmed
    .replace(/[µμ]/g, 'u')
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!clean || clean.length > 18) return [];

  const { capCtx, resCtx, indCtx, semiCtx, fuseCtx, shuntPkg, label: ctxLabel } = contextHints(context);
  const results: SmdDecodedMatch[] = [];

  // 1. Automotive SOT-23 / SOD-123 / SMA / SMB / SMC Semiconductor Marking Lookup
  for (const entry of AUTOMOTIVE_SMD_SEMICONDUCTOR_DB) {
    if (entry.markings.some((m) => m.toUpperCase() === clean)) {
      const hasPassiveCtx = resCtx || capCtx || indCtx || fuseCtx;
      const confidence = semiCtx ? 0.98 : hasPassiveCtx ? 0.62 : 0.94;
      const contextNote = semiCtx
        ? `RefDes/package (${ctxLabel}) indicates semiconductor — ranked first`
        : hasPassiveCtx
        ? `Demoted: board context (${ctxLabel}) indicates passive component`
        : undefined;
      results.push({
        kind: 'SMD_SEMICONDUCTOR_MARKING',
        code: clean,
        title: entry.partNumber,
        decodedValue: entry.partNumber,
        toleranceOrRating: entry.rating,
        packageHint: entry.packageHint,
        automotiveRole: entry.automotiveRole,
        benchDmmTarget: entry.benchDmmTarget,
        proTip: entry.proTip,
        confidence,
        contextNote,
      });
    }
  }

  // 2. Explicit Unit Power Inductor Codes (e.g., 100uH, 4.7uH, 4R7uH, 330µH, 2.2mH, 470nH, 100uHM)
  const explicitIndMatch = clean.match(/^(\d+(?:[.,R]\d+)?)(NH|UH|MH)([FGJKM])?$/);
  if (explicitIndMatch) {
    const rawNum = explicitIndMatch[1].replace(',', '.').replace('R', '.');
    const val = Number(rawNum);
    const unit = explicitIndMatch[2];
    const tolInfo = explicitIndMatch[3] ? TOLERANCE_LETTERS[explicitIndMatch[3]] : undefined;
    if (Number.isFinite(val) && val > 0) {
      const uH = unit === 'NH' ? val / 1000 : unit === 'MH' ? val * 1000 : val;
      results.push(
        makeInductorMatch({
          code: clean,
          uH,
          tolLabel: tolInfo?.label || '±20%',
          confidence: indCtx ? 0.99 : 0.96,
          contextNote: indCtx ? `RefDes/package (${ctxLabel}) confirms inductor` : undefined,
        })
      );
      return results.sort((a, b) => b.confidence - a.confidence);
    }
  }

  // Split optional trailing tolerance letter off passive codes (104K, 4701F, R005F, 4R7F, 22RJ, 4K7J, L010F).
  // EIA-96 (two digits + letter like 01F) is deliberately excluded so multiplier letters stay intact.
  const tolMatch = clean.match(/^(R\d+|\d+R\d*|[LM]\d{3,4}|\d+[KMNUP]\d*|\d{3,4})([FGJKM])$/);
  const core = tolMatch ? tolMatch[1] : clean;
  const tolLetter = tolMatch ? tolMatch[2] : '';
  const tolInfo = tolLetter ? TOLERANCE_LETTERS[tolLetter] : undefined;
  const tolText = tolInfo?.label || '';

  // 3. Zero-ohm jumper ("0", "00", "000", "0000", "0R", "0R0", "0R00")
  if (/^(?:0{1,4}|0+R0*|0*R0+)$/.test(core)) {
    results.push({
      kind: 'SMD_SHUNT_RESISTOR',
      code: clean,
      title: '0 Ω SMD Bridge / Jumper Resistor',
      decodedValue: '0 Ω (Jumper / Fuse Link)',
      toleranceOrRating: '< 50 mΩ continuity link',
      packageHint: '0603 / 0805 / 1206 SMD',
      automotiveRole: 'PCB power rail bridge, configuration strap, or sacrificial board link',
      benchDmmTarget: 'Resistance mode: < 0.2 Ω (beeps on continuity). Open (>10Ω) indicates blown rail link.',
      proTip: 'Check downstream rails for a short-to-ground before bridging an open 0 Ω link.',
      numericOhms: 0,
      confidence: 0.97,
    });
    return results.sort((a, b) => b.confidence - a.confidence);
  }

  // 4. Milliohm L/M-Prefix Current-Sense Shunts (e.g., L010 = 10 mΩ, L005 = 5 mΩ, M025 = 25 mΩ, L010F)
  const lmShuntMatch = core.match(/^([LM])(\d{3,4})$/);
  if (lmShuntMatch) {
    const ohms = Number(`0.${lmShuntMatch[2]}`);
    if (Number.isFinite(ohms) && ohms > 0) {
      const tolPct = tolInfo?.percent ?? 1;
      const win = buildResistanceWindow(ohms, tolPct);
      const drops = buildShuntVoltageDrops(ohms);
      const confidence = shuntPkg || resCtx ? 0.97 : 0.93;
      results.push({
        kind: 'SMD_SHUNT_RESISTOR',
        code: clean,
        title: `Milliohm Current-Sense Shunt (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: `${tolText || '±1%'} (Metal-Strip Kelvin Current Sense)`,
        packageHint: '2512 / 2010 / 1206 Metal-Strip Shunt SMD',
        automotiveRole: 'Injector/Ignition IGBT emitter, EPS motor, or DC-DC current-sense feedback shunt',
        benchDmmTarget: `Power-OFF 4-wire Kelvin DMM: ${win ? win.formattedRange : formatOhms(ohms)} (zero test leads first)`,
        proTip:
          'L/M-prefix metal-strip shunts (Vishay WSL / Bourns) carry high pulsed current. Measure voltage drop live across the shunt pads to verify true amp draw without desoldering.',
        numericOhms: ohms,
        toleranceWindow: win,
        shuntVoltageDrops: drops,
        confidence,
        contextNote: shuntPkg || resCtx ? `RefDes/package (${ctxLabel}) confirms current-sense shunt` : undefined,
      });
    }
  }

  // 5. R-Notation Resistors, Shunts & Power Inductors (R010, 0R05, R005F, 1R5, 4R7, 22R, 100R, 470R, 60R4)
  const rNotationMatch = core.match(/^(\d*)R(\d*)$/);
  if (rNotationMatch && (rNotationMatch[1].length > 0 || rNotationMatch[2].length > 0)) {
    const intPart = rNotationMatch[1] || '0';
    const fracPart = rNotationMatch[2] || '0';
    const ohms = Number(`${intPart}.${fracPart}`);
    if (Number.isFinite(ohms) && ohms > 0) {
      const isShunt = ohms <= 1.0;
      const tolPct = tolInfo?.percent ?? (isShunt || rNotationMatch[2].length >= 2 ? 1 : 5);
      const win = buildResistanceWindow(ohms, tolPct);
      const drops = isShunt ? buildShuntVoltageDrops(ohms) : undefined;
      const resConf = indCtx ? 0.58 : resCtx || shuntPkg ? 0.97 : 0.96;
      const resContextNote = indCtx
        ? `Demoted: board context (${ctxLabel}) indicates inductor`
        : resCtx || shuntPkg
        ? `RefDes/package (${ctxLabel}) confirms ${isShunt ? 'shunt resistor' : 'resistor'}`
        : undefined;

      results.push({
        kind: isShunt ? 'SMD_SHUNT_RESISTOR' : 'SMD_RESISTOR_INFIX',
        code: clean,
        title: isShunt
          ? `Low-Ohm Current-Sense Shunt (${formatOhms(ohms)})`
          : `SMD R-Notation Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: isShunt
          ? `${tolText || '±1%'} (1W–3W Kelvin Current Sense)`
          : `${tolText || `±${tolPct}%`} SMD`,
        packageHint: isShunt ? '2512 / 2010 High-Power Shunt SMD' : '0805 / 1206 SMD',
        automotiveRole: isShunt
          ? 'Injector/Ignition IGBT emitter or H-bridge motor current-sense feedback to ECU'
          : 'Current-limiting, CAN termination, or gate-drive series resistor on ECU driver stage',
        benchDmmTarget: isShunt
          ? `Power-OFF 4-wire Kelvin or zeroed-lead DMM: ${win ? win.formattedRange : formatOhms(ohms)} (subtract lead resistance)`
          : `Power-OFF Resistance: ${win ? win.formattedRange : formatOhms(ohms)}`,
        proTip: isShunt
          ? 'When an IGBT or injector driver shorts, this shunt resistor often cracks or drifts high — causing false overcurrent shutdown or misfire DTCs.'
          : 'Measure with ECU power OFF; out-of-tolerance high resistance starves driver gates.',
        numericOhms: ohms,
        toleranceWindow: win,
        shuntVoltageDrops: drops,
        confidence: resConf,
        contextNote: resContextNote,
      });

      // R-notation power inductors (e.g., 4R7 = 4.7 µH, 2R2 = 2.2 µH, 1R5 = 1.5 µH, R47 = 470 nH, 10R = 10 µH)
      // Exclude 4-char sub-ohm current-sense shunts like R010 / 0R05 (< 0.1)
      if (ohms >= 0.1 && ohms <= 1000 && !shuntPkg) {
        if (indCtx) {
          results.push(
            makeInductorMatch({
              code: clean,
              uH: ohms,
              tolLabel: tolText || '±20%',
              confidence: 0.97,
              contextNote: `RefDes/package (${ctxLabel}) indicates inductor — ranked above resistor`,
            })
          );
        } else if (!resCtx && !capCtx && !semiCtx && ohms >= 0.22 && ohms <= 100) {
          results.push(
            makeInductorMatch({
              code: clean,
              uH: ohms,
              tolLabel: tolText || '±20%',
              confidence: 0.68,
            })
          );
        }
      }
    }
  }

  // 6. Infix / Trailing-Unit Notation: 4K7, 4K7J, 10K, 10KF, 1M0, 1M, 4N7, 4U7, 4P7
  const infixMatch = core.match(/^(\d+)([KMNUP])(\d*)$/);
  if (infixMatch) {
    const intPart = infixMatch[1];
    const unit = infixMatch[2];
    const fracPart = infixMatch[3] || '0';
    const val = Number(`${intPart}.${fracPart}`);
    if (Number.isFinite(val) && val > 0) {
      if (unit === 'K' || unit === 'M') {
        const ohms = unit === 'K' ? val * 1_000 : val * 1_000_000;
        const tolPct = tolInfo?.percent ?? 5;
        const win = buildResistanceWindow(ohms, tolPct);
        results.push({
          kind: 'SMD_RESISTOR_INFIX',
          code: clean,
          title: `SMD Infix Resistor (${formatOhms(ohms)})`,
          decodedValue: formatOhms(ohms),
          toleranceOrRating: `${tolText || '±1% / ±5%'} SMD`,
          packageHint: '0603 / 0805 / 1206 SMD',
          automotiveRole: 'Pull-up/pull-down, ADC sensor voltage divider, or bias resistor',
          benchDmmTarget: `Power-OFF Resistance: ${win ? win.formattedRange : formatOhms(ohms)}`,
          proTip: 'Infix K/M replaces the decimal point (4K7 = 4.7 kΩ, 10K = 10 kΩ, 1M0 = 1 MΩ). Measure with ECU power OFF.',
          numericOhms: ohms,
          toleranceWindow: win,
          confidence: resCtx ? 0.97 : 0.94,
          contextNote: resCtx ? `RefDes/package (${ctxLabel}) confirms resistor` : undefined,
        });
      } else if (indCtx && (unit === 'U' || unit === 'N')) {
        const uH = unit === 'N' ? val / 1000 : val;
        results.push(
          makeInductorMatch({
            code: clean,
            uH,
            tolLabel: tolText || '±20%',
            confidence: 0.96,
            contextNote: `RefDes/package (${ctxLabel}) indicates inductor`,
          })
        );
      } else {
        const pf = unit === 'P' ? val : unit === 'N' ? val * 1_000 : val * 1_000_000;
        results.push({
          kind: 'SMD_CAPACITOR_CODE',
          code: clean,
          title: `SMD Capacitor (${formatCapacitance(pf)})`,
          decodedValue: formatCapacitance(pf),
          toleranceOrRating: `${tolText || '±10% / ±20%'} (MLCC / Film / Tantalum)`,
          packageHint: '0603 / 0805 / Film / Tantalum SMD',
          automotiveRole: 'Rail decoupling, ADC RC noise filtering, or oscillator loading',
          benchDmmTarget: `Out-of-circuit Capacitance: ${formatCapacitance(pf)}; Power-OFF Ohms > 10 kΩ (not shorted)`,
          proTip: 'Infix P/N/U replaces the decimal point (4P7 = 4.7 pF, 4N7 = 4.7 nF, 4U7 = 4.7 µF).',
          numericFarads: pf * 1e-12,
          confidence: capCtx ? 0.96 : 0.93,
          contextNote: capCtx ? `RefDes/package (${ctxLabel}) confirms capacitor` : undefined,
        });
      }
    }
  }

  // 7. EIA-96 1% Precision 3-Character Code (e.g., 01C, 68X, 01B, 01F, 47A)
  const eiaMatch = clean.match(/^(\d{2})([A-Z])$/);
  if (eiaMatch) {
    const mantissa = EIA96_MANTISSA[eiaMatch[1]];
    const mult = EIA96_MULTIPLIER[eiaMatch[2]];
    if (mantissa !== undefined && mult !== undefined) {
      const ohms = mantissa * mult;
      const win = buildResistanceWindow(ohms, 1);
      results.push({
        kind: 'SMD_RESISTOR_EIA96',
        code: clean,
        title: `EIA-96 1% Precision SMD Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: '±1% Precision (E96 Series)',
        packageHint: '0603 / 0805 Precision SMD',
        automotiveRole: 'ECU ADC voltage divider, 5V reference feedback, CAN termination, or op-amp gain network',
        benchDmmTarget: `Power-OFF Resistance: ${win ? win.formattedRange : `${formatOhms(ohms)} ±1%`} (in-circuit may read slightly lower)`,
        proTip: 'EIA-96 1% resistors are used on critical ECU sensor dividers and LDO feedback loops — always replace with a 1% tolerance part, never a 5% substitute.',
        numericOhms: ohms,
        toleranceWindow: win,
        confidence: resCtx ? 0.97 : 0.95,
        contextNote: resCtx ? `RefDes/package (${ctxLabel}) confirms precision resistor` : undefined,
      });
    }
  }

  // 8. Standard 4-Digit Precision SMD Resistor (e.g., 4701 -> 4.7 kΩ, 4701F, 1002 -> 10 kΩ, 1200 -> 120 Ω)
  if (/^\d{4}$/.test(core)) {
    const sig = Number(core.slice(0, 3));
    const exp = Number(core.slice(3, 4));
    if (sig >= 100 && exp <= 6) {
      const ohms = sig * Math.pow(10, exp);
      const tolPct = tolInfo?.percent ?? 1;
      const win = buildResistanceWindow(ohms, tolPct);
      const isCanTerm = Math.abs(ohms - 120) < 0.5 || Math.abs(ohms - 60) < 0.5;
      results.push({
        kind: 'SMD_RESISTOR_4DIGIT',
        code: clean,
        title: `4-Digit Precision SMD Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: `${tolText || '±1%'} Precision SMD`,
        packageHint: '0805 / 1206 SMD',
        automotiveRole: isCanTerm
          ? 'CAN Bus 120 Ω / Split-Termination (2×60 Ω) network resistor'
          : 'Precision pull-up/pull-down, ADC scaling divider, or gate resistor',
        benchDmmTarget: `Power-OFF Resistance: ${win ? win.formattedRange : `${formatOhms(ohms)} ±${tolPct}%`}`,
        proTip: isCanTerm
          ? 'Two 60 Ω (60R0) or one 120 Ω (1200) resistor sits directly across CAN-H and CAN-L near the transceiver.'
          : 'Check for corrosion/cracked end-caps if voltage divider readings drift with temperature.',
        numericOhms: ohms,
        toleranceWindow: win,
        confidence: resCtx ? 0.96 : 0.93,
        contextNote: resCtx ? `RefDes/package (${ctxLabel}) confirms precision resistor` : undefined,
      });
    }
  }

  // 9. EIA-535 Tantalum Capacitor with Voltage Letter (e.g., 226C = 22 µF 16V, 106A = 10 µF 10V, 226E = 25V/2.5V)
  // Guard G/J so classic resistors like 103J (10 kΩ ±5%) do not falsely trigger 6.3 V tantalum readings.
  let matchedTantalumCap = false;
  const tantalumMatch = clean.match(/^(\d{2})(\d)([GJACDEV])$/);
  if (tantalumMatch) {
    const sig = Number(tantalumMatch[1]);
    const exp = Number(tantalumMatch[2]);
    const vLetter = tantalumMatch[3];
    const isTolCollisionLetter = vLetter === 'G' || vLetter === 'J';
    const allowTantalum =
      sig >= 10 &&
      exp >= 4 &&
      exp <= 7 &&
      (!isTolCollisionLetter || capCtx || (!resCtx && exp >= 5));

    if (allowTantalum) {
      const pf = sig * Math.pow(10, exp);
      const isLetterE = vLetter === 'E';
      const ratedV = isLetterE ? (hasLowerTrailingE ? 2.5 : 25) : TANTALUM_VOLTAGE_LETTERS[vLetter];
      const voltageLabel = isLetterE
        ? hasLowerTrailingE
          ? '2.5 V DC (lowercase e — verify case size)'
          : '25 V DC (standard automotive E; lowercase e = 2.5 V — verify case size)'
        : `${ratedV} V DC Rated (EIA-535)`;

      const tantConf = capCtx ? 0.97 : resCtx ? 0.52 : isTolCollisionLetter ? 0.88 : 0.92;
      const tantNote = capCtx
        ? `RefDes/package (${ctxLabel}) confirms tantalum capacitor`
        : resCtx
        ? `Demoted: board context (${ctxLabel}) indicates resistor`
        : isLetterE
        ? 'Letter E can indicate 25 V (uppercase) or 2.5 V (lowercase e) — verify case & rail voltage'
        : undefined;

      results.push({
        kind: 'SMD_CAPACITOR_CODE',
        code: clean,
        title: `SMD Tantalum Capacitor (${formatCapacitance(pf)} / ${isLetterE ? (hasLowerTrailingE ? '2.5V' : '25V*') : `${ratedV}V`})`,
        decodedValue: formatCapacitance(pf),
        toleranceOrRating: `${voltageLabel} · ±10% / ±20%`,
        packageHint: 'Tantalum Case A/B/C/D (Polarity bar = POSITIVE anode)',
        automotiveRole: '5V/3.3V LDO output decoupling or Kl.30/Kl.15 bulk transient filtering',
        benchDmmTarget: `Out-of-circuit Capacitance: ${formatCapacitance(pf)}; Power-OFF Ohms > 10 kΩ (not shorted); verify rail ≤ ${ratedV}V`,
        proTip: isLetterE
          ? 'On 12V automotive VBAT rails, tantalum capacitors must be rated ≥25V–35V. Verify the physical case size and original lowercase/uppercase marking before replacing.'
          : 'Tantalum polarity stripe marks POSITIVE (+), opposite of electrolytic cans and diodes. Shorted tantalums commonly kill ECU 5V rails.',
        numericFarads: pf * 1e-12,
        confidence: tantConf,
        contextNote: tantNote,
      });
      matchedTantalumCap = true;
    }
  }

  // 10. 3-Digit Codes: Sub-Ohm Shunts (001..099), Standard Resistors (100..997), Capacitors & Power Inductors
  if (/^\d{3}$/.test(core)) {
    const sig = Number(core.slice(0, 2));
    const exp = Number(core.slice(2, 3));

    // 10a. Sub-ohm 3-digit leading-zero current-sense shunts (e.g., 028 = 28 mΩ, 005 = 5 mΩ on Hitachi/Denso ECUs)
    if (core.startsWith('0') && Number(core) > 0) {
      const shuntOhms = Number(core) / 1000;
      const tolPct = tolInfo?.percent ?? 1;
      const win = buildResistanceWindow(shuntOhms, tolPct);
      const drops = buildShuntVoltageDrops(shuntOhms);
      const shuntConf = shuntPkg ? 0.95 : resCtx ? 0.90 : sig === 0 ? 0.88 : 0.78;
      results.push({
        kind: 'SMD_SHUNT_RESISTOR',
        code: clean,
        title: `Sub-Ohm 3-Digit Current-Sense Shunt (${formatOhms(shuntOhms)})`,
        decodedValue: formatOhms(shuntOhms),
        toleranceOrRating: `${tolText || '±1%'} (1W–3W Metal-Strip / Kelvin Shunt)`,
        packageHint: '2512 / 2010 High-Power Shunt SMD',
        automotiveRole: 'High-current injector, ignition IGBT, or H-bridge emitter current-sense shunt',
        benchDmmTarget: `Power-OFF 4-wire Kelvin or zeroed-lead DMM: ${win ? win.formattedRange : formatOhms(shuntOhms)}`,
        proTip:
          'Leading-zero 3-digit markings (005, 028, 050) on large 2010/2512 pads represent milliohms, not standard multiplier codes. Use the live mV drop calculator to verify current under load.',
        numericOhms: shuntOhms,
        toleranceWindow: win,
        shuntVoltageDrops: drops,
        confidence: shuntConf,
        contextNote:
          shuntPkg || resCtx
            ? `RefDes/package (${ctxLabel}) confirms current-sense shunt`
            : undefined,
      });
    }

    // 10b. Standard 3-Digit SMD Resistor (sig >= 10 prevents 005 from colliding as a bogus 0 Ω jumper)
    if (sig >= 10 && exp <= 7) {
      const ohms = sig * Math.pow(10, exp);
      const tolPct = tolInfo?.percent ?? 5;
      const win = buildResistanceWindow(ohms, tolPct);
      const isCan120 = ohms === 120;
      const isImplausibleHighOhm = ohms >= 5_000_000; // ≥ 5 MΩ is rare on ECUs; e.g. 226 is far more likely 22 µF

      let resConf = isImplausibleHighOhm ? 0.55 : 0.90;
      let resNote: string | undefined;
      if (resCtx) {
        resConf = isImplausibleHighOhm ? 0.86 : 0.96;
        resNote = `RefDes/package (${ctxLabel}) confirms resistor`;
      } else if (capCtx) {
        resConf = isImplausibleHighOhm ? 0.35 : 0.45;
        resNote = `Demoted: board context (${ctxLabel}) indicates capacitor`;
      } else if (indCtx) {
        resConf = 0.48;
        resNote = `Demoted: board context (${ctxLabel}) indicates inductor`;
      } else if (semiCtx) {
        resConf = 0.52;
        resNote = `Demoted: board context (${ctxLabel}) indicates semiconductor`;
      }

      results.push({
        kind: 'SMD_RESISTOR_3DIGIT',
        code: clean,
        title: `3-Digit SMD Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: `${tolText || '±5%'} Standard Thick-Film SMD`,
        packageHint: '0603 / 0805 / 1206 (Black body with white digits)',
        automotiveRole: isCan120
          ? 'CAN Bus 120 Ω termination resistor'
          : 'Pull-up/pull-down, IGBT gate drive, or bias resistor',
        benchDmmTarget: `Power-OFF Resistance: ${win ? win.formattedRange : `${formatOhms(ohms)} ±${tolPct}%`}`,
        proTip: 'Black body with printed digits = SMD resistor. Tan/brown unmarked or tantalum yellow/black body = capacitor.',
        numericOhms: ohms,
        toleranceWindow: win,
        confidence: resConf,
        contextNote: resNote,
      });

      // 10c. 3-Digit SMD Capacitor (skipped if EIA-535 tantalum already produced an identical capacitance match)
      if (!matchedTantalumCap && exp >= 1 && exp <= 6) {
        const pf = sig * Math.pow(10, exp);
        let capConf = exp >= 6 ? 0.86 : 0.72;
        let capNote: string | undefined;
        if (capCtx) {
          capConf = 0.96;
          capNote = `RefDes/package (${ctxLabel}) confirms capacitor — ranked first`;
        } else if (resCtx) {
          capConf = 0.42;
          capNote = `Demoted: board context (${ctxLabel}) indicates resistor`;
        } else if (indCtx) {
          capConf = 0.40;
          capNote = `Demoted: board context (${ctxLabel}) indicates inductor`;
        } else if (semiCtx) {
          capConf = 0.40;
          capNote = `Demoted: board context (${ctxLabel}) indicates semiconductor`;
        }

        results.push({
          kind: 'SMD_CAPACITOR_CODE',
          code: clean,
          title: `SMD Capacitor Interpretation (${formatCapacitance(pf)})`,
          decodedValue: formatCapacitance(pf),
          toleranceOrRating: `${tolText || '±10% / ±20%'} (Tantalum / Film / MLCC)`,
          packageHint: 'Tantalum Case A/B/C/D or Film SMD',
          automotiveRole: '5V/3.3V LDO output decoupling, VBAT bulk filtering, or reset timing',
          benchDmmTarget: `Out-of-circuit Capacitance: ${formatCapacitance(pf)}; Power-OFF Ohms > 10 kΩ (not shorted)`,
          proTip: 'Shorted tantalum decoupling capacitors on the 5V rail are a #1 cause of dead ECUs with hot voltage regulators.',
          numericFarads: pf * 1e-12,
          confidence: capConf,
          contextNote: capNote,
        });
      }

      // 10d. 3-Digit SMD Power Inductor (e.g., 100 = 10 µH, 470 = 47 µH, 221 = 220 µH, 101 = 100 µH)
      if (exp <= 4) {
        const uH = sig * Math.pow(10, exp);
        if (indCtx) {
          results.push(
            makeInductorMatch({
              code: clean,
              uH,
              tolLabel: tolText || '±20%',
              confidence: 0.96,
              contextNote: `RefDes/package (${ctxLabel}) indicates inductor — ranked first`,
            })
          );
        } else if (!resCtx && !capCtx && !semiCtx && exp <= 2 && COMMON_POWER_INDUCTOR_UH.has(uH)) {
          results.push(
            makeInductorMatch({
              code: clean,
              uH,
              tolLabel: tolText || '±20%',
              confidence: 0.64,
            })
          );
        }
      }
    }
  }

  // 11. SMD Chip Fuse Markings (active when F/PF/PTC fuse context is supplied, or explicit amperage like "5A" / "500MA")
  const explicitFuseAmpMatch = clean.match(/^(\d+(?:\.\d+)?)(A|MA)$/);
  if (explicitFuseAmpMatch && (fuseCtx || explicitFuseAmpMatch[2] === 'MA')) {
    const val = Number(explicitFuseAmpMatch[1]);
    const isMa = explicitFuseAmpMatch[2] === 'MA';
    const amps = isMa ? val / 1000 : val;
    if (Number.isFinite(amps) && amps > 0 && amps <= 100) {
      results.push({
        kind: 'SMD_FUSE_MARKING',
        code: clean,
        title: `SMD Protection Fuse (${isMa ? `${val} mA` : `${val} A`})`,
        decodedValue: isMa ? `${val} mA Fuse` : `${val} A Fuse`,
        toleranceOrRating: `${isMa ? `${val} mA` : `${val} A`} Fast-Acting / Resettable PTC`,
        packageHint: '0603 / 1206 / 1812 SMD Fuse',
        automotiveRole: 'ECU Kl.30/Kl.15 input branch protection, sensor 5V rail fuse, or actuator feed protection',
        benchDmmTarget: 'Power-OFF Continuity / Ohms: < 0.3 Ω when intact; OL (> 10 Ω) = BLOWN fuse',
        proTip: 'Never replace a blown ECU SMD fuse without checking downstream TVS diodes and capacitors for a dead short to ground first.',
        confidence: fuseCtx ? 0.97 : 0.85,
        contextNote: fuseCtx ? `RefDes/package (${ctxLabel}) confirms SMD fuse` : undefined,
      });
    }
  } else if (fuseCtx && SMD_FUSE_ALPHA_TABLE[clean]) {
    const fuseEntry = SMD_FUSE_ALPHA_TABLE[clean];
    results.push({
      kind: 'SMD_FUSE_MARKING',
      code: clean,
      title: fuseEntry.note,
      decodedValue: `${fuseEntry.amps} A Fuse`,
      toleranceOrRating: `${fuseEntry.amps} A (Littelfuse / Bussmann SMD Code)`,
      packageHint: '0603 / 1206 Ceramic SMD Fuse',
      automotiveRole: 'ECU power rail or sensor-feed overcurrent protection',
      benchDmmTarget: 'Power-OFF Continuity / Ohms: < 0.3 Ω when intact; OL = BLOWN',
      proTip: 'Verify fuse body color and manufacturer datasheet before substituting — SMD fuse alpha codes vary slightly across vendors.',
      confidence: 0.95,
      contextNote: `RefDes/package (${ctxLabel}) confirms SMD fuse`,
    });
  }

  return results.sort((a, b) => b.confidence - a.confidence);
}
