/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import {
  filterAndDeduplicatePhBracketDataset,
  getAllPhBracketRecords,
  getPhOemBracketCatalog,
  getPhOemBracketModelCoverage,
  normalizeUniqueSources,
  searchPhOemBracketRecords,
} from '../../services/phOemBracketKnowledgeService';
import {
  loadAutomotiveKnowledgeCatalog,
  resetAutomotiveKnowledgeCatalogCache,
  searchAutomotiveKnowledge,
} from '../../services/automotiveKnowledgeService';
import {
  fuseLocalVerifiedKnowledge,
  runEndToEndCalibrationAudit,
} from '../../services/ai/localKnowledgeAdoptionEngine';
import { runOfflineDiagnosticEngine } from '../../services/ai/offlineEngine';
import {
  createInitialVoiceSessionMemory,
  processVoiceCoachTurn,
} from '../../services/ai/localVoiceBrain';
import { matchRestrictedModelsForQuery } from '../../utils/oemKnowledgeDatabase';
import {
  VEHICLE_CATALOG,
  getSelectedVehicleContext,
} from '../../utils/vehicleEcuRegistry';
import type { BenchTelemetry } from '../../types/aiAssistant';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error('   ', err instanceof Error ? err.message : err);
  }
}

function makeTelemetry(): BenchTelemetry {
  return {
    vehicleLabel: 'Universal 4-Cyl EFI',
    ecuProfileLabel: 'Universal 16-Pin Bench Trainer',
    psuEnabled: true,
    psuVoltageSetting: 12.6,
    psuCurrentLimitAmps: 5.0,
    psuCurrentDrawAmps: 0.35,
    isOcpTripped: false,
    activeDtcs: [],
    activeFaults: [],
    dmm: {
      isPowered: true,
      mode: 'VOLTS_DC',
      displayReading: '12.60',
      unit: 'V',
      redProbeLabel: 'KL30',
      blackProbeLabel: 'GND',
      evidenceStatus: 'VALID',
    },
    solverStatus: 'VALID',
    unresolvedNodes: [],
  };
}

async function main() {
  console.log('\n=== PH OEM BRACKET FILTERING, ZERO-DUPLICATION & LOCAL AI INTEGRATION ===');

  await runTest('1. Filtered catalog guarantees zero duplicate records, isolated coverage gaps, and mirror collapsing', () => {
    const dataset = getPhOemBracketCatalog();
    assert.equal(dataset.schema_version, '3.0-filtered');
    assert.equal(dataset.summary.brands, 7);
    assert.equal(dataset.summary.total_models, 26);
    assert.equal(dataset.summary.active_models, 23);
    assert.equal(dataset.summary.coverage_gap_models, 3);
    assert.equal(dataset.summary.raw_record_count, 71);
    assert.equal(dataset.summary.filtered_record_count, 62);
    assert.equal(dataset.summary.duplicates_removed, 9);
    assert.equal(dataset.summary.verified_records, 0);

    const flat = getAllPhBracketRecords();
    const keys = flat.map((e) => e.record.canonicalDedupeKey.toLowerCase());
    assert.equal(new Set(keys).size, flat.length, 'Every PH bracket record must have a unique canonicalDedupeKey');

    const gapModels = dataset.coverageGapModels.map((g) => `${g.make}:${g.model}`);
    assert.deepEqual(gapModels, ['Honda:BR-V', 'Honda:City', 'Suzuki:Ertiga']);
    assert.ok(
      dataset.coverageGapModels[1].research_log.some((l) => l.includes('City 2014-2019 L15')),
      'Honda City research_log must remain preserved in coverageGapModels'
    );

    const uniqueMirrors = normalizeUniqueSources([
      'Isuzu 4JJ1 Function, Structure, Operation of Engine (pdfcoffee.com mirror)',
      'Isuzu 4JJ1 Function, Structure, Operation of Engine (css-club.net mirror)',
    ]);
    assert.equal(uniqueMirrors.length, 1, 'Mirrored copies of the same document must count once');

    const runtimeFiltered = filterAndDeduplicatePhBracketDataset({
      schema_version: '3.0',
      record_template: { ignored: true },
      brands: [
        {
          make: 'Toyota',
          models: [
            {
              model: 'Innova',
              years: [2000, 2001, 2026],
              records: [
                {
                  parameter: 'repair_kb_innova_1',
                  value: '1TR-FE',
                  years: [2005, 2006],
                  sources: ['Repo ecuRepairKnowledgeBaseData.ts'],
                  tier: 'low_rating',
                },
                {
                  parameter: 'repair_kb_innova_2',
                  value: '1TR-FE',
                  years: [2006, 2007],
                  sources: ['Repo ecuRepairKnowledgeBaseData.ts'],
                  tier: 'low_rating',
                },
              ],
            },
            {
              model: 'BR-V',
              records: [],
              research_log: ['Pending OEM lookup'],
            },
          ],
        },
      ],
    });
    assert.equal(runtimeFiltered.summary.raw_record_count, 2);
    assert.equal(runtimeFiltered.summary.filtered_record_count, 1);
    assert.equal(runtimeFiltered.summary.duplicates_removed, 1);
    assert.equal(runtimeFiltered.summary.coverage_gap_models, 1);
  });

  await runTest('2. Unified catalog & calibration audit keep zero duplicates across all stores', () => {
    resetAutomotiveKnowledgeCatalogCache();
    const catalog = loadAutomotiveKnowledgeCatalog();
    assert.ok(
      catalog.vehicles.some((v) => v.id === 'veh-phbracket-toyota-hilux'),
      'PH bracket vehicle model descriptors must be registered in catalog'
    );
    assert.ok(
      catalog.repairReferences.some((r) => r.id.startsWith('ref-phbracket-toyota-hilux-ecm-battery-terminal-g46-3')),
      'Unique Hilux RM100000000LJ77 spec must be indexed in catalog'
    );
    assert.equal(
      catalog.repairReferences.some((r) => r.id.startsWith('ref-phbracket-ford-f-150-fuse-box')),
      false,
      'Repo-linked fuse-box low_rating records must not duplicate ref-fbi-* entries'
    );

    const verifiedOnlyHits = searchAutomotiveKnowledge({
      query: 'RM100000000LJ77 G46-3',
      verifiedOnly: true,
      includeUnverified: false,
    });
    assert.equal(
      verifiedOnlyHits.some((h) => h.reference.id.startsWith('ref-phbracket-')),
      false,
      'Partial PH bracket records must stay excluded when verifiedOnly=true and includeUnverified=false'
    );

    const optInHits = searchAutomotiveKnowledge({
      query: 'RM100000000LJ77 G46-3',
      verifiedOnly: true,
      includeUnverified: true,
    });
    assert.ok(
      optInHits.some((h) => h.reference.id.startsWith('ref-phbracket-')),
      'Partial PH bracket records must surface when includeUnverified=true'
    );

    const audit = runEndToEndCalibrationAudit();
    assert.equal(audit.allStoresZeroDuplicates, true, JSON.stringify(audit.storeAudits, null, 2));
    assert.ok(
      audit.storeAudits.some((s) => s.storeName.includes('PH OEM Bracket Catalog') && s.duplicateCount === 0),
      'PH OEM Bracket Catalog must be audited with 0 duplicates'
    );
  });

  await runTest('3. Vehicle selector exposes missing PH bracket models safely as PART_METADATA_ONLY', () => {
    const ford = VEHICLE_CATALOG.find((m) => m.brandKey === 'ford');
    const toyota = VEHICLE_CATALOG.find((m) => m.brandKey === 'toyota');
    const nissan = VEHICLE_CATALOG.find((m) => m.brandKey === 'nissan');

    assert.ok(ford?.models.includes('F-150 (2015–2023 · Fuse/Relay Only)'));
    assert.ok(toyota?.models.includes('Camry (XV70 2018–2024 · Fuse/Relay Only)'));
    assert.ok(toyota?.models.includes('RAV4 (XA50 2019–2025 · Fuse/Relay Only)'));
    assert.ok(nissan?.models.includes('Sentra B17 / B18 (2013–2025 · Fuse/Relay Only)'));

    const f150Ctx = getSelectedVehicleContext('ford', 'F-150 (2015–2023 · Fuse/Relay Only)', null);
    assert.equal(f150Ctx.status, 'PART_METADATA_ONLY');
    assert.equal(f150Ctx.hasVerifiedPinoutMap, false);
    assert.equal(f150Ctx.phBracketCoverage?.model, 'F-150');

    const cityCtx = getSelectedVehicleContext('honda', 'City / Jazz (GM6 L15)', 'honda-city-l15');
    assert.equal(cityCtx.phBracketCoverage?.isCoverageGapModel, true);

    const sentraN16Restricted = matchRestrictedModelsForQuery('Nissan Sentra N16 MEC11 K-Line pin 88');
    assert.equal(
      sentraN16Restricted.some((r) => r.id === 'nissan-meta-sentra-b17-b18'),
      false,
      'Sentra B17/B18 metadata rule must not interfere with Nissan Sentra N16 MEC11'
    );
  });

  await runTest('4. Local AI adopts partial OEM specs with caveats, flags US Ranger mismatch, & enforces gate', async () => {
    const telemetry = makeTelemetry();

    // Hilux RM100000000LJ77 G46-3 partial OEM spec
    const hiluxBatt = fuseLocalVerifiedKnowledge({
      query: 'Toyota Hilux 2016 BATT G46-3 to E1 C52-3 voltage spec RM100000000LJ77',
      includeUnverified: false,
    });
    assert.ok(hiluxBatt.matchedStores.includes('PH_OEM_BRACKET_CATALOG'));
    assert.ok(
      hiluxBatt.items.some((i) => i.specsText.includes('11 to 14 V') && i.title.includes('1/3 unique sources')),
      'Hilux RM100000000LJ77 must report 11 to 14 V and 1/3 source caveat'
    );

    // Non-transferable US Ford Ranger 2.3L EcoBoost warning
    const rangerDiag = await runOfflineDiagnosticEngine({
      query: 'Ford Ranger 2019 2.3L EcoBoost 303-14 ECT sensor removal procedure',
      lang: 'EN',
      telemetry,
      includeUnverifiedDb: false,
    });
    assert.ok(
      rangerDiag.cards.some((c) => c.body.includes('NOT transferable') || c.body.includes('2.2 TDCi')) ||
        rangerDiag.conversationalSummary.includes('NOT transferable') ||
        rangerDiag.conversationalSummary.includes('2.3L EcoBoost'),
      'Ranger 2019 US 2.3L EcoBoost query must warn about non-transferability to PH diesel engines'
    );

    // Coverage gap model (Honda City L15 ECT)
    const cityDiag = await runOfflineDiagnosticEngine({
      query: 'Honda City 2016 L15 ECT sensor resistance value',
      lang: 'EN',
      telemetry,
      includeUnverifiedDb: false,
    });
    assert.equal(cityDiag.requiresEcuId, true);
    assert.ok(
      cityDiag.conversationalSummary.includes('PH Bracket Coverage Gap') ||
        cityDiag.cards[0].body.includes('PH Bracket'),
      'Honda City ECT resistance gap must surface honest PH Bracket Coverage Gap notice'
    );

    // Low-rating leads stay excluded when includeUnverified is false, and UNVERIFIED_DB when true
    const delphiHidden = searchPhOemBracketRecords({
      query: 'ebay.de Delphi fitment',
      includeUnverified: false,
    });
    assert.equal(delphiHidden.length, 0, 'low_rating records must be excluded when includeUnverified=false');

    const delphiOptIn = fuseLocalVerifiedKnowledge({
      query: 'Toyota Hilux ebay.de Delphi fitment',
      includeUnverified: true,
    });
    assert.ok(
      delphiOptIn.items.some((i) => i.store === 'PH_OEM_BRACKET_CATALOG' && i.evidenceLevel === 'UNVERIFIED_DB'),
      'low_rating records when opted in must carry UNVERIFIED_DB evidenceLevel'
    );

    // Existing Zero-Guessing gate stays strictly enforced
    const dmaxUnknown = fuseLocalVerifiedKnowledge({
      query: '2024 Isuzu D-Max 4JJ3-TCX ECU pin 42 voltage pinout',
      includeUnverified: false,
    });
    assert.equal(dmaxUnknown.requiresEcuId, true);

    // Voice Coach exposes City coverage gap honestly without guessing
    const voiceMem = createInitialVoiceSessionMemory('mod-tps-5v-ref', 'ECU_PINOUT', 'EN');
    const voiceCity = processVoiceCoachTurn({
      transcript: 'Honda City 2018 L15 ECT resistance spec',
      memory: voiceMem,
      telemetry,
      activeTab: 'ECU_PINOUT',
      lang: 'EN',
    });
    assert.equal(voiceCity.requiresEcuId, true);
    assert.ok(voiceCity.whyTip.includes('PH Bracket'), 'Voice Coach whyTip must retain PH Bracket gap disclosure');
  });

  console.log(`\nPH OEM Bracket Integration Suite Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
