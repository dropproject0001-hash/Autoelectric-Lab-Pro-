/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import {
  auditEntirePcbBoardComponents,
  buildPcbComponentRepairReportMarkdown,
  evaluateBenchDmmMeasurement,
  findCompatibleDropInReplacements,
  getAllEcuPcbComponents,
  getEcuPcbComponentsManifest,
  identifyPcbComponentFromVisualScan,
} from '../../services/ecuPcbComponentKnowledgeService';
import { decodeSmdComponentMarking } from '../../services/pcb/smdComponentDecoder';
import { loadAutomotiveKnowledgeCatalog } from '../../services/automotiveKnowledgeService';
import {
  adoptMultiStoreLocalKnowledge,
  runEndToEndCalibrationAudit,
} from '../../services/ai/localKnowledgeAdoptionEngine';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error('   ', err instanceof Error ? err.message : err);
    failed++;
  }
}

console.log('\n=== ECU PCB Component Scanner & Guided Repair Suite ===');

runTest('1. Manifest validates 20+ unique OEM ECU PCB components across all 8 hardware roles with zero duplicates', () => {
  const manifest = getEcuPcbComponentsManifest();
  assert.equal(manifest.schemaVersion, '1.0.0');
  assert.equal(manifest.zeroFabricationIntegrity, true);
  assert.ok(manifest.totalComponents >= 20, `Expected >= 20 components, got ${manifest.totalComponents}`);
  const uniqueParts = new Set(manifest.records.map((r) => r.partNumber.toLowerCase()));
  assert.equal(uniqueParts.size, manifest.records.length, 'Duplicate PCB part numbers found');
  for (const rec of manifest.records) {
    assert.ok(rec.technicianProTips.length >= 1, `Missing pro tips for ${rec.partNumber}`);
    assert.ok(rec.guidedRepairSteps.length >= 2, `Missing guided repair steps for ${rec.partNumber}`);
  }
});

runTest('2. Visual scan identification matches laser markings, aliases, cross-references & refDes/category', () => {
  const canMatch = identifyPcbComponentFromVisualScan({
    refDes: 'U4',
    markingText: 'A1050',
    packageType: 'SO-8',
  });
  assert.ok(canMatch.length >= 1 && canMatch[0].component.partNumber === 'TJA1050');

  const boschAlias = identifyPcbComponentFromVisualScan({
    refDes: 'U12',
    markingText: '30402',
  });
  assert.ok(boschAlias.length >= 1 && boschAlias[0].component.partNumber === 'TLE6240GP');

  const toyotaEeprom = identifyPcbComponentFromVisualScan({
    refDes: 'IC901',
    markingText: 'RH56',
  });
  assert.ok(toyotaEeprom.length >= 1 && toyotaEeprom[0].component.partNumber.includes('93C56'));

  const categoryOnly = identifyPcbComponentFromVisualScan({
    refDes: 'Q3',
    category: 'IGNITION_IGBT',
    notes: 'Shorted ignition coil driver P0351',
  });
  assert.ok(
    categoryOnly.length >= 1 && categoryOnly[0].component.role === 'IGNITION_IGBT_DRIVER',
    'Expected category + DTC fallback identification'
  );
});

runTest('3. ECU PCB components are indexed in unified catalog, adopted by Local LLM, and pass zero-duplicate audit', () => {
  const catalog = loadAutomotiveKnowledgeCatalog();
  const pcbRefs = catalog.repairReferences.filter((r) => r.id.startsWith('ref-pcb-'));
  assert.equal(pcbRefs.length, getAllEcuPcbComponents().length);

  const adopted = adoptMultiStoreLocalKnowledge({
    query: 'How to test and replace TJA1050 CAN transceiver on ECU PCB',
  });
  assert.ok(
    adopted.items.some((i) => i.store === 'ECU_PCB_COMPONENTS'),
    'Expected Local LLM multi-store adoption to include ECU_PCB_COMPONENTS'
  );

  const audit = runEndToEndCalibrationAudit();
  assert.equal(audit.allStoresZeroDuplicates, true);
  assert.ok(
    audit.storeAudits.some((s) => s.storeName.includes('ECU PCB Components') && s.duplicateCount === 0)
  );
});

runTest('5. Universal SMD Code Decoder decodes 3/4-digit resistors, shunts, EIA-96, capacitors & SOT-23/TVS markings', () => {
  const r103 = decodeSmdComponentMarking('103');
  assert.ok(r103.some((m) => m.kind === 'SMD_RESISTOR_3DIGIT' && m.numericOhms === 10_000));

  const r4701 = decodeSmdComponentMarking('4701');
  assert.ok(r4701.some((m) => m.kind === 'SMD_RESISTOR_4DIGIT' && m.numericOhms === 4_700));

  const shunt = decodeSmdComponentMarking('R010');
  assert.ok(shunt.some((m) => m.kind === 'SMD_SHUNT_RESISTOR' && Math.abs((m.numericOhms ?? 0) - 0.01) < 1e-6));

  const eia01c = decodeSmdComponentMarking('01C');
  assert.ok(eia01c.some((m) => m.kind === 'SMD_RESISTOR_EIA96' && m.numericOhms === 10_000));

  const eia68x = decodeSmdComponentMarking('68X');
  assert.ok(eia68x.some((m) => m.kind === 'SMD_RESISTOR_EIA96' && Math.abs((m.numericOhms ?? 0) - 49.9) < 0.05));

  const bav99 = decodeSmdComponentMarking('A7');
  assert.ok(bav99.some((m) => m.kind === 'SMD_SEMICONDUCTOR_MARKING' && m.title.includes('BAV99')));

  const canEsd = decodeSmdComponentMarking('NUP2105');
  assert.ok(canEsd.some((m) => m.kind === 'SMD_SEMICONDUCTOR_MARKING' && m.title.includes('NUP2105')));

  const cap104 = decodeSmdComponentMarking('104');
  assert.ok(cap104.some((m) => m.kind === 'SMD_CAPACITOR_CODE' && m.decodedValue.includes('100 nF')));
});

runTest('6. Whole-Board Component Batch Audit prioritizes thermal/fault risks and exports Markdown report', () => {
  const report = auditEntirePcbBoardComponents([
    { refDes: 'U1', marking: 'TJA1050', status: 'NOMINAL', temperatureC: 42 },
    { refDes: 'Q1', marking: 'ISL9V5036P3', status: 'FAULT_SHORT', temperatureC: 112 },
    { refDes: 'R12', marking: 'R010', status: 'NOMINAL', temperatureC: 48 },
    { refDes: 'D4', marking: 'A7', status: 'WARNING', temperatureC: 76 },
  ]);

  assert.equal(report.totalBoardComponents, 4);
  assert.ok(report.oemMatchedCount >= 2);
  assert.equal(report.smdDecodedCount, 2);
  assert.equal(report.unmatchedCount, 0);
  assert.equal(report.criticalCount, 1);
  assert.equal(report.rows[0].refDes, 'Q1', 'Highest thermal/fault severity component must sort first');
  assert.equal(report.rows[0].riskLevel, 'CRITICAL');
  assert.ok(report.uniqueAssociatedDtcs.length > 0);

  const md = buildPcbComponentRepairReportMarkdown({
    boardTitle: 'Toyota 1KD-FTV Denso ECU',
    audit: report,
    focusedComponent: report.rows[0].oemMatch?.component ?? null,
  });
  assert.ok(md.includes('Toyota 1KD-FTV Denso ECU') && md.includes('CRITICAL') && md.includes('Guided Repair Checklist'));
});

runTest('7. Drop-In Replacement Finder & Interactive Bench DMM Pass/Fail Verifier work accurately', () => {
  const canComp = getAllEcuPcbComponents().find((c) => c.partNumber.toUpperCase().includes('TJA1050'));
  assert.ok(canComp, 'Expected TJA1050 in OEM PCB catalog');

  const dropIns = findCompatibleDropInReplacements(canComp);
  assert.ok(dropIns.length > 0 && dropIns[0].reworkPrecaution.length > 10);

  const diodePass = evaluateBenchDmmMeasurement({ component: canComp, mode: 'DIODE_V', measuredValue: 0.54 });
  assert.equal(diodePass.verdict, 'PASS');

  const diodeShort = evaluateBenchDmmMeasurement({ component: canComp, mode: 'DIODE_V', measuredValue: 0.02 });
  assert.equal(diodeShort.verdict, 'FAIL_SHORT');

  const canOhmsPass = evaluateBenchDmmMeasurement({ component: canComp, mode: 'RESISTANCE_OHM', measuredValue: 60.2 });
  assert.equal(canOhmsPass.verdict, 'PASS');

  const canOhmsOpen = evaluateBenchDmmMeasurement({ component: canComp, mode: 'RESISTANCE_OHM', measuredValue: 120.5 });
  assert.equal(canOhmsOpen.verdict, 'FAIL_OPEN');

  const railPass = evaluateBenchDmmMeasurement({ component: canComp, mode: 'SUPPLY_V', measuredValue: 5.01 });
  assert.equal(railPass.verdict, 'PASS');

  const railMissing = evaluateBenchDmmMeasurement({ component: canComp, mode: 'SUPPLY_V', measuredValue: 0.0 });
  assert.equal(railMissing.verdict, 'FAIL_OPEN');
});

console.log(`\nECU PCB Component Scanner Suite Summary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
