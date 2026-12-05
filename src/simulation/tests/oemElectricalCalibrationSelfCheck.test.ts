/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_BENCH_COMPONENTS,
  DEFAULT_ECU_PINS,
  DEFAULT_WIRES,
  solveCircuit,
} from '../ecu/BenchCircuitSolver';
import { SignalGenerator } from '../signals/SignalGenerator';
import { AutomotiveModels } from '../components/AutomotiveModels';
import {
  calculateCalibratedMapVoltage,
  inferEctFromVoltage,
  inferMapFromVoltage,
} from '../telemetry/sensorTransferCurves';
import { calculateEstimatedMaf } from '../telemetry/mafEstimator';
import type { MultimeterState, PowerSupplyState } from '../../types/ecu';

const NOMINAL_PSU: PowerSupplyState = {
  voltageSetting: 12.6,
  currentLimit: 2.0,
  isOutputEnabled: true,
  preset: '12V_BENCH',
};

const OFF_PSU: PowerSupplyState = {
  voltageSetting: 12.6,
  currentLimit: 2.0,
  isOutputEnabled: false,
  preset: '12V_BENCH',
};

function makeDmm(
  mode: MultimeterState['mode'],
  redPinId: string,
  blackPinId = 'chassis-gnd'
): MultimeterState {
  return {
    isPowered: true,
    mode,
    rangeAuto: true,
    holdValue: false,
    redProbe: { attachedToPinId: redPinId, attachedLabel: redPinId },
    blackProbe: { attachedToPinId: blackPinId, attachedLabel: blackPinId },
  };
}

describe('OEM Automotive Electrical & Telemetry Calibration Self-Check Suite', () => {
  it('1. satisfies MNA rail voltage tolerances, VREF 5.0V regulation, and zero-fault baseline across all 16 ECU pins', () => {
    const sol = solveCircuit(
      NOMINAL_PSU,
      DEFAULT_ECU_PINS,
      [],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('V_DC', 'ecu-pin-5', 'ecu-pin-6')
    );

    assert.equal(sol.solverStatus, 'VALID');
    assert.equal(sol.isSupplyCurrentTripped, false);
    assert.equal(sol.activeDTCs.length, 0, `Expected 0 DTCs on healthy bench, got: ${JSON.stringify(sol.activeDTCs.map((d) => d.code))}`);

    const vKl30 = sol.nodeVoltages['ecu-pin-3'] ?? 0;
    const vKl15 = sol.nodeVoltages['ecu-pin-4'] ?? 0;
    const vRef = sol.nodeVoltages['ecu-pin-5'] ?? 0;
    const vSgnd = sol.nodeVoltages['ecu-pin-6'] ?? 0;
    const vCanH = sol.nodeVoltages['ecu-pin-13'] ?? 0;
    const vCanL = sol.nodeVoltages['ecu-pin-14'] ?? 0;

    assert.ok(vKl30 >= 12.4 && vKl30 <= 12.65, `KL30 out of OEM tolerance: ${vKl30}`);
    assert.ok(vKl15 >= 12.4 && vKl15 <= 12.65, `KL15 out of OEM tolerance: ${vKl15}`);
    assert.ok(Math.abs((vRef - vSgnd) - 4.95) < 0.15, `VREF-SGND regulated rail out of 5.0V tolerance: ${vRef - vSgnd}`);
    assert.ok(vSgnd >= 0 && vSgnd < 0.05, `SGND clean ground offset too high: ${vSgnd}`);
    assert.ok(Math.abs(vCanH - 2.5) < 0.05 && Math.abs(vCanL - 2.5) < 0.05, `CAN recessive bias drift: H=${vCanH}, L=${vCanL}`);
    assert.ok(Math.abs(sol.multimeterReading.value - (vRef - vSgnd)) < 0.01, 'DMM V_DC reading must match MNA differential voltage');
  });

  it('2. synchronizes 4-stroke timing cadence across CKP (RPM/60), CMP (RPM/120), INJ_1 (RPM/120), IGN_1 (RPM/120), and Speed-Density MAF', () => {
    for (const rpm of [800, 1200, 2500, 6000]) {
      const expectedFourStrokeHz = rpm / 120.0;

      const injSeries = SignalGenerator.samplePinWaveformSeries({
        pinId: 'ecu-pin-10',
        pinLabel: 'INJ_1',
        mnaNodeVoltage: 12.6,
        isPowerOn: true,
        isEcuAwake: true,
        hasCanFault: false,
        hasInjectorFault: false,
        isInjectorFiring: true,
        rpm,
        tStartSec: 0,
        windowMs: 200,
        sampleCount: 320,
      });

      const ignSeries = SignalGenerator.samplePinWaveformSeries({
        pinId: 'ecu-pin-11',
        pinLabel: 'IGN_1',
        mnaNodeVoltage: 0.0,
        isPowerOn: true,
        isEcuAwake: true,
        hasCanFault: false,
        hasInjectorFault: false,
        isInjectorFiring: true,
        rpm,
        tStartSec: 0,
        windowMs: 200,
        sampleCount: 320,
      });

      assert.ok(
        Math.abs(injSeries.freqHz - expectedFourStrokeHz) < 1e-6,
        `INJ_1 4-stroke firing Hz mismatch at ${rpm} RPM: expected ${expectedFourStrokeHz}, got ${injSeries.freqHz}`
      );
      assert.ok(
        Math.abs(ignSeries.freqHz - expectedFourStrokeHz) < 1e-6,
        `IGN_1 4-stroke firing Hz mismatch at ${rpm} RPM: expected ${expectedFourStrokeHz}, got ${ignSeries.freqHz}`
      );

      // Verify CMP Hall signal repeats at exact 2-revolution period (1 / (RPM/120))
      const camPeriodSec = 1.0 / expectedFourStrokeHz;
      assert.equal(SignalGenerator.getCamshaftHallSignal(camPeriodSec * 0.1, rpm), 5.0);
      assert.equal(SignalGenerator.getCamshaftHallSignal(camPeriodSec * 0.6, rpm), 0.0);
      assert.equal(SignalGenerator.getCamshaftHallSignal(camPeriodSec * 1.1, rpm), 5.0);

      // Verify CKP 60-2 missing-tooth sync gap occurs at teeth 58..59 every 1 crank revolution (1 / (RPM/60))
      const crankPeriodSec = 60.0 / rpm;
      assert.equal(SignalGenerator.getCrankshaftVrSignal(crankPeriodSec * (58.5 / 60), rpm), 0.0);
      assert.notEqual(SignalGenerator.getCrankshaftVrSignal(crankPeriodSec * (10.25 / 60), rpm), 0.0);
    }
  });

  it('3. enforces physical injector inductive flyback asymptotic recovery to V_bat without discontinuity or undershoot', () => {
    const vBat = 12.6;
    const dwellEnd = 0.0025;
    const spikeDuration = 0.0004;

    // Peak at MOSFET turn-off = 65.0V clamp
    const vPeak = SignalGenerator.getInjectorWaveform(dwellEnd + 1e-9, false, vBat, 1200);
    assert.ok(Math.abs(vPeak - 65.0) < 0.25, `Expected 65.0V flyback clamp, got ${vPeak}`);

    // Monotonic decay staying strictly >= vBat across entire 400us flyback transient
    let prev = vPeak;
    for (let step = 1; step <= 20; step++) {
      const t = dwellEnd + (step / 20) * (spikeDuration - 1e-6);
      const v = SignalGenerator.getInjectorWaveform(t, false, vBat, 1200);
      assert.ok(v <= prev + 1e-9, `Flyback voltage must decay monotonically (prev=${prev}, curr=${v})`);
      assert.ok(v >= vBat, `Flyback voltage must never dip below V_bat (${vBat}V), got ${v}V at step ${step}`);
      prev = v;
    }

    // End of flyback window approaches V_bat smoothly (< 1.2V above vBat), then settles cleanly to vBat
    assert.ok(prev - vBat < 1.2, `Expected asymptotic convergence near V_bat, got ${prev}V`);
    const vQuiescent = SignalGenerator.getInjectorWaveform(dwellEnd + spikeDuration + 0.001, false, vBat, 1200);
    assert.equal(vQuiescent, vBat);
  });

  it('4. preserves ISO 11898 CAN passive termination (60Ω/120Ω) and fault-honest oscilloscope DC voltage anchoring', () => {
    // Healthy bus: two 120Ω terminators in parallel = 60Ω ± 1Ω
    const canHealthyOhms = solveCircuit(
      OFF_PSU,
      DEFAULT_ECU_PINS,
      [],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('RESISTANCE', 'ecu-pin-13', 'ecu-pin-14')
    );
    assert.ok(
      Math.abs(canHealthyOhms.multimeterReading.value - 60.0) < 1.0,
      `Expected ~60Ω CAN bus termination, got ${canHealthyOhms.multimeterReading.value}Ω`
    );

    // Cut cluster terminator wire -> single 120Ω ECU terminator remains
    const cutClusterCanWires = DEFAULT_WIRES.map((w) =>
      w.id === 'wire-10' ? { ...w, isCut: true } : w
    );
    const canSingleOhms = solveCircuit(
      OFF_PSU,
      DEFAULT_ECU_PINS,
      [],
      cutClusterCanWires,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('RESISTANCE', 'ecu-pin-13', 'ecu-pin-14')
    );
    assert.ok(
      Math.abs(canSingleOhms.multimeterReading.value - 120.0) < 1.5,
      `Expected ~120Ω single-terminator CAN resistance, got ${canSingleOhms.multimeterReading.value}Ω`
    );

    // Faulted CAN scope must match live MNA DC recessive voltage (2.5V), NOT contradict DMM with 0.0V
    const faultedCanScope = SignalGenerator.samplePinWaveformSeries({
      pinId: 'ecu-pin-13',
      pinLabel: 'CAN_H',
      mnaNodeVoltage: 2.5,
      isPowerOn: true,
      isEcuAwake: true,
      hasCanFault: true,
      hasInjectorFault: false,
      isInjectorFiring: true,
      rpm: 1200,
      tStartSec: 0,
      windowMs: 10,
      sampleCount: 64,
    });
    assert.equal(faultedCanScope.freqHz, 0);
    assert.ok(
      Math.abs(faultedCanScope.vAvg - 2.5) < 0.01 &&
        Math.abs(faultedCanScope.vMin - 2.5) < 0.01 &&
        Math.abs(faultedCanScope.vMax - 2.5) < 0.01,
      `Faulted CAN_H scope must remain anchored at MNA 2.50V (got avg=${faultedCanScope.vAvg}V)`
    );
  });

  it('5. achieves OEM Steinhart-Hart ECT (±0.2°C), 1/2/3-Bar MAP (±0.5 kPa), TPS ratiometric (±0.5%), and Speed-Density MAF accuracy', () => {
    // ECT Steinhart-Hart forward -> inverse round-trip across -20°C..+120°C
    for (const tempC of [-20, 0, 25, 60, 88, 105, 120]) {
      const fwd = AutomotiveModels.calculateEct(tempC, 5.0);
      const inv = inferEctFromVoltage({
        ectVoltage: fwd.voltage,
        vRefVoltage: 5.0,
        sgndVoltage: 0.0,
        isPowerOn: true,
      });
      assert.equal(inv.validity, 'VALID');
      assert.ok(
        inv.coolantTempC !== null && Math.abs(inv.coolantTempC - tempC) <= 0.2,
        `ECT round-trip drift at ${tempC}°C: got ${inv.coolantTempC}°C`
      );
    }

    // MAP 1-Bar, 2-Bar, and 3-Bar forward -> inverse round-trip within ±0.5 kPa
    const mapChecks: Array<{ preset: 'BAR_1_NA' | 'BAR_2_BOOST' | 'BAR_3_BOOST'; points: number[] }> = [
      { preset: 'BAR_1_NA', points: [25, 42, 75, 98] },
      { preset: 'BAR_2_BOOST', points: [30, 101, 150, 190] },
      { preset: 'BAR_3_BOOST', points: [35, 101, 200, 285] },
    ];
    for (const { preset, points } of mapChecks) {
      for (const kpa of points) {
        const fwd = calculateCalibratedMapVoltage(kpa, 5.0, preset);
        const inv = inferMapFromVoltage({
          mapVoltage: fwd.voltage,
          vRefVoltage: 5.0,
          sgndVoltage: 0.0,
          isPowerOn: true,
          preset,
        });
        assert.equal(inv.validity, 'VALID', `Expected VALID MAP for ${preset} @ ${kpa}kPa`);
        assert.ok(
          inv.mapKpa !== null && Math.abs(inv.mapKpa - kpa) <= 0.5,
          `MAP ${preset} round-trip drift at ${kpa}kPa: got ${inv.mapKpa}kPa`
        );
      }
    }

    // TPS dual-track ratiometric invariant: Track 1 + Track 2 === VREF across 0..100% throttle
    for (const angle of [0, 15, 50, 85, 100]) {
      for (const vRef of [4.8, 5.0, 5.1]) {
        const tps = AutomotiveModels.calculateTps(angle, vRef);
        assert.ok(
          Math.abs(tps.track1Voltage + tps.track2Voltage - vRef) < 0.005,
          `TPS redundant track sum failed at angle=${angle}%, VREF=${vRef}V`
        );
      }
    }

    // Speed-Density Ideal-Gas MAF precision (2.0L, VE=0.85, 101.3 kPa, 25°C, 3000 RPM)
    // rho = 101300 / (287.058 * 298.15) = 1.1836 kg/m^3; Vdot = 0.002 * (3000/120) = 0.05 m^3/s
    // MAF = 1.1836 * 0.05 * 0.85 * 1000 = 50.30 g/s
    const maf = calculateEstimatedMaf({
      rpm: 3000,
      mapKpa: 101.3,
      intakeTempCelsius: 25,
      engineDisplacementLiters: 2.0,
      volumetricEfficiency: 0.85,
      isLive: true,
      isPowerOn: true,
      hasValidMapSource: true,
    });
    assert.equal(maf.isValid, true);
    assert.ok(maf.mafGps !== null && Math.abs(maf.mafGps - 50.3) <= 0.2, `MAF drift: got ${maf.mafGps} g/s`);
  });

  it('6. diagnoses VREF rail faults (P0642/P0643) and evaluates ratiometric sensor DTCs differentially against SGND', () => {
    // VREF short to ground -> triggers P0642
    const vrefLowSol = solveCircuit(
      NOMINAL_PSU,
      DEFAULT_ECU_PINS,
      [{ pinId: 'ecu-pin-5', faultType: 'SHORT_TO_GND', description: 'VREF shorted to GND', timestamp: Date.now() }],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('V_DC', 'ecu-pin-5', 'ecu-pin-6')
    );
    assert.ok(
      vrefLowSol.activeDTCs.some((d) => d.code === 'P0642'),
      `Expected P0642 on VREF short-to-ground, got ${JSON.stringify(vrefLowSol.activeDTCs.map((d) => d.code))}`
    );

    // VREF short to VBAT -> triggers P0643
    const vrefHighSol = solveCircuit(
      NOMINAL_PSU,
      DEFAULT_ECU_PINS,
      [{ pinId: 'ecu-pin-5', faultType: 'SHORT_TO_VBAT', description: 'VREF shorted to VBAT', timestamp: Date.now() }],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('V_DC', 'ecu-pin-5', 'ecu-pin-6')
    );
    assert.ok(
      vrefHighSol.activeDTCs.some((d) => d.code === 'P0643'),
      `Expected P0643 on VREF short-to-VBAT, got ${JSON.stringify(vrefHighSol.activeDTCs.map((d) => d.code))}`
    );
  });

  it('7. resolves DMM FREQUENCY and V_AC cleanly on live 4-stroke injector/ignition pins with 320-sample acquisition', () => {
    const freqSol = solveCircuit(
      NOMINAL_PSU,
      DEFAULT_ECU_PINS,
      [],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('FREQUENCY', 'ecu-pin-10', 'chassis-gnd'),
      { rpm: 1800, isInjectorFiring: true, hasInjectorFault: false, hasCanFault: false }
    );
    // 1800 RPM 4-stroke = 15.0 Hz
    assert.ok(
      Math.abs(freqSol.multimeterReading.value - 15.0) < 0.2,
      `Expected 15.0 Hz on INJ_1 at 1800 RPM, got ${freqSol.multimeterReading.value} ${freqSol.multimeterReading.unit}`
    );

    const acSol = solveCircuit(
      NOMINAL_PSU,
      DEFAULT_ECU_PINS,
      [],
      DEFAULT_WIRES,
      DEFAULT_BENCH_COMPONENTS,
      makeDmm('V_AC', 'ecu-pin-10', 'chassis-gnd'),
      { rpm: 1800, isInjectorFiring: true, hasInjectorFault: false, hasCanFault: false }
    );
    assert.ok(
      acSol.multimeterReading.value > 1.5,
      `Expected non-zero True-RMS V_AC on active injector pulse train, got ${acSol.multimeterReading.value} V`
    );
  });
});
