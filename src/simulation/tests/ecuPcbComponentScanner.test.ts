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
import {
  calculateShuntCurrentFromMillivolts,
  decodeSmdComponentMarking,
} from '../../services/pcb/smdComponentDecoder';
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

runTest('5b. SMD Decoder handles trailing-unit, infix, tolerance suffixes, leading-zero shunts, tantalum E/G/J & context ranking', () => {
  // Bug #1 fix: trailing-unit & suffixed infix codes
  const r22 = decodeSmdComponentMarking('22R');
  assert.equal(r22[0]?.kind, 'SMD_RESISTOR_INFIX');
  assert.equal(r22[0]?.numericOhms, 22);

  const r100 = decodeSmdComponentMarking('100R');
  assert.equal(r100[0]?.numericOhms, 100);

  const zeroR = decodeSmdComponentMarking('0R');
  assert.equal(zeroR[0]?.numericOhms, 0);

  const r10k = decodeSmdComponentMarking('10K');
  assert.equal(r10k[0]?.numericOhms, 10_000);

  const r4k7j = decodeSmdComponentMarking('4K7J');
  assert.equal(r4k7j[0]?.numericOhms, 4_700);
  assert.equal(r4k7j[0]?.toleranceWindow?.tolerancePercent, 5);

  const r4r7f = decodeSmdComponentMarking('4R7F');
  assert.equal(r4r7f[0]?.numericOhms, 4.7);
  assert.equal(r4r7f[0]?.toleranceWindow?.tolerancePercent, 1);

  const c4u7 = decodeSmdComponentMarking('4µ7');
  assert.equal(c4u7[0]?.kind, 'SMD_CAPACITOR_CODE');
  assert.ok(Math.abs((c4u7[0]?.numericFarads ?? 0) - 4.7e-6) < 1e-12);

  // EIA-96 01F must keep multiplier meaning (10 MΩ), never stripped as ±1% suffix
  const eia01f = decodeSmdComponentMarking('01F');
  assert.equal(eia01f[0]?.kind, 'SMD_RESISTOR_EIA96');
  assert.equal(eia01f[0]?.numericOhms, 10_000_000);

  // Bug #2 fix: leading-zero sub-ohm shunt 005 must NOT emit bogus 0 Ω jumper
  const shunt005 = decodeSmdComponentMarking('005');
  assert.equal(shunt005[0]?.kind, 'SMD_SHUNT_RESISTOR');
  assert.ok(Math.abs((shunt005[0]?.numericOhms ?? 0) - 0.005) < 1e-6);
  assert.ok(!shunt005.some((m) => m.numericOhms === 0), '005 must never decode as 0 Ω jumper');

  const shunt028 = decodeSmdComponentMarking('028', { refDes: 'RS1', packageHint: '2512 shunt' });
  assert.equal(shunt028[0]?.kind, 'SMD_SHUNT_RESISTOR');
  assert.ok(Math.abs((shunt028[0]?.numericOhms ?? 0) - 0.028) < 1e-6);
  assert.ok(shunt028[0]?.contextNote);

  const shuntL010 = decodeSmdComponentMarking('L010');
  assert.equal(shuntL010[0]?.kind, 'SMD_SHUNT_RESISTOR');
  assert.ok(Math.abs((shuntL010[0]?.numericOhms ?? 0) - 0.01) < 1e-6);

  const shuntM005 = decodeSmdComponentMarking('M005F');
  assert.equal(shuntM005[0]?.kind, 'SMD_SHUNT_RESISTOR');
  assert.ok(Math.abs((shuntM005[0]?.numericOhms ?? 0) - 0.005) < 1e-6);

  // Bug #3 fix: G/J tolerance vs tantalum collision + E warning + dedup
  const r103j = decodeSmdComponentMarking('103J');
  assert.equal(r103j[0]?.kind, 'SMD_RESISTOR_3DIGIT');
  assert.equal(r103j[0]?.numericOhms, 10_000);
  assert.ok(
    !r103j.some((m) => m.title.includes('Tantalum')),
    '103J must not falsely decode as a 6.3V tantalum capacitor'
  );

  const cap226j = decodeSmdComponentMarking('226J');
  const capMatches226j = cap226j.filter((m) => m.kind === 'SMD_CAPACITOR_CODE');
  assert.equal(capMatches226j.length, 1, '226J must not emit duplicate capacitor entries');
  assert.ok(capMatches226j[0].title.includes('Tantalum'));

  const cap226c = decodeSmdComponentMarking('226C');
  assert.equal(cap226c[0]?.kind, 'SMD_CAPACITOR_CODE');
  assert.ok(cap226c[0]?.title.includes('16V'));

  const cap226e = decodeSmdComponentMarking('226E');
  assert.equal(cap226e[0]?.kind, 'SMD_CAPACITOR_CODE');
  assert.ok(cap226e[0]?.toleranceOrRating.includes('25 V'));
  assert.ok(cap226e[0]?.contextNote?.includes('2.5 V'));

  const cap226LowerE = decodeSmdComponentMarking('226e');
  assert.equal(cap226LowerE[0]?.kind, 'SMD_CAPACITOR_CODE');
  assert.ok(cap226LowerE[0]?.toleranceOrRating.includes('2.5 V'));

  // Context ranking: 104 on C12 vs R12, 702 on Q4 vs R4
  const c104 = decodeSmdComponentMarking('104', { refDes: 'C12' });
  assert.equal(c104[0]?.kind, 'SMD_CAPACITOR_CODE');
  assert.ok(c104[0]?.contextNote);

  const r104 = decodeSmdComponentMarking('104', { refDes: 'R12' });
  assert.equal(r104[0]?.kind, 'SMD_RESISTOR_3DIGIT');

  const q702 = decodeSmdComponentMarking('702', { refDes: 'Q4' });
  assert.equal(q702[0]?.kind, 'SMD_SEMICONDUCTOR_MARKING');
  assert.ok(q702[0]?.title.includes('2N7002'));

  const r702 = decodeSmdComponentMarking('702', { refDes: 'R4' });
  assert.equal(r702[0]?.kind, 'SMD_RESISTOR_3DIGIT');
  assert.equal(r702[0]?.numericOhms, 7_000);
});

runTest('5c. SMD Decoder supports power inductors (100uH, 4R7, 100), SMD fuses, and expanded AEC-Q100 semiconductors', () => {
  const l100uh = decodeSmdComponentMarking('100uH');
  assert.equal(l100uh[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.ok(Math.abs((l100uh[0]?.numericHenries ?? 0) - 100e-6) < 1e-10);
  assert.ok(l100uh[0]?.benchDmmTarget.includes('LCR meter'));

  const l4r7OnInd = decodeSmdComponentMarking('4R7', { refDes: 'L201' });
  assert.equal(l4r7OnInd[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l4r7OnInd[0]?.decodedValue, '4.7 µH');
  assert.ok(l4r7OnInd[0]?.contextNote);

  const l4r7OnRes = decodeSmdComponentMarking('4R7', { refDes: 'R201' });
  assert.equal(l4r7OnRes[0]?.kind, 'SMD_RESISTOR_INFIX');
  assert.equal(l4r7OnRes[0]?.numericOhms, 4.7);

  const l100OnInd = decodeSmdComponentMarking('100', { refDes: 'L1', packageHint: 'shielded inductor' });
  assert.equal(l100OnInd[0]?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(l100OnInd[0]?.decodedValue, '10 µH');

  const fuse5a = decodeSmdComponentMarking('5A', { refDes: 'F101' });
  assert.equal(fuse5a[0]?.kind, 'SMD_FUSE_MARKING');
  assert.ok(fuse5a[0]?.decodedValue.includes('5 A'));

  const fuseT = decodeSmdComponentMarking('T', { refDes: 'F2' });
  assert.equal(fuseT[0]?.kind, 'SMD_FUSE_MARKING');
  assert.ok(fuseT[0]?.decodedValue.includes('5 A'));

  assert.ok(decodeSmdComponentMarking('B540C')[0]?.title.includes('B540C'));
  assert.ok(decodeSmdComponentMarking('SMBJ24CA')[0]?.title.includes('SMBJ24CA'));
  assert.ok(decodeSmdComponentMarking('1F')[0]?.title.includes('BC847'));
  assert.ok(decodeSmdComponentMarking('A6')[0]?.title.includes('BAS16'));
  assert.ok(decodeSmdComponentMarking('J1')[0]?.title.includes('BSS138'));
  assert.equal(decodeSmdComponentMarking('431', { refDes: 'U9' })[0]?.kind, 'SMD_SEMICONDUCTOR_MARKING');
  assert.equal(decodeSmdComponentMarking('431', { refDes: 'R9' })[0]?.kind, 'SMD_RESISTOR_3DIGIT');
});

runTest('5d. DMM tolerance windows and Shunt Current Calculator compute exact Ohm and Amp values', () => {
  const r4701 = decodeSmdComponentMarking('4701F')[0];
  assert.ok(r4701?.toleranceWindow, 'Expected toleranceWindow on 4701F');
  assert.equal(r4701.toleranceWindow!.tolerancePercent, 1);
  assert.ok(Math.abs(r4701.toleranceWindow!.minOhms - 4653) < 0.01);
  assert.ok(Math.abs(r4701.toleranceWindow!.maxOhms - 4747) < 0.01);

  const shunt = decodeSmdComponentMarking('028')[0];
  assert.ok(shunt?.shuntVoltageDrops && shunt.shuntVoltageDrops.length >= 4);
  const oneAmpPt = shunt.shuntVoltageDrops!.find((p) => p.amps === 1);
  assert.ok(oneAmpPt && Math.abs(oneAmpPt.millivolts - 28) < 0.01);

  const calc = calculateShuntCurrentFromMillivolts(140, 0.028);
  assert.ok(calc !== null);
  assert.ok(Math.abs(calc!.amps - 5.0) < 1e-6);
  assert.ok(Math.abs(calc!.watts - 0.7) < 1e-6);
  assert.equal(calculateShuntCurrentFromMillivolts(-5, 0.028), null);
  assert.equal(calculateShuntCurrentFromMillivolts(10, 0), null);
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

  // Verify board audit passes refDes/package context into SMD decoding
  const ctxAudit = auditEntirePcbBoardComponents([
    { refDes: 'C844', marking: '226', packageType: 'Tantalum Case B' },
    { refDes: 'L201', marking: '4R7', packageType: 'Shielded Inductor' },
    { refDes: 'RS1', marking: '028', packageType: '2512 Shunt' },
  ]);
  const byRef = new Map(ctxAudit.rows.map((r) => [r.refDes, r.smdMatch]));
  assert.equal(byRef.get('C844')?.kind, 'SMD_CAPACITOR_CODE');
  assert.equal(byRef.get('L201')?.kind, 'SMD_INDUCTOR_CODE');
  assert.equal(byRef.get('RS1')?.kind, 'SMD_SHUNT_RESISTOR');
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
