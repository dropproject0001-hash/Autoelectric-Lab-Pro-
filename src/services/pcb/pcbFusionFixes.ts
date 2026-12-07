/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 *
 * PCB scanner integrity fixes (pure logic, no DOM, no network).
 * - Best-overlap matching instead of first-overlap matching.
 * - Unique net names so repeated AI net names (e.g. two "GND" segments) are not overwritten.
 * - Ambiguous reference designators are flagged instead of silently re-wired.
 * - Local CV rerun merges NEW detections into the existing board instead of being discarded.
 * - Probe measurements only report continuity / model voltage for nets that are trustworthy.
 */

import type {
  ImageAnalysisComponent,
  ImageAnalysisHotspot,
  ImageAnalysisNet,
  PcbNormalizedBox,
} from '../../server/services/imageAnalysisTypes';

export const BEST_MATCH_IOU_GATE = 0.3;
export const HOTSPOT_DUPLICATE_IOU = 0.35;

export function boxIoU(a: PcbNormalizedBox, b: PcbNormalizedBox): number {
  const xOverlap = Math.max(0, Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin));
  const yOverlap = Math.max(0, Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin));
  const inter = xOverlap * yOverlap;
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (a.xmax - a.xmin) * (a.ymax - a.ymin));
  const areaB = Math.max(1, (b.xmax - b.xmin) * (b.ymax - b.ymin));
  return inter / (areaA + areaB - inter);
}

/**
 * Returns the index of the item with the HIGHEST overlap at or above `gate`, or -1.
 * (The original code returned the FIRST item above the gate, which mis-attributes
 * markings when two neighbouring parts both overlap the detection.)
 */
export function findBestOverlapIndex<T extends { bbox: PcbNormalizedBox }>(
  items: T[],
  box: PcbNormalizedBox,
  gate: number = BEST_MATCH_IOU_GATE
): number {
  let bestIdx = -1;
  let bestIoU = gate;
  for (let i = 0; i < items.length; i++) {
    const iou = boxIoU(items[i].bbox, box);
    if (iou >= bestIoU) {
      bestIoU = iou;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Returns a name not present in `taken`: "GND", "GND_2", "GND_3", ... and records it. */
export function reserveUniqueNetName(name: string, taken: Set<string>): string {
  const base = (name || 'NET_UNNAMED').trim() || 'NET_UNNAMED';
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${base}_${suffix++}`;
  }
  taken.add(candidate);
  return candidate;
}

export interface DuplicateRefResolution {
  components: ImageAnalysisComponent[];
  /** Refs that appeared more than once. Nets pointing at them cannot be trusted to a single part. */
  ambiguousRefs: Set<string>;
}

/**
 * Gives every component a unique refDes. The first occurrence keeps its name; later duplicates
 * get a suffix. Returns the set of originally-duplicated refs so callers can stop nets from
 * silently attaching to the wrong physical part.
 */
export function resolveDuplicateRefs(components: ImageAnalysisComponent[]): DuplicateRefResolution {
  const counts = new Map<string, number>();
  for (const c of components) {
    const ref = (c.refDes || '').trim();
    counts.set(ref, (counts.get(ref) || 0) + 1);
  }
  const ambiguousRefs = new Set<string>(
    Array.from(counts.entries())
      .filter(([ref, n]) => ref && n > 1)
      .map(([ref]) => ref)
  );

  const taken = new Set<string>();
  const out: ImageAnalysisComponent[] = components.map((c, idx) => {
    const base = (c.refDes || `PART${idx + 1}`).trim() || `PART${idx + 1}`;
    let ref = base;
    let suffix = 2;
    while (taken.has(ref)) {
      ref = `${base}_${suffix++}`;
    }
    taken.add(ref);
    return { ...c, refDes: ref };
  });
  return { components: out, ambiguousRefs };
}

/**
 * Removes ambiguous refs from a net's connections and records why, so the net shows as
 * incomplete rather than silently attached to one of several same-named parts.
 */
export function stripAmbiguousRefsFromNet(
  net: ImageAnalysisNet,
  ambiguousRefs: Set<string>
): ImageAnalysisNet {
  const hit = net.connectedComponentRefs.filter((r) => ambiguousRefs.has(r));
  if (hit.length === 0) return net;
  return {
    ...net,
    connectedComponentRefs: net.connectedComponentRefs.filter((r) => !ambiguousRefs.has(r)),
    isComplete: false,
    incompleteNotes: `${net.incompleteNotes ? `${net.incompleteNotes} ` : ''}Ambiguous reference(s) ${hit.join(', ')}: source reported duplicate designators; connection not assigned.`,
  };
}

export interface LocalRerunMergeResult {
  components: ImageAnalysisComponent[];
  hotspots: ImageAnalysisHotspot[];
  addedComponents: number;
  addedHotspots: number;
}

/**
 * Merges a fresh local-CV pass INTO an existing board. Only detections that do not overlap
 * an existing part (or hotspot) are added. Added parts get an "LCV-" prefix so they can never
 * collide with real designators. Existing technician work is never modified.
 */
export function mergeLocalCvRerun(
  existing: { components: ImageAnalysisComponent[]; hotspots: ImageAnalysisHotspot[] },
  local: { components: ImageAnalysisComponent[]; hotspots: ImageAnalysisHotspot[] }
): LocalRerunMergeResult {
  const components = [...existing.components];
  const usedRefs = new Set(components.map((c) => c.refDes));
  let addedComponents = 0;

  for (const lc of local.components) {
    const overlapsExisting = components.some((c) => boxIoU(c.bbox, lc.bbox) >= BEST_MATCH_IOU_GATE);
    if (overlapsExisting) continue;
    let ref = `LCV-${lc.refDes}`;
    let suffix = 2;
    while (usedRefs.has(ref)) ref = `LCV-${lc.refDes}_${suffix++}`;
    usedRefs.add(ref);
    components.push({
      ...lc,
      refDes: ref,
      circuitFunction: `${lc.circuitFunction} [added by local CV rerun]`,
    });
    addedComponents++;
  }

  const hotspots = [...existing.hotspots];
  let addedHotspots = 0;
  for (const lh of local.hotspots) {
    const duplicate = hotspots.some((h) => boxIoU(h.bbox, lh.bbox) > HOTSPOT_DUPLICATE_IOU);
    if (duplicate) continue;
    hotspots.push({ ...lh, id: `${lh.id}-rerun-${hotspots.length + 1}` });
    addedHotspots++;
  }

  return { components, hotspots, addedComponents, addedHotspots };
}

/**
 * A net is trustworthy enough to simulate or report continuity on only when the copper
 * geometry was observed AND it is not explicitly unknown. Local-CV nets (UNKNOWN, incomplete)
 * and AI nets without geometry are not trusted.
 */
export function isNetTrustedForProbe(net: ImageAnalysisNet | undefined): boolean {
  if (!net) return false;
  if (net.verificationStatus === 'VERIFIED') return true;
  const hasGeometry = (net.tracePoints || []).length >= 2;
  return net.verificationStatus !== 'UNKNOWN' && hasGeometry && Boolean(net.isComplete);
}

/**
 * Canonical simulator net names that belong to curated reference boards and the ECU model.
 * A probe on one of these with no matching scanned net is allowed to use the model voltage.
 * Any OTHER name that is not in the observed net list (e.g. an AI-invented "5V_RAIL") is untrusted.
 */
export const REFERENCE_SIMULATOR_NETS: ReadonlySet<string> = new Set([
  'NET_KL30_VBAT',
  'NET_RAW_KL30',
  'NET_CHASSIS_GND',
  'NET_5V_REGULATED',
  'NET_MCU_RESET',
  'NET_DELAY_CAP',
  'NET_CAN_HIGH',
  'NET_CAN_LOW',
  'NET_CAN_SPLIT',
  'NET_SHUNT_SENSE',
  'NET_INJ_1_LOW',
  'NET_SINGLE_NODE',
]);

/** Probe-level trust: observed scanned net, or a canonical reference net with no scanned override. */
export function isProbeNetTrusted(
  netId: string,
  nets: ImageAnalysisNet[]
): boolean {
  if (!netId || netId === 'NET_UNASSIGNED') return true; // unassigned handled by callers
  const found = nets.find((n) => n.name === netId);
  if (found) return isNetTrustedForProbe(found);
  return REFERENCE_SIMULATOR_NETS.has(netId);
}

/** Display helper: never prints "NaN" for a probe reading the scanner did not observe. */
export function formatProbeDeltaV(value: number, digits: number, unit: string = 'V'): string {
  if (!Number.isFinite(value)) return `— ${unit} (net not verified)`;
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)} ${unit}`;
}

/**
 * Upload path (H4): the AI result arrives after the local draft is already on the board, and
 * the technician may edit or delete parts while waiting. Compare the current board with the
 * baseline the AI run started from:
 *  - parts edited or added by the technician are kept as they are;
 *  - parts the technician deleted are not brought back by the AI;
 *  - AI parts that overlap an edited part (or a deleted baseline part) are dropped in favour of the human version;
 *  - AI ref collisions with human-kept refs are renamed "<ref>_AI<n>".
 * With no human edits this returns the AI components unchanged.
 */
export function preserveUserEdits(
  baseline: ImageAnalysisComponent[],
  current: ImageAnalysisComponent[],
  aiComponents: ImageAnalysisComponent[]
): ImageAnalysisComponent[] {
  const baselineSet = new Set<ImageAnalysisComponent>(baseline);
  const currentSet = new Set<ImageAnalysisComponent>(current);

  // Edited or added by the technician: object identity differs from every baseline object.
  const humanKept = current.filter((c) => !baselineSet.has(c));
  // Deleted by the technician: baseline objects no longer on the board.
  const humanDeleted = baseline.filter((b) => !currentSet.has(b));

  if (humanKept.length === 0 && humanDeleted.length === 0) return aiComponents;

  const blockedBoxes = [...humanKept, ...humanDeleted].map((c) => c.bbox);
  const takenRefs = new Set(humanKept.map((c) => c.refDes));
  const keptAi = aiComponents
    .filter((ai) => !blockedBoxes.some((box) => boxIoU(ai.bbox, box) >= BEST_MATCH_IOU_GATE))
    .map((ai, idx) => {
      let ref = ai.refDes;
      if (takenRefs.has(ref)) ref = `${ai.refDes}_AI${idx + 1}`;
      takenRefs.add(ref);
      return ref === ai.refDes ? ai : { ...ai, refDes: ref };
    });

  return [...keptAi, ...humanKept];
}

/**
 * Colour-heuristic hotspot wording (M2). Local CV only sees colour; it cannot confirm a burn or
 * residue, so the copy says so, and severity never exceeds WARNING.
 */
export const COLOUR_HOTSPOT_COPY = {
  burn: {
    label: 'Dark warm-tinted area (colour heuristic)',
    severity: 'WARNING' as const,
    notes:
      'Colour heuristic flagged a dark, warm-tinted area. This is NOT a confirmed burn. Inspect visually with magnification and check the nearby part against the schematic before drawing conclusions.',
  },
  oxidation: {
    label: 'Pale green/cyan area (colour heuristic)',
    severity: 'INFO' as const,
    notes:
      'Colour heuristic flagged a pale green/cyan area. This is NOT confirmed residue or corrosion. Inspect visually before drawing conclusions.',
  },
};
