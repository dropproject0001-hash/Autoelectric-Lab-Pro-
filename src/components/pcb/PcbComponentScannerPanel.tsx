/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  Gauge,
  Layers,
  Lightbulb,
  Repeat,
  Search,
  ShieldAlert,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  auditEntirePcbBoardComponents,
  buildPcbComponentRepairReportMarkdown,
  evaluateBenchDmmMeasurement,
  findCompatibleDropInReplacements,
  getAllEcuPcbComponents,
  identifyPcbComponentFromVisualScan,
  type BenchDmmTestMode,
  type VisualComponentIdentificationMatch,
} from '../../services/ecuPcbComponentKnowledgeService';
import {
  decodeSmdComponentMarking,
  type SmdDecodeContext,
} from '../../services/pcb/smdComponentDecoder';
import type { EcuPcbComponentRole } from '../../types/ecuPcbComponentCatalog';
import { toSafeExternalHttpUrl } from '../../utils/safeExternalUrl';
import type { ComponentThermalProfile, DetailedPcbComponent } from './pcbScannerTypes';
import { ResistanceGauge } from './ResistanceGauge';
import { SmdShuntCurrentCalculator } from './SmdBenchMathWidgets';

interface PcbComponentScannerPanelProps {
  boardTitle?: string;
  selectedComponent?: DetailedPcbComponent;
  allComponents?: DetailedPcbComponent[];
  componentThermalMap?: Record<string, ComponentThermalProfile>;
  onSelectCompRef?: (refDes: string) => void;
  onOpenOfflineBot?: (prompt?: string) => void;
}

type ScannerModeTab = 'IDENTIFY' | 'SMD_DECODER' | 'BOARD_AUDIT' | 'BENCH_TEST';

const QUICK_MARKING_CHIPS = [
  'TJA1050',
  'TLE6240GP',
  'ISL9V5036P3',
  'TLE4275G',
  'L9637D',
  '93C56',
  'SMBJ18A',
  'R5F72531',
];

type SmdContextMode = 'AUTO' | 'R' | 'C' | 'L' | 'SEMI' | 'F';

const QUICK_SMD_CHIPS = [
  'R010',
  '028',
  '005',
  'L010',
  '100R',
  '4K7J',
  '4701F',
  '01C',
  '226C',
  '100uH',
  '4R7',
  '702',
  'B540C',
  'A7',
  'NUP2105',
];

const SMD_CONTEXT_OPTIONS: Array<{ id: SmdContextMode; label: string; title: string }> = [
  { id: 'AUTO', label: 'Auto', title: 'Auto-sync RefDes and package from the active board component' },
  { id: 'R', label: 'R · Res', title: 'Force Resistor / Shunt board context (R1)' },
  { id: 'C', label: 'C · Cap', title: 'Force Capacitor / Tantalum board context (C1)' },
  { id: 'L', label: 'L · Ind', title: 'Force Power Inductor / Choke board context (L1)' },
  { id: 'SEMI', label: 'Q/D · Semi', title: 'Force Transistor / MOSFET / Diode context (Q1)' },
  { id: 'F', label: 'F · Fuse', title: 'Force SMD Protection Fuse context (F1)' },
];

const ROLE_FILTERS: Array<{ id: 'ALL' | EcuPcbComponentRole; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'IGNITION_IGBT_DRIVER', label: 'Ignition' },
  { id: 'INJECTOR_SOLENOID_DRIVER', label: 'Injector' },
  { id: 'ETC_H_BRIDGE_DRIVER', label: 'ETC' },
  { id: 'CAN_LIN_KLINE_TRANSCEIVER', label: 'CAN/LIN' },
  { id: 'VOLTAGE_REGULATOR_SBC', label: '5V/SBC' },
  { id: 'SERIAL_EEPROM_FLASH', label: 'EEPROM' },
  { id: 'ECU_MICROCONTROLLER', label: 'MCU' },
  { id: 'POWER_PROTECTION_PASSIVE', label: 'TVS/Pass' },
];

export const PcbComponentScannerPanel: React.FC<PcbComponentScannerPanelProps> = ({
  boardTitle = 'Active ECU PCB',
  selectedComponent,
  allComponents = [],
  componentThermalMap = {},
  onSelectCompRef,
  onOpenOfflineBot,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<ScannerModeTab>('IDENTIFY');

  // IDENTIFY tab state
  const [manualMarking, setManualMarking] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | EcuPcbComponentRole>('ALL');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>({});
  const [showDropInModal, setShowDropInModal] = useState(false);

  // SMD DECODER tab state
  const [smdCodeInput, setSmdCodeInput] = useState('R010');
  const [smdContextMode, setSmdContextMode] = useState<SmdContextMode>('AUTO');

  // BENCH TEST DMM verifier state
  const [dmmMode, setDmmMode] = useState<BenchDmmTestMode>('DIODE_V');
  const [dmmValueInput, setDmmValueInput] = useState('0.52');

  const allCatalogComponents = useMemo(() => getAllEcuPcbComponents(), []);

  const matches: VisualComponentIdentificationMatch[] = useMemo(() => {
    const queryText = manualMarking.trim();
    if (queryText.length >= 2) {
      const found = identifyPcbComponentFromVisualScan({
        markingText: queryText,
        notes: queryText,
      });
      return roleFilter === 'ALL'
        ? found
        : found.filter((m) => m.component.role === roleFilter);
    }
    if (selectedComponent && roleFilter === 'ALL') {
      return identifyPcbComponentFromVisualScan({
        refDes: selectedComponent.refDes,
        partNumber: selectedComponent.marking || selectedComponent.decodedValue,
        markingText: `${selectedComponent.marking || ''} ${selectedComponent.decodedValue || ''}`.trim(),
        label: selectedComponent.circuitFunction,
        category: selectedComponent.category,
        packageType: selectedComponent.packageType,
        notes: selectedComponent.notes,
      });
    }
    if (roleFilter !== 'ALL') {
      return allCatalogComponents
        .filter((c) => c.role === roleFilter)
        .map((c) => ({
          component: c,
          matchConfidence: 0.9,
          matchReason: `Category catalog filter (${c.role.replace(/_/g, ' ')})`,
        }));
    }
    return [];
  }, [manualMarking, selectedComponent, roleFilter, allCatalogComponents]);

  useEffect(() => {
    setSelectedMatchId(matches[0]?.component.id ?? null);
  }, [matches]);

  const activeMatch = useMemo(() => {
    if (!matches.length) return null;
    return matches.find((m) => m.component.id === selectedMatchId) || matches[0];
  }, [matches, selectedMatchId]);

  const activeComp = activeMatch?.component ?? null;

  const activeBoardContext: SmdDecodeContext = useMemo(() => {
    if (!selectedComponent) return {};
    return {
      refDes: selectedComponent.refDes,
      packageHint:
        [selectedComponent.packageType, selectedComponent.category].filter(Boolean).join(' ') ||
        undefined,
    };
  }, [selectedComponent]);

  const effectiveSmdContext: SmdDecodeContext = useMemo(() => {
    switch (smdContextMode) {
      case 'R':
        return { refDes: 'R1', packageHint: 'resistor' };
      case 'C':
        return { refDes: 'C1', packageHint: 'capacitor' };
      case 'L':
        return { refDes: 'L1', packageHint: 'inductor choke' };
      case 'SEMI':
        return { refDes: 'Q1', packageHint: 'SOT-23 diode mosfet' };
      case 'F':
        return { refDes: 'F1', packageHint: 'fuse' };
      case 'AUTO':
      default:
        return activeBoardContext;
    }
  }, [smdContextMode, activeBoardContext]);

  // Auto-decode SMD code in IDENTIFY tab too if user typed an SMD marking
  const inlineSmdMatches = useMemo(() => {
    const manual = manualMarking.trim();
    const target = manual || selectedComponent?.marking || selectedComponent?.decodedValue || '';
    if (target.length < 2) return [];
    const ctx: SmdDecodeContext = manual ? {} : activeBoardContext;
    return decodeSmdComponentMarking(target, ctx);
  }, [manualMarking, selectedComponent, activeBoardContext]);

  // Dedicated SMD Decoder tab matches
  const smdDecodedResults = useMemo(
    () => decodeSmdComponentMarking(smdCodeInput, effectiveSmdContext),
    [smdCodeInput, effectiveSmdContext]
  );

  // Whole-Board Batch Audit Report
  const boardAuditReport = useMemo(() => {
    const auditInputs = allComponents.map((c) => {
      const thermal = componentThermalMap[c.refDes];
      return {
        refDes: c.refDes,
        marking: c.marking,
        decodedValue: c.decodedValue,
        circuitFunction: c.circuitFunction,
        category: c.category,
        packageType: c.packageType,
        notes: c.notes,
        status: thermal?.faultLinked ? 'FAULT_LINKED' : thermal?.status,
        temperatureC: thermal?.tempC,
      };
    });
    return auditEntirePcbBoardComponents(auditInputs);
  }, [allComponents, componentThermalMap]);

  // Drop-In Replacement Candidates
  const dropInReplacements = useMemo(
    () => (activeComp ? findCompatibleDropInReplacements(activeComp) : []),
    [activeComp]
  );

  // Live Bench DMM Pass/Fail Evaluator
  const dmmEval = useMemo(() => {
    if (!activeComp) return null;
    const numeric = Number(dmmValueInput);
    if (!dmmValueInput.trim() || Number.isNaN(numeric)) return null;
    return evaluateBenchDmmMeasurement({
      component: activeComp,
      mode: dmmMode,
      measuredValue: numeric,
    });
  }, [activeComp, dmmMode, dmmValueInput]);

  const toggleStep = (compId: string, stepNum: number) => {
    const key = `${compId}:${stepNum}`;
    setCompletedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const completedCount = activeComp
    ? activeComp.guidedRepairSteps.filter((s) => completedSteps[`${activeComp.id}:${s.stepNumber}`])
        .length
    : 0;

  const handleExportAuditReport = () => {
    const md = buildPcbComponentRepairReportMarkdown({
      boardTitle,
      audit: boardAuditReport,
      focusedComponent: activeComp,
    });
    try {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${boardTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-pcb-audit.md`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore blob export errors in headless environments
    }
  };

  return (
    <div className="dso-alloy-chassis relative shrink-0 overflow-hidden rounded-xl p-2.5 text-[#e2e8f0] shadow-xl">
      <div className="dso-alloy-top-rail" aria-hidden="true" />

      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-2 pt-0.5 text-left cursor-pointer group"
        title={expanded ? 'Collapse component scanner' : 'Expand ECU PCB & Parts Identifier Pro'}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="h-4 w-4 text-[#4ade80] shrink-0" />
          <div className="min-w-0">
            <div className="font-instrument-num truncate text-[11px] font-bold uppercase tracking-[0.08em] text-[#eef2f6] group-hover:text-white">
              ECU PCB &amp; Parts Identifier Pro
            </div>
            <div className="font-instrument-num text-[9.5px] text-[#8894a6] truncate">
              <span className="dso-led-green font-semibold">{allCatalogComponents.length}</span> OEM ICs • SMD Decoder • Board Audit • DMM Verify
            </div>
          </div>
        </div>
        <span className="dso-alloy-frame rounded-[4px] p-1 text-[#aeb7c4] group-hover:text-white shrink-0">
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-2.5">
          {/* 4-Mode Full-Potential Workbench Tabs */}
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: 'IDENTIFY', label: 'Identify', icon: Search },
                { id: 'SMD_DECODER', label: 'SMD Code', icon: Cpu },
                { id: 'BOARD_AUDIT', label: `Audit (${boardAuditReport.totalBoardComponents})`, icon: Layers },
                { id: 'BENCH_TEST', label: 'DMM Test', icon: Gauge },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`dso-alloy-frame font-instrument-num flex items-center justify-center gap-1 rounded-[4px] px-1.5 py-1 text-[9.5px] font-semibold uppercase tracking-wide transition cursor-pointer ${
                    isActive
                      ? 'dso-led-green border-[#4ade80]/60'
                      : 'text-[#8e98a8] hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* ================================================================
              TAB 1: COMPONENT IDENTIFIER, CROSS-REF, PIN CHECK & GUIDED REPAIR
             ================================================================ */}
          {activeTab === 'IDENTIFY' && (
            <div className="space-y-2.5">
              {/* Manual IC Marking / Silkscreen Scanner Input */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#6e7785]" />
                <input
                  type="text"
                  value={manualMarking}
                  onChange={(e) => setManualMarking(e.target.value)}
                  placeholder={
                    selectedComponent
                      ? `Auto-matched ${selectedComponent.refDes} — or type IC / SMD / DTC (e.g. TJA1050, R010, P0351)`
                      : 'Scan/type IC marking, SMD code, part #, or DTC (e.g. TJA1050, 01C, P0351)'
                  }
                  className="dso-alloy-frame w-full rounded-[5px] py-1.5 pl-8 pr-2.5 text-[11px] text-[#eef2f6] placeholder-[#6e7785] focus:outline-none"
                />
              </div>

              {/* 8-Role Category Filter Bar */}
              <div className="flex flex-wrap gap-1">
                {ROLE_FILTERS.map((rf) => (
                  <button
                    key={rf.id}
                    type="button"
                    onClick={() => setRoleFilter(rf.id)}
                    className={`font-instrument-num rounded-[3px] border px-1.5 py-0.5 text-[9px] font-semibold uppercase cursor-pointer ${
                      roleFilter === rf.id
                        ? 'border-[#848f9f] bg-[#222833] text-[#f1f5f9]'
                        : 'border-[#2e3540] bg-[#0e1218] text-[#848e9d] hover:text-[#dce1e8]'
                    }`}
                  >
                    {rf.label}
                  </button>
                ))}
              </div>

              {/* Quick IC Chips */}
              <div className="flex flex-wrap gap-1">
                {QUICK_MARKING_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setRoleFilter('ALL');
                      setManualMarking(chip);
                    }}
                    className={`dso-alloy-frame font-instrument-num rounded-[4px] px-1.5 py-0.5 text-[9.5px] transition cursor-pointer ${
                      manualMarking.toUpperCase() === chip.toUpperCase()
                        ? 'dso-led-green border-[#4ade80]/60'
                        : 'text-[#9aa4b2] hover:text-white'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
                {(manualMarking || roleFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualMarking('');
                      setRoleFilter('ALL');
                    }}
                    className="dso-alloy-frame font-instrument-num dso-led-red rounded-[4px] px-1.5 py-0.5 text-[9.5px] cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Inline SMD Auto-Decode Banner if marking is an SMD Resistor/Diode/Cap */}
              {inlineSmdMatches.length > 0 && !activeComp && (
                <div className="dso-alloy-frame rounded-md p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-instrument-num text-[10px] font-bold uppercase dso-led-green">
                      SMD Auto-Decode: {inlineSmdMatches[0].code}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSmdCodeInput(inlineSmdMatches[0].code);
                        setActiveTab('SMD_DECODER');
                      }}
                      className="font-instrument-num text-[9.5px] text-[#9fb2c7] underline cursor-pointer"
                    >
                      Open SMD Decoder →
                    </button>
                  </div>
                  <div className="mt-1 font-semibold text-[#eef2f6]">
                    {inlineSmdMatches[0].title}
                  </div>
                  {inlineSmdMatches[0].contextNote && (
                    <div className="mt-0.5 font-mono text-[9.5px] text-[#38bdf8]">
                      Context · {inlineSmdMatches[0].contextNote}
                    </div>
                  )}
                  <div className="mt-0.5 text-[10.5px] text-[#b4becb]">
                    {inlineSmdMatches[0].benchDmmTarget}
                  </div>
                </div>
              )}

              {/* Candidate selector when multiple parts match */}
              {matches.length > 1 && (
                <div className="flex flex-wrap gap-1 max-h-[68px] overflow-y-auto">
                  {matches.slice(0, 12).map((m) => (
                    <button
                      key={m.component.id}
                      type="button"
                      onClick={() => setSelectedMatchId(m.component.id)}
                      className={`dso-alloy-frame font-instrument-num rounded-[4px] px-2 py-0.5 text-[9.5px] font-medium cursor-pointer ${
                        activeComp?.id === m.component.id
                          ? 'dso-led-green border-[#4ade80]/60'
                          : 'text-[#9aa4b2] hover:text-white'
                      }`}
                    >
                      {m.component.partNumber} ({Math.round(m.matchConfidence * 100)}%)
                    </button>
                  ))}
                </div>
              )}

              {!activeComp ? (
                <div className="dso-alloy-frame rounded-md border-dashed p-2.5 text-[11px] text-[#8d97a6]">
                  Click any visually scanned component on the PCB board, select a category filter above,
                  or type an IC / SMD laser marking to load datasheet specs, drop-in replacements,
                  pin-by-pin checks, technician pro tips, and guided repair steps.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {/* Component Identity Header */}
                  <div className="dso-alloy-frame rounded-md p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-instrument-num text-xs font-bold text-[#eef2f6]">
                          {activeComp.partNumber}
                        </div>
                        <div className="font-instrument-num text-[10px] text-[#8d97a6]">
                          {activeComp.manufacturer} • {activeComp.packageType} ({activeComp.pinCount}-pin)
                        </div>
                      </div>
                      <span className="dso-alloy-frame font-instrument-num dso-led-green rounded-[4px] px-2 py-0.5 text-[9px] font-bold uppercase">
                        {Math.round((activeMatch?.matchConfidence || 0.85) * 100)}% Match
                      </span>
                    </div>
                    <div className="font-instrument-num mt-1 text-[9.5px] text-[#9eb0c4]">
                      {activeMatch?.matchReason}
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#d4dce6]">
                      {activeComp.functionalSummary}
                    </p>

                    {/* OEM ECU Platforms */}
                    {activeComp.oemEcuPlatforms.length > 0 && (
                      <div className="mt-1.5 text-[10px] text-[#8c96a6]">
                        <span className="font-semibold text-[#b8c2d0]">OEM ECUs:</span>{' '}
                        {activeComp.oemEcuPlatforms.join(' • ')}
                      </div>
                    )}

                    {/* Cross-References + Drop-In Replacement Drawer Toggle */}
                    {activeComp.crossReferences.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-semibold text-[#8c96a6]">Cross-Ref:</span>
                            {activeComp.crossReferences.map((xr) => (
                              <span
                                key={xr}
                                className="dso-alloy-frame font-instrument-num rounded-[3px] px-1.5 py-0.5 text-[9px] text-[#dce3ec]"
                              >
                                {xr}
                              </span>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowDropInModal((v) => !v)}
                            className="dso-alloy-frame font-instrument-num dso-led-green inline-flex items-center gap-1 rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer"
                          >
                            <Repeat className="h-2.5 w-2.5" />
                            {showDropInModal ? 'Hide Rework Notes' : 'Drop-In Guide'}
                          </button>
                        </div>

                        {showDropInModal && (
                          <div className="space-y-1 rounded-[4px] border border-[#3a4350] bg-[#0a0d12] p-2 text-[10px]">
                            {dropInReplacements.map((rep) => (
                              <div key={rep.partNumber} className="border-b border-white/5 pb-1 last:border-b-0 last:pb-0">
                                <div className="font-instrument-num font-bold text-[#eef2f6]">
                                  {rep.partNumber}{' '}
                                  {rep.isCatalogRecord && (
                                    <span className="dso-led-green text-[8.5px]">(IN CATALOG)</span>
                                  )}
                                </div>
                                <div className="text-[#9ba5b4]">{rep.compatibilityNote}</div>
                                <div className="text-[#e0b86b]">{rep.reworkPrecaution}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Electrical Bench Specs + Pin-by-Pin Key Checks */}
                  <div className="dso-alloy-frame rounded-md p-2.5 text-[11px]">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-instrument-num text-[10px] font-bold uppercase tracking-wider text-[#cfd8e3]">
                        <Zap className="h-3.5 w-3.5 text-[#4ade80]" />
                        Bench Electrical & Pin Checks
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('BENCH_TEST')}
                        className="dso-alloy-frame font-instrument-num dso-led-green rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer"
                      >
                        Verify with DMM →
                      </button>
                    </div>
                    <div className="space-y-1 text-[#c6d0dc]">
                      <div>
                        <span className="font-semibold text-[#8c96a6]">Supply:</span>{' '}
                        <span className="font-instrument-num dso-led-green">
                          {activeComp.electricalBenchSpecs.supplyVoltage}
                        </span>
                      </div>
                      <div>
                        <span className="font-semibold text-[#8c96a6]">Diode/Ohms:</span>{' '}
                        {activeComp.electricalBenchSpecs.diodeOrResistanceCheck}
                      </div>
                      <div>
                        <span className="font-semibold text-[#8c96a6]">Thermal:</span>{' '}
                        {activeComp.electricalBenchSpecs.thermalNote}
                      </div>
                      {activeComp.electricalBenchSpecs.keyPinChecks.length > 0 && (
                        <div className="mt-1.5 rounded-[4px] border border-white/10 bg-[#090c11] p-1.5">
                          <div className="font-instrument-num mb-1 text-[9px] font-bold uppercase text-[#8894a6]">
                            Key Pin-by-Pin Probing Targets
                          </div>
                          <ul className="space-y-0.5 text-[10px] text-[#d4dce6]">
                            {activeComp.electricalBenchSpecs.keyPinChecks.map((pinCheck, i) => (
                              <li key={i} className="font-instrument-num leading-snug">
                                • {pinCheck}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Visual & Fault Signatures */}
                  <div className="rounded-md border border-[#b84b56]/45 bg-[#1b0f12] p-2.5 text-[11px]">
                    <div className="mb-1 flex items-center gap-1.5 font-instrument-num text-[10px] font-bold uppercase tracking-wider dso-led-red">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Visual Damage Clues & Fault Modes
                    </div>
                    <ul className="list-disc space-y-0.5 pl-4 text-[#e2d6d8]">
                      {activeComp.visualAndFaultSignatures.visualInspectionClues.map((clue, idx) => (
                        <li key={idx}>{clue}</li>
                      ))}
                      {activeComp.visualAndFaultSignatures.commonFailureModes.map((mode, idx) => (
                        <li key={`fm-${idx}`} className="text-[#f0b4bb]">
                          {mode}
                        </li>
                      ))}
                    </ul>
                    {activeComp.visualAndFaultSignatures.associatedDtcs.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {activeComp.visualAndFaultSignatures.associatedDtcs.map((dtc) => (
                          <span
                            key={dtc}
                            className="dso-alloy-frame font-instrument-num dso-led-red rounded-[3px] px-1.5 py-0.5 text-[9px] font-bold"
                          >
                            {dtc}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Technician Pro Tips */}
                  {activeComp.technicianProTips.length > 0 && (
                    <div className="dso-alloy-frame rounded-md p-2.5 text-[11px]">
                      <div className="mb-1 flex items-center gap-1.5 font-instrument-num text-[10px] font-bold uppercase tracking-wider text-[#d9e2ec]">
                        <Lightbulb className="h-3.5 w-3.5 text-[#4ade80]" />
                        Technician Pro Tips
                      </div>
                      <ul className="space-y-1 text-[#cbd5e1]">
                        {activeComp.technicianProTips.map((tip, idx) => (
                          <li key={idx} className="leading-snug">
                            • {tip}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Interactive Guided Step-by-Step Repair Checklist */}
                  <div className="dso-alloy-frame rounded-md p-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-instrument-num text-[10px] font-bold uppercase tracking-wider text-[#eef2f6]">
                        <Wrench className="h-3.5 w-3.5 text-[#4ade80]" />
                        Guided Repair Procedure
                      </div>
                      <span className="font-instrument-num text-[10px] dso-led-green font-semibold">
                        {completedCount}/{activeComp.guidedRepairSteps.length} Done
                      </span>
                    </div>
                    <div className="mb-2 h-1 w-full overflow-hidden rounded-full bg-[#1b212a]">
                      <div
                        className="h-full bg-[#4ade80] transition-all"
                        style={{
                          width: `${
                            activeComp.guidedRepairSteps.length > 0
                              ? (completedCount / activeComp.guidedRepairSteps.length) * 100
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      {activeComp.guidedRepairSteps.map((step) => {
                        const checked = Boolean(completedSteps[`${activeComp.id}:${step.stepNumber}`]);
                        return (
                          <button
                            key={step.stepNumber}
                            type="button"
                            onClick={() => toggleStep(activeComp.id, step.stepNumber)}
                            className={`w-full rounded-[4px] border p-2 text-left transition cursor-pointer ${
                              checked
                                ? 'border-[#4ade80]/55 bg-[#0e1e16]'
                                : 'border-[#2f3743] bg-[#0a0d12] hover:border-[#5b6677]'
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <CheckCircle2
                                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                  checked ? 'text-[#4ade80]' : 'text-[#4a5464]'
                                }`}
                              />
                              <div className="min-w-0 flex-1 text-[11px]">
                                <div className="font-semibold text-[#eef2f6]">
                                  Step {step.stepNumber}: {step.title}
                                </div>
                                <div className="mt-0.5 text-[#b8c3d1]">{step.action}</div>
                                <div className="font-instrument-num mt-0.5 text-[10px] dso-led-green">
                                  Target: {step.targetSpec}
                                </div>
                                {step.safetyNote && (
                                  <div className="mt-0.5 flex items-center gap-1 text-[10px] dso-led-red">
                                    <ShieldAlert className="h-3 w-3 shrink-0" />
                                    {step.safetyNote}
                                  </div>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[10px]">
                    {(() => {
                      const safeSourceUrl = toSafeExternalHttpUrl(activeComp.provenance.sourceUrl);
                      return safeSourceUrl ? (
                        <a
                          href={safeSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#9fb2c7] hover:text-white hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          {activeComp.provenance.sourceSite} Reference
                        </a>
                      ) : null;
                    })()}
                    {onOpenOfflineBot && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenOfflineBot(
                            `Explain bench testing, pin checks, and guided repair for ECU PCB component ${activeComp.partNumber} (${activeComp.packageType})`
                          )
                        }
                        className="dso-alloy-frame font-instrument-num dso-led-green rounded-[4px] px-2 py-0.5 font-semibold cursor-pointer"
                      >
                        Ask Unified AI Coach
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              TAB 2: UNIVERSAL OFFLINE SMD CODE DECODER
             ================================================================ */}
          {activeTab === 'SMD_DECODER' && (
            <div className="space-y-2.5">
              <div className="relative">
                <Cpu className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#6e7785]" />
                <input
                  type="text"
                  value={smdCodeInput}
                  onChange={(e) => setSmdCodeInput(e.target.value)}
                  placeholder="Enter SMD code (028, R005F, 100R, 4K7J, 226C, 100uH, 4R7, 702, B540C)..."
                  className="dso-alloy-frame font-instrument-num w-full rounded-[5px] py-1.5 pl-8 pr-2.5 text-[11px] uppercase text-[#eef2f6] placeholder-[#6e7785] focus:outline-none"
                />
              </div>

              {/* Segmented Board Context Picker (Auto-syncs with selected PCB component or overrides family) */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-y border-white/10 py-1.5">
                <span className="text-[9.5px] font-medium text-[#8d97a6] whitespace-nowrap">
                  Board Context
                  {smdContextMode === 'AUTO' && selectedComponent?.refDes ? (
                    <span className="ml-1 font-mono text-[#38bdf8]">
                      · {selectedComponent.refDes}
                    </span>
                  ) : null}
                </span>
                <div
                  className="flex flex-wrap items-center gap-1"
                  role="group"
                  aria-label="SMD board context selector"
                >
                  {SMD_CONTEXT_OPTIONS.map((opt) => {
                    const active = smdContextMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.title}
                        onClick={() => setSmdContextMode(opt.id)}
                        className={`whitespace-nowrap shrink-0 rounded-[3px] border px-1.5 py-0.5 font-instrument-num text-[9px] font-semibold transition cursor-pointer ${
                          active
                            ? 'border-[#38bdf8]/70 bg-[#0d2233] text-[#7dd3fc]'
                            : 'border-[#2c3440] bg-[#0e1218] text-[#8b95a5] hover:text-[#eef2f6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {QUICK_SMD_CHIPS.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setSmdCodeInput(code)}
                    className={`dso-alloy-frame font-instrument-num whitespace-nowrap shrink-0 rounded-[3px] px-1.5 py-0.5 text-[9.5px] cursor-pointer ${
                      smdCodeInput.trim().toUpperCase() === code.toUpperCase()
                        ? 'dso-led-green border-[#4ade80]/60'
                        : 'text-[#9aa4b2] hover:text-white'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              {smdDecodedResults.length === 0 ? (
                <div className="dso-alloy-frame rounded-md border-dashed p-2.5 text-[11px] text-[#8d97a6]">
                  No standard SMD resistor, shunt, inductor, capacitor, fuse, or semiconductor match for
                  &ldquo;{smdCodeInput}&rdquo;. Try adjusting Board Context above or switching to the{' '}
                  <strong>Identify</strong> tab for multi-pin ECU IC part numbers.
                </div>
              ) : (
                <div className="space-y-2">
                  {smdDecodedResults.map((res, idx) => (
                    <div key={`${res.kind}-${res.decodedValue}-${idx}`} className="dso-alloy-frame rounded-md p-2.5 text-[11px]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-1.5">
                            <span className="font-instrument-num text-xs font-bold tabular-nums dso-led-green">
                              {res.decodedValue}
                            </span>
                            <span aria-hidden="true" className="text-[#566070]">·</span>
                            <span className="font-mono text-[9.5px] tabular-nums text-[#8d97a6]">
                              {Math.round(res.confidence * 100)}% confidence
                            </span>
                          </div>
                          <div className="text-[10.5px] font-semibold text-[#eef2f6]">{res.title}</div>
                        </div>
                        <span className="font-mono text-[9px] text-[#9aa4b2] text-right shrink-0 max-w-[44%] truncate" title={res.packageHint}>
                          {res.packageHint}
                        </span>
                      </div>

                      {res.contextNote && (
                        <div className="mt-1 font-mono text-[9.5px] text-[#38bdf8]">
                          Context · {res.contextNote}
                        </div>
                      )}

                      {res.toleranceWindow && (
                        <ResistanceGauge window={res.toleranceWindow} />
                      )}

                      {res.kind === 'SMD_SHUNT_RESISTOR' &&
                        typeof res.numericOhms === 'number' &&
                        res.numericOhms > 0 && (
                          <SmdShuntCurrentCalculator
                            shuntOhms={res.numericOhms}
                            code={res.code}
                            dropPoints={res.shuntVoltageDrops}
                          />
                        )}

                      <div className="mt-2 space-y-1 border-t border-white/10 pt-1.5 text-[10.5px] text-[#c2ccd8]">
                        <div>
                          <span className="font-semibold text-[#8c96a6]">Rating:</span> {res.toleranceOrRating}
                        </div>
                        <div>
                          <span className="font-semibold text-[#8c96a6]">ECU Role:</span> {res.automotiveRole}
                        </div>
                        <div>
                          <span className="font-semibold text-[#8c96a6]">Bench Target:</span>{' '}
                          <span className="font-instrument-num dso-led-green">{res.benchDmmTarget}</span>
                        </div>
                        <div className="rounded-[3px] border border-white/10 bg-[#0a0d12] p-1.5 text-[10px] text-[#d7dfe9]">
                          <strong className="text-[#4ade80]">Pro Tip:</strong> {res.proTip}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              TAB 3: WHOLE-BOARD BATCH COMPONENT AUDIT & REPORT EXPORT
             ================================================================ */}
          {activeTab === 'BOARD_AUDIT' && (
            <div className="space-y-2.5">
              {/* Audit Summary Telemetry Tiles */}
              <div className="grid grid-cols-4 gap-1.5">
                <div className="dso-alloy-frame rounded-[4px] px-2 py-1.5 text-center">
                  <div className="font-instrument-num text-[8px] uppercase text-[#7f8998]">Parts</div>
                  <div className="font-instrument-num text-xs font-bold dso-led-green">
                    {boardAuditReport.totalBoardComponents}
                  </div>
                </div>
                <div className="dso-alloy-frame rounded-[4px] px-2 py-1.5 text-center">
                  <div className="font-instrument-num text-[8px] uppercase text-[#7f8998]">OEM ID</div>
                  <div className="font-instrument-num text-xs font-bold dso-led-green">
                    {boardAuditReport.totalBoardComponents - boardAuditReport.unmatchedCount}
                  </div>
                </div>
                <div className="dso-alloy-frame rounded-[4px] px-2 py-1.5 text-center">
                  <div className="font-instrument-num text-[8px] uppercase text-[#7f8998]">Crit</div>
                  <div
                    className={`font-instrument-num text-xs font-bold ${
                      boardAuditReport.criticalCount > 0 ? 'dso-led-red' : 'dso-led-green'
                    }`}
                  >
                    {boardAuditReport.criticalCount}
                  </div>
                </div>
                <div className="dso-alloy-frame rounded-[4px] px-2 py-1.5 text-center">
                  <div className="font-instrument-num text-[8px] uppercase text-[#7f8998]">DTCs</div>
                  <div
                    className={`font-instrument-num text-xs font-bold ${
                      boardAuditReport.uniqueAssociatedDtcs.length > 0 ? 'dso-led-red' : 'dso-led-green'
                    }`}
                  >
                    {boardAuditReport.uniqueAssociatedDtcs.length}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-instrument-num text-[9.5px] uppercase text-[#8894a6]">
                  Prioritized Board Triage (Click to Focus)
                </span>
                <button
                  type="button"
                  onClick={handleExportAuditReport}
                  className="dso-alloy-frame font-instrument-num dso-led-green inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[9.5px] font-semibold cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  Export Audit (.md)
                </button>
              </div>

              {boardAuditReport.rows.length === 0 ? (
                <div className="dso-alloy-frame rounded-md border-dashed p-2.5 text-[11px] text-[#8d97a6]">
                  Load a sample ECU board or run a PCB photo scan to automatically audit and cross-match
                  every detected component on the board.
                </div>
              ) : (
                <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-0.5">
                  {boardAuditReport.rows.map((row) => (
                    <button
                      key={row.refDes}
                      type="button"
                      onClick={() => {
                        onSelectCompRef?.(row.refDes);
                        setManualMarking('');
                        setActiveTab('IDENTIFY');
                      }}
                      className={`w-full rounded-[4px] border p-2 text-left transition cursor-pointer ${
                        selectedComponent?.refDes === row.refDes
                          ? 'border-[#4ade80]/60 bg-[#121e19]'
                          : 'border-[#2f3743] bg-[#0a0d12] hover:border-[#606b7c]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`dso-micro-led ${
                              row.riskLevel === 'CRITICAL'
                                ? 'dso-micro-led-red'
                                : row.riskLevel === 'WARNING'
                                ? 'bg-[#e5a93c]'
                                : 'dso-micro-led-green'
                            }`}
                          />
                          <span className="font-instrument-num text-[11px] font-bold text-[#eef2f6]">
                            {row.refDes}
                          </span>
                          <span className="font-instrument-num truncate text-[10px] text-[#9aa4b2]">
                            {row.oemMatch
                              ? row.oemMatch.component.partNumber
                              : row.smdMatch
                              ? row.smdMatch.decodedValue
                              : row.rawMarking}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {row.temperatureC !== undefined && (
                            <span
                              className={`font-instrument-num text-[9.5px] font-semibold ${
                                row.temperatureC >= 85 ? 'dso-led-red' : 'dso-led-green'
                              }`}
                            >
                              {row.temperatureC.toFixed(0)}°C
                            </span>
                          )}
                          <span
                            className={`font-instrument-num rounded-[3px] px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                              row.riskLevel === 'CRITICAL'
                                ? 'dso-led-red bg-[#281216]'
                                : row.riskLevel === 'WARNING'
                                ? 'text-[#e5a93c] bg-[#251f10]'
                                : 'dso-led-green bg-[#0e1f16]'
                            }`}
                          >
                            {row.riskLevel}
                          </span>
                        </div>
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[#8d97a6]">{row.riskReason}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              TAB 4: INTERACTIVE BENCH DMM PASS/FAIL VERIFIER
             ================================================================ */}
          {activeTab === 'BENCH_TEST' && (
            <div className="space-y-2.5">
              {!activeComp ? (
                <div className="dso-alloy-frame rounded-md border-dashed p-2.5 text-[11px] text-[#8d97a6]">
                  Select or identify an ECU IC in the <strong>Identify</strong> tab first to run live
                  multimeter Pass/Fail verification against its bench spec.
                </div>
              ) : (
                <>
                  <div className="dso-alloy-frame rounded-md p-2.5">
                    <div className="font-instrument-num text-[10px] uppercase text-[#8894a6]">
                      Verifying Component
                    </div>
                    <div className="font-instrument-num text-xs font-bold text-[#eef2f6]">
                      {activeComp.partNumber} ({activeComp.packageType})
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#9eb0c4]">
                      Spec: {activeComp.electricalBenchSpecs.diodeOrResistanceCheck}
                    </div>
                  </div>

                  {/* Mode Selector */}
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'DIODE_V', label: 'Diode (V)', placeholder: '0.52' },
                        { id: 'RESISTANCE_OHM', label: 'Ohms (Ω)', placeholder: '60.0' },
                        { id: 'SUPPLY_V', label: 'Supply (V)', placeholder: '5.00' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setDmmMode(m.id);
                          setDmmValueInput(m.placeholder);
                        }}
                        className={`dso-alloy-frame font-instrument-num rounded-[4px] py-1 text-[9.5px] font-semibold uppercase cursor-pointer ${
                          dmmMode === m.id
                            ? 'dso-led-green border-[#4ade80]/60'
                            : 'text-[#8e98a8] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Measured Reading Input */}
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      value={dmmValueInput}
                      onChange={(e) => setDmmValueInput(e.target.value)}
                      aria-label="Measured multimeter reading"
                      className="dso-alloy-frame font-instrument-num flex-1 rounded-[5px] px-2.5 py-1.5 text-sm font-bold dso-led-green focus:outline-none"
                    />
                    <span className="font-instrument-num text-xs font-bold text-[#9aa4b2]">
                      {dmmMode === 'RESISTANCE_OHM' ? 'Ω' : 'V'}
                    </span>
                  </div>

                  {/* Instant Pass/Fail Verdict Card */}
                  {dmmEval && (
                    <div
                      className={`rounded-md border p-2.5 text-[11px] ${
                        dmmEval.verdict === 'PASS'
                          ? 'border-[#4ade80]/55 bg-[#0d1e16]'
                          : 'border-[#f05252]/60 bg-[#221014]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-instrument-num text-[11px] font-bold">
                        <Activity
                          className={`h-3.5 w-3.5 ${
                            dmmEval.verdict === 'PASS' ? 'text-[#4ade80]' : 'text-[#f05252]'
                          }`}
                        />
                        <span className={dmmEval.verdict === 'PASS' ? 'dso-led-green' : 'dso-led-red'}>
                          {dmmEval.headline}
                        </span>
                      </div>
                      <p className="mt-1 text-[#d4dce6]">{dmmEval.detail}</p>
                      <div className="mt-1.5 rounded-[3px] border border-white/10 bg-black/30 p-1.5 text-[10px] text-[#e2e8f0]">
                        <strong>Next Step:</strong> {dmmEval.nextAction}
                      </div>
                      {onOpenOfflineBot && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenOfflineBot(
                              `I measured ${dmmValueInput}${dmmMode === 'RESISTANCE_OHM' ? ' Ohms' : 'V'} (${dmmMode}) on ECU IC ${activeComp.partNumber}. Verdict: ${dmmEval.headline}. What should I check next?`
                            )
                          }
                          className="dso-alloy-frame font-instrument-num dso-led-green mt-2 w-full rounded-[4px] py-1 text-[10px] font-semibold cursor-pointer"
                        >
                          Send Measurement to Unified AI Coach
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
