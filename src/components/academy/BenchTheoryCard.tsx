/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { EcuPin, InjectedFault, PowerSupplyState } from '../../types/ecu';
import { resolveBenchCircuitTheory } from '../../data/academy/benchCircuitTheory';
import { getUniversityLabModuleById, type UniversityLabModule } from '../../data/universityLabCurriculum';

interface BenchTheoryCardProps {
  selectedPinId: string | null;
  pins: readonly EcuPin[];
  nodeVoltages: Record<string, number>;
  faults: readonly InjectedFault[];
  powerSupply: PowerSupplyState;
  onStartUniversityModule?: (module: UniversityLabModule) => void;
}

export const BenchTheoryCard: React.FC<BenchTheoryCardProps> = ({
  selectedPinId,
  pins,
  nodeVoltages,
  faults,
  powerSupply,
  onStartUniversityModule,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [lang, setLang] = useState<'EN' | 'TL'>('EN');

  const theory = useMemo(
    () => resolveBenchCircuitTheory(selectedPinId, pins),
    [selectedPinId, pins]
  );

  // Auto-open subtly when the student actively selects a pin/sensor on the bench
  useEffect(() => {
    if (selectedPinId) {
      setIsExpanded(true);
    }
  }, [selectedPinId]);

  const selectedPin = useMemo(
    () => (selectedPinId ? pins.find((p) => p.id === selectedPinId) ?? null : null),
    [selectedPinId, pins]
  );

  const liveVoltage =
    selectedPinId && typeof nodeVoltages[selectedPinId] === 'number'
      ? nodeVoltages[selectedPinId]
      : null;

  const activePinFault = useMemo(
    () =>
      selectedPinId
        ? faults.find((f) => f.pinId === selectedPinId && f.faultType !== 'NONE') ?? null
        : null,
    [selectedPinId, faults]
  );

  const relatedModule = useMemo(
    () => getUniversityLabModuleById(theory.relatedModuleId),
    [theory.relatedModuleId]
  );

  const disciplineLabel =
    theory.testDiscipline === 'COLD_PSU_OFF'
      ? 'Cold Check (PSU OFF)'
      : theory.testDiscipline === 'LIVE_PSU_ON'
        ? 'Live Test (PSU ON)'
        : 'Cold First · Then Live';

  const disciplineTone =
    theory.testDiscipline === 'COLD_PSU_OFF'
      ? 'text-emerald-300'
      : theory.testDiscipline === 'LIVE_PSU_ON'
        ? 'text-cyan-300'
        : 'text-amber-300';

  return (
    <section
      data-testid="bench-theory-card"
      data-theory-key={theory.key}
      aria-label="Why-We-Test Circuit Theory Card"
      className="shrink-0 rounded-xl border border-cyan-500/35 bg-[#081222] text-slate-100 overflow-hidden"
    >
      {/* Compact Collapsible Header */}
      <button
        type="button"
        data-testid="bench-theory-card-toggle"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((prev) => !prev)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 bg-[#0B182C] hover:bg-[#0F203A] transition-colors text-left cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider">
            <BookOpen className="w-3 h-3 text-cyan-400 shrink-0" aria-hidden="true" />
            <span className="text-cyan-300 font-bold">Why-We-Test</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-amber-300 truncate">{theory.pinLabel}</span>
          </div>
          <div className="mt-0.5 text-[11.5px] font-semibold text-slate-100 truncate">
            {theory.circuitTitle}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] tabular-nums">
          {liveVoltage !== null && (
            <span
              className={
                activePinFault
                  ? 'text-amber-300 font-bold'
                  : powerSupply.isOutputEnabled
                    ? 'text-cyan-200 font-bold'
                    : 'text-slate-400'
              }
            >
              {powerSupply.isOutputEnabled ? `${liveVoltage.toFixed(2)} V` : 'PSU OFF'}
            </span>
          )}
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          )}
        </div>
      </button>

      {/* Expandable Theory Body */}
      {isExpanded && (
        <div
          data-testid="bench-theory-card-body"
          className="px-3 py-2.5 space-y-2 border-t border-slate-800/90 text-[11px] leading-relaxed"
        >
          {/* Discipline + Language Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px]">
            <span className={`inline-flex items-center gap-1 font-semibold ${disciplineTone}`}>
              {theory.testDiscipline === 'LIVE_PSU_ON' ? (
                <Zap className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>{disciplineLabel}</span>
            </span>

            <div className="inline-flex items-center rounded border border-slate-700 bg-slate-950 overflow-hidden">
              <button
                type="button"
                onClick={() => setLang('EN')}
                className={`px-1.5 py-0.5 cursor-pointer ${
                  lang === 'EN' ? 'bg-cyan-950 text-cyan-200 font-bold' : 'text-slate-400'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('TL')}
                className={`px-1.5 py-0.5 cursor-pointer ${
                  lang === 'TL' ? 'bg-cyan-950 text-cyan-200 font-bold' : 'text-slate-400'
                }`}
              >
                TL
              </button>
            </div>
          </div>

          {/* Core Physics Explanation */}
          <p className="text-slate-200">
            {lang === 'TL' ? theory.whyWeTestTl : theory.whyWeTestEn}
          </p>

          {/* Expected Window & Fault Signature */}
          <div className="rounded-md border border-slate-800 bg-[#050B16] px-2.5 py-2 space-y-1 font-mono text-[10px]">
            <div>
              <span className="text-slate-400">Expected:</span>{' '}
              <span className="text-cyan-200 tabular-nums">{theory.expectedBenchWindow}</span>
            </div>
            <div className="text-slate-300 font-sans text-[10.5px] leading-snug">
              <span className="font-mono text-[9.5px] uppercase text-amber-300 font-bold mr-1">
                Fault Clue:
              </span>
              {theory.faultSignatureHint}
            </div>
          </div>

          {/* Active Injected Fault Callout (if present on selected pin) */}
          {activePinFault && (
            <div className="rounded-md border border-amber-500/45 bg-amber-950/35 px-2.5 py-1.5 flex items-start gap-1.5 text-[10.5px] text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Active bench fault on {selectedPin?.label || selectedPinId}:{' '}
                <strong className="font-mono">{activePinFault.faultType}</strong>
              </span>
            </div>
          )}

          {/* Footer Standards + Quick Lab Link */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 font-mono text-[9.5px]">
            <span className="text-slate-400">{theory.standardsBadge}</span>
            {relatedModule && onStartUniversityModule && (
              <button
                type="button"
                data-testid="bench-theory-launch-lab-btn"
                onClick={() => onStartUniversityModule(relatedModule)}
                className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-100 font-semibold cursor-pointer"
              >
                <GraduationCap className="w-3 h-3" aria-hidden="true" />
                <span>Practice {theory.relatedExerciseCode}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
