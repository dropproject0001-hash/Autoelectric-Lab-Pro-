/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Crop,
  Download,
  ExternalLink,
  Layers,
  Repeat,
  SkipForward,
  Wrench,
  Zap,
} from 'lucide-react';
import type { ImageAnalysisHotspot } from '../../server/services/imageAnalysisTypes';
import {
  buildBoardDiagnosticMarkdownReport,
  buildBoardIntelligenceSummary,
  resolveComponentDiagnosticDossier,
} from '../../services/pcb/pcbVisionEnricher';
import { toSafeExternalHttpUrl } from '../../utils/safeExternalUrl';
import type { DetailedPcbComponent, ExtendedImageAnalysisNet } from './pcbScannerTypes';
import { ResistanceGauge } from './ResistanceGauge';
import { SmdShuntCurrentCalculator } from './SmdBenchMathWidgets';

interface PcbBoardIntelligenceCardProps {
  boardTitle: string;
  boardType?: string;
  analysisModel?: string;
  analysisSummary?: string;
  isUploadedPhotoBoard?: boolean;
  components: DetailedPcbComponent[];
  nets: ExtendedImageAnalysisNet[];
  hotspots: ImageAnalysisHotspot[];
  onFocusNextUnreadable?: (refDes: string) => void;
}

/**
 * Always-visible whole-board diagnostic brief at the top of the Inspector.
 * Persists the AI Vision board overview, shows decode coverage & ECU stage counts,
 * provides a 1-tap Next Unreadable triage queue, and exports a full Markdown report.
 */
export const PcbBoardIntelligenceCard: React.FC<PcbBoardIntelligenceCardProps> = ({
  boardTitle,
  boardType = 'Automotive ECU PCB',
  analysisModel = 'local-cv',
  analysisSummary,
  isUploadedPhotoBoard = false,
  components,
  nets,
  hotspots,
  onFocusNextUnreadable,
}) => {
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [queueCursor, setQueueCursor] = useState(0);

  const intel = useMemo(
    () => buildBoardIntelligenceSummary({ components, nets, hotspots }),
    [components, nets, hotspots]
  );

  if (components.length === 0 && !analysisSummary) {
    return null;
  }

  const handleNextUnreadable = () => {
    if (intel.unreadableQueue.length === 0 || !onFocusNextUnreadable) return;
    const idx = queueCursor % intel.unreadableQueue.length;
    const targetRef = intel.unreadableQueue[idx];
    setQueueCursor((idx + 1) % intel.unreadableQueue.length);
    onFocusNextUnreadable(targetRef);
  };

  const handleExportMarkdownReport = () => {
    const md = buildBoardDiagnosticMarkdownReport({
      boardTitle,
      boardType,
      analysisModel,
      analysisSummary: analysisSummary || '',
      isUploadedPhotoBoard,
      components,
      nets,
      hotspots,
    });
    try {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${boardTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-pcb-report.md`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore export errors in restricted environments
    }
  };

  return (
    <section
      aria-label="Board intelligence brief"
      className="rounded-[4px] border border-[#2b3648] bg-[#0d121a] p-2.5 text-[11px] text-slate-200 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setSummaryExpanded((v) => !v)}
          className="flex items-center gap-1.5 text-left min-w-0 cursor-pointer group"
          aria-expanded={summaryExpanded}
        >
          <Layers className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
          <span className="font-mono text-[10px] font-bold uppercase tracking-[1px] text-slate-100 truncate">
            Board Intelligence Brief
          </span>
          <span className="text-slate-500 group-hover:text-slate-300">
            {summaryExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </span>
        </button>

        <span className="font-mono text-[9.5px] tabular-nums text-[#38bdf8] shrink-0">
          {intel.decodeCoveragePct}% decoded
        </span>
      </div>

      {/* 4-Metric Tabular Telemetry Strip */}
      <div className="grid grid-cols-4 gap-1 font-mono text-center">
        <div className="rounded-[3px] border border-[#232d3b] bg-[#080c12] py-1 px-1">
          <div className="text-[8px] uppercase text-slate-500">Parts</div>
          <div className="text-[11.5px] font-bold tabular-nums text-slate-100">
            {intel.totalParts}
          </div>
        </div>
        <div className="rounded-[3px] border border-[#232d3b] bg-[#080c12] py-1 px-1">
          <div className="text-[8px] uppercase text-slate-500">Decoded</div>
          <div className="text-[11.5px] font-bold tabular-nums text-emerald-400">
            {intel.decodedOrVerifiedCount}
          </div>
        </div>
        <div className="rounded-[3px] border border-[#232d3b] bg-[#080c12] py-1 px-1">
          <div className="text-[8px] uppercase text-slate-500">Unread</div>
          <div
            className={`text-[11.5px] font-bold tabular-nums ${
              intel.unreadableCount > 0 ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {intel.unreadableCount}
          </div>
        </div>
        <div className="rounded-[3px] border border-[#232d3b] bg-[#080c12] py-1 px-1">
          <div className="text-[8px] uppercase text-slate-500">Nets</div>
          <div className="text-[11.5px] font-bold tabular-nums text-sky-300">
            {intel.totalNets}
          </div>
        </div>
      </div>

      {summaryExpanded && (
        <>
          {/* Persistent Vision / Board Overview */}
          {analysisSummary && (
            <p className="text-[10.5px] leading-relaxed text-slate-300 border-l-2 border-[#38bdf8]/60 pl-2">
              {analysisSummary}
            </p>
          )}

          {/* ECU Functional Subsystem Breakdown */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-[#1e2736] pt-1.5 font-mono text-[9.5px] tabular-nums text-slate-400">
            {intel.stageBreakdown
              .filter((s) => s.count > 0)
              .map((stage) => (
                <span key={stage.id} className="whitespace-nowrap">
                  {stage.label}{' '}
                  <strong className="text-slate-200">{stage.count}</strong>
                </span>
              ))}
            {intel.hotspotCount > 0 && (
              <span className="whitespace-nowrap text-rose-300">
                Hotspots <strong>{intel.hotspotCount}</strong>
              </span>
            )}
          </div>

          {/* Triage & Export Actions */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 font-mono">
            {intel.unreadableQueue.length > 0 && onFocusNextUnreadable && (
              <button
                type="button"
                onClick={handleNextUnreadable}
                className="hw-btn-amber flex-1 min-h-[28px] px-2 py-1 rounded-[3px] text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                title={`Jump to next unreadable IC (${intel.unreadableQueue[queueCursor % intel.unreadableQueue.length]}) for Macro Crop`}
              >
                <SkipForward className="w-3 h-3 shrink-0" />
                <span>
                  Next Unreadable ({intel.unreadableQueue[queueCursor % intel.unreadableQueue.length]})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportMarkdownReport}
              className="hw-btn min-h-[28px] px-2.5 py-1 rounded-[3px] text-[10px] font-semibold text-slate-200 hover:text-white inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              title="Download full BOM, decoded specs, DMM checklist, and netlist as Markdown"
            >
              <Download className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>Export Report (.md)</span>
            </button>
          </div>
        </>
      )}
    </section>
  );
};

interface PcbComponentBenchDossierProps {
  component: DetailedPcbComponent;
  isUploadedPhotoBoard?: boolean;
  onMacroCropComponent?: (comp: DetailedPcbComponent) => void;
}

/**
 * Live, always-visible Bench Diagnostic Dossier rendered directly inside the PART tab.
 * Surfaces verified OEM IC failure modes, pin checks, drop-in replacements, OR
 * live SMD resistance tolerance gauges and shunt current calculators without burying
 * them inside a collapsed accordion.
 */
export const PcbComponentBenchDossier: React.FC<PcbComponentBenchDossierProps> = ({
  component,
  isUploadedPhotoBoard = false,
  onMacroCropComponent,
}) => {
  const [showDropIns, setShowDropIns] = useState(false);

  const dossier = useMemo(
    () => resolveComponentDiagnosticDossier(component),
    [
      component.refDes,
      component.marking,
      component.decodedValue,
      component.packageType,
      component.category,
      component.circuitFunction,
    ]
  );

  // 1. OEM CATALOG MATCH DOSSIER
  if (dossier.matchType === 'OEM_CATALOG' && dossier.oemRecord) {
    const rec = dossier.oemRecord;
    const safeUrl = toSafeExternalHttpUrl(rec.provenance.sourceUrl);

    return (
      <div className="rounded-[4px] border border-emerald-500/40 bg-[#0b1318] p-2.5 flex flex-col gap-2 text-[10.5px]">
        <div className="flex items-start justify-between gap-2 border-b border-emerald-500/20 pb-1.5">
          <div className="min-w-0">
            <div className="font-mono text-[9px] font-bold uppercase tracking-[1px] text-emerald-400 flex items-center gap-1">
              <Zap className="w-3 h-3 shrink-0" />
              <span>Verified OEM ECU Bench Dossier</span>
            </div>
            <div className="font-mono text-[12px] font-bold text-slate-100 mt-0.5">
              {rec.partNumber}{' '}
              <span className="font-normal text-[10px] text-slate-400">
                · {rec.manufacturer} · {rec.packageType} ({rec.pinCount}-pin)
              </span>
            </div>
          </div>
          <span className="font-mono text-[9.5px] font-bold tabular-nums text-emerald-300 shrink-0">
            {Math.round((dossier.oemMatchConfidence || 0.9) * 100)}%
          </span>
        </div>

        <p className="text-slate-300 leading-relaxed">{rec.functionalSummary}</p>

        {rec.oemEcuPlatforms.length > 0 && (
          <div className="text-[10px] text-slate-400">
            <span className="font-semibold text-slate-300">Common ECU Platforms:</span>{' '}
            {rec.oemEcuPlatforms.join(' · ')}
          </div>
        )}

        {/* Power-OFF DMM & Supply Targets */}
        <div className="rounded-[3px] border border-[#243140] bg-[#080c11] p-2 space-y-1">
          <div className="font-mono text-[9px] font-bold uppercase tracking-[0.8px] text-sky-300">
            Bench Electrical &amp; Power-OFF DMM Targets
          </div>
          <div>
            <span className="text-slate-400 font-semibold">Supply Rail:</span>{' '}
            <span className="font-mono text-emerald-300">{rec.electricalBenchSpecs.supplyVoltage}</span>
          </div>
          <div>
            <span className="text-slate-400 font-semibold">Diode / Ohms Check:</span>{' '}
            <span className="text-slate-200">{rec.electricalBenchSpecs.diodeOrResistanceCheck}</span>
          </div>
          <div>
            <span className="text-slate-400 font-semibold">Thermal Watchpoint:</span>{' '}
            <span className="text-slate-300">{rec.electricalBenchSpecs.thermalNote}</span>
          </div>
        </div>

        {/* Key Pin-by-Pin Probing Targets */}
        {rec.electricalBenchSpecs.keyPinChecks.length > 0 && (
          <div className="rounded-[3px] border border-[#243140] bg-[#080c11] p-2">
            <div className="font-mono text-[9px] font-bold uppercase tracking-[0.8px] text-amber-300 mb-1">
              Key Pin-by-Pin Probing Targets
            </div>
            <ul className="space-y-0.5 font-mono text-[9.5px] text-slate-200">
              {rec.electricalBenchSpecs.keyPinChecks.map((check, i) => (
                <li key={i} className="leading-snug">
                  • {check}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Common Failure Modes & DTCs */}
        <div className="rounded-[3px] border border-rose-500/35 bg-[#160d10] p-2 space-y-1">
          <div className="font-mono text-[9px] font-bold uppercase tracking-[0.8px] text-rose-300 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>Failure Modes &amp; Associated DTCs</span>
          </div>
          <ul className="space-y-0.5 text-[10px] text-rose-100/90">
            {rec.visualAndFaultSignatures.commonFailureModes.slice(0, 3).map((fm, i) => (
              <li key={i} className="leading-snug">
                • {fm}
              </li>
            ))}
          </ul>
          {rec.visualAndFaultSignatures.associatedDtcs.length > 0 && (
            <div className="pt-1 font-mono text-[9.5px] text-rose-300">
              <span className="text-slate-400">DTCs:</span>{' '}
              {rec.visualAndFaultSignatures.associatedDtcs.join(' · ')}
            </div>
          )}
        </div>

        {/* Cross-References / Drop-In Replacements */}
        {dossier.dropInReplacements.length > 0 && (
          <div className="border-t border-[#1e2c3a] pt-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9.5px] text-slate-400">
                Cross-Ref:{' '}
                <strong className="text-slate-200">
                  {rec.crossReferences.slice(0, 3).join(', ')}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setShowDropIns((v) => !v)}
                className="font-mono text-[9.5px] text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Repeat className="w-3 h-3" />
                <span>{showDropIns ? 'Hide Rework' : 'Drop-In Notes'}</span>
              </button>
            </div>
            {showDropIns && (
              <div className="mt-1.5 space-y-1 rounded-[3px] border border-[#243140] bg-[#080c11] p-2 text-[9.5px]">
                {dossier.dropInReplacements.map((rep) => (
                  <div
                    key={rep.partNumber}
                    className="border-b border-white/5 pb-1 last:border-b-0 last:pb-0"
                  >
                    <div className="font-mono font-bold text-slate-100">{rep.partNumber}</div>
                    <div className="text-slate-400">{rep.compatibilityNote}</div>
                    <div className="text-amber-300/90">{rep.reworkPrecaution}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {safeUrl && (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-[9.5px] text-sky-400 hover:text-sky-300 hover:underline self-start"
          >
            <ExternalLink className="w-3 h-3" />
            <span>{rec.provenance.sourceSite} Reference</span>
          </a>
        )}
      </div>
    );
  }

  // 2. SMD PASSIVE / SHUNT / INDUCTOR / FUSE / SEMICONDUCTOR DOSSIER
  if (dossier.matchType === 'SMD_DECODER' && dossier.smdMatch) {
    const smd = dossier.smdMatch;
    return (
      <div className="rounded-[4px] border border-sky-500/40 bg-[#0b121a] p-2.5 flex flex-col gap-1.5 text-[10.5px]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-[9px] font-bold uppercase tracking-[1px] text-sky-400 flex items-center gap-1">
              <Cpu className="w-3 h-3 shrink-0" />
              <span>Live SMD Bench Verification</span>
            </div>
            <div className="font-mono text-[12px] font-bold text-emerald-400 tabular-nums mt-0.5">
              {smd.decodedValue}{' '}
              <span className="text-[10px] font-normal text-slate-300">· {smd.title}</span>
            </div>
          </div>
          <span className="font-mono text-[9.5px] text-slate-400 shrink-0 tabular-nums">
            {Math.round(smd.confidence * 100)}%
          </span>
        </div>

        {smd.contextNote && (
          <div className="font-mono text-[9.5px] text-sky-300">
            Context · {smd.contextNote}
          </div>
        )}

        {/* Interactive DMM Resistance Range Bar right inside PART Inspector */}
        {smd.toleranceWindow && <ResistanceGauge window={smd.toleranceWindow} />}

        {/* Interactive Shunt Current Calculator right inside PART Inspector */}
        {smd.kind === 'SMD_SHUNT_RESISTOR' &&
          typeof smd.numericOhms === 'number' &&
          smd.numericOhms > 0 && (
            <SmdShuntCurrentCalculator
              shuntOhms={smd.numericOhms}
              code={smd.code}
              dropPoints={smd.shuntVoltageDrops}
            />
          )}

        <div className="mt-1 space-y-1 border-t border-white/10 pt-1.5 text-[10px] text-slate-300">
          <div>
            <span className="font-semibold text-slate-400">Rating / Tolerance:</span>{' '}
            {smd.toleranceOrRating}
          </div>
          <div>
            <span className="font-semibold text-slate-400">ECU Role:</span> {smd.automotiveRole}
          </div>
          <div>
            <span className="font-semibold text-slate-400">DMM / LCR Target:</span>{' '}
            <span className="font-mono text-emerald-300">{smd.benchDmmTarget}</span>
          </div>
          <div className="rounded-[3px] border border-[#243140] bg-[#080c11] p-1.5 text-[9.5px] text-slate-200">
            <strong className="text-emerald-400">Bench Tip:</strong> {smd.proTip}
          </div>
        </div>
      </div>
    );
  }

  // 3. UNREADABLE OR OBSERVED-ONLY PLAYBOOK
  return (
    <div className="rounded-[4px] border border-[#2c3646] bg-[#0b1017] p-2.5 flex flex-col gap-2 text-[10.5px]">
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-[9.5px] font-bold uppercase tracking-[0.8px] text-amber-300 flex items-center gap-1">
          <Wrench className="w-3 h-3 shrink-0" />
          <span>
            {dossier.matchType === 'UNREADABLE'
              ? 'Bench Identification Playbook'
              : 'Bench Verification Steps'}
          </span>
        </div>
        {isUploadedPhotoBoard && onMacroCropComponent && (
          <button
            type="button"
            onClick={() => onMacroCropComponent(component)}
            className="hw-btn-amber px-2 py-0.5 rounded-[3px] font-mono text-[9.5px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
            title="Run native-resolution Macro Crop OCR on this component"
          >
            <Crop className="w-3 h-3" />
            <span>Macro Crop</span>
          </button>
        )}
      </div>

      <ul className="space-y-1 text-[10px] text-slate-300 leading-snug">
        {dossier.dmmBenchChecklist.map((step, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <CheckCircle2 className="w-3 h-3 text-slate-500 mt-0.5 shrink-0" />
            <span>{step}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
