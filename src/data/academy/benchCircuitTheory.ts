/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { EcuPin } from '../../types/ecu';

export type BenchTestDiscipline = 'COLD_PSU_OFF' | 'LIVE_PSU_ON' | 'COLD_THEN_LIVE';

export interface BenchCircuitTheorySpec {
  key: string;
  pinLabel: string;
  circuitTitle: string;
  categoryLabel: string;
  testDiscipline: BenchTestDiscipline;
  expectedBenchWindow: string;
  whyWeTestEn: string;
  whyWeTestTl: string;
  faultSignatureHint: string;
  standardsBadge: string;
  relatedModuleId: string;
  relatedExerciseCode: string;
}

export const GENERAL_BENCH_THEORY: BenchCircuitTheorySpec = {
  key: 'general-bench',
  pinLabel: 'BENCH ORDER',
  circuitTitle: 'Automotive Electrical Diagnostic Sequence',
  categoryLabel: 'Power · Ground · Reference · Signal',
  testDiscipline: 'COLD_THEN_LIVE',
  expectedBenchWindow: 'GND < 2 Ω (OFF) · KL30/15 ~12.6 V · VREF 5.0 V',
  whyWeTestEn:
    'Every reliable ECU diagnosis follows the electrical hierarchy: confirm low-resistance grounds with PSU OFF, verify constant KL30 and switched KL15 feeds under load, validate the 5V VREF rail, and only then interpret sensor or actuator signals.',
  whyWeTestTl:
    'Ang tamang ECU diagnostics ay laging sumusunod sa pagkakasunod: cold ground check habang OFF ang PSU, KL30/KL15 power feed, 5V VREF regulator, at saka pa lang ang sensor o actuator signal.',
  faultSignatureHint:
    'Select any ECU pin or sensor terminal on the bench schematic to inspect its specific circuit physics and fault signature.',
  standardsBadge: 'TESDA NC II · ASE A6-A1',
  relatedModuleId: 'univ-l1-01-psu-safety-ground',
  relatedExerciseCode: 'LAB-01',
};

export const BENCH_CIRCUIT_THEORY_BY_PIN_ID: Readonly<Record<string, BenchCircuitTheorySpec>> = {
  'ecu-pin-1': {
    key: 'ecu-pin-1',
    pinLabel: 'Pin 1 · KL31',
    circuitTitle: 'Primary ECU Power Ground (KL31)',
    categoryLabel: 'Power Return Path',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '< 2.0 Ω (PSU OFF) · < 0.15 V drop (PSU ON)',
    whyWeTestEn:
      'Power ground carries the return current for internal ECU regulators and actuator drivers. Testing cold resistance first catches open wires safely, while loaded voltage drop (V = I × R) exposes hidden corrosion that passes a simple buzzer test.',
    whyWeTestTl:
      'Dito bumabalik ang kuryente ng buong ECU. Ang cold resistance check ay nakakahuli ng putol na wire, habang ang loaded voltage drop (V = I × R) ang nagbubunyag ng kalawang na nakakalusot sa continuity buzzer.',
    faultSignatureHint:
      'High ground resistance elevates chassis-referenced pin voltage above 0.2 V, triggering P0562 and skewing every analog sensor reading upward.',
    standardsBadge: 'TESDA NC II/III · ASE A6-A3',
    relatedModuleId: 'univ-l2-09-ground-voltage-drop',
    relatedExerciseCode: 'LAB-09',
  },
  'ecu-pin-2': {
    key: 'ecu-pin-2',
    pinLabel: 'Pin 2 · KL31_2',
    circuitTitle: 'Secondary ECU Power Ground (KL31_2)',
    categoryLabel: 'Redundant Ground Return',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '< 2.0 Ω (PSU OFF) · < 0.15 V drop (PSU ON)',
    whyWeTestEn:
      'ECUs split high-current ground returns across multiple pins to minimize shared-ground noise and voltage bounce when injectors or coils switch. Comparing KL31_2 against KL31 isolates a single corroded ground branch.',
    whyWeTestTl:
      'Hiniwalay ng ECU ang maraming ground pin para hindi maapektuhan ng ingay ng injector/coil ang logic ground. Ang pagkumpara ng KL31_2 sa KL31 ay mabilis makahanap ng isang mahinang ground branch.',
    faultSignatureHint:
      'If KL31 reads high Ω while KL31_2 stays < 0.5 Ω, the fault is isolated to the Pin 1 harness branch rather than the PSU negative rail.',
    standardsBadge: 'TESDA NC III · ASE A6-A3',
    relatedModuleId: 'univ-l2-09-ground-voltage-drop',
    relatedExerciseCode: 'LAB-09',
  },
  'ecu-pin-3': {
    key: 'ecu-pin-3',
    pinLabel: 'Pin 3 · KL30',
    circuitTitle: 'Constant Battery +12V Feed (KL30)',
    categoryLabel: 'Primary Power Supply',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '12.0 – 14.4 V DC (nominal 12.6 V)',
    whyWeTestEn:
      'KL30 supplies unswitched battery power for ECU keep-alive memory and main voltage regulators. Measuring live voltage at the ECU pin verifies that battery potential actually arrives under operating current without upstream fuse or harness drop.',
    whyWeTestTl:
      'Ang KL30 ang direktang battery +12V supply ng ECU. Ang live test sa mismong pin ay nagpapatunay na walang malaking voltage drop sa fuse o harness papasok sa ECU.',
    faultSignatureHint:
      'Missing or low KL30 prevents ECU boot, collapses downstream 5V VREF, and causes total no-communication.',
    standardsBadge: 'TESDA NC II · ASE A6-A1',
    relatedModuleId: 'univ-l1-01-psu-safety-ground',
    relatedExerciseCode: 'LAB-01',
  },
  'ecu-pin-4': {
    key: 'ecu-pin-4',
    pinLabel: 'Pin 4 · KL15',
    circuitTitle: 'Switched Ignition Wake-Up Input (KL15)',
    categoryLabel: 'Ignition Wake-Up Control',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '11.5 – 14.4 V DC when Key ON',
    whyWeTestEn:
      'KL15 tells the ECU power-management IC that the ignition switch is ON, commanding it to pull in the Main EFI Relay and enable the 5V sensor regulator. Without KL15, an ECU with healthy KL30 remains asleep.',
    whyWeTestTl:
      'Ang KL15 ang signal na naka-ON ang susi para gumising ang ECU, paandarin ang Main Relay, at buksan ang 5V sensor regulator.',
    faultSignatureHint:
      '0 V on KL15 with good KL30 leaves the ECU dormant—no 5V VREF, no MRELAY pull-down, and no OBD-II scan response.',
    standardsBadge: 'TESDA NC II/III · ASE A6-F2',
    relatedModuleId: 'univ-l2-08-main-relay-control',
    relatedExerciseCode: 'LAB-08',
  },
  'ecu-pin-5': {
    key: 'ecu-pin-5',
    pinLabel: 'Pin 5 · VREF_5V',
    circuitTitle: 'Regulated 5.00V Sensor Reference Rail',
    categoryLabel: 'Precision Sensor Supply',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '4.75 – 5.25 V DC (PSU ON) · > 200 Ω to GND (OFF)',
    whyWeTestEn:
      'The ECU internal LDO regulator outputs precision 5.00 V to power ratiometric sensors (TPS, MAP, APP). Because sensors share this current-limited rail, one external short drags VREF down and generates multiple simultaneous low-input DTCs (P0642).',
    whyWeTestTl:
      'Naglalabas ng eksaktong 5.00 V ang ECU LDO regulator para sa TPS at MAP. Kapag may isang nag-short sa shared bus, sabay-sabay na bumabagsak ang mga sensor (P0642).',
    faultSignatureHint:
      'If VREF collapses below 1.5 V live, switch PSU OFF and check Ω to GND—unplugging external sensors separates a harness/sensor short from an internal ECU LDO failure.',
    standardsBadge: 'TESDA NC II/III · ASE A6-A4 · L1-A6',
    relatedModuleId: 'univ-l1-02-vref-circuit-drop',
    relatedExerciseCode: 'LAB-02',
  },
  'ecu-pin-6': {
    key: 'ecu-pin-6',
    pinLabel: 'Pin 6 · SGND',
    circuitTitle: 'Dedicated Analog Sensor Ground (SGND)',
    categoryLabel: 'Low-Noise Analog Return',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '< 1.5 Ω to KL31 (OFF) · < 0.05 V (ON)',
    whyWeTestEn:
      'Analog sensors return through a clean ECU-internal ground pin isolated from heavy ignition/injector return currents so millivolt sensor signals stay accurate.',
    whyWeTestTl:
      'Hiwalay ang Sensor Ground (SGND) sa malakas na power ground upang hindi magulo ng electrical noise ang eksaktong boltahe ng TPS, MAP, at ECT.',
    faultSignatureHint:
      'An open SGND floats sensor returns toward 5 V, forcing TPS/MAP/ECT signals artificially high simultaneously.',
    standardsBadge: 'TESDA NC II · ASE A6-A4',
    relatedModuleId: 'univ-l1-01-psu-safety-ground',
    relatedExerciseCode: 'LAB-01',
  },
  'ecu-pin-7': {
    key: 'ecu-pin-7',
    pinLabel: 'Pin 7 · TPS_SIG',
    circuitTitle: 'Throttle Position Sensor (TPS) Potentiometer Signal',
    categoryLabel: 'Ratiometric Voltage Divider',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '0.45 – 4.55 V DC (~1.28 V @ 20% idle)',
    whyWeTestEn:
      'A 3-wire TPS acts as a variable voltage divider between 5V VREF and SGND. Testing signal voltage while sweeping throttle verifies wiper continuity while leaving ~0.5 V headroom at idle so the ECU distinguishes idle from a 0 V short (P0122).',
    whyWeTestTl:
      'Gumagana ang TPS bilang voltage divider sa pagitan ng 5V VREF at SGND. Ang ~0.5–4.5 V range ay nagbibigay ng safety margin para makilala ng ECU ang totoong 0 V short (P0122).',
    faultSignatureHint:
      'Stuck < 0.2 V triggers P0122—always verify 5.0 V on Pin 5 VREF first before condemning the TPS potentiometer.',
    standardsBadge: 'TESDA NC II · ASE A6-A5',
    relatedModuleId: 'univ-l1-04-tps-low-p0122',
    relatedExerciseCode: 'LAB-04',
  },
  'ecu-pin-8': {
    key: 'ecu-pin-8',
    pinLabel: 'Pin 8 · MAP_SIG',
    circuitTitle: 'Manifold Absolute Pressure (MAP) Transducer Signal',
    categoryLabel: 'Piezoresistive Analog Input',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '0.50 – 4.50 V DC (~1.58 V @ 42 kPa idle)',
    whyWeTestEn:
      'MAP converts intake vacuum/pressure into a linear 0.5–4.5 V signal used for fuel density calculation. Combining live voltage testing with cold harness continuity separates a cut signal wire (OL) from a faulty pressure transducer.',
    whyWeTestTl:
      'Ginagawang linear voltage ng MAP ang intake vacuum para sa fuel calculation. Ang live voltage at cold continuity check ang nagpapakita kung putol ang wire o sira ang sensor.',
    faultSignatureHint:
      'An open MAP wire or short-to-ground drops input below threshold, setting P0107 and causing rich/stall drivability issues.',
    standardsBadge: 'TESDA NC II · ASE A6-A2',
    relatedModuleId: 'univ-l1-03-open-vs-short-continuity',
    relatedExerciseCode: 'LAB-03',
  },
  'ecu-pin-9': {
    key: 'ecu-pin-9',
    pinLabel: 'Pin 9 · ECT_SIG',
    circuitTitle: 'Engine Coolant Temperature (ECT) NTC Thermistor',
    categoryLabel: 'Internal Pull-Up Divider (2.2 kΩ)',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '~0.55 V warm (85 °C) · ~2.5–3.5 V cold',
    whyWeTestEn:
      'An NTC thermistor decreases resistance as coolant heats up, forming a voltage divider with the ECU’s internal 2.2 kΩ pull-up resistor to 5 V. Cold resistance checks to ground immediately spot a pinched wire mimicking extreme overheat (P0117).',
    whyWeTestTl:
      'Bumababa ang resistance ng NTC ECT habang umiinit ang makina kasama ang internal 2.2 kΩ pull-up ng ECU. Ang short-to-ground ay nagmumukhang sobrang init na makina (P0117).',
    faultSignatureHint:
      'Near 0 V live and < 5 Ω to GND cold = short-to-ground (P0117); stuck at 5.0 V live = open wire or unplugged sensor (P0118).',
    standardsBadge: 'TESDA NC II · ASE A6-A2',
    relatedModuleId: 'univ-l1-03-open-vs-short-continuity',
    relatedExerciseCode: 'LAB-03',
  },
  'ecu-pin-10': {
    key: 'ecu-pin-10',
    pinLabel: 'Pin 10 · INJ_1',
    circuitTitle: 'Fuel Injector #1 Low-Side PWM Driver',
    categoryLabel: 'Inductive Solenoid Actuator',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '~12.6 V idle · pulsed LOW at firing Hz',
    whyWeTestEn:
      'Injectors receive constant +12 V through the coil while the ECU low-side MOSFET pulses Pin 10 to ground synchronized to CKP RPM. Verifying both steady coil feed (~12.6 V) and active switching frequency isolates open coils/drivers (P0201) from missing crank sync (P0335).',
    whyWeTestTl:
      'May +12 V sa kabilang dulo ng injector at ang ECU MOSFET ang nagpupulse ng ground sa Pin 10 batay sa CKP RPM. Ipinapakita nito kung open coil/driver (P0201) o walang CKP sync (P0335).',
    faultSignatureHint:
      '0 Hz switching with CKP active = open injector coil/driver (P0201); 0 V static = missing +12 V feed or open coil upstream.',
    standardsBadge: 'TESDA NC III · ASE L1-B2',
    relatedModuleId: 'univ-l2-06-injector-pwm-open',
    relatedExerciseCode: 'LAB-06',
  },
  'ecu-pin-11': {
    key: 'ecu-pin-11',
    pinLabel: 'Pin 11 · IGN_1',
    circuitTitle: 'Ignition Coil #1 MOSFET / IGBT Trigger Driver',
    categoryLabel: 'Ignition Driver Stage',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '0.40 – 0.75 V Cold Diode Drop (PSU OFF)',
    whyWeTestEn:
      'Board-level cold diode-drop testing (PSU OFF, DMM Diode mode, Red on GND, Black on Pin 11) measures the silicon body/ESD junction of the ignition driver safely—catching shorted or open MOSFETs/IGBTs (P0351) before risking coil burn-up.',
    whyWeTestTl:
      'Ang cold diode-drop test habang OFF ang PSU (Red sa GND, Black sa Pin 11) ay ligtas na nakakahuli ng shorted (~0.00 V) o putol (OL) na ignition MOSFET/IGBT bago masunog ang coil.',
    faultSignatureHint:
      'Diode drop near 0.00 V in both polarities confirms a shorted driver stage; OL indicates an open bond wire or blown driver trace.',
    standardsBadge: 'TESDA NC III · OEM L3 · ASE L1-B5',
    relatedModuleId: 'univ-l3-12-mosfet-cold-diode-drop',
    relatedExerciseCode: 'LAB-12',
  },
  'ecu-pin-12': {
    key: 'ecu-pin-12',
    pinLabel: 'Pin 12 · MRELAY',
    circuitTitle: 'Main EFI Relay Low-Side Control Output',
    categoryLabel: 'Relay Driver Control',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '< 1.0 V when commanded ON · ~12.6 V OFF',
    whyWeTestEn:
      'When KL15 wakes the ECU, the MRELAY low-side transistor grounds the relay coil winding so main battery power reaches injectors and sensors. Checking Pin 12 verifies whether the ECU is actually commanding the relay closed.',
    whyWeTestTl:
      'Kapag pumasok ang KL15, hinihila ng ECU ang Pin 12 pababa sa ground (< 1 V) para umandar ang Main EFI Relay at magbigay ng +12 V sa mga actuator.',
    faultSignatureHint:
      'Stuck near 12.6 V when KL15 is ON indicates missing wake-up or open low-side driver (P0685); stuck near 0 V without KL15 indicates a shorted driver.',
    standardsBadge: 'TESDA NC III · ASE A6-F2',
    relatedModuleId: 'univ-l2-08-main-relay-control',
    relatedExerciseCode: 'LAB-08',
  },
  'ecu-pin-13': {
    key: 'ecu-pin-13',
    pinLabel: 'Pin 13 · CAN_H',
    circuitTitle: 'High-Speed CAN-Bus High Line (ISO 11898)',
    categoryLabel: '500 kbps Differential Network',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '60 Ω to CAN_L (OFF) · 2.5–3.5 V DC (ON)',
    whyWeTestEn:
      'Two 120 Ω terminating resistors sit in parallel across CAN_H and CAN_L (120 || 120 = 60 Ω) to prevent signal reflections. Cold resistance checks expose open backbones (120 Ω), while live bias voltage reveals dominant shorts-to-ground (0 V, U0073).',
    whyWeTestTl:
      'May dalawang 120 Ω terminator sa CAN bus (120 || 120 = 60 Ω). Ang 120 Ω cold reading ay open bus (U0100), at ang 0 V live bias ay short-to-ground (U0073).',
    faultSignatureHint:
      '120 Ω cold = one open terminator/branch; < 5 Ω to GND = dominant short shutting down the entire bus (U0073).',
    standardsBadge: 'TESDA NC III · ASE A6-H1 · L1-C4',
    relatedModuleId: 'univ-l2-07-can-60ohm-termination',
    relatedExerciseCode: 'LAB-07',
  },
  'ecu-pin-14': {
    key: 'ecu-pin-14',
    pinLabel: 'Pin 14 · CAN_L',
    circuitTitle: 'High-Speed CAN-Bus Low Line (ISO 11898)',
    categoryLabel: '500 kbps Differential Network',
    testDiscipline: 'COLD_THEN_LIVE',
    expectedBenchWindow: '60 Ω to CAN_H (OFF) · 1.5–2.5 V DC (ON)',
    whyWeTestEn:
      'CAN_L mirrors CAN_H in opposite polarity around 2.5 V so electromagnetic interference cancels out across the twisted pair. Measuring both recessive bias (~2.5 V) and cold differential resistance (60 Ω) validates physical-layer health.',
    whyWeTestTl:
      'Kabaligtaran ng CAN_H ang galaw ng CAN_L palayo sa 2.5 V para malabanan ang ingay sa sasakyan. Ang 60 Ω cold test at ~2.5 V bias ay nagkukumpirma ng maayos na physical layer.',
    faultSignatureHint:
      'CAN_H and CAN_L should mirror around 2.5 V (sum ≈ 5.0 V); collapsing to 0 V or sticking at 12 V halts module communication.',
    standardsBadge: 'TESDA NC III · ASE A6-H1 · L1-C4',
    relatedModuleId: 'univ-l3-10-can-short-bus-drop',
    relatedExerciseCode: 'LAB-10',
  },
  'ecu-pin-15': {
    key: 'ecu-pin-15',
    pinLabel: 'Pin 15 · O2_SIG',
    circuitTitle: 'Upstream Oxygen (O2) Zirconia Nernst Sensor',
    categoryLabel: 'Self-Generating Voltage Cell',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '0.10 – 0.90 V DC switching (~0.45 V bias)',
    whyWeTestEn:
      'A heated zirconia O2 sensor generates its own 0.1 V (lean) to 0.9 V (rich) voltage above 300 °C. High-impedance DMM/scope measurement avoids loading down the microamp sensor cell.',
    whyWeTestTl:
      'Gumagawa ng sariling 0.1–0.9 V signal ang O2 sensor batay sa dami ng oxygen sa tambutso. Kailangan ng high-impedance DMM para hindi bumagsak ang mahinang signal nito.',
    faultSignatureHint:
      'Flatlined at 0.45 V bias = open signal/unheated sensor; pinned near 0.0 V = short-to-ground or severe vacuum lean fault.',
    standardsBadge: 'TESDA NC III · ASE L1-A3',
    relatedModuleId: 'univ-l1-03-open-vs-short-continuity',
    relatedExerciseCode: 'LAB-03',
  },
  'ecu-pin-16': {
    key: 'ecu-pin-16',
    pinLabel: 'Pin 16 · FP_RELAY',
    circuitTitle: 'Fuel Pump Relay Low-Side Driver',
    categoryLabel: 'Safety-Gated Relay Output',
    testDiscipline: 'LIVE_PSU_ON',
    expectedBenchWindow: '< 1.0 V when priming/running · ~12.6 V idle',
    whyWeTestEn:
      'For crash safety, the ECU only primes the fuel pump relay briefly at Key ON and keeps it grounded only while receiving valid CKP RPM pulses. Testing Pin 16 confirms whether a no-fuel issue is electrical control vs. mechanical pump.',
    whyWeTestTl:
      'Para sa kaligtasan, binubuksan lang ng ECU ang fuel pump relay habang prime at habang may CKP RPM signal. Pinaghihiwalay nito ang sira sa ECU control vs. sirang fuel pump.',
    faultSignatureHint:
      'No ground pulse during cranking? Verify CKP signal (LAB-05) before condemning the fuel pump relay driver.',
    standardsBadge: 'TESDA NC III · ASE A6-F2',
    relatedModuleId: 'univ-l2-05-ckp-sensor-no-pulse',
    relatedExerciseCode: 'LAB-05',
  },
};

/**
 * Resolves a dynamic Why-We-Test Theory Card specification for any selected ECU pin,
 * sensor terminal, or circuit ID on the live bench.
 */
export function resolveBenchCircuitTheory(
  selectedPinId: string | null | undefined,
  pins?: readonly EcuPin[]
): BenchCircuitTheorySpec {
  if (!selectedPinId) return GENERAL_BENCH_THEORY;

  const direct = BENCH_CIRCUIT_THEORY_BY_PIN_ID[selectedPinId];
  if (direct) return direct;

  const lower = selectedPinId.toLowerCase();
  if (lower.includes('tps')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-7'];
  if (lower.includes('map')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-8'];
  if (lower.includes('ect')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-9'];
  if (lower.includes('inj')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-10'];
  if (lower.includes('ign')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-11'];
  if (lower.includes('can-h') || lower.includes('can_h')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-13'];
  if (lower.includes('can-l') || lower.includes('can_l')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-14'];
  if (lower.includes('vref') || lower.includes('5v')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-5'];
  if (lower.includes('mrelay') || lower.includes('relay')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-12'];
  if (lower.includes('kl30') || lower.includes('vbat') || lower.includes('psu-pos')) {
    return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-3'];
  }
  if (lower.includes('kl15')) return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-4'];
  if (lower.includes('gnd') || lower.includes('kl31')) {
    return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-1'];
  }

  // Fallback by pin category if custom ECU pin object exists
  const matchedPin = pins?.find((p) => p.id === selectedPinId);
  if (matchedPin) {
    if (matchedPin.category === 'ground') return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-1'];
    if (matchedPin.category === 'power') return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-3'];
    if (matchedPin.category === 'reference') return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-5'];
    if (matchedPin.category === 'communication') return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-13'];
    if (matchedPin.category === 'actuator_out') return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-10'];
    if (matchedPin.category === 'sensor_in') return BENCH_CIRCUIT_THEORY_BY_PIN_ID['ecu-pin-7'];
  }

  return GENERAL_BENCH_THEORY;
}
