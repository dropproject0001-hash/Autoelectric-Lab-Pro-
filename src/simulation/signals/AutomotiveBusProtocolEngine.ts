/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * AutomotiveBusProtocolEngine:
 * Deterministic physical-layer waveform synthesis, differential/common-mode math,
 * eye-diagram mask testing, and bit-level protocol frame decoder for:
 *  1. High-Speed CAN 2.0B & CAN-FD (ISO 11898-2, 500 kbps / 2 Mbps BRS, 120Ω ∥ 120Ω = 60Ω)
 *  2. LIN Bus (ISO 17987, 19.2 kbps Single-Wire 12V Master/Slave Serial)
 *  3. SENT Protocol (SAE J2716, 3.0 µs Tick Nibble Pulse Encoding for ETB / MAF / GDI Rail Pressure)
 */

export type AutomotiveBusProtocolId = 'CAN_FD' | 'LIN_BUS' | 'SENT_J2716';

export type BusNetworkTopologyFaultId =
  | 'NOMINAL_TOPOLOGY'
  | 'OPEN_ONE_TERMINATOR_120_OHM'
  | 'OPEN_BOTH_TERMINATORS_FLOATING'
  | 'CANH_SHORT_TO_5V_VREF'
  | 'CANL_SHORT_TO_GND'
  | 'CANH_SHORT_TO_CANL'
  | 'LIN_BABBLING_SLAVE_CLAMP'
  | 'SENT_TICK_CLOCK_DRIFT_CRC_FAULT';

export type ScopeMathChannelMode = 'OFF' | 'DIFF_CH1_MINUS_CH2' | 'COMMON_MODE_AVG';

export type ProtocolSmartTriggerMode =
  | 'AUTO_SOF'
  | 'ID_0X7E8_ECM'
  | 'ID_0X1A0_ABS'
  | 'ID_0X21_LIN_ALT'
  | 'ERROR_FRAME_OR_NAK'
  | 'GLITCH_RINGING_MASK';

export interface BusNetworkTopologyMeta {
  id: BusNetworkTopologyFaultId;
  label: string;
  shortLabel: string;
  applicableProtocols: AutomotiveBusProtocolId[];
  rTerm1Ohm: number | null; // null = open
  rTerm2Ohm: number | null; // null = open
  equivalentBusResistanceOhm: number;
  reflectionCoefficientGamma: number;
  associatedDtc: string;
  physicalSymptom: string;
  repairAction: string;
}

export interface DecodedProtocolBitSegment {
  fieldKey: 'SOF' | 'ID' | 'CTRL_BRS' | 'DATA' | 'CRC' | 'ACK' | 'EOF' | 'SYNC_BREAK' | 'SYNC_0X55' | 'PID' | 'CHECKSUM' | 'CAL_SYNC' | 'STATUS_NIBBLE' | 'FAST_CH1' | 'FAST_CH2' | 'PAUSE';
  label: string;
  hexOrBitValue: string;
  startTimeUs: number;
  endTimeUs: number;
  startRatio: number; // 0..1 within frame window
  endRatio: number;   // 0..1 within frame window
  isFaulted: boolean;
  semanticTone: 'amber' | 'emerald' | 'cyan' | 'slate' | 'rose';
}

export interface DecodedBusProtocolFrame {
  frameId: string;
  sequenceNumber: number;
  protocol: AutomotiveBusProtocolId;
  timestampUs: number;
  identifierHex: string;
  ecuNodeName: string;
  frameFormatLabel: string; // e.g., 'CAN-FD BRS (500k/2M)', 'LIN 2.2A Enhanced', 'SENT Fast+Slow'
  dlcOrNibbles: number;
  dataBytesHex: string[];
  engineeringDecode: string;
  crcHex: string;
  crcValid: boolean;
  ackState: 'ACK_OK' | 'NAK_MISSING' | 'N/A_SINGLE_WIRE';
  frameStatus: 'VALID' | 'WARNING_RINGING' | 'ERROR_CRC' | 'ERROR_BUS_OFF' | 'ERROR_CLAMPED';
  dtcIfFaulted: string | null;
  bitSegments: DecodedProtocolBitSegment[];
}

export interface BusWaveformSamplePoint {
  index: number;
  timeUs: number;
  ratioX: number; // 0..1
  ch1Voltage: number; // CAN_H, LIN, or SENT Signal
  ch2Voltage: number; // CAN_L or 5V/12V Reference
  mathDiffVoltage: number; // CH1 - CH2
  mathCommonModeVoltage: number; // (CH1 + CH2) / 2
  maskUpperV: number;
  maskLowerV: number;
  isMaskViolation: boolean;
  logicBit: 0 | 1;
}

export interface BusEyeDiagramAndMaskMetrics {
  eyeHeightV: number;
  nominalEyeHeightV: number;
  eyeOpeningPct: number;
  commonModeAvgV: number;
  commonModeDriftV: number;
  peakRingingOvershootV: number;
  maskViolationCount: number;
  totalSampleCount: number;
  maskPassRatePct: number;
  maskStatus: 'PASS' | 'MARGINAL_RINGING' | 'FAIL' | 'STANDBY';
  baudRateKbps: number;
  bitTimeUs: number;
}

export interface CursorBitMeasurementSummary {
  cursorAUs: number;
  cursorBUs: number;
  deltaTUs: number;
  equivalentFreqKhz: number;
  estimatedBitCount: number;
  inferredBaudKbps: number;
  ch1AtAV: number;
  ch1AtBV: number;
  deltaCh1V: number;
  mathDiffAtAV: number;
  mathDiffAtBV: number;
  deltaMathDiffV: number;
}

export interface SynthesizedBusProtocolCapture {
  protocol: AutomotiveBusProtocolId;
  topologyFault: BusNetworkTopologyFaultId;
  topologyMeta: BusNetworkTopologyMeta;
  windowSpanUs: number;
  samples: BusWaveformSamplePoint[];
  frames: DecodedBusProtocolFrame[];
  activeFrame: DecodedBusProtocolFrame;
  eyeAndMask: BusEyeDiagramAndMaskMetrics;
  triggerLocked: boolean;
  triggerDescription: string;
  diagnosticVerdict: string;
}

export const BUS_NETWORK_TOPOLOGY_CATALOG: Record<BusNetworkTopologyFaultId, BusNetworkTopologyMeta> = {
  NOMINAL_TOPOLOGY: {
    id: 'NOMINAL_TOPOLOGY',
    label: 'Nominal Network (CAN 120Ω ∥ 120Ω = 60Ω / LIN 1kΩ Pull-Up / SENT 3.0µs)',
    shortLabel: 'Nominal 60Ω',
    applicableProtocols: ['CAN_FD', 'LIN_BUS', 'SENT_J2716'],
    rTerm1Ohm: 120,
    rTerm2Ohm: 120,
    equivalentBusResistanceOhm: 60.0,
    reflectionCoefficientGamma: 0.0,
    associatedDtc: 'NONE',
    physicalSymptom: 'Clean 2.00V differential eye opening, flat 2.50V common-mode DC level, 0% CRC error rate.',
    repairAction: 'No fault present. Both 120Ω end-of-line terminators (ECM & BCM/Cluster) are intact.',
  },
  OPEN_ONE_TERMINATOR_120_OHM: {
    id: 'OPEN_ONE_TERMINATOR_120_OHM',
    label: 'Open 1×120Ω Terminator (R_bus = 120.0Ω · Transmission Line Ringing)',
    shortLabel: 'Open 1×120Ω (120Ω)',
    applicableProtocols: ['CAN_FD'],
    rTerm1Ohm: 120,
    rTerm2Ohm: null,
    equivalentBusResistanceOhm: 120.0,
    reflectionCoefficientGamma: 0.33,
    associatedDtc: 'U0001-87 / U0100',
    physicalSymptom: 'Impedance mismatch causes 0.65V high-frequency ringing overshoot on dominant/recessive edges, corrupting 2 Mbps CAN-FD BRS data phase.',
    repairAction: 'Measure resistance across DLC Pins 6 & 14 with battery disconnected: 120Ω confirms one open terminator branch.',
  },
  OPEN_BOTH_TERMINATORS_FLOATING: {
    id: 'OPEN_BOTH_TERMINATORS_FLOATING',
    label: 'Both 120Ω Terminators Open (R_bus > 10kΩ · RC Capacitive Tail)',
    shortLabel: 'Both Open (>10kΩ)',
    applicableProtocols: ['CAN_FD'],
    rTerm1Ohm: null,
    rTerm2Ohm: null,
    equivalentBusResistanceOhm: 12500.0,
    reflectionCoefficientGamma: 0.98,
    associatedDtc: 'U0001-88 (Bus Off)',
    physicalSymptom: 'Recessive transitions cannot discharge twisted-pair capacitance (slow RC decay tail), collapsing bit timing and causing Missing ACK (NAK).',
    repairAction: 'Inspect main backbone splice packs SP201/SP202; neither 120Ω terminating module is connected to the bus.',
  },
  CANH_SHORT_TO_5V_VREF: {
    id: 'CANH_SHORT_TO_5V_VREF',
    label: 'CAN_H Shorted to 5.0V Sensor VREF (Asymmetric Common-Mode Clamp)',
    shortLabel: 'CAN_H → 5V VREF',
    applicableProtocols: ['CAN_FD'],
    rTerm1Ohm: 120,
    rTerm2Ohm: 120,
    equivalentBusResistanceOhm: 60.0,
    reflectionCoefficientGamma: 0.45,
    associatedDtc: 'U0002 / U0100',
    physicalSymptom: 'CAN_H clamped at 4.85V; common-mode voltage V_CM shifts from 2.50V to >3.65V, saturating differential receiver input comparators.',
    repairAction: 'Check CH1+CH2 Common-Mode Math trace (>3.6V). Isolate harness rub-through between 5V VREF (Pin 5) and CAN_H (Pin 13).',
  },
  CANL_SHORT_TO_GND: {
    id: 'CANL_SHORT_TO_GND',
    label: 'CAN_L Shorted to Chassis Ground KL31 (0.05V Clamp)',
    shortLabel: 'CAN_L → GND',
    applicableProtocols: ['CAN_FD'],
    rTerm1Ohm: 120,
    rTerm2Ohm: 120,
    equivalentBusResistanceOhm: 28.5,
    reflectionCoefficientGamma: 0.52,
    associatedDtc: 'U0001-11 (Bus Short to GND)',
    physicalSymptom: 'CAN_L pinned near 0.05V while CAN_H still toggles weakly; differential threshold violated during recessive intervals.',
    repairAction: 'Measure resistance from DLC Pin 14 (CAN_L) to chassis ground KL31. Unplug nodes one by one until short clears.',
  },
  CANH_SHORT_TO_CANL: {
    id: 'CANH_SHORT_TO_CANL',
    label: 'CAN_H Shorted to CAN_L (Twisted-Pair Pinch · R_bus = 0.8Ω)',
    shortLabel: 'CAN_H ↔ CAN_L Short',
    applicableProtocols: ['CAN_FD'],
    rTerm1Ohm: 120,
    rTerm2Ohm: 120,
    equivalentBusResistanceOhm: 0.8,
    reflectionCoefficientGamma: -0.97,
    associatedDtc: 'U0001-00 (High Speed CAN Bus Off)',
    physicalSymptom: 'CAN_H and CAN_L locked together at ~2.50V; Math differential trace (CH1−CH2) flatlines at 0.00V.',
    repairAction: 'Ohmmeter across CAN_H and CAN_L reads 0.8Ω instead of 60Ω. Inspect pinched twisted-pair harness near transmission bellhousing.',
  },
  LIN_BABBLING_SLAVE_CLAMP: {
    id: 'LIN_BABBLING_SLAVE_CLAMP',
    label: 'LIN Bus Babbling Slave / Dominant Ground Clamp (~1.1V Pull-Down)',
    shortLabel: 'LIN Dominant Clamp',
    applicableProtocols: ['LIN_BUS'],
    rTerm1Ohm: 1000,
    rTerm2Ohm: null,
    equivalentBusResistanceOhm: 145.0,
    reflectionCoefficientGamma: 0.6,
    associatedDtc: 'U0120 / U1100 (Lost Comm w/ Alternator/Fan)',
    physicalSymptom: 'Defective LIN slave transceiver clamps 12V single-wire bus below 1.8V or injects corrupted response bits, causing inverted checksum failure.',
    repairAction: 'Unplug Smart Alternator 1-pin LIN connector and Cooling Fan module sequentially while watching LIN recessive pull-up recovery to 12V.',
  },
  SENT_TICK_CLOCK_DRIFT_CRC_FAULT: {
    id: 'SENT_TICK_CLOCK_DRIFT_CRC_FAULT',
    label: 'SENT SAE J2716 Ground Offset & +24% Tick Clock Drift (CRC-4 Fault)',
    shortLabel: 'SENT CRC / Drift',
    applicableProtocols: ['SENT_J2716'],
    rTerm1Ohm: 10000,
    rTerm2Ohm: null,
    equivalentBusResistanceOhm: 10000.0,
    reflectionCoefficientGamma: 0.4,
    associatedDtc: 'P0121 / P0191 (Digital Sensor Nibble CRC Fault)',
    physicalSymptom: 'Elevated sensor ground offset (0.65V) + RC edge slewing stretches 56-tick calibration pulse beyond ±20% SAE J2716 tolerance and corrupts Nibble CRC-4.',
    repairAction: 'Verify 5.00V VREF and <50mV SGND voltage drop under load at the Electronic Throttle Body / GDI Rail Pressure connector.',
  },
};

/**
 * Computes SAE J2716 4-bit SENT CRC over 6 data nibbles (polynomial x^4 + x^3 + x^2 + 1, seed 5).
 */
export function computeSentJ2716Crc4(nibbles: number[]): number {
  const table = [0, 13, 7, 10, 14, 3, 9, 4, 1, 12, 6, 11, 15, 2, 8, 5];
  let crc = 5; // SAE J2716 seed
  for (const nib of nibbles) {
    const clean = nib & 0x0f;
    crc = table[crc] ^ clean;
  }
  crc = table[crc];
  return crc & 0x0f;
}

/**
 * Computes ISO 17987 LIN 2.x Enhanced Checksum (inverted modulo-256 sum over PID + data bytes).
 */
export function computeLinEnhancedChecksum(pid: number, dataBytes: number[]): number {
  let sum = pid & 0xff;
  for (const b of dataBytes) {
    sum += b & 0xff;
    if (sum >= 256) {
      sum = (sum & 0xff) + 1;
    }
  }
  return (~sum) & 0xff;
}

/**
 * Builds deterministic decoded protocol frames for the selected protocol & fault state.
 */
export function buildDecodedProtocolFrames(params: {
  protocol: AutomotiveBusProtocolId;
  topologyFault: BusNetworkTopologyFaultId;
  rpm: number;
  vBat: number;
  tpsV: number;
  isCanFaultExternal?: boolean;
}): DecodedBusProtocolFrame[] {
  const { protocol, topologyFault, rpm, vBat, tpsV, isCanFaultExternal = false } = params;
  const effectiveFault: BusNetworkTopologyFaultId =
    isCanFaultExternal && topologyFault === 'NOMINAL_TOPOLOGY' && protocol === 'CAN_FD'
      ? 'CANH_SHORT_TO_CANL'
      : topologyFault;

  if (protocol === 'CAN_FD') {
    const isBusCollapsed =
      effectiveFault === 'CANH_SHORT_TO_CANL' ||
      effectiveFault === 'CANH_SHORT_TO_5V_VREF' ||
      effectiveFault === 'CANL_SHORT_TO_GND' ||
      effectiveFault === 'OPEN_BOTH_TERMINATORS_FLOATING';
    const isRinging = effectiveFault === 'OPEN_ONE_TERMINATOR_120_OHM';

    const rpmRaw = Math.max(0, Math.round(rpm * 4));
    const rpmHi = (rpmRaw >> 8) & 0xff;
    const rpmLo = rpmRaw & 0xff;
    const tpsPct = Math.min(100, Math.max(0, Math.round((tpsV / 5.0) * 100)));
    const vBatRaw = Math.min(255, Math.max(0, Math.round(vBat * 10)));

    const makeCanSegments = (
      idHex: string,
      dataHex: string[],
      crcHex: string,
      faulted: boolean,
      nak: boolean
    ): DecodedProtocolBitSegment[] => [
      {
        fieldKey: 'SOF',
        label: 'SOF',
        hexOrBitValue: '0 (DOM)',
        startTimeUs: 5,
        endTimeUs: 15,
        startRatio: 0.04,
        endRatio: 0.10,
        isFaulted: faulted,
        semanticTone: 'cyan',
      },
      {
        fieldKey: 'ID',
        label: '11-bit Arb ID',
        hexOrBitValue: idHex,
        startTimeUs: 15,
        endTimeUs: 42,
        startRatio: 0.10,
        endRatio: 0.28,
        isFaulted: faulted,
        semanticTone: 'amber',
      },
      {
        fieldKey: 'CTRL_BRS',
        label: 'FDF·BRS·DLC',
        hexOrBitValue: `BRS=1 DLC=${dataHex.length}`,
        startTimeUs: 42,
        endTimeUs: 60,
        startRatio: 0.28,
        endRatio: 0.40,
        isFaulted: isRinging || faulted,
        semanticTone: 'emerald',
      },
      {
        fieldKey: 'DATA',
        label: 'Data Payload (2 Mbps BRS)',
        hexOrBitValue: dataHex.slice(0, 4).join(' '),
        startTimeUs: 60,
        endTimeUs: 105,
        startRatio: 0.40,
        endRatio: 0.70,
        isFaulted: isRinging || faulted,
        semanticTone: isRinging || faulted ? 'rose' : 'emerald',
      },
      {
        fieldKey: 'CRC',
        label: '17-bit CAN-FD CRC',
        hexOrBitValue: crcHex,
        startTimeUs: 105,
        endTimeUs: 128,
        startRatio: 0.70,
        endRatio: 0.85,
        isFaulted: faulted,
        semanticTone: faulted ? 'rose' : 'cyan',
      },
      {
        fieldKey: 'ACK',
        label: 'ACK Slot',
        hexOrBitValue: nak ? '1 (NAK!)' : '0 (ACK)',
        startTimeUs: 128,
        endTimeUs: 138,
        startRatio: 0.85,
        endRatio: 0.92,
        isFaulted: nak || faulted,
        semanticTone: nak || faulted ? 'rose' : 'amber',
      },
      {
        fieldKey: 'EOF',
        label: 'EOF (7 Rec)',
        hexOrBitValue: '1111111',
        startTimeUs: 138,
        endTimeUs: 150,
        startRatio: 0.92,
        endRatio: 0.98,
        isFaulted: false,
        semanticTone: 'slate',
      },
    ];

    const ecmBytes = [
      '0x06',
      '0x41',
      '0x0C',
      `0x${rpmHi.toString(16).toUpperCase().padStart(2, '0')}`,
      `0x${rpmLo.toString(16).toUpperCase().padStart(2, '0')}`,
      `0x${tpsPct.toString(16).toUpperCase().padStart(2, '0')}`,
      `0x${vBatRaw.toString(16).toUpperCase().padStart(2, '0')}`,
      '0xAA',
    ];

    const absSpeedKmh = Math.round((rpm / 850) * 32);
    const absBytes = [
      `0x${absSpeedKmh.toString(16).toUpperCase().padStart(2, '0')}`,
      `0x${absSpeedKmh.toString(16).toUpperCase().padStart(2, '0')}`,
      '0x00',
      '0x14',
      '0x80',
      '0x02',
      '0x00',
      '0x5C',
    ];

    const bcmBytes = [
      vBat >= 11.5 ? '0x03' : '0x01',
      `0x${vBatRaw.toString(16).toUpperCase().padStart(2, '0')}`,
      '0x10',
      '0x00',
      '0xFF',
      '0x00',
      '0x00',
      '0x3E',
    ];

    return [
      {
        frameId: 'canfd-0x7e8',
        sequenceNumber: 101,
        protocol: 'CAN_FD',
        timestampUs: 0,
        identifierHex: '0x7E8',
        ecuNodeName: 'ECM Powertrain Control Module',
        frameFormatLabel: 'CAN-FD BRS (500k Arb / 2M Data)',
        dlcOrNibbles: 8,
        dataBytesHex: ecmBytes,
        engineeringDecode: `SAE J1979 Mode $01 PID $0C: RPM=${rpm} · TPS=${tpsPct}% · KL30=${vBat.toFixed(1)}V`,
        crcHex: isBusCollapsed ? '0x00000 (ERR)' : '0x1A94F',
        crcValid: !isBusCollapsed,
        ackState: isBusCollapsed ? 'NAK_MISSING' : 'ACK_OK',
        frameStatus: isBusCollapsed
          ? 'ERROR_BUS_OFF'
          : isRinging
          ? 'WARNING_RINGING'
          : 'VALID',
        dtcIfFaulted: isBusCollapsed ? 'U0001 / U0100' : isRinging ? 'U0001-87' : null,
        bitSegments: makeCanSegments('0x7E8', ecmBytes, isBusCollapsed ? '0x00000' : '0x1A94F', isBusCollapsed, isBusCollapsed),
      },
      {
        frameId: 'canfd-0x1a0',
        sequenceNumber: 102,
        protocol: 'CAN_FD',
        timestampUs: 160,
        identifierHex: '0x1A0',
        ecuNodeName: 'ABS / ESP Stability Module',
        frameFormatLabel: 'CAN-FD BRS (500k Arb / 2M Data)',
        dlcOrNibbles: 8,
        dataBytesHex: absBytes,
        engineeringDecode: `Wheel Speed FL/FR=${absSpeedKmh} km/h · Yaw Rate=0.0°/s · Brake Sw=OFF`,
        crcHex: isBusCollapsed ? '0x00000 (ERR)' : '0x0E72C',
        crcValid: !isBusCollapsed,
        ackState: isBusCollapsed ? 'NAK_MISSING' : 'ACK_OK',
        frameStatus: isBusCollapsed
          ? 'ERROR_BUS_OFF'
          : isRinging
          ? 'WARNING_RINGING'
          : 'VALID',
        dtcIfFaulted: isBusCollapsed ? 'U0121' : null,
        bitSegments: makeCanSegments('0x1A0', absBytes, isBusCollapsed ? '0x00000' : '0x0E72C', isBusCollapsed, isBusCollapsed),
      },
      {
        frameId: 'canfd-0x2c1',
        sequenceNumber: 103,
        protocol: 'CAN_FD',
        timestampUs: 320,
        identifierHex: '0x2C1',
        ecuNodeName: 'BCM Body & Lighting Gateway',
        frameFormatLabel: 'CAN 2.0B Classical (500 kbps)',
        dlcOrNibbles: 8,
        dataBytesHex: bcmBytes,
        engineeringDecode: `KL15=RUN · KL30=${vBat.toFixed(1)}V · LowBeam=ON · Hazard=OFF`,
        crcHex: isBusCollapsed ? '0x0000 (ERR)' : '0x4D8B',
        crcValid: !isBusCollapsed,
        ackState: isBusCollapsed ? 'NAK_MISSING' : 'ACK_OK',
        frameStatus: isBusCollapsed ? 'ERROR_BUS_OFF' : 'VALID',
        dtcIfFaulted: isBusCollapsed ? 'U0140' : null,
        bitSegments: makeCanSegments('0x2C1', bcmBytes, isBusCollapsed ? '0x0000' : '0x4D8B', isBusCollapsed, isBusCollapsed),
      },
    ];
  }

  if (protocol === 'LIN_BUS') {
    const isLinClamped = effectiveFault === 'LIN_BABBLING_SLAVE_CLAMP';
    const altTargetByte = Math.min(255, Math.max(0, Math.round(vBat * 10)));
    const altFieldDutyPct = rpm > 1000 ? 64 : 48;
    const altRawBytes = [altTargetByte, altFieldDutyPct, 0x01, 0x00];
    const altCrc = computeLinEnhancedChecksum(0x21, altRawBytes);
    const observedAltCrc = isLinClamped ? (altCrc ^ 0xff) & 0xff : altCrc;

    const fanDutyPct = rpm > 1800 ? 85 : 35;
    const fanRawBytes = [fanDutyPct, 0x5A, 0x00, 0x02];
    const fanCrc = computeLinEnhancedChecksum(0x14, fanRawBytes);
    const observedFanCrc = isLinClamped ? (fanCrc ^ 0x55) & 0xff : fanCrc;

    const makeLinSegments = (
      pidHex: string,
      dataHex: string[],
      checksumHex: string,
      faulted: boolean
    ): DecodedProtocolBitSegment[] => [
      {
        fieldKey: 'SYNC_BREAK',
        label: 'Sync Break (14 Dom Bits)',
        hexOrBitValue: '00000000000000',
        startTimeUs: 100,
        endTimeUs: 830,
        startRatio: 0.03,
        endRatio: 0.22,
        isFaulted: faulted,
        semanticTone: 'cyan',
      },
      {
        fieldKey: 'SYNC_0X55',
        label: 'Sync Byte',
        hexOrBitValue: '0x55 (19.2 kbps)',
        startTimeUs: 830,
        endTimeUs: 1350,
        startRatio: 0.22,
        endRatio: 0.36,
        isFaulted: faulted,
        semanticTone: 'amber',
      },
      {
        fieldKey: 'PID',
        label: 'Protected ID (PID)',
        hexOrBitValue: pidHex,
        startTimeUs: 1350,
        endTimeUs: 1870,
        startRatio: 0.36,
        endRatio: 0.50,
        isFaulted: faulted,
        semanticTone: 'amber',
      },
      {
        fieldKey: 'DATA',
        label: 'Slave Response Data (4B)',
        hexOrBitValue: dataHex.join(' '),
        startTimeUs: 1870,
        endTimeUs: 3150,
        startRatio: 0.50,
        endRatio: 0.84,
        isFaulted: faulted,
        semanticTone: faulted ? 'rose' : 'emerald',
      },
      {
        fieldKey: 'CHECKSUM',
        label: 'Enhanced Checksum',
        hexOrBitValue: checksumHex,
        startTimeUs: 3150,
        endTimeUs: 3650,
        startRatio: 0.84,
        endRatio: 0.97,
        isFaulted: faulted,
        semanticTone: faulted ? 'rose' : 'cyan',
      },
    ];

    const altHexBytes = altRawBytes.map((b) => `0x${b.toString(16).toUpperCase().padStart(2, '0')}`);
    const fanHexBytes = fanRawBytes.map((b) => `0x${b.toString(16).toUpperCase().padStart(2, '0')}`);

    return [
      {
        frameId: 'lin-0x21-alt',
        sequenceNumber: 201,
        protocol: 'LIN_BUS',
        timestampUs: 0,
        identifierHex: '0x21 (PID 0x61)',
        ecuNodeName: 'Smart Alternator LIN Regulator Slave',
        frameFormatLabel: 'ISO 17987 LIN 2.2A (19.2 kbps · 12V Single-Wire)',
        dlcOrNibbles: 4,
        dataBytesHex: altHexBytes,
        engineeringDecode: `V_reg=${(altTargetByte / 10).toFixed(1)}V · Exciter Duty=${altFieldDutyPct}% · LoadResp=ACTIVE`,
        crcHex: `0x${observedAltCrc.toString(16).toUpperCase().padStart(2, '0')}`,
        crcValid: !isLinClamped,
        ackState: 'N/A_SINGLE_WIRE',
        frameStatus: isLinClamped ? 'ERROR_CLAMPED' : 'VALID',
        dtcIfFaulted: isLinClamped ? 'U0120-00' : null,
        bitSegments: makeLinSegments(
          '0x21',
          altHexBytes,
          `0x${observedAltCrc.toString(16).toUpperCase().padStart(2, '0')}`,
          isLinClamped
        ),
      },
      {
        frameId: 'lin-0x14-fan',
        sequenceNumber: 202,
        protocol: 'LIN_BUS',
        timestampUs: 4200,
        identifierHex: '0x14 (PID 0xD4)',
        ecuNodeName: 'Brushless Radiator Cooling Fan Module',
        frameFormatLabel: 'ISO 17987 LIN 2.2A (19.2 kbps · 12V Single-Wire)',
        dlcOrNibbles: 4,
        dataBytesHex: fanHexBytes,
        engineeringDecode: `Fan Command=${fanDutyPct}% · ECT=90°C · OverTemp=NORMAL`,
        crcHex: `0x${observedFanCrc.toString(16).toUpperCase().padStart(2, '0')}`,
        crcValid: !isLinClamped,
        ackState: 'N/A_SINGLE_WIRE',
        frameStatus: isLinClamped ? 'ERROR_CLAMPED' : 'VALID',
        dtcIfFaulted: isLinClamped ? 'U1100-87' : null,
        bitSegments: makeLinSegments(
          '0x14',
          fanHexBytes,
          `0x${observedFanCrc.toString(16).toUpperCase().padStart(2, '0')}`,
          isLinClamped
        ),
      },
    ];
  }

  // SENT Protocol (SAE J2716)
  const isSentFaulted = effectiveFault === 'SENT_TICK_CLOCK_DRIFT_CRC_FAULT';
  const ch1Raw12Bit = Math.min(4095, Math.max(0, Math.round((tpsV / 5.0) * 4095)));
  const ch2Raw12Bit = 4095 - ch1Raw12Bit; // Redundant complementary TPS2 / Rail sub-channel

  const n1 = (ch1Raw12Bit >> 8) & 0x0f;
  const n2 = (ch1Raw12Bit >> 4) & 0x0f;
  const n3 = ch1Raw12Bit & 0x0f;
  const n4 = ch2Raw12Bit & 0x0f;
  const n5 = (ch2Raw12Bit >> 4) & 0x0f;
  const n6 = (ch2Raw12Bit >> 8) & 0x0f;
  const dataNibbles = [n1, n2, n3, n4, n5, n6];
  const expectedCrc4 = computeSentJ2716Crc4(dataNibbles);
  const observedCrc4 = isSentFaulted ? (expectedCrc4 ^ 0x07) & 0x0f : expectedCrc4;

  const nibbleHexList = dataNibbles.map((n) => `0x${n.toString(16).toUpperCase()}`);
  const calTicks = isSentFaulted ? 69.5 : 56.0; // SAE J2716 requires 56 ticks ±20%

  const sentSegments: DecodedProtocolBitSegment[] = [
    {
      fieldKey: 'CAL_SYNC',
      label: `Sync/Cal (${calTicks.toFixed(1)} ticks)`,
      hexOrBitValue: `${(calTicks * 3.0).toFixed(0)}µs`,
      startTimeUs: 10,
      endTimeUs: 178,
      startRatio: 0.03,
      endRatio: 0.24,
      isFaulted: isSentFaulted,
      semanticTone: isSentFaulted ? 'rose' : 'cyan',
    },
    {
      fieldKey: 'STATUS_NIBBLE',
      label: 'Status/Slow Nibble',
      hexOrBitValue: isSentFaulted ? '0x9 (DIAG ERR)' : '0x0 (OK)',
      startTimeUs: 178,
      endTimeUs: 220,
      startRatio: 0.24,
      endRatio: 0.32,
      isFaulted: isSentFaulted,
      semanticTone: 'amber',
    },
    {
      fieldKey: 'FAST_CH1',
      label: 'Fast Ch1 (3 Nibbles · 12-bit)',
      hexOrBitValue: `0x${ch1Raw12Bit.toString(16).toUpperCase().padStart(3, '0')}`,
      startTimeUs: 220,
      endTimeUs: 410,
      startRatio: 0.32,
      endRatio: 0.58,
      isFaulted: false,
      semanticTone: 'emerald',
    },
    {
      fieldKey: 'FAST_CH2',
      label: 'Fast Ch2 Complementary (12-bit)',
      hexOrBitValue: `0x${ch2Raw12Bit.toString(16).toUpperCase().padStart(3, '0')}`,
      startTimeUs: 410,
      endTimeUs: 590,
      startRatio: 0.58,
      endRatio: 0.80,
      isFaulted: isSentFaulted,
      semanticTone: 'emerald',
    },
    {
      fieldKey: 'CRC',
      label: '4-bit SAE J2716 CRC',
      hexOrBitValue: `0x${observedCrc4.toString(16).toUpperCase()}`,
      startTimeUs: 590,
      endTimeUs: 655,
      startRatio: 0.80,
      endRatio: 0.90,
      isFaulted: isSentFaulted,
      semanticTone: isSentFaulted ? 'rose' : 'cyan',
    },
    {
      fieldKey: 'PAUSE',
      label: 'Pause Pulse (MPC)',
      hexOrBitValue: '72 ticks',
      startTimeUs: 655,
      endTimeUs: 740,
      startRatio: 0.90,
      endRatio: 0.98,
      isFaulted: false,
      semanticTone: 'slate',
    },
  ];

  return [
    {
      frameId: 'sent-etb-ch1-ch2',
      sequenceNumber: 301,
      protocol: 'SENT_J2716',
      timestampUs: 0,
      identifierHex: 'SENT-ETB1',
      ecuNodeName: 'Electronic Throttle & GDI Pressure Sensor (SAE J2716)',
      frameFormatLabel: 'SAE J2716 SENT (3.0 µs Tick · 6 Data Nibbles + CRC-4)',
      dlcOrNibbles: 6,
      dataBytesHex: nibbleHexList,
      engineeringDecode: `Ch1=${((ch1Raw12Bit / 4095) * 100).toFixed(1)}% (${ch1Raw12Bit}) · Ch2 Inv=${((ch2Raw12Bit / 4095) * 100).toFixed(1)}% · Cal=${calTicks.toFixed(1)}T`,
      crcHex: `0x${observedCrc4.toString(16).toUpperCase()}`,
      crcValid: !isSentFaulted,
      ackState: 'N/A_SINGLE_WIRE',
      frameStatus: isSentFaulted ? 'ERROR_CRC' : 'VALID',
      dtcIfFaulted: isSentFaulted ? 'P0121 / P0191' : null,
      bitSegments: sentSegments,
    },
  ];
}

/**
 * Synthesizes high-resolution oscilloscope physical-layer samples, differential/common-mode math,
 * and pass/fail tolerance mask metrics for CAN-FD, LIN, and SENT networks.
 */
export function synthesizeBusProtocolCapture(params: {
  protocol: AutomotiveBusProtocolId;
  topologyFault: BusNetworkTopologyFaultId;
  triggerMode?: ProtocolSmartTriggerMode;
  sampleCount?: number;
  simTimeSec?: number;
  isPowerOn?: boolean;
  rpm?: number;
  vBat?: number;
  tpsV?: number;
  canHMnaV?: number;
  canLMnaV?: number;
  hasExternalCanFault?: boolean;
}): SynthesizedBusProtocolCapture {
  const {
    protocol,
    topologyFault,
    triggerMode = 'AUTO_SOF',
    sampleCount = 240,
    simTimeSec = 0,
    isPowerOn = true,
    rpm = 850,
    vBat = 12.6,
    tpsV = 0.85,
    canHMnaV = 2.5,
    canLMnaV = 2.5,
    hasExternalCanFault = false,
  } = params;

  const effectiveFault: BusNetworkTopologyFaultId =
    hasExternalCanFault && topologyFault === 'NOMINAL_TOPOLOGY' && protocol === 'CAN_FD'
      ? 'CANH_SHORT_TO_CANL'
      : topologyFault;

  const baseTopologyMeta =
    BUS_NETWORK_TOPOLOGY_CATALOG[effectiveFault] ?? BUS_NETWORK_TOPOLOGY_CATALOG.NOMINAL_TOPOLOGY;

  const topologyMeta: BusNetworkTopologyMeta =
    effectiveFault === 'NOMINAL_TOPOLOGY' && protocol === 'LIN_BUS'
      ? {
          ...baseTopologyMeta,
          label: 'Nominal LIN 2.2A Network (1 kΩ Master Pull-Up · 12V Single-Wire)',
          shortLabel: 'Nominal LIN (1 kΩ)',
          rTerm1Ohm: 1000,
          rTerm2Ohm: null,
          equivalentBusResistanceOhm: 1000.0,
          physicalSymptom:
            'Clean 12V recessive pull-up with crisp <1.2V dominant transitions, valid 0x55 sync byte, and 0% inverted checksum error rate.',
          repairAction:
            'No fault present. Master 1 kΩ pull-up diode network and slave transceivers are operating within ISO 17987 thresholds.',
        }
      : effectiveFault === 'NOMINAL_TOPOLOGY' && protocol === 'SENT_J2716'
      ? {
          ...baseTopologyMeta,
          label: 'Nominal SENT SAE J2716 Sensor Bus (5.0V · 3.0 µs Tick · 10 kΩ Pull-Up)',
          shortLabel: 'Nominal SENT (3.0 µs)',
          rTerm1Ohm: 10000,
          rTerm2Ohm: null,
          equivalentBusResistanceOhm: 10000.0,
          physicalSymptom:
            'Stable 56-tick calibration pulse (168 µs ±2%), crisp 5.0V/0.2V pulse edges, and valid 4-bit SAE J2716 CRC nibble.',
          repairAction:
            'No fault present. 5.00V VREF, sensor ground SGND, and digital SENT nibble timing are within SAE J2716 limits.',
        }
      : baseTopologyMeta;

  const frames = buildDecodedProtocolFrames({
    protocol,
    topologyFault: effectiveFault,
    rpm,
    vBat,
    tpsV,
    isCanFaultExternal: hasExternalCanFault,
  });

  // Select active frame according to smart trigger mode
  let activeFrame = frames[0];
  if (triggerMode === 'ID_0X1A0_ABS') {
    activeFrame = frames.find((f) => f.identifierHex.includes('0x1A0')) ?? frames[0];
  } else if (triggerMode === 'ID_0X21_LIN_ALT') {
    activeFrame = frames.find((f) => f.identifierHex.includes('0x21')) ?? frames[0];
  } else if (triggerMode === 'ERROR_FRAME_OR_NAK') {
    activeFrame = frames.find((f) => !f.crcValid || f.ackState === 'NAK_MISSING') ?? frames[0];
  }

  const windowSpanUs =
    protocol === 'CAN_FD' ? 160 : protocol === 'LIN_BUS' ? 3800 : 760;

  // Deterministic bit pattern for the capture window (32 bit slots across the frame)
  const bitPattern: Array<0 | 1> =
    protocol === 'CAN_FD'
      ? [
          1, 0, // Idle -> SOF (0)
          1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0, // 0x7E8 Arb ID
          0, 1, 0, 1, 0, // FDF, BRS, ESI, DLC
          0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, // Fast BRS Data
          1, 0, 1, 1, 0, 1, 0, // CRC
          0, 1, // ACK slot (0 = dominant ACK) + Delimiter
          1, 1, 1, // EOF
        ]
      : protocol === 'LIN_BUS'
      ? [
          1, 0, 0, 0, 0, 0, 0, 0, 1, // 14-bit Sync Break + Delimiter
          0, 1, 0, 1, 0, 1, 0, 1, 1, // Sync 0x55
          0, 1, 0, 0, 0, 0, 1, 0, 1, // PID 0x21
          0, 1, 1, 1, 1, 1, 1, 0, 1, // Data Byte 1
          0, 0, 1, 0, 1, 1, 0, 1, 1, // Checksum + EOF
        ]
      : [
          // SENT pulse-width modulated falling-edge nibbles (0 = 5t low pulse, 1 = variable high period)
          1, 0, 1, 1, 1, 1, 1, 1, 1, // 56-tick Calibration pulse
          0, 1, 1, 1, // Status nibble
          0, 1, 1, 1, 1, // Data Nibble 1
          0, 1, 1, 1, 1, 1, // Data Nibble 2
          0, 1, 1, 1, // Data Nibble 3
          0, 1, 1, 1, 1, // Data Nibble 4
          0, 1, 1, 1, 1, // Data Nibble 5
          0, 1, 1, 1, // Data Nibble 6
          0, 1, 1, 1, 1, // 4-bit CRC Nibble
          0, 1, 1, 1, 1, 1, 1, // Pause pulse
        ];

  const samples: BusWaveformSamplePoint[] = [];
  let maskViolationCount = 0;
  let commonModeSum = 0;
  let peakRingingOvershootV = 0;
  let minDominantDiffV = Infinity;
  let maxRecessiveDiffV = 0;

  const phaseShiftSlots = triggerMode === 'AUTO_SOF' ? 0 : Math.floor((simTimeSec * 4) % 2);
  const mnaOffsetH = protocol === 'CAN_FD' ? (canHMnaV - 2.5) * 0.25 : 0;
  const mnaOffsetL = protocol === 'CAN_FD' ? (canLMnaV - 2.5) * 0.25 : 0;

  for (let i = 0; i < sampleCount; i++) {
    const ratioX = i / Math.max(1, sampleCount - 1);
    const timeUs = Number((ratioX * windowSpanUs).toFixed(2));

    if (!isPowerOn) {
      samples.push({
        index: i,
        timeUs,
        ratioX,
        ch1Voltage: 0,
        ch2Voltage: 0,
        mathDiffVoltage: 0,
        mathCommonModeVoltage: 0,
        maskUpperV: 0,
        maskLowerV: 0,
        isMaskViolation: false,
        logicBit: 1,
      });
      continue;
    }

    const exactBitPos = ratioX * (bitPattern.length - 1);
    const slotIdx = Math.min(
      bitPattern.length - 1,
      Math.max(0, Math.floor(exactBitPos) + phaseShiftSlots)
    );
    const prevSlotIdx = Math.max(0, slotIdx - 1);
    const slotFrac = exactBitPos - Math.floor(exactBitPos);
    const bitVal = bitPattern[slotIdx] ?? 1;
    const prevBitVal = bitPattern[prevSlotIdx] ?? 1;
    const isTransitionEdge = bitVal !== prevBitVal;

    let ch1V = 2.5;
    let ch2V = 2.5;
    let maskUpperV = 2.35;
    let maskLowerV = -0.25;
    let isMaskViolation = false;

    if (protocol === 'CAN_FD') {
      const isDom = bitVal === 0;
      let baseCanH = (isDom ? 3.5 : 2.5) + mnaOffsetH;
      let baseCanL = (isDom ? 1.5 : 2.5) + mnaOffsetL;

      if (effectiveFault === 'OPEN_ONE_TERMINATOR_120_OHM') {
        // Underdamped transmission-line ringing at bit edges (R_bus = 120Ω instead of 60Ω)
        if (isTransitionEdge) {
          const damp = Math.exp(-slotFrac * 3.1);
          const ring = 0.68 * damp * Math.sin(slotFrac * Math.PI * 5.5);
          baseCanH += isDom ? ring : -ring;
          baseCanL -= isDom ? ring : -ring;
          peakRingingOvershootV = Math.max(peakRingingOvershootV, Math.abs(ring) * 2);
        }
      } else if (effectiveFault === 'OPEN_BOTH_TERMINATORS_FLOATING') {
        // Slow capacitive discharge tail on Dominant -> Recessive transition
        if (!isDom && prevBitVal === 0) {
          const tail = 0.88 * Math.exp(-slotFrac * 1.4);
          baseCanH = 2.5 + tail;
          baseCanL = 2.5 - tail;
        }
      } else if (effectiveFault === 'CANH_SHORT_TO_5V_VREF') {
        baseCanH = isDom ? 4.92 : 4.82;
        baseCanL = isDom ? 1.65 : 2.85;
      } else if (effectiveFault === 'CANL_SHORT_TO_GND') {
        baseCanH = isDom ? 3.35 : 2.15;
        baseCanL = 0.05;
      } else if (effectiveFault === 'CANH_SHORT_TO_CANL') {
        baseCanH = 2.50;
        baseCanL = 2.48;
      }

      ch1V = Number(baseCanH.toFixed(3));
      ch2V = Number(baseCanL.toFixed(3));
      const diffV = ch1V - ch2V;

      // ISO 11898-2 Differential Voltage Mask Envelope
      if (isDom) {
        maskUpperV = 2.45;
        maskLowerV = 1.50;
        if (!isTransitionEdge || slotFrac > 0.25) {
          minDominantDiffV = Math.min(minDominantDiffV, diffV);
        }
      } else {
        maskUpperV = 0.45;
        maskLowerV = -0.25;
        if (!isTransitionEdge || slotFrac > 0.25) {
          maxRecessiveDiffV = Math.max(maxRecessiveDiffV, diffV);
        }
      }
      isMaskViolation =
        diffV > maskUpperV ||
        diffV < maskLowerV ||
        Math.abs((ch1V + ch2V) / 2 - 2.5) > 0.45;
    } else if (protocol === 'LIN_BUS') {
      const isDom = bitVal === 0;
      const nominalHigh = Math.max(11.2, vBat - 0.6);
      const nominalLow = 0.85;
      let linV = isDom ? nominalLow : nominalHigh;

      if (effectiveFault === 'LIN_BABBLING_SLAVE_CLAMP') {
        // Babbling slave clamps bus near 1.15V with weak 2.4V spikes
        linV = isDom ? 0.65 : 1.75 + 0.35 * Math.sin(ratioX * Math.PI * 12);
      } else if (isTransitionEdge) {
        // Normal LIN 20 V/µs controlled slew rate
        linV = isDom
          ? nominalHigh - (nominalHigh - nominalLow) * Math.min(1, slotFrac * 2.5)
          : nominalLow + (nominalHigh - nominalLow) * Math.min(1, slotFrac * 2.5);
      }

      ch1V = Number(linV.toFixed(3));
      ch2V = Number(vBat.toFixed(3)); // CH2 shows KL30 reference supply
      maskUpperV = isDom ? 2.4 : nominalHigh + 0.8;
      maskLowerV = isDom ? 0.2 : nominalHigh * 0.75;
      isMaskViolation =
        !isTransitionEdge && (ch1V > maskUpperV || ch1V < maskLowerV);
      if (isDom) minDominantDiffV = Math.min(minDominantDiffV, nominalHigh - ch1V);
      else maxRecessiveDiffV = Math.max(maxRecessiveDiffV, nominalHigh - ch1V);
    } else {
      // SENT SAE J2716 (5V Digital Pulse Nibble Encoding)
      const isLowPulse = bitVal === 0;
      let sentV = isLowPulse ? 0.15 : 4.88;

      if (effectiveFault === 'SENT_TICK_CLOCK_DRIFT_CRC_FAULT') {
        // Elevated sensor ground offset (0.72V) + degraded high level (4.05V) + RC roll-off
        sentV = isLowPulse
          ? 0.78 + 0.18 * Math.sin(ratioX * Math.PI * 16)
          : 4.02 - 0.45 * Math.exp(-slotFrac * 2.0);
      }

      ch1V = Number(sentV.toFixed(3));
      ch2V = 5.0; // CH2 shows 5.00V VREF reference rail
      maskUpperV = isLowPulse ? 0.55 : 5.25;
      maskLowerV = isLowPulse ? 0.0 : 4.45;
      isMaskViolation = ch1V > maskUpperV || ch1V < maskLowerV;
      if (!isLowPulse) minDominantDiffV = Math.min(minDominantDiffV, ch1V);
      else maxRecessiveDiffV = Math.max(maxRecessiveDiffV, ch1V);
    }

    const mathDiffVoltage = Number((ch1V - ch2V).toFixed(3));
    const mathCommonModeVoltage = Number(((ch1V + ch2V) / 2).toFixed(3));
    commonModeSum += mathCommonModeVoltage;

    if (isMaskViolation) {
      maskViolationCount++;
    }

    samples.push({
      index: i,
      timeUs,
      ratioX,
      ch1Voltage: ch1V,
      ch2Voltage: ch2V,
      mathDiffVoltage,
      mathCommonModeVoltage,
      maskUpperV,
      maskLowerV,
      isMaskViolation,
      logicBit: bitVal,
    });
  }

  const nominalEyeHeightV =
    protocol === 'CAN_FD' ? 2.0 : protocol === 'LIN_BUS' ? 10.8 : 4.7;
  const rawEyeHeight =
    Number.isFinite(minDominantDiffV) && minDominantDiffV > maxRecessiveDiffV
      ? minDominantDiffV - maxRecessiveDiffV
      : 0;
  const eyeHeightV = isPowerOn ? Number(Math.max(0, rawEyeHeight).toFixed(2)) : 0;
  const eyeOpeningPct = isPowerOn
    ? Math.min(100, Math.max(0, Math.round((eyeHeightV / nominalEyeHeightV) * 100)))
    : 0;
  const commonModeAvgV =
    isPowerOn && sampleCount > 0 ? Number((commonModeSum / sampleCount).toFixed(2)) : 0;
  const nominalCommonMode =
    protocol === 'CAN_FD' ? 2.5 : protocol === 'LIN_BUS' ? vBat * 0.72 : 3.9;
  const commonModeDriftV = isPowerOn
    ? Number(Math.abs(commonModeAvgV - nominalCommonMode).toFixed(2))
    : 0;
  const maskPassRatePct = !isPowerOn
    ? 0
    : sampleCount > 0
    ? Number((((sampleCount - maskViolationCount) / sampleCount) * 100).toFixed(1))
    : 100;

  const maskStatus: BusEyeDiagramAndMaskMetrics['maskStatus'] = !isPowerOn
    ? 'STANDBY'
    : maskViolationCount === 0
    ? 'PASS'
    : maskPassRatePct >= 82
    ? 'MARGINAL_RINGING'
    : 'FAIL';

  const baudRateKbps =
    protocol === 'CAN_FD' ? 500 : protocol === 'LIN_BUS' ? 19.2 : 333.3;
  const bitTimeUs =
    protocol === 'CAN_FD' ? 2.0 : protocol === 'LIN_BUS' ? 52.08 : 3.0;

  const triggerLocked =
    isPowerOn &&
    (triggerMode !== 'ERROR_FRAME_OR_NAK' ||
      frames.some((f) => !f.crcValid || f.ackState === 'NAK_MISSING'));

  const triggerDescription = !isPowerOn
    ? 'WAIT TRIG (PSU OFF)'
    : triggerMode === 'ID_0X7E8_ECM'
    ? 'TRIG LOCKED: CAN ID 0x7E8 (ECM Response)'
    : triggerMode === 'ID_0X1A0_ABS'
    ? 'TRIG LOCKED: CAN ID 0x1A0 (ABS Wheel Speed)'
    : triggerMode === 'ID_0X21_LIN_ALT'
    ? 'TRIG LOCKED: LIN PID 0x21 (Smart Alternator)'
    : triggerMode === 'ERROR_FRAME_OR_NAK'
    ? frames.some((f) => !f.crcValid || f.ackState === 'NAK_MISSING')
      ? 'TRIG CAPTURED: CRC / NAK Error Frame'
      : 'ARMED: Waiting for Bus Error / NAK'
    : triggerMode === 'GLITCH_RINGING_MASK'
    ? maskViolationCount > 0
      ? `TRIG CAPTURED: ${maskViolationCount} Mask Violations`
      : 'ARMED: Mask Violation Guard'
    : `TRIG LOCKED: ${protocol} SOF / Sync Edge`;

  const diagnosticVerdict = !isPowerOn
    ? 'Bench power supply is OFF. Energize KL30/KL15 to power bus transceivers.'
    : `${topologyMeta.label} — R_eq = ${topologyMeta.equivalentBusResistanceOhm.toFixed(1)}Ω · Eye Opening ${eyeOpeningPct}% · ${topologyMeta.physicalSymptom}`;

  return {
    protocol,
    topologyFault: effectiveFault,
    topologyMeta,
    windowSpanUs,
    samples,
    frames,
    activeFrame,
    eyeAndMask: {
      eyeHeightV,
      nominalEyeHeightV,
      eyeOpeningPct,
      commonModeAvgV,
      commonModeDriftV,
      peakRingingOvershootV: Number(peakRingingOvershootV.toFixed(2)),
      maskViolationCount,
      totalSampleCount: sampleCount,
      maskPassRatePct,
      maskStatus,
      baudRateKbps,
      bitTimeUs,
    },
    triggerLocked,
    triggerDescription,
    diagnosticVerdict,
  };
}

/**
 * Computes dual-cursor Δt, equivalent frequency, estimated bit count, and CH1 / Math ΔV metrics.
 */
export function computeProtocolCursorMetrics(params: {
  capture: SynthesizedBusProtocolCapture;
  cursorARatio: number; // 0..1
  cursorBRatio: number; // 0..1
}): CursorBitMeasurementSummary {
  const { capture, cursorARatio, cursorBRatio } = params;
  const samples = capture.samples;
  if (samples.length === 0) {
    return {
      cursorAUs: 0,
      cursorBUs: 0,
      deltaTUs: 0,
      equivalentFreqKhz: 0,
      estimatedBitCount: 0,
      inferredBaudKbps: 0,
      ch1AtAV: 0,
      ch1AtBV: 0,
      deltaCh1V: 0,
      mathDiffAtAV: 0,
      mathDiffAtBV: 0,
      deltaMathDiffV: 0,
    };
  }

  const clampRatio = (r: number) => Math.min(1, Math.max(0, r));
  const idxA = Math.round(clampRatio(cursorARatio) * (samples.length - 1));
  const idxB = Math.round(clampRatio(cursorBRatio) * (samples.length - 1));
  const ptA = samples[idxA];
  const ptB = samples[idxB];

  const deltaTUs = Number(Math.abs(ptB.timeUs - ptA.timeUs).toFixed(2));
  const equivalentFreqKhz = deltaTUs > 0.05 ? Number((1000 / deltaTUs).toFixed(2)) : 0;
  const bitTimeUs = Math.max(0.5, capture.eyeAndMask.bitTimeUs);
  const estimatedBitCount = Number((deltaTUs / bitTimeUs).toFixed(1));
  const inferredBaudKbps =
    deltaTUs > 0.05
      ? Number(((Math.max(1, Math.round(estimatedBitCount)) * 1000) / deltaTUs).toFixed(1))
      : 0;

  return {
    cursorAUs: ptA.timeUs,
    cursorBUs: ptB.timeUs,
    deltaTUs,
    equivalentFreqKhz,
    estimatedBitCount,
    inferredBaudKbps,
    ch1AtAV: ptA.ch1Voltage,
    ch1AtBV: ptB.ch1Voltage,
    deltaCh1V: Number((ptB.ch1Voltage - ptA.ch1Voltage).toFixed(2)),
    mathDiffAtAV: ptA.mathDiffVoltage,
    mathDiffAtBV: ptB.mathDiffVoltage,
    deltaMathDiffV: Number((ptB.mathDiffVoltage - ptA.mathDiffVoltage).toFixed(2)),
  };
}
