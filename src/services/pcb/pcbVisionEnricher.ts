/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  ImageAnalysisComponent,
  ImageAnalysisHotspot,
  ImageAnalysisNet,
} from '../../server/services/imageAnalysisTypes';
import { isUnreadableOrUnknownMarker } from '../../server/services/imageAnalysisNormalizer';
import {
  findCompatibleDropInReplacements,
  identifyPcbComponentFromVisualScan,
  type DropInReplacementSuggestion,
} from '../ecuPcbComponentKnowledgeService';
import type { EcuPcbComponentRecord } from '../../types/ecuPcbComponentCatalog';
import {
  decodeSmdComponentMarking,
  type SmdDecodedMatch,
} from './smdComponentDecoder';

export interface PcbVisionEnrichmentSummary {
  components: ImageAnalysisComponent[];
  oemEnrichedCount: number;
  smdEnrichedCount: number;
}

export type ComponentDossierMatchType =
  | 'OEM_CATALOG'
  | 'SMD_DECODER'
  | 'UNREADABLE'
  | 'OBSERVED_ONLY';

export interface ComponentDiagnosticDossier {
  matchType: ComponentDossierMatchType;
  oemRecord?: EcuPcbComponentRecord;
  oemMatchConfidence?: number;
  oemMatchReason?: string;
  dropInReplacements: DropInReplacementSuggestion[];
  smdMatch?: SmdDecodedMatch;
  dmmBenchChecklist: string[];
}

export type BoardSubsystemStageId =
  | 'INPUT_PWR'
  | 'PROTECT_REG'
  | 'LOGIC_BUS'
  | 'DRIVERS'
  | 'PASSIVES';

export interface BoardSubsystemStageCount {
  id: BoardSubsystemStageId;
  label: string;
  count: number;
}

export interface BoardIntelligenceSummary {
  totalParts: number;
  verifiedCount: number;
  oemMatchedCount: number;
  smdDecodedCount: number;
  decodedOrVerifiedCount: number;
  unreadableCount: number;
  unlinkedCount: number;
  decodeCoveragePct: number;
  totalNets: number;
  verifiedNetCount: number;
  hotspotCount: number;
  criticalHotspotCount: number;
  stageBreakdown: BoardSubsystemStageCount[];
  unreadableQueue: string[];
}

function isGenericOrUnknown(val?: string | null): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    isUnreadableOrUnknownMarker(trimmed) ||
    lower.includes('unknown_pkg') ||
    lower.includes('unverified') ||
    lower.includes('unidentified') ||
    lower.includes('contrast-detected') ||
    lower.includes('macro crop required')
  );
}

/**
 * Classifies a detected PCB component into one of 5 automotive ECU functional stages.
 */
export function classifyPcbComponentStage(
  comp: Pick<ImageAnalysisComponent, 'category' | 'refDes' | 'circuitFunction' | 'marking'>
): BoardSubsystemStageId {
  const cat = (comp.category || '').toUpperCase();
  const ref = (comp.refDes || '').toUpperCase();
  const fn = `${comp.circuitFunction || ''} ${comp.marking || ''}`.toUpperCase();

  if (
    cat.includes('CONNECTOR') ||
    cat.includes('HEADER') ||
    ref.startsWith('J') ||
    ref.startsWith('P') ||
    cat.includes('FUSE') ||
    ref.startsWith('F')
  ) {
    return 'INPUT_PWR';
  }
  if (
    cat.includes('TVS') ||
    cat.includes('DIODE') ||
    cat.includes('ZENER') ||
    cat.includes('REGULATOR') ||
    fn.includes('LDO') ||
    fn.includes('SBC') ||
    fn.includes('POLARITY') ||
    ref.startsWith('D') ||
    ref.startsWith('ZD')
  ) {
    return 'PROTECT_REG';
  }
  if (
    cat.includes('MICROCONTROLLER') ||
    cat.includes('MCU') ||
    cat.includes('CPU') ||
    cat.includes('CAN') ||
    cat.includes('LIN') ||
    cat.includes('EEPROM') ||
    cat.includes('FLASH') ||
    cat.includes('TRANSCEIVER') ||
    cat.includes('CRYSTAL') ||
    cat.includes('OSCILLATOR') ||
    ref.startsWith('X') ||
    ref.startsWith('Y')
  ) {
    return 'LOGIC_BUS';
  }
  if (
    cat.includes('MOSFET') ||
    cat.includes('IGBT') ||
    cat.includes('DRIVER') ||
    cat.includes('TRANSISTOR') ||
    cat.includes('H_BRIDGE') ||
    ref.startsWith('Q')
  ) {
    return 'DRIVERS';
  }
  if (
    cat.includes('RES') ||
    cat.includes('SHUNT') ||
    cat.includes('CAP') ||
    cat.includes('IND') ||
    cat.includes('CHOKE') ||
    cat.includes('TEST') ||
    ref.startsWith('R') ||
    ref.startsWith('C') ||
    ref.startsWith('L') ||
    ref.startsWith('TP')
  ) {
    return 'PASSIVES';
  }
  return 'LOGIC_BUS';
}

/**
 * Enriches a single PCB component using the verified 26-IC OEM ECU Catalog
 * and context-aware Universal SMD Component Decoder.
 * Safe for both batch post-processing and live technician marking edits.
 */
export function enrichSinglePcbComponent<T extends ImageAnalysisComponent>(
  comp: T,
  options: { forceOverwriteFields?: boolean } = {}
): { component: T; source: 'OEM_CATALOG' | 'SMD_DECODER' | null } {
  const rawMarking = (comp.marking || '').trim();
  if (isUnreadableOrUnknownMarker(rawMarking)) {
    return { component: comp, source: null };
  }

  const force = Boolean(options.forceOverwriteFields);

  // 1. Check context-aware SMD Component Decoder first for exact numeric passives/fuses
  // (prevents generic OEM passive range cards like "0.01Ω–0.1Ω" from shadowing an exact "28 mΩ" decode).
  const smdMatches = decodeSmdComponentMarking(rawMarking, {
    refDes: comp.refDes,
    packageHint: [comp.packageType, comp.category].filter(Boolean).join(' ') || undefined,
  });
  const topSmd = smdMatches[0];
  const isExactNumericPassiveOrFuse = Boolean(
    topSmd &&
      topSmd.confidence >= 0.72 &&
      (topSmd.numericOhms !== undefined ||
        topSmd.numericFarads !== undefined ||
        topSmd.numericHenries !== undefined ||
        topSmd.kind === 'SMD_FUSE_MARKING')
  );

  if (!isExactNumericPassiveOrFuse) {
    // 2. Check authoritative 26-IC OEM ECU PCB Catalog (require high-confidence exact/alias match)
    const oemMatches = identifyPcbComponentFromVisualScan({
      refDes: comp.refDes,
      partNumber: rawMarking,
      markingText: rawMarking,
      packageType: comp.packageType,
      category: comp.category,
    });
    const topOem = oemMatches[0];
    if (topOem && topOem.matchConfidence >= 0.85) {
      const rec = topOem.component;
      const catalogNote = `Cross-referenced OEM ECU IC: ${rec.partNumber} (${rec.manufacturer}, ${rec.packageType})`;
      const mergedDatasheet =
        !force && comp.datasheetSummary && !isGenericOrUnknown(comp.datasheetSummary)
          ? comp.datasheetSummary
          : `${rec.functionalSummary} · DMM: ${rec.electricalBenchSpecs.diodeOrResistanceCheck}`;

      return {
        source: 'OEM_CATALOG',
        component: {
          ...comp,
          decodedValue: `${rec.partNumber} (${rec.manufacturer})`,
          packageType:
            force || isGenericOrUnknown(comp.packageType) ? rec.packageType : comp.packageType,
          circuitFunction:
            force || isGenericOrUnknown(comp.circuitFunction)
              ? rec.functionalSummary
              : comp.circuitFunction,
          operatingVoltageRange:
            force || isGenericOrUnknown(comp.operatingVoltageRange)
              ? rec.electricalBenchSpecs.supplyVoltage
              : comp.operatingVoltageRange,
          datasheetSummary: mergedDatasheet,
          verificationStatus:
            comp.verificationStatus === 'VERIFIED' ? 'VERIFIED' : ('CROSS_REFERENCED' as const),
          confidenceScore: Math.max(comp.confidenceScore, Math.min(0.95, topOem.matchConfidence)),
          enrichmentSource: 'OEM_CATALOG' as const,
          enrichmentNote: catalogNote,
        },
      };
    }
  }

  // 3. Apply context-aware SMD Component Decoder match (numeric passives, fuses, or SOT-23/SMA semiconductors)
  if (topSmd && topSmd.confidence >= 0.72) {
    const decodedLabel = topSmd.toleranceWindow
      ? `${topSmd.decodedValue} (±${topSmd.toleranceWindow.tolerancePercent}%)`
      : topSmd.decodedValue;
    const smdNote = `SMD Decoder: ${topSmd.title}${topSmd.contextNote ? ` · ${topSmd.contextNote}` : ''}`;
    const mergedDatasheet =
      !force && comp.datasheetSummary && !isGenericOrUnknown(comp.datasheetSummary)
        ? comp.datasheetSummary
        : `${topSmd.benchDmmTarget} · ${topSmd.proTip}`;

    return {
      source: 'SMD_DECODER',
      component: {
        ...comp,
        decodedValue: decodedLabel,
        packageType:
          force || isGenericOrUnknown(comp.packageType) ? topSmd.packageHint : comp.packageType,
        circuitFunction:
          force || isGenericOrUnknown(comp.circuitFunction)
            ? topSmd.automotiveRole
            : comp.circuitFunction,
        datasheetSummary: mergedDatasheet,
        verificationStatus:
          comp.verificationStatus === 'VERIFIED' ? 'VERIFIED' : ('CROSS_REFERENCED' as const),
        confidenceScore: Math.max(comp.confidenceScore, Math.min(0.92, topSmd.confidence)),
        enrichmentSource: 'SMD_DECODER' as const,
        enrichmentNote: smdNote,
      },
    };
  }

  return { component: comp, source: null };
}

/**
 * Deterministic offline post-processing pass over vision-extracted PCB components.
 * Cross-checks every legible laser marking against:
 *   1) The 26-IC verified OEM ECU PCB Component Catalog
 *   2) The context-aware Universal SMD Component Decoder (resistors, shunts, inductors,
 *      capacitors/tantalums, fuses, AEC-Q100 semiconductors)
 * Never fabricates specs for UNREADABLE parts and never elevates parts to physical
 * VERIFIED status without technician confirmation (uses CROSS_REFERENCED instead).
 */
export function enrichDetectedPcbComponents(
  components: ImageAnalysisComponent[]
): PcbVisionEnrichmentSummary {
  let oemEnrichedCount = 0;
  let smdEnrichedCount = 0;

  const enriched: ImageAnalysisComponent[] = components.map((comp): ImageAnalysisComponent => {
    const result = enrichSinglePcbComponent(comp);
    if (result.source === 'OEM_CATALOG') oemEnrichedCount += 1;
    if (result.source === 'SMD_DECODER') smdEnrichedCount += 1;
    return result.component;
  });

  return {
    components: enriched,
    oemEnrichedCount,
    smdEnrichedCount,
  };
}

/**
 * Resolves a live, structured Bench Diagnostic Dossier for any selected PCB component.
 * Surfaces OEM catalog failure modes, pin-by-pin DMM targets, drop-in replacements,
 * OR SMD tolerance windows & shunt calculators — without ever fabricating missing specs.
 */
export function resolveComponentDiagnosticDossier(
  comp: Pick<
    ImageAnalysisComponent,
    'refDes' | 'marking' | 'decodedValue' | 'packageType' | 'category' | 'circuitFunction'
  >
): ComponentDiagnosticDossier {
  const rawMarking = (comp.marking || '').trim();
  if (isUnreadableOrUnknownMarker(rawMarking)) {
    return {
      matchType: 'UNREADABLE',
      dropInReplacements: [],
      dmmBenchChecklist: [
        `Run Macro Crop on ${comp.refDes} or inspect top package under 10× oblique lighting to read laser markings.`,
        'Type the verified laser marking into the Marking field above and press Decode to auto-load OEM / SMD bench specs.',
        'Keep ECU power OFF for initial continuity/diode-drop screening against chassis ground (KL31) before energizing.',
      ],
    };
  }

  const smdMatches = decodeSmdComponentMarking(rawMarking, {
    refDes: comp.refDes,
    packageHint: [comp.packageType, comp.category].filter(Boolean).join(' ') || undefined,
  });
  const topSmd = smdMatches[0];
  const isExactNumericPassiveOrFuse = Boolean(
    topSmd &&
      topSmd.confidence >= 0.72 &&
      (topSmd.numericOhms !== undefined ||
        topSmd.numericFarads !== undefined ||
        topSmd.numericHenries !== undefined ||
        topSmd.kind === 'SMD_FUSE_MARKING')
  );

  if (!isExactNumericPassiveOrFuse) {
    const oemMatches = identifyPcbComponentFromVisualScan({
      refDes: comp.refDes,
      partNumber: rawMarking,
      markingText: rawMarking,
      packageType: comp.packageType,
      category: comp.category,
    });
    const topOem = oemMatches[0];
    if (topOem && topOem.matchConfidence >= 0.85) {
      const rec = topOem.component;
      return {
        matchType: 'OEM_CATALOG',
        oemRecord: rec,
        oemMatchConfidence: topOem.matchConfidence,
        oemMatchReason: topOem.matchReason,
        dropInReplacements: findCompatibleDropInReplacements(rec),
        dmmBenchChecklist: [
          `Power-OFF DMM Check: ${rec.electricalBenchSpecs.diodeOrResistanceCheck}`,
          `Nominal Supply Rail: ${rec.electricalBenchSpecs.supplyVoltage}`,
          `Thermal Watchpoint: ${rec.electricalBenchSpecs.thermalNote}`,
        ],
      };
    }
  }

  if (topSmd && topSmd.confidence >= 0.72) {
    return {
      matchType: 'SMD_DECODER',
      dropInReplacements: [],
      smdMatch: topSmd,
      dmmBenchChecklist: [
        `Target Measurement: ${topSmd.benchDmmTarget}`,
        `Tolerance / Rating: ${topSmd.toleranceOrRating}`,
        `Bench Tip: ${topSmd.proTip}`,
      ],
    };
  }

  return {
    matchType: 'OBSERVED_ONLY',
    dropInReplacements: [],
    dmmBenchChecklist: [
      `Marking "${rawMarking}" is not yet in the offline 26-IC catalog — use Datasheet Lookup for official pinout PDF.`,
      'Perform power-OFF diode-mode sweep from chassis GND (KL31) to every package pin to identify VCC, GND, and shorted I/O lines.',
      'Confirm physical Pin-1 orientation with the Rotate control before logging pin voltages.',
    ],
  };
}

/**
 * Computes whole-board decode coverage, ECU subsystem breakdown, and prioritized
 * unreadable-part triage queue (prioritizing large ICs/drivers before passives).
 */
export function buildBoardIntelligenceSummary(input: {
  components: ImageAnalysisComponent[];
  nets: ImageAnalysisNet[];
  hotspots: ImageAnalysisHotspot[];
}): BoardIntelligenceSummary {
  const { components, nets, hotspots } = input;
  const stageCounts: Record<BoardSubsystemStageId, number> = {
    INPUT_PWR: 0,
    PROTECT_REG: 0,
    LOGIC_BUS: 0,
    DRIVERS: 0,
    PASSIVES: 0,
  };

  let verifiedCount = 0;
  let oemMatchedCount = 0;
  let smdDecodedCount = 0;
  let unreadableCount = 0;
  let unlinkedCount = 0;

  const netMemberRefs = new Set<string>();
  for (const net of nets) {
    for (const ref of net.connectedComponentRefs || []) {
      netMemberRefs.add(ref);
    }
  }

  const unreadableItems: Array<{ refDes: string; priority: number; area: number }> = [];

  for (const comp of components) {
    const stage = classifyPcbComponentStage(comp);
    stageCounts[stage] += 1;

    if (comp.verificationStatus === 'VERIFIED') verifiedCount += 1;
    if (comp.enrichmentSource === 'OEM_CATALOG') oemMatchedCount += 1;
    if (comp.enrichmentSource === 'SMD_DECODER') smdDecodedCount += 1;

    const isUnreadable =
      comp.verificationStatus === 'UNKNOWN' || isUnreadableOrUnknownMarker(comp.marking);
    if (isUnreadable) {
      unreadableCount += 1;
      const area = Math.max(
        1,
        (comp.bbox.xmax - comp.bbox.xmin) * (comp.bbox.ymax - comp.bbox.ymin)
      );
      const refUpper = comp.refDes.toUpperCase();
      const priority =
        refUpper.startsWith('U') || stage === 'LOGIC_BUS' || stage === 'PROTECT_REG'
          ? 3
          : refUpper.startsWith('Q') || stage === 'DRIVERS'
          ? 2
          : 1;
      unreadableItems.push({ refDes: comp.refDes, priority, area });
    }

    const hasAssignedPin = Boolean(
      comp.pinSpecs?.some((p) => p.connectedNetId && p.connectedNetId !== 'NET_UNASSIGNED')
    );
    if (!hasAssignedPin && !netMemberRefs.has(comp.refDes)) {
      unlinkedCount += 1;
    }
  }

  unreadableItems.sort((a, b) => b.priority - a.priority || b.area - a.area);

  const decodedOrVerifiedCount = components.filter(
    (c) =>
      c.verificationStatus === 'VERIFIED' ||
      c.verificationStatus === 'CROSS_REFERENCED' ||
      Boolean(c.enrichmentSource)
  ).length;

  const decodeCoveragePct =
    components.length > 0 ? Math.round((decodedOrVerifiedCount / components.length) * 100) : 0;

  const verifiedNetCount = nets.filter(
    (n) => n.verificationStatus === 'VERIFIED' || (n.isComplete && n.verificationStatus !== 'UNKNOWN')
  ).length;

  return {
    totalParts: components.length,
    verifiedCount,
    oemMatchedCount,
    smdDecodedCount,
    decodedOrVerifiedCount,
    unreadableCount,
    unlinkedCount,
    decodeCoveragePct,
    totalNets: nets.length,
    verifiedNetCount,
    hotspotCount: hotspots.length,
    criticalHotspotCount: hotspots.filter((h) => h.severity === 'CRITICAL').length,
    stageBreakdown: [
      { id: 'INPUT_PWR', label: 'Input/Pwr', count: stageCounts.INPUT_PWR },
      { id: 'PROTECT_REG', label: 'Prot/Reg', count: stageCounts.PROTECT_REG },
      { id: 'LOGIC_BUS', label: 'MCU/Bus', count: stageCounts.LOGIC_BUS },
      { id: 'DRIVERS', label: 'Drivers', count: stageCounts.DRIVERS },
      { id: 'PASSIVES', label: 'Passives', count: stageCounts.PASSIVES },
    ],
    unreadableQueue: unreadableItems.map((item) => item.refDes),
  };
}

/**
 * Generates a workshop-grade Markdown PCB diagnostic report containing the scan brief,
 * coverage statistics, full BOM with decoded specs & DMM bench targets, optical nets,
 * and flagged hotspots.
 */
export function buildBoardDiagnosticMarkdownReport(input: {
  boardTitle: string;
  boardType: string;
  analysisModel: string;
  analysisSummary: string;
  isUploadedPhotoBoard: boolean;
  components: ImageAnalysisComponent[];
  nets: ImageAnalysisNet[];
  hotspots: ImageAnalysisHotspot[];
}): string {
  const summary = buildBoardIntelligenceSummary({
    components: input.components,
    nets: input.nets,
    hotspots: input.hotspots,
  });

  const lines: string[] = [
    `# AutoElectric Lab Pro — PCB Diagnostic & Reverse-Engineering Report`,
    '',
    `- **Board**: ${input.boardTitle}`,
    `- **Type**: ${input.boardType}`,
    `- **Source Mode**: ${input.isUploadedPhotoBoard ? 'Uploaded Physical PCB Photo (Top-Layer Optical — Verify Inner Layers with DMM)' : 'Reference ECU PCB Stage'}`,
    `- **Vision Engine**: ${input.analysisModel}`,
    `- **Generated**: ${new Date().toISOString()}`,
    '',
    `## Board Intelligence Summary`,
    input.analysisSummary || 'No vision summary available.',
    '',
    `- **Detected Components**: ${summary.totalParts} (${summary.decodeCoveragePct}% decoded/verified · ${summary.oemMatchedCount} OEM IC · ${summary.smdDecodedCount} SMD · ${summary.verifiedCount} technician verified)`,
    `- **Unreadable Markings (Macro Crop Queue)**: ${summary.unreadableCount}${summary.unreadableQueue.length > 0 ? ` (${summary.unreadableQueue.join(', ')})` : ''}`,
    `- **Subsystem Breakdown**: ${summary.stageBreakdown.map((s) => `${s.label}: ${s.count}`).join(' | ')}`,
    `- **Observed Copper Nets**: ${summary.totalNets} (${summary.verifiedNetCount} verified/complete · ${summary.unlinkedCount} unconnected parts)`,
    `- **Flagged Physical Hotspots**: ${summary.hotspotCount} (${summary.criticalHotspotCount} critical)`,
    '',
    `## Bill of Materials & Bench DMM Targets`,
    '| RefDes | Marking | Decoded Value | Package | Operating Range | Status | Primary Bench Check |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  ];

  for (const comp of input.components) {
    const dossier = resolveComponentDiagnosticDossier(comp);
    const benchCheck = (dossier.dmmBenchChecklist[0] || 'Verify physically with DMM').replace(/\|/g, '/');
    const esc = (s?: string) => (s || '—').replace(/\|/g, '/').replace(/\n/g, ' ');
    lines.push(
      `| ${esc(comp.refDes)} | ${esc(comp.marking)} | ${esc(comp.decodedValue)} | ${esc(comp.packageType)} | ${esc(comp.operatingVoltageRange || 'UNKNOWN')} | ${esc(comp.verificationStatus)} | ${benchCheck} |`
    );
  }

  if (input.nets.length > 0) {
    lines.push('', '## Observed Copper Trace Nets');
    for (const net of input.nets) {
      lines.push(
        `- **${net.name}** (${net.signalType}, ${net.verificationStatus}): ${net.connectedComponentRefs.join(', ') || 'No linked refs'}`
      );
    }
  }

  if (input.hotspots.length > 0) {
    lines.push('', '## Physical Inspection Hotspots');
    for (const h of input.hotspots) {
      lines.push(
        `- **[${h.severity}] ${h.label}**${h.suspectComponentRef ? ` (${h.suspectComponentRef})` : ''}: ${h.notes}`
      );
    }
  }

  lines.push(
    '',
    '---',
    '_Safety Notice: Optical PCB scans cannot inspect buried inner layers or verify live component health. Always confirm pinouts, polarity, and short circuits power-OFF with a calibrated DMM before applying bench power._'
  );

  return lines.join('\n');
}
