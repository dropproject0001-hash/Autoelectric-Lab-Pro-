/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUS_NETWORK_TOPOLOGY_CATALOG,
  computeLinEnhancedChecksum,
  computeProtocolCursorMetrics,
  computeSentJ2716Crc4,
  synthesizeBusProtocolCapture,
} from '../signals/AutomotiveBusProtocolEngine';

test('CAN-FD nominal 60Ω termination yields 2.0V differential eye, 2.5V common-mode, and valid CRC/ACK frames', () => {
  const capture = synthesizeBusProtocolCapture({
    protocol: 'CAN_FD',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: true,
    rpm: 1500,
    vBat: 13.8,
    tpsV: 1.5,
  });

  assert.equal(capture.topologyMeta.equivalentBusResistanceOhm, 60.0);
  assert.equal(capture.eyeAndMask.eyeHeightV, 2.0);
  assert.equal(capture.eyeAndMask.eyeOpeningPct, 100);
  assert.equal(capture.eyeAndMask.commonModeAvgV, 2.5);
  assert.equal(capture.eyeAndMask.maskViolationCount, 0);
  assert.equal(capture.eyeAndMask.maskStatus, 'PASS');
  assert.ok(capture.frames.length >= 3);
  assert.equal(capture.frames[0].identifierHex, '0x7E8');
  assert.equal(capture.frames[0].crcValid, true);
  assert.equal(capture.frames[0].ackState, 'ACK_OK');
});

test('CAN-FD physical faults (120Ω open terminator ringing, CAN_H short to 5V, CAN_H-to-CAN_L short) produce distinct electrical signatures', () => {
  const openOneTerm = synthesizeBusProtocolCapture({
    protocol: 'CAN_FD',
    topologyFault: 'OPEN_ONE_TERMINATOR_120_OHM',
    isPowerOn: true,
  });
  assert.equal(openOneTerm.topologyMeta.equivalentBusResistanceOhm, 120.0);
  assert.ok(
    openOneTerm.eyeAndMask.peakRingingOvershootV > 0.3,
    `Expected edge ringing overshoot > 0.3V when one 120Ω terminator is open, got ${openOneTerm.eyeAndMask.peakRingingOvershootV}`
  );
  assert.ok(openOneTerm.eyeAndMask.maskViolationCount > 0);

  const shortTo5V = synthesizeBusProtocolCapture({
    protocol: 'CAN_FD',
    topologyFault: 'CANH_SHORT_TO_5V_VREF',
    isPowerOn: true,
  });
  assert.ok(
    shortTo5V.eyeAndMask.commonModeAvgV > 3.2,
    `Expected common-mode V_CM > 3.2V when CAN_H is shorted to 5V VREF, got ${shortTo5V.eyeAndMask.commonModeAvgV}`
  );
  assert.equal(shortTo5V.frames[0].ackState, 'NAK_MISSING');

  const pinchedBus = synthesizeBusProtocolCapture({
    protocol: 'CAN_FD',
    topologyFault: 'CANH_SHORT_TO_CANL',
    isPowerOn: true,
  });
  assert.equal(pinchedBus.topologyMeta.equivalentBusResistanceOhm, 0.8);
  assert.equal(pinchedBus.eyeAndMask.eyeOpeningPct, 0);
  assert.equal(pinchedBus.frames[0].frameStatus, 'ERROR_BUS_OFF');
});

test('LIN 2.2A enhanced checksum and babbling slave dominant clamp detection work deterministically', () => {
  const checksumA = computeLinEnhancedChecksum(0x21, [138, 64, 1, 0]);
  assert.ok(checksumA >= 0 && checksumA <= 255);

  const linNominal = synthesizeBusProtocolCapture({
    protocol: 'LIN_BUS',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: true,
    vBat: 13.8,
  });
  assert.equal(linNominal.frames[0].crcValid, true);
  assert.equal(linNominal.eyeAndMask.maskViolationCount, 0);

  const linClamped = synthesizeBusProtocolCapture({
    protocol: 'LIN_BUS',
    topologyFault: 'LIN_BABBLING_SLAVE_CLAMP',
    isPowerOn: true,
    vBat: 13.8,
  });
  assert.equal(linClamped.frames[0].crcValid, false);
  assert.equal(linClamped.frames[0].frameStatus, 'ERROR_CLAMPED');
  assert.ok(linClamped.eyeAndMask.maskViolationCount > 0);
});

test('SENT SAE J2716 4-bit CRC polynomial and tick clock drift fault simulation', () => {
  const crc = computeSentJ2716Crc4([0x4, 0xd, 0x2, 0xb, 0x2, 0xd]);
  assert.ok(crc >= 0 && crc <= 15);

  const sentNominal = synthesizeBusProtocolCapture({
    protocol: 'SENT_J2716',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: true,
    tpsV: 2.5,
  });
  assert.equal(sentNominal.frames[0].crcValid, true);
  assert.equal(sentNominal.frames[0].frameStatus, 'VALID');

  const sentFaulted = synthesizeBusProtocolCapture({
    protocol: 'SENT_J2716',
    topologyFault: 'SENT_TICK_CLOCK_DRIFT_CRC_FAULT',
    isPowerOn: true,
    tpsV: 2.5,
  });
  assert.equal(sentFaulted.frames[0].crcValid, false);
  assert.equal(sentFaulted.frames[0].frameStatus, 'ERROR_CRC');
  assert.ok(sentFaulted.eyeAndMask.maskViolationCount > 0);
});

test('Dual A/B cursor calculator derives Δt, frequency, bit count, and differential ΔV', () => {
  const capture = synthesizeBusProtocolCapture({
    protocol: 'CAN_FD',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: true,
  });

  const cursorMetrics = computeProtocolCursorMetrics({
    capture,
    cursorARatio: 0.10,
    cursorBRatio: 0.35,
  });

  assert.ok(cursorMetrics.deltaTUs > 35 && cursorMetrics.deltaTUs < 45);
  assert.ok(cursorMetrics.equivalentFreqKhz > 20);
  assert.ok(cursorMetrics.estimatedBitCount > 15);
  assert.equal(Object.keys(BUS_NETWORK_TOPOLOGY_CATALOG).length, 8);
});

test('PSU OFF returns STANDBY mask status (never false PASS) and LIN/SENT nominal resistance matches ISO/SAE specs', () => {
  const standby = synthesizeBusProtocolCapture({
    protocol: 'CAN_FD',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: false,
  });
  assert.equal(standby.eyeAndMask.maskStatus, 'STANDBY');
  assert.equal(standby.eyeAndMask.maskPassRatePct, 0);

  const linNom = synthesizeBusProtocolCapture({
    protocol: 'LIN_BUS',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: true,
  });
  assert.equal(linNom.topologyMeta.equivalentBusResistanceOhm, 1000.0);

  const sentNom = synthesizeBusProtocolCapture({
    protocol: 'SENT_J2716',
    topologyFault: 'NOMINAL_TOPOLOGY',
    isPowerOn: true,
  });
  assert.equal(sentNom.topologyMeta.equivalentBusResistanceOhm, 10000.0);
});
