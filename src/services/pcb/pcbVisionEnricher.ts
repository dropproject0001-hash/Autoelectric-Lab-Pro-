/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { ImageAnalysisComponent } from '../../server/services/imageAnalysisTypes';
import { isUnreadableOrUnknownMarker } from '../../server/services/imageAnalysisNormalizer';
import { identifyPcbComponentFromVisualScan } from '../ecuPcbComponentKnowledgeService';
import { decodeSmdComponentMarking } from './smdComponentDecoder';

export interface PcbVisionEnrichmentSummary {
  components: ImageAnalysisComponent[];
  oemEnrichedCount: number;
  smdEnrichedCount: number;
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
    const rawMarking = (comp.marking || '').trim();
    if (isUnreadableOrUnknownMarker(rawMarking)) {
      return comp;
    }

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
        oemEnrichedCount += 1;
        const catalogNote = `Cross-referenced OEM ECU IC: ${rec.partNumber} (${rec.manufacturer}, ${rec.packageType})`;
        const mergedDatasheet =
          comp.datasheetSummary && !isGenericOrUnknown(comp.datasheetSummary)
            ? comp.datasheetSummary
            : `${rec.functionalSummary} · DMM: ${rec.electricalBenchSpecs.diodeOrResistanceCheck}`;

        return {
          ...comp,
          decodedValue: `${rec.partNumber} (${rec.manufacturer})`,
          packageType: isGenericOrUnknown(comp.packageType) ? rec.packageType : comp.packageType,
          circuitFunction: isGenericOrUnknown(comp.circuitFunction)
            ? rec.functionalSummary
            : comp.circuitFunction,
          operatingVoltageRange: isGenericOrUnknown(comp.operatingVoltageRange)
            ? rec.electricalBenchSpecs.supplyVoltage
            : comp.operatingVoltageRange,
          datasheetSummary: mergedDatasheet,
          verificationStatus:
            comp.verificationStatus === 'VERIFIED' ? 'VERIFIED' : ('CROSS_REFERENCED' as const),
          confidenceScore: Math.max(comp.confidenceScore, Math.min(0.95, topOem.matchConfidence)),
          enrichmentSource: 'OEM_CATALOG' as const,
          enrichmentNote: catalogNote,
        };
      }
    }

    // 3. Apply context-aware SMD Component Decoder match (numeric passives, fuses, or SOT-23/SMA semiconductors)
    if (topSmd && topSmd.confidence >= 0.72) {
      smdEnrichedCount += 1;
      const decodedLabel = topSmd.toleranceWindow
        ? `${topSmd.decodedValue} (±${topSmd.toleranceWindow.tolerancePercent}%)`
        : topSmd.decodedValue;
      const smdNote = `SMD Decoder: ${topSmd.title}${topSmd.contextNote ? ` · ${topSmd.contextNote}` : ''}`;
      const mergedDatasheet =
        comp.datasheetSummary && !isGenericOrUnknown(comp.datasheetSummary)
          ? comp.datasheetSummary
          : `${topSmd.benchDmmTarget} · ${topSmd.proTip}`;

      return {
        ...comp,
        decodedValue: decodedLabel,
        packageType: isGenericOrUnknown(comp.packageType) ? topSmd.packageHint : comp.packageType,
        circuitFunction: isGenericOrUnknown(comp.circuitFunction)
          ? topSmd.automotiveRole
          : comp.circuitFunction,
        datasheetSummary: mergedDatasheet,
        verificationStatus:
          comp.verificationStatus === 'VERIFIED' ? 'VERIFIED' : ('CROSS_REFERENCED' as const),
        confidenceScore: Math.max(comp.confidenceScore, Math.min(0.92, topSmd.confidence)),
        enrichmentSource: 'SMD_DECODER' as const,
        enrichmentNote: smdNote,
      };
    }

    return comp;
  });

  return {
    components: enriched,
    oemEnrichedCount,
    smdEnrichedCount,
  };
}
