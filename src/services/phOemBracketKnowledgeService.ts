/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import phOemBracketFilteredJson from '../data/phOemBracketCatalog.filtered.json';
import type {
  RepairReferenceRecord,
  SystemCategoryId,
  VehicleModelRecord,
} from '../types/automotiveKnowledge';

export type PhBracketTier = 'oem' | 'aftermarket' | 'low_rating';
export type PhBracketRecordStatus =
  | 'pending'
  | 'partial'
  | 'verified'
  | 'conflicting'
  | 'not_available';

export type PhLinkedRepoStore =
  | 'FUSE_BOX_INFO'
  | 'START_MY_CAR'
  | 'VERIFIED_ECU_PROFILES'
  | 'ECU_REPAIR_KB'
  | 'PH_TROUBLE_SCENARIOS';

export interface PhBracketRecord {
  canonicalDedupeKey: string;
  parameter: string;
  value?: string;
  years: number[] | null;
  sources: string[];
  linkedRepoStore?: PhLinkedRepoStore;
  mergedFromCount?: number;
  marketTransferable?: boolean;
  marketMismatchWarning?: string;
  note?: string;
  tier: PhBracketTier;
  source_count: number;
  status: PhBracketRecordStatus;
  verified: boolean;
}

export interface PhBracketModel {
  model: string;
  ph_availability_confirmed: boolean;
  tier_status: Record<PhBracketTier, PhBracketRecordStatus>;
  records: PhBracketRecord[];
  engine_notes: string[];
  research_log: string[];
}

export interface PhBracketBrand {
  make: string;
  models: PhBracketModel[];
}

export interface PhBracketCoverageGapModel {
  make: string;
  model: string;
  ph_availability_confirmed: boolean;
  tier_status: Record<PhBracketTier, PhBracketRecordStatus>;
  research_log: string[];
}

export interface PhFilteredBracketDataset {
  schema_version: string;
  description: string;
  bracket: {
    year_start: number;
    year_end: number;
    market: string;
  };
  verification_rules: {
    verified: string;
    min_sources_for_verified: number;
    status_values: PhBracketRecordStatus[];
    deduplication: string;
    dedupe_key_fields: string[];
  };
  summary: {
    brands: number;
    total_models: number;
    active_models: number;
    coverage_gap_models: number;
    raw_record_count: number;
    filtered_record_count: number;
    duplicates_removed: number;
    records_by_tier: Partial<Record<PhBracketTier, number>>;
    verified_records: number;
  };
  phTroubleMentionCounts?: {
    totalDatasetScenarios: number;
    topMentionedModels: Record<string, number>;
  };
  coverageGapModels: PhBracketCoverageGapModel[];
  brands: PhBracketBrand[];
}

export interface RawPhBracketRecordInput {
  parameter: string;
  value?: string;
  years?: number[] | null;
  sources?: string[];
  note?: string;
  tier?: PhBracketTier;
  source_count?: number;
  status?: PhBracketRecordStatus;
  verified?: boolean;
  marketTransferable?: boolean;
  marketMismatchWarning?: string;
  linkedRepoStore?: PhLinkedRepoStore;
}

export interface RawPhBracketModelInput {
  model: string;
  years?: number[] | null;
  ph_availability_confirmed?: boolean;
  tier_status?: Partial<Record<PhBracketTier, PhBracketRecordStatus>>;
  records?: RawPhBracketRecordInput[];
  engine_notes?: Array<string | { note?: string; value?: string; sources?: string[]; tier?: PhBracketTier }>;
  research_log?: string[];
}

export interface RawPhBracketJsonInput {
  schema_version?: string;
  description?: string;
  bracket?: { year_start?: number; year_end?: number; market?: string };
  verification_rules?: Partial<PhFilteredBracketDataset['verification_rules']>;
  record_template?: unknown;
  merge_log?: unknown;
  brands?: Array<{ make: string; models: RawPhBracketModelInput[] }>;
}

export interface FlattenedPhBracketEntry {
  make: string;
  makeSlug: string;
  model: string;
  modelSlug: string;
  record: PhBracketRecord;
  yearsLabel: string;
  engineNotes: string[];
  researchLog: string[];
}

export interface PhBracketModelCoverageResult {
  found: boolean;
  make: string;
  model: string;
  isCoverageGapModel: boolean;
  phAvailabilityConfirmed: boolean;
  tierStatus: Record<PhBracketTier, PhBracketRecordStatus>;
  records: PhBracketRecord[];
  engineNotes: string[];
  researchLog: string[];
  phTroubleMentions?: number;
}

export interface PhBracketSearchHit {
  entry: FlattenedPhBracketEntry;
  score: number;
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatYearsLabel(years: number[] | null | undefined): string {
  if (!years || years.length === 0) return 'all';
  const sorted = Array.from(new Set(years)).sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(',');
}

/**
 * Collapses mirrored or repeated source strings into unique logical document names
 * so mirrored copies (e.g. pdfcoffee + css-club mirrors of the same manual) count once.
 */
export function normalizeUniqueSources(sources: string[] | undefined): string[] {
  if (!sources || sources.length === 0) return [];
  const byDocKey = new Map<string, string>();
  for (const raw of sources) {
    const clean = raw.trim();
    if (!clean) continue;
    const normalizedDoc = clean
      .toLowerCase()
      .replace(/\(.*?mirror.*?\)|pdfcoffee\.com|css-club\.net|manualespurdy\.cisdigital\.com|fordservicecontent|copy/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const key = normalizedDoc || clean.toLowerCase();
    if (!byDocKey.has(key)) {
      byDocKey.set(key, clean);
    }
  }
  return Array.from(byDocKey.values());
}

function inferLinkedRepoStore(rec: RawPhBracketRecordInput): PhLinkedRepoStore | undefined {
  if (rec.linkedRepoStore) return rec.linkedRepoStore;
  const joinedSources = (rec.sources || []).join(' ').toLowerCase();
  const param = rec.parameter.toLowerCase();
  if (joinedSources.includes('fuse-box.info') || joinedSources.includes('fuseboxinfo')) {
    return 'FUSE_BOX_INFO';
  }
  if (joinedSources.includes('startmycar')) {
    return 'START_MY_CAR';
  }
  if (joinedSources.includes('ecupinoutdata.ts') || param.startsWith('pinout_') || param.startsWith('tcm_') || param.startsWith('variant_')) {
    return 'VERIFIED_ECU_PROFILES';
  }
  if (joinedSources.includes('ecurepairknowledgebasedata.ts') || param.startsWith('repair_kb_')) {
    return 'ECU_REPAIR_KB';
  }
  if (joinedSources.includes('phtroublescenarios') || param === 'ph_trouble_scenarios') {
    return 'PH_TROUBLE_SCENARIOS';
  }
  return undefined;
}

function getMergeFamilyKey(make: string, model: string, rec: RawPhBracketRecordInput): string | null {
  const mk = make.trim().toLowerCase();
  const md = model.trim().toLowerCase();
  const tier = rec.tier || 'low_rating';
  const param = rec.parameter.toLowerCase();
  const store = inferLinkedRepoStore(rec);

  // Merge overlapping fuse-box.info year sets for the same model (preserving distinct generations like Sentra B18)
  if (store === 'FUSE_BOX_INFO' && param.startsWith('fuse_box_layout')) {
    if (mk === 'nissan' && md === 'sentra' && rec.years?.some((y) => y >= 2023)) {
      return `${mk}|${md}|fuse_box_info|b18|${tier}`;
    }
    return `${mk}|${md}|fuse_box_info|primary|${tier}`;
  }

  // Collapse duplicate Innova / model-level ECU Repair KB coverage claims
  if (store === 'ECU_REPAIR_KB' && param.startsWith('repair_kb_')) {
    return `${mk}|${md}|ecu_repair_kb|${tier}`;
  }

  return null;
}

/**
 * Filters raw schema v3.0 Philippine bracket JSON:
 * - Prunes boilerplate templates & repetitive [2000..2026] model padding arrays
 * - Separates 0-record models into coverageGapModels while preserving research_log notes
 * - Merges overlapping fuse-box / repair-KB claims & exact 6-field duplicates
 * - Counts unique source documents (collapsing mirrors) and enforces min_sources >= 3 && >=1 OEM
 */
export function filterAndDeduplicatePhBracketDataset(
  raw: RawPhBracketJsonInput
): PhFilteredBracketDataset {
  const minSources = raw.verification_rules?.min_sources_for_verified ?? 3;
  const rawBrands = raw.brands || [];
  let rawRecordCount = 0;

  const activeBrands: PhBracketBrand[] = [];
  const coverageGapModels: PhBracketCoverageGapModel[] = [];

  for (const brand of rawBrands) {
    const cleanModels: PhBracketModel[] = [];
    for (const modelEntry of brand.models || []) {
      const rawRecords = modelEntry.records || [];
      rawRecordCount += rawRecords.length;

      const engineNotes = (modelEntry.engine_notes || [])
        .map((n) => (typeof n === 'string' ? n.trim() : (n.value || n.note || '').trim()))
        .filter(Boolean);
      const researchLog = Array.from(
        new Set((modelEntry.research_log || []).map((l) => l.trim()).filter(Boolean))
      );

      if (rawRecords.length === 0) {
        coverageGapModels.push({
          make: brand.make,
          model: modelEntry.model,
          ph_availability_confirmed: Boolean(modelEntry.ph_availability_confirmed),
          tier_status: {
            oem: modelEntry.tier_status?.oem || 'pending',
            aftermarket: modelEntry.tier_status?.aftermarket || 'pending',
            low_rating: modelEntry.tier_status?.low_rating || 'pending',
          },
          research_log: researchLog,
        });
        continue;
      }

      const byMergeOrExactKey = new Map<string, PhBracketRecord>();
      for (const rec of rawRecords) {
        const tier: PhBracketTier = rec.tier || 'low_rating';
        const linkedRepoStore = inferLinkedRepoStore(rec);
        const uniqueSources = normalizeUniqueSources(rec.sources);
        const yearsList =
          rec.years && rec.years.length > 0
            ? Array.from(new Set(rec.years)).sort((a, b) => a - b)
            : null;
        const yearsLabel = formatYearsLabel(yearsList);
        const valueStr = rec.value?.trim();
        const familyKey = getMergeFamilyKey(brand.make, modelEntry.model, rec);
        const exactKey = [
          brand.make.trim().toLowerCase(),
          modelEntry.model.trim().toLowerCase(),
          yearsLabel,
          rec.parameter.trim().toLowerCase(),
          (valueStr || '').toLowerCase(),
          tier,
        ].join('|');
        const mapKey = familyKey || exactKey;

        const existing = byMergeOrExactKey.get(mapKey);
        if (existing) {
          const mergedYears = Array.from(
            new Set([...(existing.years || []), ...(yearsList || [])])
          ).sort((a, b) => a - b);
          const mergedSources = normalizeUniqueSources([
            ...existing.sources,
            ...uniqueSources,
          ]);
          const nextSourceCount = mergedSources.length;
          const nextVerified =
            tier === 'oem' && nextSourceCount >= minSources && Boolean(rec.verified || existing.verified);

          existing.years = mergedYears.length > 0 ? mergedYears : null;
          existing.sources = mergedSources;
          existing.source_count = nextSourceCount;
          existing.verified = nextVerified;
          existing.mergedFromCount = (existing.mergedFromCount || 1) + 1;
          existing.canonicalDedupeKey = `${brand.make.trim().toLowerCase()}|${modelEntry.model.trim().toLowerCase()}|${formatYearsLabel(existing.years)}|${existing.parameter.toLowerCase()}|${tier}`;
          if (!existing.value && valueStr) existing.value = valueStr;
          if (rec.note && (!existing.note || !existing.note.includes(rec.note))) {
            existing.note = `${existing.note ? `${existing.note}; ` : ''}${rec.note}`;
          }
          continue;
        }

        const isRangerUsEcoBoost =
          brand.make.toLowerCase() === 'ford' &&
          modelEntry.model.toLowerCase() === 'ranger' &&
          rec.parameter.toLowerCase() === 'ect_sensor_removal_procedure_px3_2019';

        const sourceCount = uniqueSources.length || rec.source_count || 1;
        const verified = Boolean(tier === 'oem' && sourceCount >= minSources && rec.verified);

        byMergeOrExactKey.set(mapKey, {
          canonicalDedupeKey: `${brand.make.trim().toLowerCase()}|${modelEntry.model.trim().toLowerCase()}|${yearsLabel}|${rec.parameter.trim().toLowerCase()}|${tier}`,
          parameter: rec.parameter,
          ...(valueStr ? { value: valueStr } : {}),
          years: yearsList,
          sources: uniqueSources.length > 0 ? uniqueSources : rec.sources || [],
          ...(linkedRepoStore ? { linkedRepoStore } : {}),
          ...(isRangerUsEcoBoost
            ? {
                marketTransferable: false,
                marketMismatchWarning:
                  'US-market 2.3L EcoBoost procedure only — NOT transferable to Philippine 2.2 TDCi, 3.2 TDCi, or 2.0 EcoBlue engines.',
              }
            : rec.marketTransferable === false
              ? {
                  marketTransferable: false,
                  marketMismatchWarning: rec.marketMismatchWarning,
                }
              : {}),
          ...(rec.note ? { note: rec.note } : {}),
          tier,
          source_count: sourceCount,
          status: rec.status || 'partial',
          verified,
        });
      }

      cleanModels.push({
        model: modelEntry.model,
        ph_availability_confirmed: Boolean(modelEntry.ph_availability_confirmed),
        tier_status: {
          oem: modelEntry.tier_status?.oem || 'pending',
          aftermarket: modelEntry.tier_status?.aftermarket || 'pending',
          low_rating: modelEntry.tier_status?.low_rating || 'partial',
        },
        records: Array.from(byMergeOrExactKey.values()),
        engine_notes: engineNotes,
        research_log: researchLog,
      });
    }

    if (cleanModels.length > 0) {
      activeBrands.push({
        make: brand.make,
        models: cleanModels,
      });
    }
  }

  let filteredRecordCount = 0;
  let verifiedRecords = 0;
  const recordsByTier: Partial<Record<PhBracketTier, number>> = {};
  let activeModelsCount = 0;

  for (const b of activeBrands) {
    activeModelsCount += b.models.length;
    for (const m of b.models) {
      for (const r of m.records) {
        filteredRecordCount += 1;
        recordsByTier[r.tier] = (recordsByTier[r.tier] || 0) + 1;
        if (r.verified) verifiedRecords += 1;
      }
    }
  }

  return {
    schema_version: '3.0-filtered',
    description:
      raw.description ||
      'Filtered and deduplicated OEM vehicle bracket (2000-2026, Philippines).',
    bracket: {
      year_start: raw.bracket?.year_start ?? 2000,
      year_end: raw.bracket?.year_end ?? 2026,
      market: raw.bracket?.market || 'Philippines',
    },
    verification_rules: {
      verified:
        raw.verification_rules?.verified ||
        'A record is marked verified only when it has at least 3 independent unique sources, and at least one of them is an OEM source.',
      min_sources_for_verified: minSources,
      status_values: raw.verification_rules?.status_values || [
        'pending',
        'partial',
        'verified',
        'conflicting',
        'not_available',
      ],
      deduplication:
        raw.verification_rules?.deduplication ||
        'Exact 6-field duplicates and overlapping fuse-box/repair-KB year ranges are collapsed; mirrored copies count once.',
      dedupe_key_fields: raw.verification_rules?.dedupe_key_fields || [
        'make',
        'model',
        'year',
        'parameter',
        'value',
        'tier',
      ],
    },
    summary: {
      brands: rawBrands.length,
      total_models: activeModelsCount + coverageGapModels.length,
      active_models: activeModelsCount,
      coverage_gap_models: coverageGapModels.length,
      raw_record_count: rawRecordCount,
      filtered_record_count: filteredRecordCount,
      duplicates_removed: Math.max(0, rawRecordCount - filteredRecordCount),
      records_by_tier: recordsByTier,
      verified_records: verifiedRecords,
    },
    coverageGapModels,
    brands: activeBrands,
  };
}

let cachedFlattenedEntries: FlattenedPhBracketEntry[] | null = null;

export function getPhOemBracketCatalog(): PhFilteredBracketDataset {
  return phOemBracketFilteredJson as unknown as PhFilteredBracketDataset;
}

export function getAllPhBracketRecords(): FlattenedPhBracketEntry[] {
  if (cachedFlattenedEntries) return cachedFlattenedEntries;
  const dataset = getPhOemBracketCatalog();
  const seenKeys = new Set<string>();
  const flattened: FlattenedPhBracketEntry[] = [];

  for (const brand of dataset.brands) {
    const makeSlug = slugify(brand.make);
    for (const modelEntry of brand.models) {
      const modelSlug = slugify(modelEntry.model);
      for (const rec of modelEntry.records) {
        const key = rec.canonicalDedupeKey.toLowerCase();
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        flattened.push({
          make: brand.make,
          makeSlug,
          model: modelEntry.model,
          modelSlug,
          record: rec,
          yearsLabel: formatYearsLabel(rec.years),
          engineNotes: modelEntry.engine_notes,
          researchLog: modelEntry.research_log,
        });
      }
    }
  }

  cachedFlattenedEntries = flattened;
  return flattened;
}

export function getPhOemBracketModelCoverage(
  make?: string,
  model?: string
): PhBracketModelCoverageResult | null {
  const dataset = getPhOemBracketCatalog();
  const makeClean = (make || '').trim().toLowerCase();
  const modelClean = (model || '').trim().toLowerCase();
  if (!modelClean && !makeClean) return null;

  const modelSlugClean = slugify(modelClean);
  const mentionsMap = dataset.phTroubleMentionCounts?.topMentionedModels || {};
  const lookupMentions = (mName: string): number | undefined => {
    const entry = Object.entries(mentionsMap).find(
      ([k]) => k.toLowerCase() === mName.toLowerCase() || slugify(k) === slugify(mName)
    );
    return entry?.[1];
  };

  for (const brand of dataset.brands) {
    if (makeClean && brand.make.toLowerCase() !== makeClean) continue;
    for (const m of brand.models) {
      const mLower = m.model.toLowerCase();
      if (
        modelClean &&
        (mLower === modelClean ||
          slugify(mLower) === modelSlugClean ||
          mLower.includes(modelClean) ||
          modelClean.includes(mLower))
      ) {
        return {
          found: true,
          make: brand.make,
          model: m.model,
          isCoverageGapModel: false,
          phAvailabilityConfirmed: m.ph_availability_confirmed,
          tierStatus: m.tier_status,
          records: m.records,
          engineNotes: m.engine_notes,
          researchLog: m.research_log,
          phTroubleMentions: lookupMentions(m.model),
        };
      }
    }
  }

  for (const gap of dataset.coverageGapModels) {
    if (makeClean && gap.make.toLowerCase() !== makeClean) continue;
    const gLower = gap.model.toLowerCase();
    if (
      modelClean &&
      (gLower === modelClean ||
        slugify(gLower) === modelSlugClean ||
        gLower.includes(modelClean) ||
        modelClean.includes(gLower))
    ) {
      return {
        found: true,
        make: gap.make,
        model: gap.model,
        isCoverageGapModel: true,
        phAvailabilityConfirmed: gap.ph_availability_confirmed,
        tierStatus: gap.tier_status,
        records: [],
        engineNotes: [],
        researchLog: gap.research_log,
        phTroubleMentions: lookupMentions(gap.model),
      };
    }
  }

  return null;
}

export function searchPhOemBracketRecords(params: {
  query: string;
  make?: string;
  model?: string;
  tier?: PhBracketTier;
  includeUnverified?: boolean;
  includeNonTransferable?: boolean;
}): PhBracketSearchHit[] {
  const all = getAllPhBracketRecords();
  const q = params.query.trim().toLowerCase();
  const GENERIC_BRACKET_STOPWORDS = new Set([
    'and', 'for', 'the', 'with', 'from', 'what', 'how', 'ecu', 'ecm', 'pcm',
    'pin', 'pinout', 'voltage', 'volts', 'resistance', 'ohms', 'spec', 'specs',
    'table', 'value', 'values', 'manual', 'sensor', 'system',
  ]);
  const rawTokens = q
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 3 || (t.length === 2 && /\d/.test(t)));
  const tokens = rawTokens.filter((t) => !GENERIC_BRACKET_STOPWORDS.has(t));
  if (tokens.length === 0 && !params.make && !params.model) {
    return [];
  }
  const makeFilter = params.make?.trim().toLowerCase();
  const modelFilter = params.model?.trim().toLowerCase();
  const modelSlugFilter = modelFilter ? slugify(modelFilter) : undefined;

  const hits: PhBracketSearchHit[] = [];

  for (const entry of all) {
    const rec = entry.record;
    if (params.tier && rec.tier !== params.tier) continue;
    if (!params.includeUnverified && rec.tier === 'low_rating') continue;
    if (params.includeNonTransferable === false && rec.marketTransferable === false) continue;

    if (makeFilter && entry.make.toLowerCase() !== makeFilter) continue;
    if (
      modelFilter &&
      entry.model.toLowerCase() !== modelFilter &&
      entry.modelSlug !== modelSlugFilter &&
      !entry.model.toLowerCase().includes(modelFilter)
    ) {
      continue;
    }

    const hay = [
      entry.make,
      entry.model,
      rec.parameter,
      rec.value || '',
      rec.note || '',
      rec.marketMismatchWarning || '',
      rec.sources.join(' '),
      entry.engineNotes.join(' '),
      entry.yearsLabel,
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;
    if (makeFilter && entry.make.toLowerCase() === makeFilter) score += 15;
    if (modelFilter && (entry.model.toLowerCase() === modelFilter || entry.modelSlug === modelSlugFilter)) {
      score += 25;
    }
    if (rec.tier === 'oem') score += 30;
    if (rec.value && /\d+\s*to\s*\d+\s*v/i.test(rec.value)) score += 15;

    let tokenMatches = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) {
        tokenMatches += 1;
        score += 12;
      }
    }

    if (tokens.length > 0 && tokenMatches === 0 && !modelFilter) continue;
    if (tokens.length > 0 && tokenMatches === 0 && modelFilter && rec.tier !== 'oem' && !params.includeUnverified) {
      continue;
    }

    hits.push({ entry, score });
  }

  return hits.sort((a, b) => b.score - a.score);
}

/**
 * Emits non-duplicate VehicleModelRecord descriptors for Philippine 2000-2026 bracket models
 * (skipping fusebox entries already owned by unifiedOemCompiledKnowledge).
 */
export function buildPhOemBracketVehicleModels(): VehicleModelRecord[] {
  const dataset = getPhOemBracketCatalog();
  const vehicles: VehicleModelRecord[] = [];

  for (const brand of dataset.brands) {
    const makeSlug = slugify(brand.make);
    for (const m of brand.models) {
      const modelSlug = slugify(m.model);
      const allYears = m.records.flatMap((r) => r.years || []);
      const yearStart = allYears.length > 0 ? Math.min(...allYears) : dataset.bracket.year_start;
      const yearEnd = allYears.length > 0 ? Math.max(...allYears) : dataset.bracket.year_end;

      vehicles.push({
        id: `veh-phbracket-${makeSlug}-${modelSlug}`,
        make: brand.make,
        makeSlug,
        model: m.model,
        generation: 'PH Bracket (2000-2026)',
        yearStart,
        yearEnd,
        market: dataset.bracket.market || 'Philippines',
        engine: {
          engineCode: m.engine_notes[0] || null,
          displacement: null,
          fuelType: 'Unknown',
          configuration: null,
        },
        transmission: {
          type: 'Unknown',
          code: null,
        },
        systems: ['engine_management_ecu', 'diagnostics_obd_dtc', 'body_electrical'],
        sourceUrls: [],
      });
    }
  }

  for (const gap of dataset.coverageGapModels) {
    const makeSlug = slugify(gap.make);
    const modelSlug = slugify(gap.model);
    vehicles.push({
      id: `veh-phbracket-${makeSlug}-${modelSlug}`,
      make: gap.make,
      makeSlug,
      model: gap.model,
      generation: 'PH Bracket Pending Coverage',
      yearStart: dataset.bracket.year_start,
      yearEnd: dataset.bracket.year_end,
      market: dataset.bracket.market || 'Philippines',
      engine: {
        engineCode: null,
        displacement: null,
        fuelType: 'Unknown',
        configuration: null,
      },
      transmission: {
        type: 'Unknown',
        code: null,
      },
      systems: ['diagnostics_obd_dtc'],
      sourceUrls: [],
    });
  }

  return vehicles;
}

/**
 * Emits non-duplicate RepairReferenceRecord entries into `automotiveKnowledgeService`.
 * Records linked purely to `FUSE_BOX_INFO`, `START_MY_CAR`, `ECU_REPAIR_KB`, `VERIFIED_ECU_PROFILES`,
 * or `PH_TROUBLE_SCENARIOS` remain linked without duplicating their raw items; unique PH bracket OEM
 * partial specifications, non-transferability advisories, and PH variant/coverage metadata are indexed cleanly.
 */
export function buildPhOemBracketRepairReferences(): RepairReferenceRecord[] {
  const dataset = getPhOemBracketCatalog();
  const entries = getAllPhBracketRecords();
  const refs: RepairReferenceRecord[] = [];

  for (const entry of entries) {
    const { make, makeSlug, model, modelSlug, record, yearsLabel, engineNotes, researchLog } = entry;
    // Skip repo-linked low-rating records that already live in dedicated indexed stores
    // (`FUSE_BOX_INFO`, `START_MY_CAR`, `ECU_REPAIR_KB`, `VERIFIED_ECU_PROFILES`, `PH_TROUBLE_SCENARIOS`)
    if (record.tier !== 'oem' && record.linkedRepoStore) {
      continue;
    }

    const vehicleId = `veh-phbracket-${makeSlug}-${modelSlug}`;
    const isEcuOrPinSpec =
      record.parameter.includes('pinout') ||
      record.parameter.includes('terminal') ||
      record.parameter.includes('denso_crs');

    const systemCategoryId: SystemCategoryId = isEcuOrPinSpec
      ? 'engine_management_ecu'
      : 'diagnostics_obd_dtc';

    const warningNote = record.marketMismatchWarning
      ? ` ⚠️ ${record.marketMismatchWarning}`
      : '';
    const engineCtx = engineNotes.length > 0 ? ` Engines: ${engineNotes.join(' ')}` : '';
    const logCtx = researchLog.length > 0 ? ` Coverage note: ${researchLog[0]}` : '';

    refs.push({
      id: `ref-phbracket-${makeSlug}-${modelSlug}-${slugify(record.parameter)}`,
      vehicleId,
      make,
      model,
      years: yearsLabel === 'all' ? '2000-2026 (PH Bracket)' : yearsLabel,
      systemCategoryId,
      referenceType: record.tier === 'oem' ? 'service_manual' : 'training_guide',
      title: `${make} ${model} (${yearsLabel === 'all' ? 'PH Bracket' : yearsLabel}) — ${record.parameter.replace(/_/g, ' ')}`,
      summary: `${record.value || record.note || record.parameter}${warningNote}${engineCtx}${logCtx}`.trim(),
      tags: Array.from(
        new Set([
          'ph-bracket',
          makeSlug,
          modelSlug,
          record.tier,
          record.status,
          record.parameter,
          ...(record.marketTransferable === false ? ['non-transferable-market'] : []),
        ])
      ),
      verified: false,
      source: {
        sourceName: `PH OEM Bracket (${record.sources[0] || 'Compiled Registry'})`,
        originalUrl: '',
        sourceType: record.tier === 'oem' ? 'oem_partial_extract' : 'ph_bracket_lead',
        collectedAt: '2026-12-05T00:00:00.000Z',
        language: 'en',
        verificationStatus: record.tier === 'oem' ? 'source_metadata_only' : 'unverified',
        confidenceScore: record.tier === 'oem' ? 0.65 : 0.4,
      },
      provenance: {
        evidenceType: 'UNVERIFIED_DB',
        verificationStatus: 'PENDING',
        sourceDocument: record.sources.join(' | '),
        pageOrSection: `PH Bracket / ${make} ${model} / ${record.parameter}`,
        revision: dataset.schema_version,
        captureDate: '2026-12-05T00:00:00.000Z',
        testConditions:
          record.marketTransferable === false
            ? 'NON-TRANSFERABLE MARKET SPEC — DO NOT APPLY TO PH MODELS'
            : `PH Market Bracket (${record.tier}, ${record.source_count}/3 unique sources)`,
        versionHistory: [],
      },
    });
  }

  return refs;
}
