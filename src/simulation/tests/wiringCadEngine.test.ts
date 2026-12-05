/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_ECU_PINS,
  DEFAULT_WIRES,
  solveCircuit,
} from '../ecu/BenchCircuitSolver';
import {
  CAD_LAYER_DEFINITIONS,
  classifyDeviceViewport,
  computeAlignedComponentPositions,
  computeCalibratedPinCoords,
  computeOrthogonalWireRoutes,
  computeSchematicFitZoom,
  computeZoneCoordinate,
  DEFAULT_VISIBLE_LAYERS,
  detectComponentOverlaps,
  exportSchematicToSvg,
  resolveWireCadSpec,
  SCHEMATIC_LAYOUT,
  SCHEMATIC_THEMES,
} from '../../components/harness/schematicCadEngine';
import type { BenchComponent, MultimeterState, PowerSupplyState } from '../../types/ecu';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

const PSU_ON: PowerSupplyState = {
  voltageSetting: 12.6,
  currentLimit: 5.0,
  isOutputEnabled: true,
  preset: '12V_BENCH',
};

const DMM_DEFAULT: MultimeterState = {
  mode: 'V_DC',
  redProbe: { attachedToPinId: 'ecu-pin-7', attachedLabel: 'TPS_SIG' },
  blackProbe: { attachedToPinId: 'chassis-gnd', attachedLabel: 'Chassis GND' },
  isPowered: true,
  rangeAuto: true,
  holdValue: false,
};

function main() {
  runTest('1. Dual CAD themes expose complete Dark CAD and Light Paper palettes', () => {
    assert.equal(SCHEMATIC_THEMES.DARK_CAD.mode, 'DARK_CAD');
    assert.equal(SCHEMATIC_THEMES.LIGHT_PAPER.mode, 'LIGHT_PAPER');
    assert.notEqual(SCHEMATIC_THEMES.DARK_CAD.sheetBg, SCHEMATIC_THEMES.LIGHT_PAPER.sheetBg);
    assert.notEqual(SCHEMATIC_THEMES.DARK_CAD.textPrimary, SCHEMATIC_THEMES.LIGHT_PAPER.textPrimary);
    assert.equal(CAD_LAYER_DEFINITIONS.length, 7);
  });

  runTest('2. resolveWireCadSpec assigns SAE/DIN gauges, color codes, and twisted-pair CAN flag', () => {
    const specs = DEFAULT_WIRES.map((w, idx) => resolveWireCadSpec(w, DEFAULT_ECU_PINS, idx));
    assert.equal(specs.length, DEFAULT_WIRES.length);

    const canSpecs = specs.filter((s) => s.layerKey === 'CAN_BUS');
    assert.ok(canSpecs.length >= 2, 'Expected at least CAN_H and CAN_L conductors');
    for (const cs of canSpecs) {
      assert.equal(cs.isTwistedPair, true);
      assert.equal(cs.gaugeMm2, '0.35mm²');
    }

    const sensorSpec = specs.find((s) => s.layerKey === 'SENSORS_5V');
    assert.ok(sensorSpec, 'Expected 5V sensor conductor');
    assert.ok(sensorSpec.specCompact.includes('0.5mm²'));

    const gndSpec = specs.find((s) => s.layerKey === 'GROUND_KL31');
    assert.ok(gndSpec, 'Expected SGND/KL31 ground conductor');

    const actuatorSpec = specs.find((s) => s.layerKey === 'ACTUATORS');
    assert.ok(actuatorSpec, 'Expected actuator driver conductor');

    const kl30Spec = resolveWireCadSpec(
      {
        id: 'wire-kl30',
        sourcePinId: 'ecu-pin-1',
        targetPinId: 'relay-30',
        color: '#ef4444',
        label: 'KL30 +12V BATT -> Main Relay 30',
        isCut: false,
        resistance: 0.03,
      },
      DEFAULT_ECU_PINS,
      20
    );
    assert.equal(kl30Spec.circuitGroup, 'CONSTANT_POWER_KL30');
    assert.equal(kl30Spec.layerKey, 'CUSTOM');
    assert.equal(kl30Spec.isCustom, true);
    assert.ok(kl30Spec.specCompact.includes('mm²'));

    const kl15Spec = resolveWireCadSpec(
      {
        id: 'wire-kl15',
        sourcePinId: 'ecu-pin-2',
        targetPinId: 'relay-85',
        color: '#f59e0b',
        label: 'KL15 IGN_SW -> Main Relay 85',
        isCut: false,
        resistance: 0.04,
      },
      DEFAULT_ECU_PINS,
      21
    );
    assert.equal(kl15Spec.circuitGroup, 'SWITCHED_IGNITION_KL15');
    assert.equal(kl15Spec.layerKey, 'CUSTOM');
    assert.ok(kl15Spec.specCompact.includes('mm²'));
  });

  runTest('3. computeOrthogonalWireRoutes generates rounded orthogonal paths, jumper arcs, and unique trunk lanes', () => {
    const coords = computeCalibratedPinCoords(DEFAULT_ECU_PINS, DEFAULT_BENCH_COMPONENTS);
    const routes = computeOrthogonalWireRoutes({
      wires: DEFAULT_WIRES,
      pins: DEFAULT_ECU_PINS,
      pinCoordsMap: coords,
      ecuRightX: SCHEMATIC_LAYOUT.ECU_RIGHT_X,
      canvasWidth: SCHEMATIC_LAYOUT.CANVAS_W,
      canvasHeight: SCHEMATIC_LAYOUT.CANVAS_H,
    });

    assert.equal(Object.keys(routes).length, DEFAULT_WIRES.length);

    let totalCrossings = 0;
    let arcPathCount = 0;
    for (const wire of DEFAULT_WIRES) {
      const r = routes[wire.id];
      assert.ok(r, `Missing route for ${wire.id}`);
      assert.ok(r.orthogonalPathD.startsWith('M '), 'Orthogonal path must start with M');
      assert.ok(r.curvedPathD.includes(' C '), 'Curved fallback path must use cubic Bezier');
      assert.ok(
        r.tagAnchor.x >= SCHEMATIC_LAYOUT.ECU_RIGHT_X && r.tagAnchor.x <= SCHEMATIC_LAYOUT.CANVAS_W,
        'Tag anchor X within bounds'
      );
      assert.ok(
        r.tagAnchor.y >= 16 && r.tagAnchor.y <= SCHEMATIC_LAYOUT.CANVAS_H - 16,
        'Tag anchor Y within bounds'
      );
      totalCrossings += r.crossingCount;
      if (r.orthogonalPathD.includes(' A ')) arcPathCount += 1;
    }

    assert.ok(totalCrossings > 0, 'Expected deterministic crossing detection across full EFI harness');
    assert.ok(arcPathCount > 0, 'Expected jumper-arc SVG commands (A) at orthogonal crossings');
  });

  runTest('4. computeZoneCoordinate maps calibrated 1140x740 canvas points to DIN/IEC alphanumeric zones (A1..F8)', () => {
    assert.equal(computeZoneCoordinate(10, 10, SCHEMATIC_LAYOUT.CANVAS_W, SCHEMATIC_LAYOUT.CANVAS_H), 'A1');
    assert.equal(
      computeZoneCoordinate(
        SCHEMATIC_LAYOUT.CANVAS_W - 10,
        SCHEMATIC_LAYOUT.CANVAS_H - 10,
        SCHEMATIC_LAYOUT.CANVAS_W,
        SCHEMATIC_LAYOUT.CANVAS_H
      ),
      'F8'
    );
    assert.equal(
      computeZoneCoordinate(
        SCHEMATIC_LAYOUT.CANVAS_W / 2,
        SCHEMATIC_LAYOUT.CANVAS_H / 2,
        SCHEMATIC_LAYOUT.CANVAS_W,
        SCHEMATIC_LAYOUT.CANVAS_H
      ),
      'D5'
    );
  });

  runTest('5. exportSchematicToSvg outputs valid self-contained vector SVG in both Dark CAD and Light Paper modes', () => {
    const sol = solveCircuit(
      PSU_ON,
      DEFAULT_ECU_PINS,
      [],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      DMM_DEFAULT
    );
    const coords = computeCalibratedPinCoords(DEFAULT_ECU_PINS, DEFAULT_BENCH_COMPONENTS);
    const routes = computeOrthogonalWireRoutes({
      wires: DEFAULT_WIRES,
      pins: DEFAULT_ECU_PINS,
      pinCoordsMap: coords,
    });

    for (const themeMode of ['DARK_CAD', 'LIGHT_PAPER'] as const) {
      const svg = exportSchematicToSvg({
        pins: DEFAULT_ECU_PINS,
        components: DEFAULT_BENCH_COMPONENTS,
        wires: DEFAULT_WIRES,
        routes,
        nodeVoltages: sol.nodeVoltages,
        wireCurrentsMa: sol.wireCurrentsMa,
        faults: [],
        themeMode,
        routingMode: 'ORTHOGONAL',
        ecuProfileLabel: 'Bosch ME7.5 121-Pin',
        isPowerOn: true,
        visibleLayers: DEFAULT_VISIBLE_LAYERS,
      });

      assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), 'Must have SVG root');
      assert.ok(svg.endsWith('</svg>'), 'Must close SVG root');
      assert.ok(svg.includes('AUTOELECTRIC LAB PRO'), 'Must include OEM title block');
      assert.ok(svg.includes('Bosch ME7.5 121-Pin'), 'Must embed active ECU profile');
      assert.ok(svg.includes('SAE J1128 / IEC 60617'), 'Must cite SAE/IEC standard');
      assert.ok(svg.includes('BUS: ENERGIZED'), 'Must reflect live bus state');
    }
  });

  runTest('6. Default bench layout has zero card/title-block overlaps and auto-align heals legacy overlapping coordinates', () => {
    assert.equal(
      detectComponentOverlaps(DEFAULT_BENCH_COMPONENTS),
      0,
      'DEFAULT_BENCH_COMPONENTS must have zero card or title-block overlaps'
    );

    // Simulate legacy saved session with overlapping 480 / 770 coordinates
    const legacyCoords: Record<string, { x: number; y: number }> = {
      'comp-tps': { x: 480, y: 60 },
      'comp-map': { x: 480, y: 220 },
      'comp-ect': { x: 480, y: 380 },
      'comp-inj': { x: 770, y: 60 },
      'comp-relay': { x: 770, y: 210 },
      'comp-can': { x: 770, y: 400 },
    };
    const legacyComponents: BenchComponent[] = DEFAULT_BENCH_COMPONENTS.map((comp) => ({
      ...comp,
      x: legacyCoords[comp.id]?.x ?? comp.x,
      y: legacyCoords[comp.id]?.y ?? comp.y,
    }));

    assert.ok(
      detectComponentOverlaps(legacyComponents) > 0,
      'Legacy 480/770 coordinates should be flagged as overlapping'
    );

    const alignedPositions = computeAlignedComponentPositions(legacyComponents);
    const posById = new Map(alignedPositions.map((p) => [p.id, p]));
    const healedComponents: BenchComponent[] = legacyComponents.map((comp) => {
      const next = posById.get(comp.id);
      return next ? { ...comp, x: next.x, y: next.y } : comp;
    });

    assert.equal(
      detectComponentOverlaps(healedComponents),
      0,
      'Auto-aligned components must resolve all card and title-block overlaps'
    );
  });

  runTest('7. computeCalibratedPinCoords aligns exact border+padding+header+row-center coordinates for ECU and components', () => {
    const coords = computeCalibratedPinCoords(DEFAULT_ECU_PINS, DEFAULT_BENCH_COMPONENTS);

    // ECU pin 0: boxY(24) + firstRowOffset(57) + rowHalf(16) = 97
    const ecuPin0 = coords[DEFAULT_ECU_PINS[0].id];
    assert.equal(ecuPin0.x, SCHEMATIC_LAYOUT.ECU_RIGHT_X);
    assert.equal(ecuPin0.y, 97);

    // ECU pin 15: 97 + 15 * 36 = 637
    const ecuPin15 = coords[DEFAULT_ECU_PINS[15].id];
    assert.equal(ecuPin15.x, SCHEMATIC_LAYOUT.ECU_RIGHT_X);
    assert.equal(ecuPin15.y, 637);

    // Every component terminal pin i: x = comp.x, y = comp.y + 55 + i * 34 + 15 = comp.y + 70 + i * 34
    for (const comp of DEFAULT_BENCH_COMPONENTS) {
      comp.pins.forEach((pin, idx) => {
        const pt = coords[pin.id];
        assert.ok(pt, `Missing calibrated coordinate for ${pin.id}`);
        assert.equal(pt.x, comp.x);
        assert.equal(pt.y, comp.y + 70 + idx * 34);
      });
    }
  });

  runTest('8. Multi-device viewport classifier and responsive Fit-to-View zoom never clip from 360px mobile to 2560px ultrawide', () => {
    assert.equal(classifyDeviceViewport(360), 'MOBILE');
    assert.equal(classifyDeviceViewport(767), 'MOBILE');
    assert.equal(classifyDeviceViewport(768), 'TABLET');
    assert.equal(classifyDeviceViewport(1024), 'TABLET');
    assert.equal(classifyDeviceViewport(1279), 'TABLET');
    assert.equal(classifyDeviceViewport(1280), 'DESKTOP');
    assert.equal(classifyDeviceViewport(2560), 'DESKTOP');

    const viewports = [
      { label: 'Mobile 360x740', w: 360, h: 520 },
      { label: 'Mobile 390x844', w: 390, h: 610 },
      { label: 'Tablet 768x1024', w: 768, h: 780 },
      { label: 'Laptop 1280x800', w: 1280, h: 660 },
      { label: 'Desktop 1440x900', w: 1440, h: 760 },
      { label: 'Ultrawide 2560x1440', w: 2560, h: 1260 },
    ];

    for (const vp of viewports) {
      const zoom = computeSchematicFitZoom({
        containerWidth: vp.w,
        containerHeight: vp.h,
        showGridZones: true,
        paddingPx: 16,
      });
      assert.ok(zoom >= 0.24 && zoom <= 1.18, `${vp.label} zoom ${zoom} out of [0.24, 1.18]`);
      const scaledW = SCHEMATIC_LAYOUT.SHEET_W * zoom;
      const scaledH = SCHEMATIC_LAYOUT.SHEET_H * zoom;
      // Allow 1px rounding tolerance
      assert.ok(
        scaledW <= vp.w - 15 || zoom === 0.24,
        `${vp.label} scaled width ${scaledW} exceeds available width ${vp.w - 16}`
      );
      assert.ok(
        scaledH <= vp.h - 15 || zoom === 0.24,
        `${vp.label} scaled height ${scaledH} exceeds available height ${vp.h - 16}`
      );
    }
  });

  console.log(`\nWiring CAD Engine Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main();
