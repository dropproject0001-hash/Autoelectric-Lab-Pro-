/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  Bot,
  Box,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileText,
  GraduationCap,
  History,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { ECU_BRAND_PROFILES } from './ecuPinoutData';
import {
  resolveProfileForVehicle,
  resolveSelectionFromProfileId,
  UNIVERSAL_BRAND_KEY,
  VEHICLE_CATALOG,
} from '../utils/vehicleEcuRegistry';
import { resolveDynamicVehicleEcuConfiguration } from '../services/vehicleConfigEngine';
import type { LabTab } from './LabTopNav';

export interface BenchLaboratoryStatusBarProps {
  selectedBrandKey: string;
  selectedModelName: string;
  selectedEcuProfileId: string | null;
  onSelectVehicleEcu: (brandKey: string, modelName: string, ecuProfileId: string | null) => void;
  isPowerOn: boolean;
  supplyVoltageV: number;
  supplyCurrentA: number;
  isCurrentTripped: boolean;
  isSafetyLocked: boolean;
  activeModuleId: string | null;
  roleLabel: string;
  savedHistoryCount: number;
  activeTab: LabTab;
  onNavigateTab: (tab: LabTab) => void;
  onOpenAcademy: () => void;
  onOpenHistoryModal: () => void;
  onOpenAiAssistant: () => void;
  onOpenSessionAuditVault?: () => void;
}

export const BenchLaboratoryStatusBar: React.FC<BenchLaboratoryStatusBarProps> = ({
  selectedBrandKey,
  selectedModelName,
  selectedEcuProfileId,
  onSelectVehicleEcu,
  isPowerOn,
  supplyVoltageV,
  supplyCurrentA,
  isCurrentTripped,
  isSafetyLocked,
  activeModuleId,
  roleLabel,
  savedHistoryCount,
  activeTab,
  onNavigateTab,
  onOpenAcademy,
  onOpenHistoryModal,
  onOpenAiAssistant,
  onOpenSessionAuditVault,
}) => {
  const [expandedSpec, setExpandedSpec] = useState(false);

  const spec = useMemo(
    () =>
      resolveDynamicVehicleEcuConfiguration(
        selectedBrandKey,
        selectedModelName,
        selectedEcuProfileId
      ),
    [selectedBrandKey, selectedModelName, selectedEcuProfileId]
  );

  const selectedMake = useMemo(
    () => VEHICLE_CATALOG.find((m) => m.brandKey === selectedBrandKey) || null,
    [selectedBrandKey]
  );
  const availableProfiles = selectedMake ? selectedMake.profiles : ECU_BRAND_PROFILES;

  const handleMakeChange = (nextBrandKey: string) => {
    if (nextBrandKey === UNIVERSAL_BRAND_KEY) {
      onSelectVehicleEcu(UNIVERSAL_BRAND_KEY, 'Generic 16-Pin Bench', null);
      return;
    }
    const make = VEHICLE_CATALOG.find((m) => m.brandKey === nextBrandKey);
    const firstModel = make?.models[0] || '';
    const profile = resolveProfileForVehicle(nextBrandKey, firstModel);
    onSelectVehicleEcu(nextBrandKey, firstModel, profile?.id || null);
  };

  const handleModelChange = (nextModel: string) => {
    const profile = resolveProfileForVehicle(selectedBrandKey, nextModel);
    onSelectVehicleEcu(selectedBrandKey, nextModel, profile?.id || selectedEcuProfileId);
  };

  const handleEcuProfileChange = (nextProfileId: string) => {
    if (!nextProfileId || nextProfileId === UNIVERSAL_BRAND_KEY) {
      onSelectVehicleEcu(UNIVERSAL_BRAND_KEY, 'Generic 16-Pin Bench', null);
      return;
    }
    const resolved = resolveSelectionFromProfileId(nextProfileId);
    onSelectVehicleEcu(resolved.brandKey, resolved.modelName, resolved.ecuProfileId);
  };

  const readinessStatus = isCurrentTripped
    ? { label: 'FAULT · OCP TRIP', cls: 'border-[#F05252]/60 bg-[#260D14] text-[#FFA8B2]' }
    : isSafetyLocked
    ? { label: 'SAFETY INTERLOCK', cls: 'border-[#F59E0B]/60 bg-[#251A09] text-[#FCD34D]' }
    : isPowerOn
    ? {
        label: `SIMULATED · ${supplyVoltageV.toFixed(1)}V / ${supplyCurrentA.toFixed(2)}A`,
        cls: 'border-[#20D889]/55 bg-[#092218] text-[#86EFAC]',
      }
    : { label: 'STANDBY · IDLE (0.0V)', cls: 'border-[#273B59] bg-[#09111E] text-[#9FB2CC]' };

  return (
    <section
      data-testid="bench-laboratory-status-bar"
      aria-label="Laboratory Status and Dynamic Vehicle Configuration"
      className="shrink-0 border-b border-[#1D2E47] bg-[#070D18]/95 px-2 sm:px-3 py-1.5 text-[#EAF3FF]"
    >
      {/* Compact Top Workstation Status & Quick-Jump Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            data-testid="toggle-vehicle-config-panel-btn"
            onClick={() => setExpandedSpec((v) => !v)}
            aria-expanded={expandedSpec}
            className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-[#19C8F5]/40 bg-[#0B1729] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#EAF3FF] hover:border-[#19C8F5] transition-colors cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5 text-[#19C8F5] shrink-0" />
            <span className="truncate max-w-[220px] sm:max-w-[320px]">
              {spec.manufacturer} · {spec.model}
            </span>
            <span className="hidden md:inline text-[#7D92AE]">|</span>
            <span className="hidden md:inline truncate max-w-[180px] text-[#19C8F5]">
              {spec.ecuFamily}
            </span>
            {expandedSpec ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#91A4BD] shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#91A4BD] shrink-0" />
            )}
          </button>

          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] font-bold uppercase tabular-nums ${readinessStatus.cls}`}
          >
            <span>{readinessStatus.label}</span>
          </span>

          <span
            className={`hidden xl:inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[9.5px] font-bold uppercase ${
              spec.verificationBadge === 'VERIFIED_RECORD'
                ? 'border-[#20D889]/45 bg-[#092218] text-[#86EFAC]'
                : spec.verificationBadge === 'OCR_CASE_VERIFY_REQUIRED'
                ? 'border-[#F59E0B]/50 bg-[#251A09] text-[#FCD34D]'
                : 'border-[#263A57] bg-[#0A1322] text-[#9FB2CC]'
            }`}
          >
            <ShieldCheck className="h-3 w-3 shrink-0" />
            <span>{spec.verificationLabel}</span>
          </span>

          {activeModuleId && (
            <span className="rounded-md border border-[#19C8F5]/45 bg-[#0B1E34] px-2 py-1 font-mono text-[9.5px] font-bold uppercase text-[#7EE2FF]">
              Active Lab: {activeModuleId.toUpperCase()}
            </span>
          )}
        </div>

        {/* Interconnected Workstation Hub Shortcuts (3D Twin · Pinouts · Academy · History · AI) */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none font-mono text-[10px]">
          <span className="hidden lg:inline-flex items-center rounded border border-[#243752] bg-[#091220] px-2 py-1 text-[9.5px] font-semibold text-[#B8CAE2]">
            Role: {roleLabel}
          </span>

          <button
            type="button"
            onClick={() => onNavigateTab('THREE_D_TWIN')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'THREE_D_TWIN'
                ? 'border-[#19C8F5]/70 bg-[#102642] text-[#7EE2FF]'
                : 'border-[#203653] bg-[#091220] text-[#CFE0F5] hover:border-[#19C8F5]/50'
            }`}
          >
            <Box className="h-3 w-3 text-[#19C8F5]" />
            <span>3D Twin</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('ECU_PINOUT')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold whitespace-nowrap cursor-pointer ${
              activeTab === 'ECU_PINOUT'
                ? 'border-[#19C8F5]/70 bg-[#102642] text-[#7EE2FF]'
                : 'border-[#203653] bg-[#091220] text-[#CFE0F5] hover:border-[#19C8F5]/50'
            }`}
          >
            <Cpu className="h-3 w-3 text-[#19C8F5]" />
            <span>Pinouts ({spec.totalMappedPinouts})</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('REPAIR_GUIDE')}
            className="hidden sm:inline-flex items-center gap-1 rounded-md border border-[#203653] bg-[#091220] px-2 py-1 font-semibold text-[#CFE0F5] hover:border-[#19C8F5]/50 whitespace-nowrap cursor-pointer"
          >
            <FileText className="h-3 w-3 text-[#19C8F5]" />
            <span>Docs</span>
          </button>

          <button
            type="button"
            onClick={onOpenAcademy}
            className="inline-flex items-center gap-1 rounded-md border border-[#203653] bg-[#091220] px-2 py-1 font-semibold text-[#CFE0F5] hover:border-[#19C8F5]/50 whitespace-nowrap cursor-pointer"
          >
            <GraduationCap className="h-3 w-3 text-[#19C8F5]" />
            <span>Academy</span>
          </button>

          <button
            type="button"
            onClick={onOpenHistoryModal}
            className="inline-flex items-center gap-1 rounded-md border border-[#203653] bg-[#091220] px-2 py-1 font-semibold text-[#CFE0F5] hover:border-[#19C8F5]/50 whitespace-nowrap cursor-pointer tabular-nums"
          >
            <History className="h-3 w-3 text-[#19C8F5]" />
            <span>History ({savedHistoryCount})</span>
          </button>

          {onOpenSessionAuditVault && (
            <button
              type="button"
              data-testid="open-session-pdf-vault-btn"
              onClick={onOpenSessionAuditVault}
              className="inline-flex items-center gap-1 rounded-md border border-[#20D889]/55 bg-[#082218] px-2.5 py-1 font-bold text-[#8DF0C1] hover:border-[#20D889] whitespace-nowrap cursor-pointer"
              title="Open End-to-End Session Audit PDF Compiler, Shop Profile & 3-Day Retention Vault"
            >
              <FileText className="h-3 w-3 text-[#20D889]" />
              <span>Session PDF Vault</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAiAssistant}
            className="inline-flex items-center gap-1 rounded-md border border-[#19C8F5]/55 bg-[#0C2138] px-2.5 py-1 font-bold text-[#EAF3FF] hover:border-[#19C8F5] whitespace-nowrap cursor-pointer"
          >
            <Bot className="h-3 w-3 text-[#19C8F5]" />
            <span>AI Coach</span>
          </button>
        </div>
      </div>

      {/* Expandable 10-Field Dynamic Vehicle & ECU Specification Matrix */}
      {expandedSpec && (
        <div
          data-testid="dynamic-vehicle-ecu-config-drawer"
          className="mt-2 rounded-xl aelp-instrument-panel p-3 space-y-2.5 font-mono text-[10.5px]"
        >
          {/* Interactive Selectors (Updates MNA Solver, 3D Twin, Pinouts, Scope & AI Simultaneously) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[9px] uppercase tracking-wider text-[#8FA4C0] mb-1">
                1. Vehicle Manufacturer
              </label>
              <select
                aria-label="Global Vehicle Manufacturer Selector"
                value={selectedBrandKey}
                onChange={(e) => handleMakeChange(e.target.value)}
                className="w-full rounded-md border border-[#223654] bg-[#060C17] px-2.5 py-1.5 text-[11px] text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none cursor-pointer"
              >
                <option value={UNIVERSAL_BRAND_KEY}>Universal Bench Standard</option>
                {VEHICLE_CATALOG.map((m) => (
                  <option key={m.brandKey} value={m.brandKey}>
                    {m.brandLabel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[9px] uppercase tracking-wider text-[#8FA4C0] mb-1">
                2. Vehicle Model &amp; Platform
              </label>
              <select
                aria-label="Global Vehicle Model Selector"
                value={selectedBrandKey === UNIVERSAL_BRAND_KEY ? 'Generic 16-Pin Bench' : selectedModelName}
                disabled={selectedBrandKey === UNIVERSAL_BRAND_KEY}
                onChange={(e) => handleModelChange(e.target.value)}
                className="w-full rounded-md border border-[#223654] bg-[#060C17] px-2.5 py-1.5 text-[11px] text-[#EAF3FF] disabled:opacity-55 focus:border-[#19C8F5] focus:outline-none cursor-pointer"
              >
                {selectedMake ? (
                  selectedMake.models.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))
                ) : (
                  <option value="Generic 16-Pin Bench">Generic 16-Pin Bench</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[9px] uppercase tracking-wider text-[#8FA4C0] mb-1">
                3. ECU Model &amp; Bench Profile
              </label>
              <select
                aria-label="Global ECU Profile Selector"
                value={selectedEcuProfileId || UNIVERSAL_BRAND_KEY}
                onChange={(e) => handleEcuProfileChange(e.target.value)}
                className="w-full rounded-md border border-[#223654] bg-[#060C17] px-2.5 py-1.5 text-[11px] font-semibold text-[#19C8F5] focus:border-[#19C8F5] focus:outline-none cursor-pointer"
              >
                <option value={UNIVERSAL_BRAND_KEY}>Universal 16-Pin Responder (7E8)</option>
                {availableProfiles.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.modelName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Verified 10-Field Specification Readout Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-2 text-[10px]">
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#7C90AB]">Production Years</div>
              <div className="text-[#EAF3FF] font-semibold truncate mt-0.5">{spec.productionYears}</div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#7C90AB]">Engine Type</div>
              <div className="text-[#EAF3FF] font-semibold truncate mt-0.5">{spec.engineType}</div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#7C90AB]">Displacement</div>
              <div className="text-[#EAF3FF] font-semibold truncate mt-0.5">{spec.engineDisplacement}</div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5">
              <div className="text-[8.5px] uppercase text-[#7C90AB]">ECU Maker / Family</div>
              <div className="text-[#19C8F5] font-semibold truncate mt-0.5">
                {spec.ecuManufacturer} · {spec.ecuFamily}
              </div>
            </div>
            <div className="aelp-alloy-subpanel rounded-md px-2.5 py-1.5 col-span-2 md:col-span-4 lg:col-span-1">
              <div className="text-[8.5px] uppercase text-[#7C90AB]">ECU Part # / HW ID</div>
              <div className="text-[#FCD34D] font-semibold truncate mt-0.5" title={spec.hardwareId}>
                {spec.ecuPartNumberRef}
              </div>
            </div>
          </div>

          {/* Connector, CAN Termination & Wake-Up Pins Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1C2E47] bg-[#050A13] px-2.5 py-1.5 text-[9.5px] text-[#B8CAE2]">
            <span className="truncate">
              <strong className="text-[#EAF3FF]">Hardware / MCU:</strong> {spec.hardwareId} ·{' '}
              <strong className="text-[#EAF3FF]">CAN:</strong> {spec.canTerminationSpec}
            </span>
            <span className="truncate text-[#86EFAC]">
              <strong>Bench Wake:</strong> {spec.wakeupPinsSummary}
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
