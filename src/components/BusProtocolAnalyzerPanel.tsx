/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  GitCompare,
  Network,
  Pause,
  Play,
  Radio,
  Ruler,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import {
  AutomotiveBusProtocolId,
  BUS_NETWORK_TOPOLOGY_CATALOG,
  BusNetworkTopologyFaultId,
  ProtocolSmartTriggerMode,
  ScopeMathChannelMode,
  computeProtocolCursorMetrics,
  synthesizeBusProtocolCapture,
} from '../simulation/signals/AutomotiveBusProtocolEngine';
import { recordSessionInteraction } from '../services/sessionAuditReportService';

export interface BusProtocolAnalyzerPanelProps {
  isPowerOn: boolean;
  hasCanFault: boolean;
  rpm: number;
  nodeVoltages: Record<string, number>;
  compact?: boolean;
}

const PROTOCOL_TABS: Array<{
  id: AutomotiveBusProtocolId;
  label: string;
  specLabel: string;
  defaultFault: BusNetworkTopologyFaultId;
}> = [
  {
    id: 'CAN_FD',
    label: 'CAN 2.0B / CAN-FD',
    specLabel: 'ISO 11898-2 · 500 kbps / 2 Mbps BRS · 60Ω Diff',
    defaultFault: 'NOMINAL_TOPOLOGY',
  },
  {
    id: 'LIN_BUS',
    label: 'LIN Bus 2.2A',
    specLabel: 'ISO 17987 · 19.2 kbps Single-Wire 12V Serial',
    defaultFault: 'NOMINAL_TOPOLOGY',
  },
  {
    id: 'SENT_J2716',
    label: 'SENT Sensor Bus',
    specLabel: 'SAE J2716 · 3.0 µs Tick Nibble Pulse Encoding',
    defaultFault: 'NOMINAL_TOPOLOGY',
  },
];

const TOPOLOGY_FAULT_OPTIONS: Array<{
  id: BusNetworkTopologyFaultId;
  shortLabel: string;
  protocols: AutomotiveBusProtocolId[];
}> = [
  {
    id: 'NOMINAL_TOPOLOGY',
    shortLabel: 'Nominal 60Ω (120Ω ∥ 120Ω)',
    protocols: ['CAN_FD', 'LIN_BUS', 'SENT_J2716'],
  },
  {
    id: 'OPEN_ONE_TERMINATOR_120_OHM',
    shortLabel: 'Open 1×120Ω Terminator (120Ω Ringing)',
    protocols: ['CAN_FD'],
  },
  {
    id: 'OPEN_BOTH_TERMINATORS_FLOATING',
    shortLabel: 'Both 120Ω Open (>10kΩ RC Tail)',
    protocols: ['CAN_FD'],
  },
  {
    id: 'CANH_SHORT_TO_5V_VREF',
    shortLabel: 'CAN_H Short to 5.0V VREF',
    protocols: ['CAN_FD'],
  },
  {
    id: 'CANL_SHORT_TO_GND',
    shortLabel: 'CAN_L Short to GND (KL31)',
    protocols: ['CAN_FD'],
  },
  {
    id: 'CANH_SHORT_TO_CANL',
    shortLabel: 'CAN_H ↔ CAN_L Pinch Short (0.8Ω)',
    protocols: ['CAN_FD'],
  },
  {
    id: 'LIN_BABBLING_SLAVE_CLAMP',
    shortLabel: 'LIN Babbling Slave Ground Clamp (~1.1V)',
    protocols: ['LIN_BUS'],
  },
  {
    id: 'SENT_TICK_CLOCK_DRIFT_CRC_FAULT',
    shortLabel: 'SENT +24% Tick Drift & CRC-4 Fault',
    protocols: ['SENT_J2716'],
  },
];

export const BusProtocolAnalyzerPanel: React.FC<BusProtocolAnalyzerPanelProps> = React.memo(({
  isPowerOn,
  hasCanFault,
  rpm,
  nodeVoltages,
  compact = false,
}) => {
  const [protocol, setProtocol] = useState<AutomotiveBusProtocolId>('CAN_FD');
  const [topologyFault, setTopologyFault] = useState<BusNetworkTopologyFaultId>('NOMINAL_TOPOLOGY');
  const [mathMode, setMathMode] = useState<ScopeMathChannelMode>('DIFF_CH1_MINUS_CH2');
  const [showPassFailMask, setShowPassFailMask] = useState<boolean>(true);
  const [showCursors, setShowCursors] = useState<boolean>(true);
  const [cursorARatio, setCursorARatio] = useState<number>(0.12);
  const [cursorBRatio, setCursorBRatio] = useState<number>(0.40);
  const [triggerMode, setTriggerMode] = useState<ProtocolSmartTriggerMode>('AUTO_SOF');
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [highlightedSegmentKey, setHighlightedSegmentKey] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState<boolean>(true);
  const [isSignalGenPreview, setIsSignalGenPreview] = useState<boolean>(false);

  const effectiveSignalActive = isPowerOn || isSignalGenPreview;
  const vBat = isPowerOn ? (nodeVoltages['ecu-pin-3'] ?? 12.6) : 13.8;
  const tpsV = isPowerOn ? (nodeVoltages['ecu-pin-7'] ?? 0.85) : 1.45;
  const canHMnaV = isPowerOn ? (nodeVoltages['ecu-pin-13'] ?? 2.5) : 2.5;
  const canLMnaV = isPowerOn ? (nodeVoltages['ecu-pin-14'] ?? 2.5) : 2.5;

  const availableTopologies = useMemo(
    () =>
      TOPOLOGY_FAULT_OPTIONS.filter((opt) => opt.protocols.includes(protocol)),
    [protocol]
  );

  const handleSelectProtocol = (nextProto: AutomotiveBusProtocolId) => {
    setProtocol(nextProto);
    const validForNext = TOPOLOGY_FAULT_OPTIONS.some(
      (opt) => opt.id === topologyFault && opt.protocols.includes(nextProto)
    );
    if (!validForNext) {
      setTopologyFault('NOMINAL_TOPOLOGY');
    }
    setSelectedFrameId(null);
    setHighlightedSegmentKey(null);
    recordSessionInteraction({
      category: 'TAB_SWITCH',
      targetLabel: nextProto,
      actionSummary: `Switched Protocol Analyzer to ${nextProto}`,
      workspaceTab: 'OSCILLOSCOPE',
    });
  };

  const handleSelectTopologyFault = (nextFault: BusNetworkTopologyFaultId) => {
    setTopologyFault(nextFault);
    recordSessionInteraction({
      category: 'FAULT_ACTION',
      targetLabel: nextFault,
      actionSummary: `Injected Network Topology Fault: ${BUS_NETWORK_TOPOLOGY_CATALOG[nextFault].shortLabel}`,
      workspaceTab: 'OSCILLOSCOPE',
    });
  };

  const capture = useMemo(
    () =>
      synthesizeBusProtocolCapture({
        protocol,
        topologyFault,
        triggerMode,
        sampleCount: 240,
        simTimeSec: 0,
        isPowerOn: effectiveSignalActive,
        rpm: isPowerOn ? rpm : Math.max(850, rpm),
        vBat,
        tpsV,
        canHMnaV,
        canLMnaV,
        hasExternalCanFault: hasCanFault,
      }),
    [
      protocol,
      topologyFault,
      triggerMode,
      effectiveSignalActive,
      isPowerOn,
      rpm,
      vBat,
      tpsV,
      canHMnaV,
      canLMnaV,
      hasCanFault,
    ]
  );

  const inspectedFrame = useMemo(() => {
    if (!selectedFrameId) return capture.activeFrame;
    return capture.frames.find((f) => f.frameId === selectedFrameId) ?? capture.activeFrame;
  }, [capture, selectedFrameId]);

  const cursorMetrics = useMemo(
    () =>
      computeProtocolCursorMetrics({
        capture,
        cursorARatio,
        cursorBRatio,
      }),
    [capture, cursorARatio, cursorBRatio]
  );

  // SVG Waveform & Bit-Ribbon coordinates
  const svgW = 840;
  const svgH = compact ? 185 : 220;
  const padTop = 18;
  const padBot = 24;
  const plotH = svgH - padTop - padBot;

  const yMaxV = protocol === 'LIN_BUS' ? 14.0 : 5.5;
  const yMinV = protocol === 'CAN_FD' ? -0.5 : -0.4;
  const projectY = (v: number) => {
    const norm = (v - yMinV) / Math.max(0.1, yMaxV - yMinV);
    return padTop + (1 - Math.min(1.08, Math.max(-0.08, norm))) * plotH;
  };

  const ch1Points = useMemo(
    () =>
      capture.samples
        .map((s) => `${(s.ratioX * svgW).toFixed(1)},${projectY(s.ch1Voltage).toFixed(1)}`)
        .join(' '),
    [capture.samples, svgW, plotH, yMinV, yMaxV]
  );

  const ch2Points = useMemo(
    () =>
      capture.samples
        .map((s) => `${(s.ratioX * svgW).toFixed(1)},${projectY(s.ch2Voltage).toFixed(1)}`)
        .join(' '),
    [capture.samples, svgW, plotH, yMinV, yMaxV]
  );

  const mathPoints = useMemo(() => {
    if (mathMode === 'OFF') return '';
    return capture.samples
      .map((s) => {
        const val =
          mathMode === 'DIFF_CH1_MINUS_CH2'
            ? s.mathDiffVoltage
            : s.mathCommonModeVoltage;
        return `${(s.ratioX * svgW).toFixed(1)},${projectY(val).toFixed(1)}`;
      })
      .join(' ');
  }, [capture.samples, mathMode, svgW, plotH, yMinV, yMaxV]);

  const maskUpperPoints = useMemo(
    () =>
      capture.samples
        .map((s) => `${(s.ratioX * svgW).toFixed(1)},${projectY(s.maskUpperV).toFixed(1)}`)
        .join(' '),
    [capture.samples, svgW, plotH, yMinV, yMaxV]
  );

  const maskLowerPoints = useMemo(
    () =>
      capture.samples
        .map((s) => `${(s.ratioX * svgW).toFixed(1)},${projectY(s.maskLowerV).toFixed(1)}`)
        .join(' '),
    [capture.samples, svgW, plotH, yMinV, yMaxV]
  );

  const highlightedSegment = useMemo(
    () =>
      inspectedFrame.bitSegments.find((seg) => seg.fieldKey === highlightedSegmentKey) ?? null,
    [inspectedFrame, highlightedSegmentKey]
  );

  const maskStatusBadge =
    capture.eyeAndMask.maskStatus === 'STANDBY'
      ? {
          label: '● STANDBY (PSU OFF — NO SIGNAL)',
          cls: 'text-slate-300 border-slate-600 bg-slate-900/90',
        }
      : capture.eyeAndMask.maskStatus === 'PASS'
      ? {
          label: '● MASK PASS (ISO/SAE COMPLIANT)',
          cls: 'text-emerald-300 border-emerald-500/50 bg-emerald-950/60',
        }
      : capture.eyeAndMask.maskStatus === 'MARGINAL_RINGING'
      ? {
          label: '▲ MARGINAL (EDGE RINGING)',
          cls: 'text-amber-300 border-amber-500/50 bg-amber-950/60',
        }
      : {
          label: '✖ MASK FAIL (EYE COLLAPSED)',
          cls: 'text-rose-300 border-rose-500/60 bg-rose-950/70',
        };

  return (
    <section
      aria-label="CAN-FD, LIN, and SENT Bus Protocol Decoder and Network Topology Fault Simulator"
      data-testid="bus-protocol-analyzer-panel"
      className="hud-panel oem-instrument-card rounded-lg border border-slate-800 bg-[#0b0e17] p-3 text-slate-100 flex flex-col gap-3 font-mono"
    >
      {/* Top Instrument Header Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Network className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <h3 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-slate-100">
            Multiplexed Bus Protocol Decoder &amp; Network Topology Lab
          </h3>
          <span className="text-[10px] text-slate-400">
            CAN-FD (ISO 11898-2) · LIN 2.2A (ISO 17987) · SENT (SAE J2716)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {!isPowerOn && (
            <button
              type="button"
              data-testid="toggle-protocol-signal-gen-btn"
              aria-pressed={isSignalGenPreview}
              onClick={() => {
                setIsSignalGenPreview((prev) => !prev);
                recordSessionInteraction({
                  category: 'CLICK',
                  targetLabel: protocol,
                  actionSummary: `${!isSignalGenPreview ? 'Enabled' : 'Disabled'} Synthetic Bus Signal Generator Preview (Bench PSU OFF)`,
                  workspaceTab: 'OSCILLOSCOPE',
                });
              }}
              className={`px-2 py-1 text-[10px] font-bold rounded-[2px] border flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                isSignalGenPreview
                  ? 'bg-amber-950/85 border-amber-400 text-amber-200'
                  : 'bg-cyan-950/75 border-cyan-500/70 text-cyan-200 hover:bg-cyan-900/70'
              }`}
              title="Preview synthetic ISO/SAE serial bus waveforms without energizing the virtual bench power supply"
            >
              <Radio className="w-3 h-3" />
              <span>
                {isSignalGenPreview ? 'SYNTHETIC GEN: ON (PSU OFF)' : 'PREVIEW SIGNAL GEN'}
              </span>
            </button>
          )}
          <span
            data-testid="protocol-mask-status-badge"
            className={`px-2 py-0.5 text-[10px] font-bold rounded-[2px] border ${maskStatusBadge.cls}`}
          >
            {maskStatusBadge.label}
          </span>
          <button
            type="button"
            onClick={() => setIsRunning((prev) => !prev)}
            className={`px-2.5 py-1 text-[10px] font-bold rounded-[2px] border flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              isRunning
                ? 'hw-btn-green text-emerald-300'
                : 'hw-btn-amber text-amber-300'
            }`}
          >
            {isRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isRunning ? 'LIVE CAPTURE' : 'SINGLE HOLD'}</span>
          </button>
        </div>
      </div>

      {/* Row 1: Protocol Selector + Network Topology Physical Fault Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* Left: Protocol Selection Tabs */}
        <div className="lg:col-span-5 rounded-[3px] border border-slate-800 bg-[#111827] p-2 flex flex-col gap-1.5">
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
            1. Select Automotive Serial Bus Protocol
          </div>
          <div
            role="group"
            aria-label="Bus Protocol Selector"
            className="grid grid-cols-3 gap-1.5"
          >
            {PROTOCOL_TABS.map((tab) => {
              const active = protocol === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`protocol-tab-${tab.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectProtocol(tab.id)}
                  className={`px-2 py-1.5 rounded-[2px] border text-left transition cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-400 text-cyan-200 font-bold'
                      : 'bg-[#0b0e17] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-[10px] whitespace-nowrap truncate">{tab.label}</div>
                  <div className="text-[8.5px] text-slate-400 truncate mt-0.5">{tab.specLabel}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Network Topology & Terminating Resistor Fault Simulator */}
        <div className="lg:col-span-7 rounded-[3px] border border-slate-800 bg-[#111827] p-2 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-amber-300">
              2. Network Topology &amp; Physical-Layer Fault Simulator
            </span>
            <span
              data-testid="bus-equivalent-resistance-readout"
              className="text-[10px] font-mono tabular-nums text-cyan-300"
            >
              R_bus(eq) ={' '}
              <strong>
                {capture.topologyMeta.equivalentBusResistanceOhm >= 1000
                  ? `${(capture.topologyMeta.equivalentBusResistanceOhm / 1000).toFixed(1)} kΩ`
                  : `${capture.topologyMeta.equivalentBusResistanceOhm.toFixed(1)} Ω`}
              </strong>{' '}
              · Γ = {capture.topologyMeta.reflectionCoefficientGamma.toFixed(2)}
              {capture.topologyMeta.associatedDtc !== 'NONE'
                ? ` · DTC ${capture.topologyMeta.associatedDtc}`
                : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {availableTopologies.map((opt) => {
              const isSelected = capture.topologyFault === opt.id;
              const isFaultOption = opt.id !== 'NOMINAL_TOPOLOGY';
              const buttonLabel =
                opt.id === 'NOMINAL_TOPOLOGY'
                  ? protocol === 'LIN_BUS'
                    ? 'Nominal LIN 12V (1 kΩ Pull-Up)'
                    : protocol === 'SENT_J2716'
                    ? 'Nominal SENT 5V (3.0 µs Tick)'
                    : opt.shortLabel
                  : opt.shortLabel;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`topology-fault-btn-${opt.id}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectTopologyFault(opt.id)}
                  className={`px-2 py-1 rounded-[2px] border text-[10px] cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? isFaultOption
                        ? 'bg-rose-950/90 border-rose-500 text-rose-200 font-bold'
                        : 'bg-emerald-950/80 border-emerald-500 text-emerald-200 font-bold'
                      : 'bg-[#0b0e17] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {buttonLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: DSO Pro Enhancements Toolbar (Math Channel, Pass/Fail Mask, Dual Cursors, Smart Trigger) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-slate-800 bg-[#0f1420] px-2.5 py-1.5 text-[10px]">
        {/* Math Channel Selector */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-slate-400 font-bold uppercase">MATH CH:</span>
          {(
            [
              { id: 'DIFF_CH1_MINUS_CH2', label: 'CH1 − CH2 (V_diff)' },
              { id: 'COMMON_MODE_AVG', label: '(CH1 + CH2)/2 (V_CM EMI)' },
              { id: 'OFF', label: 'Math Off' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`scope-math-btn-${m.id}`}
              aria-pressed={mathMode === m.id}
              onClick={() => setMathMode(m.id)}
              className={`px-2 py-0.5 rounded-[2px] border transition cursor-pointer whitespace-nowrap ${
                mathMode === m.id
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-bold'
                  : 'bg-[#0b0e17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Mask & Cursor Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="toggle-pass-fail-mask-btn"
            aria-pressed={showPassFailMask}
            onClick={() => setShowPassFailMask((prev) => !prev)}
            className={`px-2 py-0.5 rounded-[2px] border flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
              showPassFailMask
                ? 'bg-emerald-950/75 border-emerald-500/60 text-emerald-300 font-bold'
                : 'bg-[#0b0e17] border-slate-800 text-slate-400'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>
              Eye Mask (
              {capture.eyeAndMask.maskStatus === 'STANDBY'
                ? 'STANDBY'
                : `${capture.eyeAndMask.maskPassRatePct}%`}
              )
            </span>
          </button>

          <button
            type="button"
            data-testid="toggle-protocol-cursors-btn"
            aria-pressed={showCursors}
            onClick={() => setShowCursors((prev) => !prev)}
            className={`px-2 py-0.5 rounded-[2px] border flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
              showCursors
                ? 'bg-amber-950/75 border-amber-500/60 text-amber-300 font-bold'
                : 'bg-[#0b0e17] border-slate-800 text-slate-400'
            }`}
          >
            <Ruler className="w-3 h-3" />
            <span>A/B Bit Cursors</span>
          </button>

          {/* Protocol Smart Trigger */}
          <label className="flex items-center gap-1 text-slate-300">
            <Zap className="w-3 h-3 text-cyan-400" />
            <span className="text-slate-400 uppercase font-bold">TRIG:</span>
            <select
              aria-label="Protocol Smart Trigger Mode"
              data-testid="protocol-smart-trigger-select"
              value={triggerMode}
              onChange={(e) => setTriggerMode(e.target.value as ProtocolSmartTriggerMode)}
              className="bg-[#0b0e17] border border-slate-700 rounded-[2px] px-1.5 py-0.5 text-[10px] text-cyan-200 cursor-pointer"
            >
              <option value="AUTO_SOF">SOF / Sync Edge</option>
              <option value="ID_0X7E8_ECM">Arb ID 0x7E8 (ECM)</option>
              <option value="ID_0X1A0_ABS">Arb ID 0x1A0 (ABS)</option>
              <option value="ID_0X21_LIN_ALT">LIN PID 0x21 (Alternator)</option>
              <option value="ERROR_FRAME_OR_NAK">CRC Error / NAK Slot</option>
              <option value="GLITCH_RINGING_MASK">Mask Violation Glitch</option>
            </select>
          </label>
        </div>
      </div>

      {/* Row 3: High-Precision Oscilloscope Canvas + Synchronized Bit-Field Decode Ribbon */}
      <div className="rounded-[3px] border border-slate-800 bg-[#05080d] p-2 flex flex-col gap-1.5">
        {/* Trace Legend & Live Trigger Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-amber-300 font-bold">
              CH1: {protocol === 'CAN_FD' ? 'CAN_H (Pin 13)' : protocol === 'LIN_BUS' ? 'LIN Bus (12V)' : 'SENT Fast Nibble (5V)'}
            </span>
            <span className="text-emerald-400 font-bold">
              CH2: {protocol === 'CAN_FD' ? 'CAN_L (Pin 14)' : protocol === 'LIN_BUS' ? 'KL30 Ref' : '5.0V VREF'}
            </span>
            {mathMode !== 'OFF' && (
              <span className="text-cyan-300 font-bold">
                MATH:{' '}
                {mathMode === 'DIFF_CH1_MINUS_CH2'
                  ? 'V_diff = CH1 − CH2'
                  : 'V_CM = (CH1 + CH2)/2'}
              </span>
            )}
            {showPassFailMask && (
              <span className="text-slate-400">
                Mask Violations: <strong className={capture.eyeAndMask.maskViolationCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>{capture.eyeAndMask.maskViolationCount}</strong>/{capture.eyeAndMask.totalSampleCount}
              </span>
            )}
          </div>
          <span className="text-cyan-300 font-semibold">
            {capture.triggerDescription} · Window: {capture.windowSpanUs} µs
          </span>
        </div>

        {/* SVG Waveform Plot with Tolerance Mask, Math Trace, and Dual Cursors */}
        <div className="relative w-full overflow-hidden rounded-[2px] border border-slate-800/90 bg-[#03060a]">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            preserveAspectRatio="none"
            className="w-full h-[185px] sm:h-[215px] block"
            role="img"
            aria-label={`Physical waveform and differential math trace for ${protocol}`}
          >
            {/* 10x6 Calibrated Reticle Grid */}
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((col) => (
              <line
                key={`gx-${col}`}
                x1={(col / 10) * svgW}
                y1={0}
                x2={(col / 10) * svgW}
                y2={svgH}
                stroke="#0d1a24"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {[1, 2, 3, 4, 5].map((row) => (
              <line
                key={`gy-${row}`}
                x1={0}
                y1={(row / 6) * svgH}
                x2={svgW}
                y2={(row / 6) * svgH}
                stroke="#0d1a24"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {/* Highlighted Bit Segment Time Window Shading */}
            {highlightedSegment && (
              <rect
                x={highlightedSegment.startRatio * svgW}
                y={0}
                width={Math.max(4, (highlightedSegment.endRatio - highlightedSegment.startRatio) * svgW)}
                height={svgH}
                fill="rgba(6, 182, 212, 0.16)"
                stroke="#06b6d4"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
            )}

            {/* Parametric Pass/Fail Tolerance Mask Envelope */}
            {showPassFailMask && effectiveSignalActive && (
              <>
                <polyline
                  fill="none"
                  stroke="rgba(16, 185, 129, 0.45)"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                  points={maskUpperPoints}
                />
                <polyline
                  fill="none"
                  stroke="rgba(16, 185, 129, 0.45)"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                  points={maskLowerPoints}
                />
                {/* Highlight sample points that violate the tolerance mask */}
                {capture.samples
                  .filter((s) => s.isMaskViolation && s.index % 3 === 0)
                  .map((s) => (
                    <circle
                      key={`viol-${s.index}`}
                      cx={s.ratioX * svgW}
                      cy={projectY(
                        protocol === 'CAN_FD' ? s.mathDiffVoltage : s.ch1Voltage
                      )}
                      r={3}
                      fill="#f43f5e"
                    />
                  ))}
              </>
            )}

            {/* CH2 Trace (CAN_L / Reference) */}
            <polyline
              fill="none"
              stroke="#4ade80"
              strokeWidth={1.6}
              vectorEffect="non-scaling-stroke"
              points={ch2Points}
            />

            {/* CH1 Trace (CAN_H / LIN / SENT) */}
            <polyline
              fill="none"
              stroke="#f59e0b"
              strokeWidth={1.85}
              vectorEffect="non-scaling-stroke"
              points={ch1Points}
            />

            {/* MATH Channel Trace (Differential CH1-CH2 or Common-Mode Avg) */}
            {mathMode !== 'OFF' && (
              <polyline
                fill="none"
                stroke="#06b6d4"
                strokeWidth={1.8}
                strokeDasharray={mathMode === 'COMMON_MODE_AVG' ? '5 3' : undefined}
                vectorEffect="non-scaling-stroke"
                points={mathPoints}
              />
            )}

            {/* Dual Interactive Cursors A & B */}
            {showCursors && (
              <>
                <line
                  x1={cursorARatio * svgW}
                  y1={0}
                  x2={cursorARatio * svgW}
                  y2={svgH}
                  stroke="#fbbf24"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={cursorBRatio * svgW}
                  y1={0}
                  x2={cursorBRatio * svgW}
                  y2={svgH}
                  stroke="#38bdf8"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}
          </svg>

          {!effectiveSignalActive && (
            <div
              data-testid="protocol-psu-standby-overlay"
              className="absolute inset-0 flex items-center justify-center bg-[#03060a]/75 px-4 text-center"
            >
              <div className="max-w-lg rounded-[3px] border border-slate-700 bg-[#0b101b]/95 px-4 py-2.5 shadow-lg">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Bench PSU Standby (0.00 V) — Transceivers Unpowered
                </div>
                <p className="text-[10px] text-slate-300 mt-1">
                  Energize the Bench Power Supply (KL30/KL15) in Bench Lab for live MNA bus telemetry, or launch the offline Synthetic Signal Generator to inspect ISO/SAE waveforms &amp; physical-layer faults while bench power remains safely OFF.
                </p>
                <button
                  type="button"
                  data-testid="overlay-enable-signal-gen-btn"
                  onClick={() => setIsSignalGenPreview(true)}
                  className="mt-2 px-3 py-1 rounded-[2px] border border-cyan-400 bg-cyan-500/20 text-cyan-200 text-[10px] font-bold hover:bg-cyan-500/30 cursor-pointer"
                >
                  Launch Synthetic ISO/SAE Signal Generator Preview (PSU Stays OFF)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Synchronized Protocol Bit-Field Decode Ribbon */}
        <div
          aria-label="Synchronized Protocol Frame Bit-Field Ribbon"
          data-testid="protocol-bit-field-ribbon"
          className="flex flex-col gap-1 pt-0.5"
        >
          <div className="flex items-center justify-between text-[9px] text-slate-400">
            <span>
              DECODED BIT-FIELD RIBBON · <strong>{inspectedFrame.identifierHex}</strong> ({inspectedFrame.ecuNodeName})
            </span>
            <span>Click any bit field to highlight its physical waveform segment</span>
          </div>
          <div className="flex w-full items-stretch gap-0.5 overflow-x-auto pb-0.5">
            {inspectedFrame.bitSegments.map((seg) => {
              const widthPct = Math.max(8, (seg.endRatio - seg.startRatio) * 100);
              const isSelected = highlightedSegmentKey === seg.fieldKey;
              const toneCls = seg.isFaulted
                ? 'border-rose-500/80 bg-rose-950/80 text-rose-200'
                : seg.semanticTone === 'amber'
                ? 'border-amber-500/60 bg-amber-950/50 text-amber-200'
                : seg.semanticTone === 'emerald'
                ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-200'
                : seg.semanticTone === 'cyan'
                ? 'border-cyan-500/60 bg-cyan-950/50 text-cyan-200'
                : 'border-slate-700 bg-slate-900/80 text-slate-300';

              return (
                <button
                  key={seg.fieldKey}
                  type="button"
                  data-testid={`bit-ribbon-seg-${seg.fieldKey}`}
                  onClick={() =>
                    setHighlightedSegmentKey((prev) =>
                      prev === seg.fieldKey ? null : seg.fieldKey
                    )
                  }
                  style={{ width: `${widthPct}%` }}
                  className={`min-w-[82px] rounded-[2px] border px-1.5 py-1 text-left cursor-pointer ${toneCls} ${
                    isSelected ? 'ring-1 ring-cyan-300' : ''
                  }`}
                >
                  <div className="text-[8.5px] font-bold uppercase tracking-wider truncate">
                    {seg.label}
                  </div>
                  <div className="text-[10px] font-mono font-bold tabular-nums truncate mt-0.5">
                    {seg.hexOrBitValue}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 4: Dual Cursor Bit-Timing Bar (when A/B Cursors enabled) */}
      {showCursors && (
        <div
          data-testid="protocol-cursor-metrics-bar"
          className="rounded-[3px] border border-slate-800 bg-[#111827] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px] tabular-nums"
        >
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-amber-300 font-bold">
              <span>Cursor A: {cursorMetrics.cursorAUs.toFixed(1)} µs</span>
              <input
                type="range"
                aria-label="Protocol Cursor A Position"
                min={0.02}
                max={0.95}
                step={0.01}
                value={cursorARatio}
                onChange={(e) => setCursorARatio(Number(e.target.value))}
                className="w-20 accent-amber-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center gap-1.5 text-sky-300 font-bold">
              <span>Cursor B: {cursorMetrics.cursorBUs.toFixed(1)} µs</span>
              <input
                type="range"
                aria-label="Protocol Cursor B Position"
                min={0.05}
                max={0.98}
                step={0.01}
                value={cursorBRatio}
                onChange={(e) => setCursorBRatio(Number(e.target.value))}
                className="w-20 accent-sky-400 cursor-pointer"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-200">
            <span>
              Δt = <strong className="text-cyan-300">{cursorMetrics.deltaTUs.toFixed(1)} µs</strong>
            </span>
            <span>·</span>
            <span>
              1/Δt = <strong>{cursorMetrics.equivalentFreqKhz.toFixed(1)} kHz</strong>
            </span>
            <span>·</span>
            <span>
              Span: <strong className="text-amber-300">{cursorMetrics.estimatedBitCount} bits</strong> (@ {capture.eyeAndMask.bitTimeUs} µs/bit)
            </span>
            <span>·</span>
            <span>
              ΔV(Math) = <strong className="text-emerald-300">{cursorMetrics.deltaMathDiffV >= 0 ? '+' : ''}{cursorMetrics.deltaMathDiffV.toFixed(2)} V</strong>
            </span>
          </div>
        </div>
      )}

      {/* Row 5: 4-Column Physical-Layer Eye-Diagram & Termination Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] tabular-nums">
        <div className="rounded-[2px] border border-slate-800 bg-[#111827] px-2.5 py-2">
          <div className="text-[9px] text-slate-400 uppercase">Eye Opening / V_diff</div>
          <div className="text-base font-bold text-emerald-400 mt-0.5">
            {capture.eyeAndMask.eyeHeightV.toFixed(2)} V{' '}
            <span className="text-xs text-slate-400">
              ({capture.eyeAndMask.eyeOpeningPct}%)
            </span>
          </div>
          <div className="text-[9px] text-slate-400 mt-0.5">
            Nominal: {capture.eyeAndMask.nominalEyeHeightV.toFixed(2)} V
          </div>
        </div>

        <div className="rounded-[2px] border border-slate-800 bg-[#111827] px-2.5 py-2">
          <div className="text-[9px] text-slate-400 uppercase">Common-Mode V_CM</div>
          <div
            className={`text-base font-bold mt-0.5 ${
              capture.eyeAndMask.commonModeDriftV > 0.45 ? 'text-rose-400' : 'text-cyan-300'
            }`}
          >
            {capture.eyeAndMask.commonModeAvgV.toFixed(2)} V
          </div>
          <div className="text-[9px] text-slate-400 mt-0.5">
            Drift: {capture.eyeAndMask.commonModeDriftV >= 0 ? '+' : ''}
            {capture.eyeAndMask.commonModeDriftV.toFixed(2)} V
          </div>
        </div>

        <div className="rounded-[2px] border border-slate-800 bg-[#111827] px-2.5 py-2">
          <div className="text-[9px] text-slate-400 uppercase">Termination R_bus(eq)</div>
          <div
            className={`text-base font-bold mt-0.5 ${
              protocol === 'CAN_FD' &&
              Math.abs(capture.topologyMeta.equivalentBusResistanceOhm - 60) > 10
                ? 'text-amber-300'
                : 'text-emerald-400'
            }`}
          >
            {capture.topologyMeta.equivalentBusResistanceOhm >= 1000
              ? `${(capture.topologyMeta.equivalentBusResistanceOhm / 1000).toFixed(1)} kΩ`
              : `${capture.topologyMeta.equivalentBusResistanceOhm.toFixed(1)} Ω`}
          </div>
          <div className="text-[9px] text-slate-400 mt-0.5">
            R1={capture.topologyMeta.rTerm1Ohm ? `${capture.topologyMeta.rTerm1Ohm}Ω` : 'OPEN'} · R2=
            {capture.topologyMeta.rTerm2Ohm ? `${capture.topologyMeta.rTerm2Ohm}Ω` : 'OPEN'}
          </div>
        </div>

        <div className="rounded-[2px] border border-slate-800 bg-[#111827] px-2.5 py-2">
          <div className="text-[9px] text-slate-400 uppercase">Edge Ringing / Mask</div>
          <div
            className={`text-base font-bold mt-0.5 ${
              capture.eyeAndMask.maskViolationCount > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {capture.eyeAndMask.peakRingingOvershootV.toFixed(2)} Vpp
          </div>
          <div className="text-[9px] text-slate-400 mt-0.5">
            Pass Rate: {capture.eyeAndMask.maskPassRatePct}%
          </div>
        </div>
      </div>

      {/* Row 6: Deep Buffer Decoded Protocol Frame Table */}
      <div className="rounded-[3px] border border-slate-800 bg-[#111827] p-2 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <span className="font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span>Deep Buffer Decoded Packet Table (Click Frame to Synchronize Bit-Ribbon)</span>
          </span>
          <span className="text-slate-400 tabular-nums">
            {capture.frames.length} Frames Captured · Active: {inspectedFrame.identifierHex}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table
            aria-label="Decoded Automotive Bus Frames"
            data-testid="decoded-protocol-frame-table"
            className="w-full text-left border-collapse text-[10px] font-mono tabular-nums"
          >
            <thead>
              <tr className="border-b border-slate-800 text-[9px] uppercase text-slate-400">
                <th className="py-1 px-2">ID / PID</th>
                <th className="py-1 px-2">ECU Node</th>
                <th className="py-1 px-2">DLC</th>
                <th className="py-1 px-2">Payload (Hex)</th>
                <th className="py-1 px-2">Live Engineering Decode</th>
                <th className="py-1 px-2">CRC</th>
                <th className="py-1 px-2">ACK / Status</th>
              </tr>
            </thead>
            <tbody>
              {capture.frames.map((frame) => {
                const isSelected = frame.frameId === inspectedFrame.frameId;
                const isError =
                  frame.frameStatus === 'ERROR_BUS_OFF' ||
                  frame.frameStatus === 'ERROR_CRC' ||
                  frame.frameStatus === 'ERROR_CLAMPED';
                const isWarn = frame.frameStatus === 'WARNING_RINGING';
                return (
                  <tr
                    key={frame.frameId}
                    data-testid={`decoded-frame-row-${frame.frameId}`}
                    onClick={() => {
                      setSelectedFrameId(frame.frameId);
                      setHighlightedSegmentKey(null);
                    }}
                    className={`border-b border-slate-800/70 transition cursor-pointer ${
                      isSelected
                        ? 'bg-cyan-950/45 text-cyan-100'
                        : 'hover:bg-slate-900/70 text-slate-200'
                    }`}
                  >
                    <td className="py-1.5 px-2 font-bold text-amber-300 whitespace-nowrap">
                      {frame.identifierHex}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">{frame.ecuNodeName}</td>
                    <td className="py-1.5 px-2">{frame.dlcOrNibbles}</td>
                    <td className="py-1.5 px-2 text-emerald-300 whitespace-nowrap">
                      {frame.dataBytesHex.join(' ')}
                    </td>
                    <td className="py-1.5 px-2 text-slate-300">{frame.engineeringDecode}</td>
                    <td
                      className={`py-1.5 px-2 font-semibold whitespace-nowrap ${
                        frame.crcValid ? 'text-cyan-300' : 'text-rose-400'
                      }`}
                    >
                      {frame.crcHex}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          isError
                            ? 'text-rose-400'
                            : isWarn
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        {isError
                          ? `✖ ${frame.frameStatus} (${frame.dtcIfFaulted ?? 'ERR'})`
                          : isWarn
                          ? `▲ RINGING (${frame.dtcIfFaulted ?? '120Ω'})`
                          : `● ${frame.ackState}`}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 7: Physical-Layer Fault Diagnosis & Repair Action Box */}
      <div
        data-testid="protocol-topology-diagnostic-footer"
        className={`rounded-[3px] border px-3 py-2 text-[10px] flex flex-col gap-1 ${
          capture.topologyFault === 'NOMINAL_TOPOLOGY'
            ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
            : 'border-rose-500/50 bg-rose-950/35 text-rose-100'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
          <span>
            {capture.topologyFault === 'NOMINAL_TOPOLOGY'
              ? '● PHYSICAL LAYER & PROTOCOL INTEGRITY NOMINAL'
              : `▲ ACTIVE NETWORK TOPOLOGY FAULT: ${capture.topologyMeta.label}`}
          </span>
          {capture.topologyMeta.associatedDtc !== 'NONE' && (
            <span className="text-amber-300">
              Triggered DTC: {capture.topologyMeta.associatedDtc}
            </span>
          )}
        </div>
        <div className="text-slate-300">
          <strong>Physical Behavior:</strong> {capture.topologyMeta.physicalSymptom}
        </div>
        <div className="text-cyan-200">
          <strong>Bench Verification &amp; Repair Step:</strong> {capture.topologyMeta.repairAction}
        </div>
      </div>
    </section>
  );
});
