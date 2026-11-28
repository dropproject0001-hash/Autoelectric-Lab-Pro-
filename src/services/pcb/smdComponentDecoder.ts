/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Universal Offline Automotive SMD & Passive Marking Decoder.
 * Decodes 3-digit, 4-digit, EIA-96 1% precision resistors, low-ohm current-sense shunts
 * (R010, 0R05, 1R5, R100), SMD capacitor codes (104, 226), and common automotive
 * SOT-23 / SOD-123 / SMA / SMB / SMC semiconductor top-markings.
 */

export type SmdDecodedKind =
  | 'SMD_RESISTOR_3DIGIT'
  | 'SMD_RESISTOR_4DIGIT'
  | 'SMD_RESISTOR_EIA96'
  | 'SMD_SHUNT_RESISTOR'
  | 'SMD_CAPACITOR_CODE'
  | 'SMD_SEMICONDUCTOR_MARKING';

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
  confidence: number;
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
    markings: ['Y1', 'J3Y'],
    partNumber: 'SS8050 / S8050 (High-Current NPN Transistor)',
    packageHint: 'SOT-23 (3-pin)',
    rating: '25V–40V / 1.5A NPN BJT',
    automotiveRole: 'Small relay coil / buzzer / solenoid pre-driver on automotive modules',
    benchDmmTarget: 'Diode mode: B→E = 0.62–0.72V, B→C = 0.62–0.72V; C↔E = OL',
    proTip: 'Check the adjacent freewheeling diode when replacing a blown SS8050 — an open flyback diode kills replacement BJTs.',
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
    markings: ['B340', 'B340A', 'SS34', 'SK34'],
    partNumber: 'SS34 / B340A (3A 40V Schottky Barrier Rectifier)',
    packageHint: 'DO-214AC (SMA) / DO-214AA (SMB)',
    rating: '40V / 3.0A low-Vf Schottky',
    automotiveRole: 'ECU Kl.30/Kl.15 series reverse-polarity blocking diode & buck converter catch diode',
    benchDmmTarget: 'Diode mode: 0.18–0.32V forward, OL reverse',
    proTip: 'If ECU has 12V on the connector pin but 0V at the main bulk capacitor, check SS34/B340A for open circuit or lifted solder fillet.',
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

export function formatCapacitance(pf: number): string {
  if (!Number.isFinite(pf) || pf <= 0) return 'N/A';
  if (pf < 1000) return `${Number(pf.toFixed(1))} pF`;
  if (pf < 1_000_000) return `${Number((pf / 1000).toFixed(2))} nF`;
  return `${Number((pf / 1_000_000).toFixed(2))} µF`;
}

/**
 * Decodes any automotive SMD marking code (resistors, shunts, EIA-96, capacitors,
 * and SOT-23/SMA/SMB/SMC semiconductor top-markings) into actionable bench diagnostics.
 */
export function decodeSmdComponentMarking(rawInput: string): SmdDecodedMatch[] {
  const clean = rawInput.trim().toUpperCase().replace(/\s+/g, '');
  if (!clean || clean.length > 16) return [];

  const results: SmdDecodedMatch[] = [];

  // 1. Automotive SOT-23 / SOD-123 / SMA / SMB / SMC Semiconductor Marking Lookup
  for (const entry of AUTOMOTIVE_SMD_SEMICONDUCTOR_DB) {
    if (entry.markings.some((m) => m.toUpperCase() === clean)) {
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
        confidence: 0.94,
      });
    }
  }

  // 2. Zero-ohm jumper ("0", "000", "0000")
  if (/^0{1,4}$/.test(clean)) {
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
    return results;
  }

  // 3. R-Notation Low-Ohm / Current-Sense Shunt Resistor (e.g., R010, 0R05, R100, 1R5, 4R7, 22R)
  const rShuntMatch = clean.match(/^(\d*)R(\d+)$/);
  if (rShuntMatch && (rShuntMatch[1].length > 0 || rShuntMatch[2].length > 0)) {
    const intPart = rShuntMatch[1] || '0';
    const fracPart = rShuntMatch[2];
    const ohms = Number(`${intPart}.${fracPart}`);
    if (Number.isFinite(ohms) && ohms >= 0) {
      const isShunt = ohms <= 1.0;
      results.push({
        kind: 'SMD_SHUNT_RESISTOR',
        code: clean,
        title: isShunt
          ? `Low-Ohm Current-Sense Shunt (${formatOhms(ohms)})`
          : `SMD Precision Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: isShunt ? '±1% (1W–3W Kelvin Current Sense)' : '±1% / ±5% SMD',
        packageHint: isShunt ? '2512 / 2010 High-Power Shunt SMD' : '0805 / 1206 SMD',
        automotiveRole: isShunt
          ? 'Injector/Ignition IGBT emitter or H-bridge motor current-sense feedback to ECU'
          : 'Current-limiting or gate-drive series resistor on ECU driver stage',
        benchDmmTarget: `4-wire Kelvin or zeroed-lead DMM: ${formatOhms(ohms)} (subtract test-lead resistance ~0.1–0.3Ω)`,
        proTip: isShunt
          ? 'When an IGBT or injector driver shorts, this shunt resistor often cracks or drifts high — causing false overcurrent shutdown or misfire DTCs.'
          : 'Measure with ECU power OFF; out-of-tolerance high resistance starves driver gates.',
        numericOhms: ohms,
        confidence: 0.96,
      });
    }
  }

  // 4. EIA-96 1% Precision 3-Character Code (e.g., 01C, 68X, 01B, 47A)
  const eiaMatch = clean.match(/^(\d{2})([A-Z])$/);
  if (eiaMatch) {
    const mantissa = EIA96_MANTISSA[eiaMatch[1]];
    const mult = EIA96_MULTIPLIER[eiaMatch[2]];
    if (mantissa !== undefined && mult !== undefined) {
      const ohms = mantissa * mult;
      results.push({
        kind: 'SMD_RESISTOR_EIA96',
        code: clean,
        title: `EIA-96 1% Precision SMD Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: '±1% Precision (E96 Series)',
        packageHint: '0603 / 0805 Precision SMD',
        automotiveRole: 'ECU ADC voltage divider, 5V reference feedback, CAN termination, or op-amp gain network',
        benchDmmTarget: `Power-OFF Resistance: ${formatOhms(ohms)} ±1% (in-circuit reading may be slightly lower due to parallel paths)`,
        proTip: 'EIA-96 1% resistors are used on critical ECU sensor dividers and LDO feedback loops — always replace with a 1% tolerance part, never a 5% substitute.',
        numericOhms: ohms,
        confidence: 0.95,
      });
    }
  }

  // 5. Standard 4-Digit Precision SMD Resistor (e.g., 4701 -> 4.7 kΩ, 1002 -> 10 kΩ, 1200 -> 120 Ω)
  if (/^\d{4}$/.test(clean)) {
    const sig = Number(clean.slice(0, 3));
    const exp = Number(clean.slice(3, 4));
    if (exp <= 6) {
      const ohms = sig * Math.pow(10, exp);
      const isCanTerm = Math.abs(ohms - 120) < 0.5 || Math.abs(ohms - 60) < 0.5;
      results.push({
        kind: 'SMD_RESISTOR_4DIGIT',
        code: clean,
        title: `4-Digit Precision SMD Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: '±1% Precision SMD',
        packageHint: '0805 / 1206 SMD',
        automotiveRole: isCanTerm
          ? 'CAN Bus 120 Ω / Split-Termination (2×60 Ω) network resistor'
          : 'Precision pull-up/pull-down, ADC scaling divider, or gate resistor',
        benchDmmTarget: `Power-OFF Resistance: ${formatOhms(ohms)} ±1%`,
        proTip: isCanTerm
          ? 'Two 60 Ω (60R0) or one 120 Ω (1200) resistor sits directly across CAN-H and CAN-L near the transceiver.'
          : 'Check for corrosion/cracked end-caps if voltage divider readings drift with temperature.',
        numericOhms: ohms,
        confidence: 0.93,
      });
    }
  }

  // 6. Standard 3-Digit SMD Resistor AND/OR Capacitor Code (e.g., 103 -> 10 kΩ / 10 nF, 104 -> 100 kΩ / 100 nF)
  if (/^\d{3}$/.test(clean)) {
    const sig = Number(clean.slice(0, 2));
    const exp = Number(clean.slice(2, 3));
    if (exp <= 7) {
      const ohms = sig * Math.pow(10, exp);
      const isCan120 = ohms === 120;
      results.push({
        kind: 'SMD_RESISTOR_3DIGIT',
        code: clean,
        title: `3-Digit SMD Resistor (${formatOhms(ohms)})`,
        decodedValue: formatOhms(ohms),
        toleranceOrRating: '±5% Standard Thick-Film SMD',
        packageHint: '0603 / 0805 / 1206 (Black body with white digits)',
        automotiveRole: isCan120
          ? 'CAN Bus 120 Ω termination resistor'
          : 'Pull-up/pull-down, IGBT gate drive, or bias resistor',
        benchDmmTarget: `Power-OFF Resistance: ${formatOhms(ohms)} ±5%`,
        proTip: 'Black body with printed digits = SMD resistor. Tan/brown unmarked or tantalum yellow/black body = capacitor.',
        numericOhms: ohms,
        confidence: 0.90,
      });

      // Also offer Capacitor interpretation for common 3-digit tantalum/film codes (e.g., 104, 105, 226, 476)
      if (exp >= 1 && exp <= 6) {
        const pf = sig * Math.pow(10, exp);
        results.push({
          kind: 'SMD_CAPACITOR_CODE',
          code: clean,
          title: `SMD Capacitor Interpretation (${formatCapacitance(pf)})`,
          decodedValue: formatCapacitance(pf),
          toleranceOrRating: '±10% / ±20% (Tantalum / Film / MLCC)',
          packageHint: 'Tantalum Case A/B/C/D or Film SMD',
          automotiveRole: '5V/3.3V LDO output decoupling, VBAT bulk filtering, or reset timing',
          benchDmmTarget: `Out-of-circuit Capacitance: ${formatCapacitance(pf)}; Power-OFF Ohms > 10 kΩ (not shorted)`,
          proTip: 'Shorted tantalum decoupling capacitors on the 5V rail are a #1 cause of dead ECUs with hot voltage regulators.',
          numericFarads: pf * 1e-12,
          confidence: 0.72,
        });
      }
    }
  }

  return results.sort((a, b) => b.confidence - a.confidence);
}
