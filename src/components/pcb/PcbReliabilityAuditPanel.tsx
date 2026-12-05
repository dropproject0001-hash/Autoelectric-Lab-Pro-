/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle,
  CloudUpload,
  ExternalLink,
  Search,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import {
  getAllAutomotivePcbGuideEntries,
  getAutomotivePcbGuideAuditStats,
  searchAutomotivePcbGuide,
  syncAutomotivePcbGuideToFirestore,
  type AutomotivePcbGuideCloudSyncResult,
} from '../../services/pcb/automotivePcbGuideKnowledgeService';
import type { PcbBoardReliabilityReport } from '../../services/pcb/pcbReliabilityEngine';

interface PcbReliabilityAuditPanelProps {
  report: PcbBoardReliabilityReport;
  onSelectCompRef: (refDes: string) => void;
  onSpeakText?: (text: string, citation?: string) => void;
  onSetStatusMessage?: (msg: string) => void;
}

export const PcbReliabilityAuditPanel: React.FC<PcbReliabilityAuditPanelProps> = ({
  report,
  onSelectCompRef,
  onSpeakText,
  onSetStatusMessage,
}) => {
  const [guideSearch, setGuideSearch] = useState('');
  const [expandedGuideId, setExpandedGuideId] = useState<string | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [cloudSyncResult, setCloudSyncResult] = useState<AutomotivePcbGuideCloudSyncResult | null>(
    null
  );

  const auditStats = useMemo(() => getAutomotivePcbGuideAuditStats(), []);
  const allGuides = useMemo(() => getAllAutomotivePcbGuideEntries(), []);

  const filteredGuides = useMemo(() => {
    const q = guideSearch.trim();
    if (!q) return allGuides;
    return searchAutomotivePcbGuide(q, 8).map((h) => h.record);
  }, [guideSearch, allGuides]);

  const handleCloudSync = async () => {
    setSyncingCloud(true);
    try {
      const res = await syncAutomotivePcbGuideToFirestore();
      setCloudSyncResult(res);
      onSetStatusMessage?.(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync failed';
      setCloudSyncResult({
        status: 'OFFLINE_LOCAL_ONLY',
        checkedExistingCount: 0,
        addedToCloudCount: 0,
        updatedInCloudCount: 0,
        skippedDuplicateCount: 0,
        totalLocalUniqueCount: auditStats.uniqueEntries,
        message: msg,
      });
      onSetStatusMessage?.(msg);
    } finally {
      setSyncingCloud(false);
    }
  };

  const scoreToneClass =
    report.boardHealthScore >= 80
      ? 'text-emerald-300 border-emerald-500/40 bg-emerald-950/30'
      : report.boardHealthScore >= 55
        ? 'text-amber-300 border-amber-500/40 bg-amber-950/30'
        : 'text-rose-300 border-rose-500/40 bg-rose-950/30';

  const gradeGlyph =
    report.healthGrade === 'BENCH_READY'
      ? '● BENCH READY'
      : report.healthGrade === 'NEEDS_MACRO_CROP'
        ? '▲ NEEDS MACRO CROP'
        : report.healthGrade === 'ATTENTION_REQUIRED'
          ? '▲ ATTENTION REQUIRED'
          : '✖ CRITICAL INSPECTION';

  return (
    <div className="flex flex-col gap-3">
      {/* Board Health & Readiness Score Card */}
      <div className="bg-[#0F141D] border border-slate-700/60 rounded-[3px] p-3 flex flex-col gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-[1px] text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Automotive PCB Reliability Audit</span>
            </div>
            <div className="text-[11px] font-mono font-bold text-slate-100 mt-1">
              {gradeGlyph}
            </div>
          </div>
          <div
            className={`px-2.5 py-1.5 rounded-[3px] border font-mono tabular-nums text-right shrink-0 ${scoreToneClass}`}
          >
            <div className="text-[16px] font-bold leading-none">
              {report.boardHealthScore}
              <span className="text-[10px] opacity-75">/100</span>
            </div>
            <div className="text-[8.5px] uppercase tracking-wider mt-0.5 opacity-85">
              {report.measurementBasis === 'OPTICAL_ESTIMATE' ? 'OPTICAL EST.' : 'SIM BENCH'}
            </div>
          </div>
        </div>

        {/* Strict Honesty Disclosure */}
        <p className="text-[10px] text-slate-300 font-sans leading-relaxed bg-[#07090E] border border-slate-800 rounded-[2px] p-2">
          {report.measurementBasisDisclosure}
        </p>

        {/* Thermal Zone & Substrate Classification */}
        <div className="bg-[#07090E] border border-slate-800 rounded-[2px] p-2 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
            <span className="text-cyan-300 font-bold truncate">
              {report.inferredThermalZone.label}
            </span>
            <span className="text-amber-300 tabular-nums shrink-0">
              {report.inferredThermalZone.tempRange.split(' ')[0]}
            </span>
          </div>
          <div className="text-[9.5px] text-slate-400 font-sans">
            <strong className="text-slate-200">Substrate:</strong>{' '}
            {report.inferredThermalZone.recommendedSubstrate}
          </div>
          <div className="text-[9.5px] text-slate-400 font-sans">
            <strong className="text-slate-200">Copper / PTH:</strong>{' '}
            {report.inferredThermalZone.copperWeightGuidance}
          </div>
          <div className="text-[9px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
            Standards: {report.applicableStandards.join(' · ')}
          </div>
        </div>

        {/* Categorized IPC-6012 / CTI / Coating / Solder Checks */}
        <div className="flex flex-col gap-1.5">
          {report.checks.map((chk) => {
            const statusText =
              chk.status === 'PASS'
                ? '● PASS'
                : chk.status === 'ACTION_REQUIRED'
                  ? '✖ ACTION'
                  : '▲ ADVISORY';
            const statusColor =
              chk.status === 'PASS'
                ? 'text-emerald-300'
                : chk.status === 'ACTION_REQUIRED'
                  ? 'text-rose-300'
                  : 'text-amber-300';

            return (
              <div
                key={chk.id}
                className="bg-[#07090E] border border-slate-800 hover:border-slate-600 rounded-[2px] p-2 flex flex-col gap-1 transition"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[9.5px]">
                  <span className={`font-bold shrink-0 ${statusColor}`}>{statusText}</span>
                  <span className="text-slate-400 truncate">{chk.standardRef}</span>
                  {onSpeakText && (
                    <button
                      type="button"
                      onClick={() =>
                        onSpeakText(
                          `${chk.title}. ${chk.summary} Recommended bench action: ${chk.benchAction}`,
                          chk.standardRef
                        )
                      }
                      className="text-cyan-400 hover:text-cyan-200 p-0.5 shrink-0 cursor-pointer"
                      title="Speak this reliability check"
                    >
                      <Volume2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="text-[10.5px] font-bold text-slate-100">{chk.title}</div>
                <p className="text-[9.5px] text-slate-300 font-sans leading-relaxed">
                  {chk.summary}
                </p>
                <div className="text-[9.5px] text-cyan-200/90 font-sans">
                  <strong className="font-mono text-[9px] uppercase text-cyan-400">Next:</strong>{' '}
                  {chk.benchAction}
                </div>
                {chk.affectedRefDes.length > 0 && (
                  <div className="flex items-center flex-wrap gap-1 pt-1">
                    {chk.affectedRefDes.map((ref) => (
                      <button
                        key={`${chk.id}-${ref}`}
                        type="button"
                        onClick={() => onSelectCompRef(ref)}
                        className="px-1.5 py-0.5 rounded-[2px] bg-[#131924] border border-slate-700 hover:border-cyan-400 text-[9px] font-mono text-amber-300 cursor-pointer"
                      >
                        {ref}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Automotive PCB Engineering Guide Knowledge Hub (pcbandassembly.com — Deduplicated) */}
      <div className="bg-[#0F141D] border border-slate-700/60 rounded-[3px] p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-mono uppercase tracking-[1px] text-cyan-300 font-bold flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Automotive PCB Guide DB</span>
          </div>
          <a
            href={auditStats.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[9px] font-mono text-slate-400 hover:text-cyan-300 flex items-center gap-1 shrink-0"
          >
            <span>Source</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>

        {/* Deduplication & Cloud Sync Bar */}
        <div className="flex items-center justify-between gap-2 bg-[#07090E] border border-slate-800 rounded-[2px] px-2 py-1.5">
          <div className="text-[9.5px] font-mono text-slate-300 tabular-nums">
            <span className="text-emerald-300 font-bold">● {auditStats.uniqueEntries} UNIQUE</span>
            <span className="text-slate-500"> · </span>
            <span>{auditStats.duplicatesRemoved} DUPES · LOCAL AI SYNCED</span>
          </div>
          <button
            type="button"
            disabled={syncingCloud}
            onClick={handleCloudSync}
            className="hw-btn-blue px-2 py-1 rounded-[2px] text-[9px] font-mono font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <CloudUpload className="w-3 h-3" />
            <span>{syncingCloud ? 'Checking...' : 'Sync Cloud'}</span>
          </button>
        </div>

        {cloudSyncResult && (
          <div
            className={`text-[9.5px] font-sans px-2 py-1.5 rounded-[2px] border flex items-start gap-1.5 ${
              cloudSyncResult.status === 'SYNCED' ||
              cloudSyncResult.status === 'SKIPPED_ALL_DUPLICATES'
                ? 'bg-emerald-950/30 border-emerald-600/40 text-emerald-200'
                : 'bg-amber-950/30 border-amber-600/40 text-amber-200'
            }`}
          >
            {cloudSyncResult.status === 'SYNCED' ||
            cloudSyncResult.status === 'SKIPPED_ALL_DUPLICATES' ? (
              <CheckCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
            )}
            <span>{cloudSyncResult.message}</span>
          </div>
        )}

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={guideSearch}
            onChange={(e) => setGuideSearch(e.target.value)}
            placeholder="Search IPC-6012, CTI 600V, High-Tg, ENIG, solder fatigue..."
            className="w-full pl-7 pr-2 py-1.5 rounded-[2px] bg-[#07090E] border border-slate-700 text-[10.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 font-sans"
          />
        </div>

        {/* Guide Cards */}
        <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-0.5">
          {filteredGuides.map((guide) => {
            const isOpen = expandedGuideId === guide.id;
            return (
              <div
                key={guide.id}
                className="bg-[#07090E] border border-slate-800 rounded-[2px] p-2 flex flex-col gap-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedGuideId(isOpen ? null : guide.id)}
                    className="text-left text-[10px] font-bold text-slate-100 hover:text-cyan-300 leading-snug cursor-pointer"
                  >
                    {guide.title}
                  </button>
                  {onSpeakText && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(guide.voiceSummary, guide.sourceName)}
                      className="text-cyan-400 hover:text-cyan-200 p-0.5 shrink-0 cursor-pointer"
                      title="Read summary aloud"
                    >
                      <Volume2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="text-[8.5px] font-mono text-slate-400">
                  {guide.applicableStandards.slice(0, 4).join(' · ')}
                </div>
                {isOpen && (
                  <div className="pt-1.5 mt-1 border-t border-slate-800 flex flex-col gap-1.5 text-[9.5px] font-sans text-slate-300">
                    <p>{guide.summary}</p>
                    <div>
                      <div className="font-mono text-[8.5px] uppercase text-cyan-400 font-bold mb-0.5">
                        Key Engineering Specs
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {guide.keySpecs.slice(0, 4).map((spec, idx) => (
                          <li key={idx}>{spec}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="font-mono text-[8.5px] uppercase text-amber-400 font-bold mb-0.5">
                        Bench &amp; Failure Checkpoints
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {guide.diagnosticCheckpoints.slice(0, 3).map((chk, idx) => (
                          <li key={idx}>{chk}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
