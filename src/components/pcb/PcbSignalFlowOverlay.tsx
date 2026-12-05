/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';
import { ArrowRight, Flame, GitBranch, Zap } from 'lucide-react';
import type {
  PcbNetCurrentFlowTelemetry,
  PcbSignalFlowStageNode,
} from '../../simulation/pcb/PcbDiagnosticEngine';

interface PcbSignalFlowOverlayProps {
  stages: PcbSignalFlowStageNode[];
  netCurrentFlowMap: Record<string, PcbNetCurrentFlowTelemetry>;
  selectedCompRef: string | null;
  effectiveNetId: string | null;
  isPowered: boolean;
  isSyntheticStress: boolean;
  isUploadedPhotoBoard?: boolean;
  onSelectStage: (refDes: string, netId: string) => void;
}

const ROLE_LABELS: Record<PcbSignalFlowStageNode['stageRole'], string> = {
  INPUT: 'INPUT',
  PROTECTION: 'PROTECT',
  REGULATION: 'REGULATE',
  DRIVER_IC: 'DRIVER IC',
  FILTER_PASSIVE: 'PASSIVE',
  OUTPUT: 'OUTPUT',
};

export const PcbSignalFlowOverlay: React.FC<PcbSignalFlowOverlayProps> = ({
  stages,
  netCurrentFlowMap,
  selectedCompRef,
  effectiveNetId,
  isPowered,
  isSyntheticStress,
  isUploadedPhotoBoard = false,
  onSelectStage,
}) => {
  if (stages.length === 0) return null;

  return (
    <section
      aria-label="Synchronized Schematic Signal-Flow Pipeline"
      className="shrink-0 border-t border-[#203653] bg-[#08101d]/96 px-3 py-2 font-mono text-[#EAF3FF]"
    >
      {/* Compact Header Strip */}
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-[0.9px] text-[#91A4BD] whitespace-nowrap">
          <GitBranch className="w-3.5 h-3.5 text-[#19C8F5] shrink-0" />
          <span>SCHEMATIC STAGE FLOW</span>
          <span className="text-[#203653]">·</span>
          <span className="text-[#EAF3FF]/85 tabular-nums">{stages.length} STAGES</span>
        </div>

        <div className="flex items-center gap-2 text-[9px] whitespace-nowrap">
          {isUploadedPhotoBoard ? (
            <span className="text-amber-300 font-semibold">
              UPLOADED PHYSICAL PCB · UNMEASURED (VERIFY WITH DMM)
            </span>
          ) : isSyntheticStress ? (
            <span className="px-1.5 py-0.5 rounded-[3px] bg-amber-950/80 border border-amber-500/70 text-amber-200 font-bold">
              SIMULATED THERMAL STRESS
            </span>
          ) : isPowered ? (
            <span className="px-1.5 py-0.5 rounded-[3px] bg-emerald-950/75 border border-emerald-500/60 text-emerald-300 font-bold">
              LIVE MNA COUPLED
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded-[3px] bg-[#0c1320] border border-[#2b3a4f] text-slate-400 font-semibold">
              BENCH PSU STANDBY (0.00V)
            </span>
          )}
        </div>
      </div>

      {/* Horizontal Scrollable Stage Cards */}
      <div className="flex items-stretch gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
        {stages.map((stage, idx) => {
          const isSelected = selectedCompRef === stage.refDes;
          const isNetHighlighted = effectiveNetId === stage.primaryNetId;
          const flow = netCurrentFlowMap[stage.primaryNetId];
          const prevStage = idx > 0 ? stages[idx - 1] : null;
          const showLiveTelemetry = !isUploadedPhotoBoard && stage.isMeasuredOnPhysicalBoard;
          const interStageDrop =
            showLiveTelemetry && prevStage && isPowered && stage.hasSharedNetWithPrev
              ? Number((prevStage.liveVoltageV - stage.liveVoltageV).toFixed(2))
              : null;

          const isCriticalTemp = showLiveTelemetry && stage.thermalStatus === 'CRITICAL_OVERHEAT';
          const isWarnTemp = showLiveTelemetry && stage.thermalStatus === 'WARNING';

          return (
            <React.Fragment key={`${stage.refDes}-${idx}`}>
              {idx > 0 && (
                <div
                  className="flex flex-col items-center justify-center px-0.5 shrink-0 text-[#5e7491]"
                  title={
                    stage.hasSharedNetWithPrev
                      ? `Shared net: ${stage.sharedNetName}`
                      : 'No shared net detected between these two stages'
                  }
                >
                  {stage.hasSharedNetWithPrev ? (
                    <>
                      <ArrowRight
                        className={`w-3.5 h-3.5 ${
                          showLiveTelemetry && flow?.isOverloaded
                            ? 'text-rose-400'
                            : showLiveTelemetry && flow?.isEnergized
                            ? 'text-[#19C8F5]'
                            : 'text-[#64748b]'
                        }`}
                      />
                      {interStageDrop !== null && Math.abs(interStageDrop) >= 0.05 && (
                        <span
                          className={`text-[8px] tabular-nums leading-none mt-0.5 ${
                            interStageDrop > 3 ? 'text-amber-300' : 'text-slate-400'
                          }`}
                        >
                          {interStageDrop > 0 ? `-${interStageDrop.toFixed(1)}V` : `+${Math.abs(interStageDrop).toFixed(1)}V`}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[10px] text-[#334155]" aria-hidden="true">·</span>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => onSelectStage(stage.refDes, stage.primaryNetId)}
                className={`min-w-[134px] max-w-[162px] shrink-0 rounded-[4px] border px-2 py-1.5 text-left transition cursor-pointer flex flex-col justify-between gap-1 ${
                  isSelected
                    ? 'bg-[#122038] border-[#19C8F5] shadow-[inset_0_1px_0_rgba(25,200,245,0.28)]'
                    : isCriticalTemp
                    ? 'bg-rose-950/45 border-rose-500/75 hover:border-rose-400'
                    : isNetHighlighted
                    ? 'bg-[#101c2d] border-amber-400/70'
                    : 'bg-[#0b1322] border-[#1f3149] hover:border-[#3b5980]'
                }`}
                title={`Focus ${stage.refDes} (${stage.marking}) on PCB · Net: ${stage.primaryNetId}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[8px] font-bold tracking-[0.7px] text-[#7ea0c4] uppercase truncate">
                    {ROLE_LABELS[stage.stageRole]}
                  </span>
                  {showLiveTelemetry ? (
                    <span
                      className={`text-[8.5px] font-bold tabular-nums inline-flex items-center gap-0.5 shrink-0 ${
                        isCriticalTemp
                          ? 'text-rose-300'
                          : isWarnTemp
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      {(isCriticalTemp || isWarnTemp) && <Flame className="w-2.5 h-2.5" />}
                      {Math.round(stage.tempC)}°C
                    </span>
                  ) : (
                    <span className="text-[8px] text-slate-500 shrink-0">OPTICAL</span>
                  )}
                </div>

                <div className="flex items-baseline justify-between gap-1.5 min-w-0">
                  <span className="text-[11px] font-extrabold text-amber-300 shrink-0">
                    {stage.refDes}
                  </span>
                  <span className="text-[9px] text-slate-300 truncate">{stage.marking}</span>
                </div>

                <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-[#1c2b40] text-[9.5px] tabular-nums">
                  {showLiveTelemetry ? (
                    <>
                      <span
                        className={`font-bold inline-flex items-center gap-0.5 ${
                          !isPowered
                            ? 'text-slate-400'
                            : Math.abs(stage.deltaV) >= 1.2
                            ? 'text-rose-300'
                            : 'text-[#4ade80]'
                        }`}
                      >
                        <Zap className="w-2.5 h-2.5 shrink-0" />
                        {stage.liveVoltageV.toFixed(2)}V
                      </span>
                      <span
                        className={`text-[8.5px] shrink-0 ${
                          flow?.isOverloaded
                            ? 'text-rose-300 font-bold'
                            : flow?.isEnergized
                            ? 'text-[#19C8F5]'
                            : 'text-slate-500'
                        }`}
                      >
                        {flow && flow.estimatedCurrentMa > 0 ? `${flow.estimatedCurrentMa}mA` : '0mA'}
                      </span>
                    </>
                  ) : (
                    <span className="text-[8.5px] text-amber-300/90 truncate">
                      {stage.primaryNetId === 'NET_UNASSIGNED'
                        ? 'Net unassigned'
                        : stage.primaryNetId}
                    </span>
                  )}
                </div>
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </section>
  );
};
