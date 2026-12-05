/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { RepairReferenceRecord } from '../types/automotiveKnowledge';
import type {
  EcuPcbComponentRecord,
  EcuPcbComponentRole,
  EcuPcbComponentsCatalogManifest,
} from '../types/ecuPcbComponentCatalog';
import catalogManifestJson from '../data/pcb/ecuPcbComponentsCatalog.json';
import {
  decodeSmdComponentMarking,
  type SmdDecodedMatch,
} from './pcb/smdComponentDecoder';

const PCB_COMPONENTS_MANIFEST = catalogManifestJson as unknown as EcuPcbComponentsCatalogManifest;

export function getEcuPcbComponentsManifest(): EcuPcbComponentsCatalogManifest {
  return PCB_COMPONENTS_MANIFEST;
}

export function getAllEcuPcbComponents(): EcuPcbComponentRecord[] {
  return PCB_COMPONENTS_MANIFEST.records || [];
}

export interface VisualScanComponentQuery {
  refDes?: string;
  partNumber?: string;
  label?: string;
  category?: string;
  packageType?: string;
  markingText?: string;
  notes?: string;
}

export interface VisualComponentIdentificationMatch {
  component: EcuPcbComponentRecord;
  matchConfidence: number;
  matchReason: string;
}

function normalizeMarking(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
}

/**
 * Identifies an ECU PCB component from actual visual scan attributes
 * (part number, silkscreen/laser marking, refDes prefix, category, package, notes)
 * and returns ranked matches with full electrical bench specs, technician pro tips,
 * and step-by-step guided repair instructions.
 */
export function identifyPcbComponentFromVisualScan(
  input: VisualScanComponentQuery
): VisualComponentIdentificationMatch[] {
  const combinedRaw = [
    input.partNumber,
    input.markingText,
    input.label,
    input.refDes,
    input.category,
    input.packageType,
    input.notes,
  ]
    .filter(Boolean)
    .join(' ');

  if (!combinedRaw.trim()) return [];

  const combinedUpper = combinedRaw.toUpperCase();
  const combinedNorm = normalizeMarking(combinedRaw);
  const refPrefix = (input.refDes || '').toUpperCase().replace(/[0-9].*$/, '').trim();
  const lower = combinedRaw.toLowerCase();

  const matches: VisualComponentIdentificationMatch[] = [];

  for (const comp of getAllEcuPcbComponents()) {
    let score = 0;
    const reasons: string[] = [];

    const normPart = normalizeMarking(comp.partNumber);
    if (normPart.length >= 4 && combinedNorm.includes(normPart)) {
      score += 100;
      reasons.push(`Exact part number match (${comp.partNumber})`);
    }

    for (const alias of comp.markingAliases) {
      const normAlias = normalizeMarking(alias);
      if (normAlias.length >= 3 && combinedNorm.includes(normAlias)) {
        score += 85;
        reasons.push(`Laser/silkscreen marking match (${alias})`);
        break;
      }
    }

    for (const xref of comp.crossReferences) {
      const normXref = normalizeMarking(xref);
      if (normXref.length >= 4 && combinedNorm.includes(normXref)) {
        score += 75;
        reasons.push(`Cross-reference equivalent (${xref})`);
        break;
      }
    }

    // Role / functional keyword scoring when exact laser marking is obscured or worn
    const roleHints: Array<{ role: EcuPcbComponentRole; pattern: RegExp; label: string }> = [
      { role: 'IGNITION_IGBT_DRIVER', pattern: /\b(?:igbt|ignition|coil\s*driver|spark)\b/i, label: 'Ignition IGBT stage' },
      { role: 'INJECTOR_SOLENOID_DRIVER', pattern: /\b(?:injector|mosfet|low[\s-]*side|solenoid|darlington|relay\s*driver|smart\s*power)\b/i, label: 'Injector/Solenoid driver stage' },
      { role: 'ETC_H_BRIDGE_DRIVER', pattern: /\b(?:h[\s-]*bridge|throttle|etc|etcs|dc\s*motor)\b/i, label: 'ETC H-Bridge stage' },
      { role: 'CAN_LIN_KLINE_TRANSCEIVER', pattern: /\b(?:can\s*bus|can\s*transceiver|k[\s-]*line|iso\s*9141|lin\s*bus|transceiver)\b/i, label: 'CAN/LIN/K-Line transceiver' },
      { role: 'VOLTAGE_REGULATOR_SBC', pattern: /\b(?:regulator|ldo|5v\s*reg|vreg|sbc|power\s*ic|voltage\s*reg)\b/i, label: '5V/3.3V Voltage Regulator / SBC' },
      { role: 'SERIAL_EEPROM_FLASH', pattern: /\b(?:eeprom|flash|memory|immob|95160|95080|93c56|24c02)\b/i, label: 'Serial EEPROM / Memory' },
      { role: 'ECU_MICROCONTROLLER', pattern: /\b(?:mcu|cpu|microcontroller|tricore|renesas|superh|processor)\b/i, label: 'ECU Microcontroller' },
      { role: 'POWER_PROTECTION_PASSIVE', pattern: /\b(?:tvs|diode|capacitor|electrolytic|cap\b|shunt|resistor|crystal|xtal|oscillator)\b/i, label: 'Protection / Passive power stage' },
    ];

    for (const hint of roleHints) {
      if (comp.role === hint.role && hint.pattern.test(lower)) {
        score += 36;
        reasons.push(`Visual/category match (${hint.label})`);
        // Extra precision inside passive protection parts
        if (comp.role === 'POWER_PROTECTION_PASSIVE') {
          if (comp.id.includes('tvs') && /\b(?:tvs|diode|zd)\b/i.test(lower)) score += 28;
          if (comp.id.includes('cap') && /\b(?:cap|capacitor|electrolytic|uf|µf)\b/i.test(lower)) score += 28;
          if (comp.id.includes('shunt') && /\b(?:shunt|resistor|ohm|r0)\b/i.test(lower)) score += 28;
          if (comp.id.includes('crystal') && /\b(?:crystal|xtal|mhz|oscillator)\b/i.test(lower)) score += 28;
        }
        break;
      }
    }

    if (refPrefix && comp.refDesPrefixes.includes(refPrefix)) {
      score += 12;
      reasons.push(`RefDes prefix (${refPrefix}*)`);
    }

    if (
      input.packageType &&
      comp.packageType.toLowerCase().includes(input.packageType.toLowerCase().trim())
    ) {
      score += 10;
      reasons.push(`Package match (${comp.packageType})`);
    }

    // DTC match in notes/query
    const dtcMatch = comp.visualAndFaultSignatures.associatedDtcs.find((d) =>
      combinedUpper.includes(d)
    );
    if (dtcMatch) {
      score += 20;
      reasons.push(`Associated DTC (${dtcMatch})`);
    }

    if (score >= 30) {
      matches.push({
        component: comp,
        matchConfidence: Math.min(0.99, Number((score / 120).toFixed(2))),
        matchReason: reasons.join(' • '),
      });
    }
  }

  return matches.sort(
    (a, b) =>
      b.matchConfidence - a.matchConfidence ||
      a.component.partNumber.localeCompare(b.component.partNumber)
  );
}

export function searchEcuPcbComponents(query: string): VisualComponentIdentificationMatch[] {
  return identifyPcbComponentFromVisualScan({ markingText: query, notes: query });
}

/**
 * Converts all ECU PCB component records into RepairReferenceRecord entries
 * for unified MiniSearch indexing in automotiveKnowledgeService.
 */
export function buildEcuPcbComponentRepairReferences(): RepairReferenceRecord[] {
  return getAllEcuPcbComponents().map((comp) => ({
    id: `ref-${comp.id}`,
    vehicleId: 'v-universal-ecu-pcb-components',
    make: comp.manufacturer,
    model: `${comp.partNumber} (${comp.packageType})`,
    years: 'Automotive ECU Hardware',
    systemCategoryId: comp.systemCategoryId,
    title: `${comp.partNumber} — ${comp.role.replace(/_/g, ' ')} [ECU PCB Component & Guided Repair]`,
    referenceType: 'electrical_system',
    summary: `${comp.functionalSummary} Bench Check: ${comp.electricalBenchSpecs.diodeOrResistanceCheck} Pro Tip: ${comp.technicianProTips[0] || ''}`,
    source: {
      sourceName: `${comp.manufacturer} (${comp.provenance.sourceSite})`,
      originalUrl: comp.provenance.sourceUrl,
      sourceType: 'oem_ecu_pcb_component_reference',
      collectedAt: comp.provenance.crawledAt,
      language: 'en',
      verificationStatus: 'verified_source',
      confidenceScore: 0.94,
    },
    verified: true,
    tags: Array.from(
      new Set([
        'pcb-scanner',
        'ecu-component',
        comp.partNumber.toLowerCase(),
        comp.role.toLowerCase(),
        ...comp.markingAliases.map((a) => a.toLowerCase()),
        ...comp.crossReferences.map((x) => x.toLowerCase()),
        ...comp.visualAndFaultSignatures.associatedDtcs.map((d) => d.toLowerCase()),
      ])
    ),
    ecuIdentity: {
      manufacturer: comp.manufacturer,
      partNumber: comp.partNumber,
      componentName: `${comp.partNumber} (${comp.packageType})`,
    },
    provenance: {
      sourceDocument: `${comp.manufacturer} ${comp.partNumber} (${comp.provenance.sourceUrl})`,
      pageOrSection: `${comp.role} / ${comp.packageType}`,
      revision: 'v1.0',
      captureDate: comp.provenance.crawledAt,
      verificationStatus: comp.provenance.evidenceType === 'VERIFIED_OEM' ? 'VERIFIED' : 'TECHNICIAN_CONFIRMED',
      evidenceType: comp.provenance.evidenceType,
      testConditions: comp.electricalBenchSpecs.diodeOrResistanceCheck,
      versionHistory: [
        {
          version: 1,
          updatedAt: comp.provenance.crawledAt,
          actor: 'ecu-pcb-component-ingestion-engine',
          lifecycleStatus: comp.provenance.evidenceType === 'VERIFIED_OEM' ? 'VERIFIED' : 'TECHNICIAN_CONFIRMED',
          changeSummary: `Ingested OEM ECU PCB component specs & guided repair for ${comp.partNumber}`,
        },
      ],
    },
  }));
}

export interface BoardAuditInputComponent {
  refDes: string;
  marking?: string;
  decodedValue?: string;
  circuitFunction?: string;
  category?: string;
  packageType?: string;
  notes?: string;
  status?: string;
  temperatureC?: number;
}

export type BoardComponentRiskLevel = 'CRITICAL' | 'WARNING' | 'NOMINAL';

export interface BoardComponentAuditRow {
  refDes: string;
  rawMarking: string;
  category: string;
  riskLevel: BoardComponentRiskLevel;
  riskReason: string;
  temperatureC?: number;
  oemMatch: VisualComponentIdentificationMatch | null;
  smdMatch: SmdDecodedMatch | null;
  associatedDtcs: string[];
}

export interface WholeBoardComponentAuditReport {
  totalBoardComponents: number;
  oemMatchedCount: number;
  smdDecodedCount: number;
  unmatchedCount: number;
  criticalCount: number;
  warningCount: number;
  uniqueAssociatedDtcs: string[];
  rows: BoardComponentAuditRow[];
}

/**
 * Batch-scans every visually detected component on the active ECU PCB board
 * against both the 26 OEM ECU IC catalog and the Universal SMD Code Decoder,
 * ranking parts by fault/thermal severity for rapid workshop triage.
 */
export function auditEntirePcbBoardComponents(
  components: BoardAuditInputComponent[]
): WholeBoardComponentAuditReport {
  const rows: BoardComponentAuditRow[] = [];
  const dtcSet = new Set<string>();
  let oemMatchedCount = 0;
  let smdDecodedCount = 0;
  let unmatchedCount = 0;
  let criticalCount = 0;
  let warningCount = 0;

  for (const comp of components) {
    const rawMarking = (comp.marking || comp.decodedValue || '').trim();
    const oemMatches = identifyPcbComponentFromVisualScan({
      refDes: comp.refDes,
      partNumber: rawMarking,
      markingText: `${comp.marking || ''} ${comp.decodedValue || ''}`.trim(),
      label: comp.circuitFunction,
      category: comp.category,
      packageType: comp.packageType,
      notes: comp.notes,
    });
    const oemMatch = oemMatches[0] || null;
    const smdMatches = rawMarking
      ? decodeSmdComponentMarking(rawMarking, {
          refDes: comp.refDes,
          packageHint: [comp.packageType, comp.category].filter(Boolean).join(' ') || undefined,
        })
      : [];
    const smdMatch = smdMatches[0] || null;

    if (oemMatch) oemMatchedCount += 1;
    if (smdMatch) smdDecodedCount += 1;
    if (!oemMatch && !smdMatch) unmatchedCount += 1;

    const statusUpper = (comp.status || '').toUpperCase();
    const temp = typeof comp.temperatureC === 'number' ? comp.temperatureC : undefined;
    let riskLevel: BoardComponentRiskLevel = 'NOMINAL';
    let riskReason = oemMatch
      ? `Matched ${oemMatch.component.partNumber}`
      : smdMatch
      ? `Decoded ${smdMatch.decodedValue}`
      : 'No exact marking match yet — inspect under macro lens';

    if (
      statusUpper.includes('FAULT') ||
      statusUpper.includes('SHORT') ||
      statusUpper.includes('OPEN') ||
      statusUpper.includes('BLOWN') ||
      (temp !== undefined && temp >= 95)
    ) {
      riskLevel = 'CRITICAL';
      riskReason =
        temp !== undefined && temp >= 95
          ? `Thermal runaway / hot spot (${temp.toFixed(1)}°C) — inspect for shorted output or rail`
          : `Active board fault flag (${comp.status}) — verify with DMM diode/ohms check`;
      criticalCount += 1;
    } else if (
      statusUpper.includes('WARN') ||
      statusUpper.includes('DEGRADED') ||
      (temp !== undefined && temp >= 70) ||
      (!oemMatch && !smdMatch)
    ) {
      riskLevel = 'WARNING';
      riskReason =
        temp !== undefined && temp >= 70
          ? `Elevated temperature (${temp.toFixed(1)}°C) — monitor under load`
          : !oemMatch && !smdMatch
          ? 'Unidentified laser marking — enter top code in SMD Decoder'
          : `Check component (${comp.status})`;
      warningCount += 1;
    }

    const associatedDtcs = oemMatch?.component.visualAndFaultSignatures.associatedDtcs || [];
    for (const d of associatedDtcs) dtcSet.add(d);

    rows.push({
      refDes: comp.refDes,
      rawMarking: rawMarking || comp.refDes,
      category: comp.category || oemMatch?.component.role || 'PCB Part',
      riskLevel,
      riskReason,
      temperatureC: temp,
      oemMatch,
      smdMatch,
      associatedDtcs,
    });
  }

  const riskOrder: Record<BoardComponentRiskLevel, number> = {
    CRITICAL: 0,
    WARNING: 1,
    NOMINAL: 2,
  };
  rows.sort((a, b) => {
    const rDiff = riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
    if (rDiff !== 0) return rDiff;
    return (b.temperatureC ?? 0) - (a.temperatureC ?? 0);
  });

  return {
    totalBoardComponents: components.length,
    oemMatchedCount,
    smdDecodedCount,
    unmatchedCount,
    criticalCount,
    warningCount,
    uniqueAssociatedDtcs: Array.from(dtcSet).sort(),
    rows,
  };
}

export interface DropInReplacementSuggestion {
  partNumber: string;
  compatibilityNote: string;
  reworkPrecaution: string;
  isCatalogRecord: boolean;
}

/**
 * Returns verified cross-reference / drop-in replacement candidates for an OEM ECU IC.
 */
export function findCompatibleDropInReplacements(
  component: EcuPcbComponentRecord
): DropInReplacementSuggestion[] {
  const all = getAllEcuPcbComponents();
  return component.crossReferences.map((xref) => {
    const matchingRecord = all.find(
      (c) => normalizeMarking(c.partNumber) === normalizeMarking(xref)
    );
    return {
      partNumber: xref,
      compatibilityNote: matchingRecord
        ? `${matchingRecord.manufacturer} ${matchingRecord.packageType} (${matchingRecord.pinCount}-pin) — verified equivalent in local OEM database.`
        : `Cross-reference equivalent for ${component.partNumber} (${component.packageType}, ${component.pinCount}-pin). Confirm pinout & voltage rating before soldering.`,
      reworkPrecaution:
        component.role === 'SERIAL_EEPROM_FLASH'
          ? 'CRITICAL: Read & back up original immobilizer/VIN/coding dump before replacing EEPROM.'
          : component.role === 'IGNITION_IGBT_DRIVER'
          ? 'Verify exposed thermal tab solder voiding & check emitter shunt resistor before power-up.'
          : 'Pre-heat multilayer ECU PCB to 140–160°C before hot-air reflow to prevent pad lifting.',
      isCatalogRecord: Boolean(matchingRecord),
    };
  });
}

export type BenchDmmTestMode = 'DIODE_V' | 'RESISTANCE_OHM' | 'SUPPLY_V';

export interface BenchDmmEvaluationResult {
  verdict: 'PASS' | 'FAIL_SHORT' | 'FAIL_OPEN' | 'FAIL_OUT_OF_RANGE';
  headline: string;
  detail: string;
  nextAction: string;
}

/**
 * Interactive bench multimeter pass/fail evaluator for an identified ECU PCB component.
 * Compares the technician's live DMM reading against known semiconductor / rail tolerances.
 */
export function evaluateBenchDmmMeasurement(params: {
  component: EcuPcbComponentRecord;
  mode: BenchDmmTestMode;
  measuredValue: number;
}): BenchDmmEvaluationResult {
  const { component, mode, measuredValue } = params;
  if (!Number.isFinite(measuredValue) || measuredValue < 0) {
    return {
      verdict: 'FAIL_OUT_OF_RANGE',
      headline: 'Invalid Measurement Input',
      detail: 'Enter a non-negative numeric multimeter reading.',
      nextAction: 'Re-measure with calibrated leads and zeroed offset.',
    };
  }

  if (mode === 'DIODE_V') {
    if (measuredValue < 0.08) {
      return {
        verdict: 'FAIL_SHORT',
        headline: `DEAD SHORT DETECTED (${measuredValue.toFixed(3)}V drop)`,
        detail: `${component.partNumber} junction reads near 0.00V in diode mode — internal silicon breakdown or shorted rail.`,
        nextAction: `Lift power/output pin or desolder ${component.partNumber} and re-test PCB pads to confirm the short clears.`,
      };
    }
    if (measuredValue > 1.8) {
      return {
        verdict: 'FAIL_OPEN',
        headline: `OPEN / OL JUNCTION (${measuredValue.toFixed(2)}V)`,
        detail: `No semiconductor forward junction detected across ${component.partNumber} (expected ~0.35V–0.75V typical body/clamp diode).`,
        nextAction: 'Verify probe polarity (RED on GND for normal ECU pin diode check) and inspect for cracked solder fillets.',
      };
    }
    if (measuredValue >= 0.22 && measuredValue <= 0.85) {
      return {
        verdict: 'PASS',
        headline: `NOMINAL SEMICONDUCTOR DROP (${measuredValue.toFixed(3)}V)`,
        detail: `Within expected silicon/Schottky diode-check window for ${component.partNumber} (${component.electricalBenchSpecs.diodeOrResistanceCheck}).`,
        nextAction: 'Proceed to powered rail / oscilloscope signal verification.',
      };
    }
    return {
      verdict: 'FAIL_OUT_OF_RANGE',
      headline: `ELEVATED / LEAKY DROP (${measuredValue.toFixed(3)}V)`,
      detail: `Reading is outside normal 0.22V–0.85V junction range for ${component.partNumber}.`,
      nextAction: 'Compare against an identical adjacent channel (e.g., Cyl 1 vs Cyl 2 driver) to confirm deviation.',
    };
  }

  if (mode === 'RESISTANCE_OHM') {
    if (component.role === 'CAN_LIN_KLINE_TRANSCEIVER') {
      if (measuredValue >= 54 && measuredValue <= 66) {
        return {
          verdict: 'PASS',
          headline: `CAN BUS DUAL-TERM PASS (${measuredValue.toFixed(1)} Ω)`,
          detail: 'Exact 60 Ω parallel termination (two 120 Ω resistors healthy across CAN-H and CAN-L).',
          nextAction: 'Verify 2.5V recessive bias and 2.0V differential packet swing on DSO.',
        };
      }
      if (measuredValue >= 110 && measuredValue <= 130) {
        return {
          verdict: 'FAIL_OPEN',
          headline: `SINGLE TERMINATION ONLY (${measuredValue.toFixed(1)} Ω)`,
          detail: 'Reads ~120 Ω instead of 60 Ω — one bus termination resistor or branch harness is OPEN.',
          nextAction: 'Inspect CAN harness splice and opposite-end module termination.',
        };
      }
      if (measuredValue < 20) {
        return {
          verdict: 'FAIL_SHORT',
          headline: `CAN BUS SHORTED (${measuredValue.toFixed(1)} Ω)`,
          detail: `Low resistance across ${component.partNumber} CAN pins — shorted transceiver or NUP2105L ESD diode.`,
          nextAction: 'Remove CAN ESD diode first; if short remains, replace the CAN transceiver IC.',
        };
      }
    }

    if (measuredValue < 2.0 && component.role !== 'POWER_PROTECTION_PASSIVE') {
      return {
        verdict: 'FAIL_SHORT',
        headline: `HARD SHORT TO GROUND / RAIL (${measuredValue.toFixed(2)} Ω)`,
        detail: `${component.partNumber} measures < 2 Ω — indicates failed internal MOSFET/IGBT or shorted power rail.`,
        nextAction: 'Inject current-limited 1V / 0.5A bench supply with thermal camera to isolate the exact shorted component.',
      };
    }
    return {
      verdict: 'PASS',
      headline: `NO DEAD SHORT (${measuredValue.toFixed(1)} Ω)`,
      detail: `Compare against target spec: ${component.electricalBenchSpecs.diodeOrResistanceCheck}`,
      nextAction: 'Safe to energize ECU on current-limited bench PSU (start at 0.5A–1.0A limit).',
    };
  }

  // SUPPLY_V mode
  const specLower = component.electricalBenchSpecs.supplyVoltage.toLowerCase();
  const expects5v = specLower.includes('5v') || specLower.includes('5.0v');
  const expects3v3 = specLower.includes('3.3v');
  const expects12v = specLower.includes('12v') || specLower.includes('14v') || specLower.includes('vbat');

  if (measuredValue < 0.5) {
    return {
      verdict: 'FAIL_OPEN',
      headline: `MISSING SUPPLY RAIL (${measuredValue.toFixed(2)}V)`,
      detail: `Zero supply voltage at ${component.partNumber} (expected ${component.electricalBenchSpecs.supplyVoltage}).`,
      nextAction: 'Trace upstream through reverse-polarity diode, main relay feed, and 5V LDO regulator.',
    };
  }
  if (expects5v && measuredValue >= 4.75 && measuredValue <= 5.25) {
    return {
      verdict: 'PASS',
      headline: `5.0V LOGIC RAIL PASS (${measuredValue.toFixed(2)}V)`,
      detail: `Healthy regulated 5V supply within ±5% for ${component.partNumber}.`,
      nextAction: 'Verify clean <50mV ripple on Oscilloscope and check MCU clock/reset.',
    };
  }
  if (expects3v3 && measuredValue >= 3.1 && measuredValue <= 3.5) {
    return {
      verdict: 'PASS',
      headline: `3.3V CORE RAIL PASS (${measuredValue.toFixed(2)}V)`,
      detail: `Healthy regulated 3.3V core supply for ${component.partNumber}.`,
      nextAction: 'Check quartz crystal oscillation and watchdog reset pin.',
    };
  }
  if (expects12v && measuredValue >= 11.2 && measuredValue <= 15.2) {
    return {
      verdict: 'PASS',
      headline: `VBAT / KL.15 RAIL PASS (${measuredValue.toFixed(2)}V)`,
      detail: `Nominal automotive battery rail for ${component.partNumber}.`,
      nextAction: 'Verify voltage holds steady under actuator load without >0.3V drop.',
    };
  }
  return {
    verdict: 'FAIL_OUT_OF_RANGE',
    headline: `SUPPLY VOLTAGE OUT OF SPEC (${measuredValue.toFixed(2)}V)`,
    detail: `Measured ${measuredValue.toFixed(2)}V vs spec "${component.electricalBenchSpecs.supplyVoltage}".`,
    nextAction: 'Inspect LDO regulator thermal shutdown, pulled-down sensor 5V ref, or corroded Kl.30 feed.',
  };
}

/**
 * Generates an exportable workshop-grade Markdown PCB Component & Guided Repair Report.
 */
export function buildPcbComponentRepairReportMarkdown(params: {
  boardTitle: string;
  audit: WholeBoardComponentAuditReport;
  focusedComponent?: EcuPcbComponentRecord | null;
}): string {
  const { boardTitle, audit, focusedComponent } = params;
  const lines: string[] = [
    `# AutoElectric Lab Pro — ECU PCB Component & Diagnostic Audit Report`,
    ``,
    `- **Board / ECU:** ${boardTitle || 'Active ECU PCB Scan'}`,
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Total Scanned Components:** ${audit.totalBoardComponents} (OEM IC Matched: ${audit.oemMatchedCount}, SMD Decoded: ${audit.smdDecodedCount}, Unmatched: ${audit.unmatchedCount})`,
    `- **Triage Summary:** CRITICAL=${audit.criticalCount} | WARNING=${audit.warningCount}`,
    audit.uniqueAssociatedDtcs.length > 0
      ? `- **Associated Board DTCs:** ${audit.uniqueAssociatedDtcs.join(', ')}`
      : `- **Associated Board DTCs:** None mapped`,
    ``,
    `## Whole-Board Component Triage`,
    `| RefDes | Marking | Risk | Identified Part / Value | Temp | Notes |`,
    `|---|---|---|---|---|---|`,
    ...audit.rows.map((r) => {
      const idText = r.oemMatch
        ? `${r.oemMatch.component.partNumber} (${r.oemMatch.component.packageType})`
        : r.smdMatch
        ? r.smdMatch.decodedValue
        : 'Unidentified';
      const tempText = r.temperatureC !== undefined ? `${r.temperatureC.toFixed(1)}°C` : '—';
      return `| ${r.refDes} | ${r.rawMarking} | **${r.riskLevel}** | ${idText} | ${tempText} | ${r.riskReason} |`;
    }),
  ];

  if (focusedComponent) {
    lines.push(
      ``,
      `## Focused Component Guided Repair: ${focusedComponent.partNumber}`,
      `- **Manufacturer & Package:** ${focusedComponent.manufacturer} • ${focusedComponent.packageType} (${focusedComponent.pinCount}-pin)`,
      `- **Cross-References:** ${focusedComponent.crossReferences.join(', ') || 'None'}`,
      `- **Supply Spec:** ${focusedComponent.electricalBenchSpecs.supplyVoltage}`,
      `- **Diode / Ohms Check:** ${focusedComponent.electricalBenchSpecs.diodeOrResistanceCheck}`,
      ``,
      `### Guided Repair Checklist`,
      ...focusedComponent.guidedRepairSteps.map(
        (s) => `${s.stepNumber}. **${s.title}** — ${s.action} *(Target: ${s.targetSpec})*`
      )
    );
  }

  return lines.join('\n');
}
