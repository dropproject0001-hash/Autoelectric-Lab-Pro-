/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPcbSignalFlowStages,
  computePcbNetCurrentFlowMap,
  computePcbThermalMap,
  mapNormalizedTempToRgb,
  resolvePcbThermalStressInput,
  samplePcbThermalFieldAtPoint,
  type ExtendedImageAnalysisNet,
} from '../pcb/PcbDiagnosticEngine';
import type { ImageAnalysisComponent } from '../../server/services/imageAnalysisTypes';

const POWER_STAGE_COMPONENTS: ImageAnalysisComponent[] = [
  {
    refDes: 'TVS1',
    category: 'TVS_DIODE',
    marking: 'SMBJ24CA',
    decodedValue: '24V Bidirectional 600W TVS',
    packageType: 'SMB (DO-214AA)',
    bbox: { ymin: 180, xmin: 120, ymax: 300, xmax: 260 },
    confidenceScore: 0.99,
    verificationStatus: 'VERIFIED',
    circuitFunction: 'ISO 7637-2 Load Dump Transient Protection',
    terminalIds: ['TVS1-1', 'TVS1-2'],
    notes: 'Clamps >26.7V transients',
    pinSpecs: [
      { pinNumber: 1, pinName: 'KL30', category: 'power', nominalVoltage: 12.6, connectedNetId: 'NET_KL30_VBAT', notes: 'Battery input' },
      { pinNumber: 2, pinName: 'GND', category: 'ground', nominalVoltage: 0, connectedNetId: 'NET_CHASSIS_GND', notes: 'Chassis ground' },
    ],
  },
  {
    refDes: 'D1',
    category: 'DIODE',
    marking: 'B540C',
    decodedValue: '40V 5A Schottky',
    packageType: 'SMC',
    bbox: { ymin: 180, xmin: 300, ymax: 300, xmax: 420 },
    confidenceScore: 0.99,
    verificationStatus: 'VERIFIED',
    circuitFunction: 'Reverse Polarity Protection Diode',
    terminalIds: ['D1-1', 'D1-2'],
    notes: '0.35V Vf forward drop',
    pinSpecs: [
      { pinNumber: 1, pinName: 'A', category: 'power', nominalVoltage: 12.6, connectedNetId: 'NET_KL30_VBAT', notes: 'Anode' },
      { pinNumber: 2, pinName: 'K', category: 'power', nominalVoltage: 12.25, connectedNetId: 'NET_VBAT_PROT', notes: 'Cathode' },
    ],
  },
  {
    refDes: 'U1',
    category: 'VOLTAGE_REGULATOR',
    marking: 'TLE4275G',
    decodedValue: '5.0V ±2% 450mA Automotive LDO',
    packageType: 'TO-263-5',
    bbox: { ymin: 360, xmin: 440, ymax: 560, xmax: 620 },
    confidenceScore: 0.99,
    verificationStatus: 'VERIFIED',
    circuitFunction: 'ECU +5V Regulated Sensor & MCU Supply',
    terminalIds: ['U1-1', 'U1-3', 'U1-5'],
    notes: 'Linear regulator dissipating (Vin-Vout)*Iout',
    pinSpecs: [
      { pinNumber: 1, pinName: 'VIN', category: 'power', nominalVoltage: 12.25, connectedNetId: 'NET_VBAT_PROT', notes: 'Protected battery input' },
      { pinNumber: 3, pinName: 'GND', category: 'ground', nominalVoltage: 0, connectedNetId: 'NET_CHASSIS_GND', notes: 'Thermal ground tab' },
      { pinNumber: 5, pinName: 'VOUT', category: 'power', nominalVoltage: 5.0, connectedNetId: 'NET_5V_REGULATED', notes: '+5V VREF output' },
    ],
  },
  {
    refDes: 'C2',
    category: 'CAPACITOR',
    marking: '22uF 16V',
    decodedValue: '22 uF 16V Low-ESR',
    packageType: '1210 SMD',
    bbox: { ymin: 410, xmin: 700, ymax: 510, xmax: 800 },
    confidenceScore: 0.99,
    verificationStatus: 'VERIFIED',
    circuitFunction: '5V Output Stability Capacitor',
    terminalIds: ['C2-1', 'C2-2'],
    notes: 'Decouples +5V rail',
    pinSpecs: [
      { pinNumber: 1, pinName: 'POS', category: 'power', nominalVoltage: 5.0, connectedNetId: 'NET_5V_REGULATED', notes: '+5V output' },
      { pinNumber: 2, pinName: 'GND', category: 'ground', nominalVoltage: 0, connectedNetId: 'NET_CHASSIS_GND', notes: 'Ground' },
    ],
  },
];

const POWER_STAGE_NETS: ExtendedImageAnalysisNet[] = [
  {
    name: 'NET_KL30_VBAT',
    signalType: 'BATTERY_POWER',
    nominalVoltage: 12.6,
    traceWidthMm: 2.0,
    impedanceOhms: 0.02,
    connectedComponentRefs: ['TVS1', 'D1'],
    connectedTerminalIds: ['TVS1-1', 'D1-1'],
    tracePoints: [{ x: 190, y: 240 }, { x: 360, y: 240 }],
    confidenceScore: 0.99,
    verificationStatus: 'VERIFIED',
    isComplete: true,
  },
  {
    name: 'NET_5V_REGULATED',
    signalType: '5V_LOGIC',
    nominalVoltage: 5.0,
    traceWidthMm: 0.5,
    impedanceOhms: 0.06,
    connectedComponentRefs: ['U1', 'C2'],
    connectedTerminalIds: ['U1-5', 'C2-1'],
    tracePoints: [{ x: 620, y: 460 }, { x: 750, y: 460 }],
    confidenceScore: 0.99,
    verificationStatus: 'VERIFIED',
    isComplete: true,
  },
];

describe('PCB Scanner Advanced Visualizations Engine', () => {
  it('resolvePcbThermalStressInput preserves live bench telemetry in LIVE_BENCH and drives U1 thermal runaway in LDO_5V_SHORT', () => {
    const live = resolvePcbThermalStressInput({
      scenario: 'LIVE_BENCH',
      powerSupply: {
        voltageSetting: 12.6,
        currentLimit: 3.0,
        isOutputEnabled: false,
        preset: '12V_BENCH',
      },
    });
    assert.equal(live.isSyntheticStress, false);
    assert.equal(live.powerSupply.isOutputEnabled, false);

    const shortStress = resolvePcbThermalStressInput({
      scenario: 'LDO_5V_SHORT',
      powerSupply: live.powerSupply,
    });
    assert.equal(shortStress.isSyntheticStress, true);
    assert.equal(shortStress.powerSupply.isOutputEnabled, true);

    const thermalMap = computePcbThermalMap({
      components: POWER_STAGE_COMPONENTS,
      powerSupply: shortStress.powerSupply,
      supplyCurrentDrawAmps: shortStress.supplyCurrentDrawAmps,
      nodeVoltages: shortStress.nodeVoltages,
      faults: shortStress.faults,
      ambientTempC: 25,
    });

    assert.ok(thermalMap.U1, 'Expected U1 regulator in power board thermal map');
    assert.ok(
      thermalMap.U1.tempC > 100,
      `Expected U1 junction temperature > 100°C under 5V rail short, got ${thermalMap.U1.tempC}°C`
    );
  });

  it('LOAD_DUMP_32V_TVS drives TVS1 avalanche clamping above 115°C', () => {
    const loadDump = resolvePcbThermalStressInput({ scenario: 'LOAD_DUMP_32V_TVS' });
    const thermalMap = computePcbThermalMap({
      components: POWER_STAGE_COMPONENTS,
      powerSupply: loadDump.powerSupply,
      supplyCurrentDrawAmps: loadDump.supplyCurrentDrawAmps,
      nodeVoltages: loadDump.nodeVoltages,
      faults: loadDump.faults,
      ambientTempC: 25,
    });

    assert.ok(thermalMap.TVS1, 'Expected TVS1 clamp diode in thermal map');
    assert.ok(
      thermalMap.TVS1.tempC >= 115,
      `Expected TVS1 >= 115°C during 32V load dump, got ${thermalMap.TVS1.tempC}°C`
    );
  });

  it('mapNormalizedTempToRgb maps cold and hot bounds cleanly across IRONBOW, INFERNO, and ARCTIC palettes', () => {
    for (const palette of ['IRONBOW', 'INFERNO', 'ARCTIC'] as const) {
      const cold = mapNormalizedTempToRgb(0, palette);
      const mid = mapNormalizedTempToRgb(0.5, palette);
      const hot = mapNormalizedTempToRgb(1, palette);

      for (const rgb of [cold, mid, hot]) {
        assert.equal(rgb.length, 3);
        for (const ch of rgb) {
          assert.ok(ch >= 0 && ch <= 255, `RGB channel out of range: ${ch}`);
        }
      }
      assert.ok(hot[0] > cold[0], `Expected hot red channel > cold red channel for ${palette}`);
    }
  });

  it('samplePcbThermalFieldAtPoint peaks at the hot component center and decays toward ambient far away', () => {
    const shortStress = resolvePcbThermalStressInput({ scenario: 'LDO_5V_SHORT' });
    const thermalMap = computePcbThermalMap({
      components: POWER_STAGE_COMPONENTS,
      powerSupply: shortStress.powerSupply,
      supplyCurrentDrawAmps: shortStress.supplyCurrentDrawAmps,
      nodeVoltages: shortStress.nodeVoltages,
      faults: shortStress.faults,
      ambientTempC: 25,
    });

    const u1 = POWER_STAGE_COMPONENTS.find((c) => c.refDes === 'U1')!;
    const cx = Math.round((u1.bbox.xmin + u1.bbox.xmax) / 2);
    const cy = Math.round((u1.bbox.ymin + u1.bbox.ymax) / 2);

    const centerSample = samplePcbThermalFieldAtPoint({
      xNorm: cx,
      yNorm: cy,
      components: POWER_STAGE_COMPONENTS,
      thermalMap,
      ambientTempC: 25,
    });
    const farSample = samplePcbThermalFieldAtPoint({
      xNorm: 10,
      yNorm: 10,
      components: POWER_STAGE_COMPONENTS,
      thermalMap,
      ambientTempC: 25,
    });

    assert.equal(centerSample.dominantRefDes, 'U1');
    assert.ok(
      centerSample.tempC > farSample.tempC + 40,
      `Expected center (${centerSample.tempC}°C) to be much hotter than corner (${farSample.tempC}°C)`
    );
  });

  it('computePcbNetCurrentFlowMap reports zero current when PSU is off and flags overloaded short paths when energized', () => {
    const offMap = computePcbNetCurrentFlowMap({
      nets: POWER_STAGE_NETS,
      powerSupply: {
        voltageSetting: 12.6,
        currentLimit: 3.0,
        isOutputEnabled: false,
        preset: '12V_BENCH',
      },
    });
    for (const net of POWER_STAGE_NETS) {
      assert.equal(offMap[net.name].estimatedCurrentMa, 0);
      assert.equal(offMap[net.name].isEnergized, false);
      assert.equal(offMap[net.name].flowSpeedTier, 'OFF');
    }

    const shortStress = resolvePcbThermalStressInput({ scenario: 'LDO_5V_SHORT' });
    const onMap = computePcbNetCurrentFlowMap({
      nets: POWER_STAGE_NETS,
      nodeVoltages: shortStress.nodeVoltages,
      powerSupply: shortStress.powerSupply,
      supplyCurrentDrawAmps: shortStress.supplyCurrentDrawAmps,
      faults: shortStress.faults,
    });
    assert.ok(onMap.NET_5V_REGULATED, 'Expected NET_5V_REGULATED telemetry');
    assert.equal(onMap.NET_5V_REGULATED.isEnergized, true);
    assert.equal(onMap.NET_5V_REGULATED.isOverloaded, true);
    assert.equal(onMap.NET_5V_REGULATED.flowSpeedTier, 'SHORT_OVERLOAD');
  });

  it('buildPcbSignalFlowStages orders protection before regulation before filter passives', () => {
    const shortStress = resolvePcbThermalStressInput({ scenario: 'LDO_5V_SHORT' });
    const thermalMap = computePcbThermalMap({
      components: POWER_STAGE_COMPONENTS,
      powerSupply: shortStress.powerSupply,
      supplyCurrentDrawAmps: shortStress.supplyCurrentDrawAmps,
      nodeVoltages: shortStress.nodeVoltages,
      faults: shortStress.faults,
      ambientTempC: 25,
    });

    const stages = buildPcbSignalFlowStages({
      components: POWER_STAGE_COMPONENTS,
      thermalMap,
      nodeVoltages: shortStress.nodeVoltages,
      powerSupply: shortStress.powerSupply,
    });

    assert.equal(stages.length, POWER_STAGE_COMPONENTS.length);
    const protectionIdx = stages.findIndex((s) => s.stageRole === 'PROTECTION');
    const regulationIdx = stages.findIndex((s) => s.stageRole === 'REGULATION');
    const passiveIdx = stages.findIndex((s) => s.stageRole === 'FILTER_PASSIVE');

    assert.ok(protectionIdx >= 0 && regulationIdx > protectionIdx && passiveIdx > regulationIdx);
  });
});
