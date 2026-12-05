/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  FileCheck2,
  MousePointerClick,
  RefreshCw,
  Save,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { LOCAL_WORKSTATION_UID } from '../../services/benchStorageService';
import {
  compileAndArchiveSessionAuditReport,
  downloadRetainedSessionPdf,
  formatRemainingRetentionWindow,
  getActiveSessionAuditState,
  getRetainedSessionAuditReportsSync,
  getTechnicianShopProfile,
  listRetainedSessionAuditReports,
  purgeExpiredSessionAuditReports,
  recordSessionInteraction,
  saveTechnicianShopProfile,
  subscribeSessionAuditState,
  type ActiveSessionAuditState,
  type RetainedSessionAuditReport,
  type SessionTelemetrySnapshotInput,
  type TechnicianShopProfile,
} from '../../services/sessionAuditReportService';

export interface SessionAuditVaultPanelProps {
  uid?: string | null;
  snapshot: SessionTelemetrySnapshotInput;
  reportTitle?: string;
  clientName?: string;
  workOrderNumber?: string;
  vehicleInfo?: string;
  ecuProfileLabel?: string;
  technicianNotes?: string;
  onProfileUpdated?: (profile: TechnicianShopProfile) => void;
  onReportArchived?: (report: RetainedSessionAuditReport) => void;
}

export const SessionAuditVaultPanel: React.FC<SessionAuditVaultPanelProps> = ({
  uid,
  snapshot,
  reportTitle,
  clientName,
  workOrderNumber,
  vehicleInfo,
  ecuProfileLabel,
  technicianNotes,
  onProfileUpdated,
  onReportArchived,
}) => {
  const effectiveUid = uid || LOCAL_WORKSTATION_UID;

  const [sessionState, setSessionState] = useState<ActiveSessionAuditState>(() =>
    getActiveSessionAuditState()
  );
  const [profile, setProfile] = useState<TechnicianShopProfile>(() => getTechnicianShopProfile());
  const [retainedReports, setRetainedReports] = useState<RetainedSessionAuditReport[]>(() =>
    getRetainedSessionAuditReportsSync()
  );
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [showLiveStream, setShowLiveStream] = useState(false);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isSweeping, setIsSweeping] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Editable form state for Technician & Optional Shop Profile
  const [techNameInput, setTechNameInput] = useState(() => profile.technicianName);
  const [techEmailInput, setTechEmailInput] = useState(() => profile.technicianEmail);
  const [certLevelInput, setCertLevelInput] = useState(() => profile.certificationLevel);
  const [shopNameInput, setShopNameInput] = useState(() => profile.shopName || '');
  const [shopAddressInput, setShopAddressInput] = useState(() => profile.shopAddress || '');
  const [shopPhoneInput, setShopPhoneInput] = useState(() => profile.shopPhone || '');
  const [bayIdInput, setBayIdInput] = useState(() => profile.bayIdentifier || 'BAY-01');
  const [roNumberInput, setRoNumberInput] = useState(() => profile.repairOrderNumber || '');

  const refreshArchive = useCallback(async () => {
    setRetainedReports(getRetainedSessionAuditReportsSync());
    const list = await listRetainedSessionAuditReports(effectiveUid);
    setRetainedReports(list);
  }, [effectiveUid]);

  useEffect(() => {
    void refreshArchive();
    const unsub = subscribeSessionAuditState(() => {
      setSessionState(getActiveSessionAuditState());
      setProfile(getTechnicianShopProfile());
      setRetainedReports(getRetainedSessionAuditReportsSync());
    });
    return () => unsub();
  }, [refreshArchive]);

  const handleSaveShopProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveTechnicianShopProfile({
      technicianName: techNameInput.trim() || 'Master Diagnostic Technician',
      technicianEmail: techEmailInput.trim() || 'tech@autoelectriclab.local',
      certificationLevel: certLevelInput.trim() || 'Master Automotive Electrical Specialist',
      shopName: shopNameInput.trim(),
      shopAddress: shopAddressInput.trim(),
      shopPhone: shopPhoneInput.trim(),
      bayIdentifier: bayIdInput.trim() || 'BAY-01',
      repairOrderNumber: roNumberInput.trim(),
    });
    setProfile(updated);
    recordSessionInteraction({
      category: 'CLICK',
      targetLabel: 'Save Technician & Shop Profile',
      actionSummary: `Updated technician profile (${updated.technicianName}) & shop (${updated.shopName || 'Independent'})`,
      workspaceTab: 'REPORT_STUDIO',
    });
    onProfileUpdated?.(updated);
    setBannerNotice(
      `Saved technician profile (${updated.technicianName}) and optional shop details for future session PDFs.`
    );
    setShowProfileEditor(false);
  };

  const handleFinishAndArchiveSession = async () => {
    setIsCompiling(true);
    setBannerNotice(null);
    try {
      const compiled = await compileAndArchiveSessionAuditReport({
        triggerReason: 'SESSION_FINISH',
        uid: effectiveUid,
        reportTitle,
        clientName: clientName || profile.shopName || undefined,
        workOrderNumber: workOrderNumber || profile.repairOrderNumber || undefined,
        vehicleInfo,
        ecuProfileLabel,
        technicianNotes,
        snapshot,
        skipBrowserDownload: false,
        resetSessionLogAfterCompile: true,
      });
      setRetainedReports(getRetainedSessionAuditReportsSync());
      if (compiled) {
        onReportArchived?.(compiled.retainedReport);
        setBannerNotice(
          `Archived End-to-End Session PDF "${compiled.retainedReport.reportId}" (retained for 3 days, +${compiled.enrichment.enrichedCount} findings added to Central Knowledge DB).`
        );
      }
      void refreshArchive();
    } finally {
      setIsCompiling(false);
    }
  };

  const handleRunRetentionSweep = async () => {
    setIsSweeping(true);
    try {
      const res = await purgeExpiredSessionAuditReports(effectiveUid);
      await refreshArchive();
      setBannerNotice(
        res.purgedReportIds.length > 0
          ? `3-Day TTL Sweep purged ${res.purgedReportIds.length} expired report(s). ${res.remainingCount} active report(s) retained.`
          : `3-Day TTL Sweep verified: all ${res.remainingCount} retained session report(s) are within the 72-hour retention window.`
      );
    } finally {
      setIsSweeping(false);
    }
  };

  const formatElapsed = (ms: number): string => {
    const sec = Math.max(0, ms / 1000);
    const m = Math.floor(sec / 60);
    const s = (sec % 60).toFixed(1).padStart(4, '0');
    return `+${String(m).padStart(2, '0')}:${s}s`;
  };

  return (
    <section
      aria-label="End-to-End Session Audit Recorder and 3-Day Retention Vault"
      className="rounded-lg border border-slate-800 bg-[#0B0F17] text-slate-200 overflow-hidden"
    >
      {/* Top Single-Line Flight Recorder Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 bg-[#111827] border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300 font-mono">
            <span className="text-cyan-400">●</span>
            <span>SESSION RECORDER ACTIVE</span>
          </span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            ID: <strong className="text-slate-200">{sessionState.sessionId}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-300 tabular-nums">
            <MousePointerClick className="w-3.5 h-3.5 text-cyan-400" />
            <strong data-testid="session-audit-click-count">{sessionState.interactions.length}</strong>{' '}
            Clicks/UI Actions
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-300 tabular-nums">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <strong data-testid="session-audit-telemetry-count">
              {sessionState.telemetryDeltas.length}
            </strong>{' '}
            Telemetry Deltas
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-tech-shop-profile-btn"
            onClick={() => setShowProfileEditor((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[11px] font-semibold text-slate-200 transition cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              Tech &amp; Shop Profile ({profile.shopName ? profile.shopName : profile.technicianName})
            </span>
            {showProfileEditor ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            data-testid="toggle-live-audit-stream-btn"
            onClick={() => setShowLiveStream((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[11px] font-semibold text-slate-300 transition cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>Live Event Stream</span>
            {showLiveStream ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            data-testid="finish-session-audit-pdf-btn"
            disabled={isCompiling}
            onClick={() => void handleFinishAndArchiveSession()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-[11px] font-bold transition cursor-pointer"
            title="Compile end-to-end signed session PDF with all clicks and telemetry changes, store for 3 days, and enrich Central Knowledge DB"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>
              {isCompiling ? 'Archiving Session PDF...' : 'Finish & Archive Session PDF'}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerNotice && (
        <div
          data-testid="session-audit-banner"
          className="px-3.5 py-2 bg-emerald-950/60 border-b border-emerald-700/40 text-[11px] text-emerald-200 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{bannerNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="text-emerald-300 hover:text-white text-[10px] font-mono underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Collapsible Technician Profile & Optional Shop Details Form */}
      {showProfileEditor && (
        <form
          onSubmit={handleSaveShopProfile}
          className="p-3.5 bg-[#111827]/90 border-b border-slate-800 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-cyan-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100">
                Technician Identity &amp; Optional Shop Details (Embedded in Every Session PDF)
              </h3>
            </div>
            <span className="text-[10px] font-mono text-slate-400">
              Audit Traceability Profile
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Technician Full Name *
              </label>
              <input
                type="text"
                required
                aria-label="Technician Full Name"
                value={techNameInput}
                onChange={(e) => setTechNameInput(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Technician Email / ID *
              </label>
              <input
                type="text"
                required
                aria-label="Technician Email or ID"
                value={techEmailInput}
                onChange={(e) => setTechEmailInput(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Certification / Role Tier
              </label>
              <input
                type="text"
                aria-label="Certification or Role Tier"
                value={certLevelInput}
                onChange={(e) => setCertLevelInput(e.target.value)}
                placeholder="e.g. Master Auto-Electrician"
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Shop Name (Optional)
              </label>
              <input
                type="text"
                aria-label="Optional Shop Name"
                value={shopNameInput}
                onChange={(e) => setShopNameInput(e.target.value)}
                placeholder="e.g. RMATi Auto-Electrical Lab"
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Shop Address / Branch (Optional)
              </label>
              <input
                type="text"
                aria-label="Optional Shop Address"
                value={shopAddressInput}
                onChange={(e) => setShopAddressInput(e.target.value)}
                placeholder="e.g. Quezon City, Metro Manila"
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Shop Contact Phone (Optional)
              </label>
              <input
                type="text"
                aria-label="Optional Shop Contact Phone"
                value={shopPhoneInput}
                onChange={(e) => setShopPhoneInput(e.target.value)}
                placeholder="e.g. +63 917 555 0199"
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Service Bay / Bench ID (Optional)
              </label>
              <input
                type="text"
                aria-label="Optional Service Bay ID"
                value={bayIdInput}
                onChange={(e) => setBayIdInput(e.target.value)}
                placeholder="e.g. BAY-01"
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                Default Repair Order # (Optional)
              </label>
              <input
                type="text"
                aria-label="Optional Default Repair Order Number"
                value={roNumberInput}
                onChange={(e) => setRoNumberInput(e.target.value)}
                placeholder="e.g. RO-2026-0042"
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowProfileEditor(false)}
              className="px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="save-tech-shop-profile-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Technician &amp; Shop Profile</span>
            </button>
          </div>
        </form>
      )}

      {/* Collapsible Live Click & Telemetry Event Stream */}
      {showLiveStream && (
        <div className="p-3.5 bg-slate-950 border-b border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="border border-slate-800 rounded bg-[#0B0F17] overflow-hidden">
            <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] font-semibold text-cyan-300">
              <span>Chronological Click &amp; UI Interaction Stream</span>
              <span className="font-mono text-slate-400 tabular-nums">
                {sessionState.interactions.length} logged
              </span>
            </div>
            <div className="max-h-40 overflow-y-auto divide-y divide-slate-800/70 font-mono text-[10.5px]">
              {sessionState.interactions
                .slice(-25)
                .reverse()
                .map((ev) => (
                  <div key={ev.seq} className="px-2.5 py-1.5 flex items-start gap-2">
                    <span className="text-slate-500 tabular-nums shrink-0">
                      #{ev.seq} {formatElapsed(ev.elapsedMs)}
                    </span>
                    <span className="text-cyan-400 font-bold shrink-0">{ev.category}</span>
                    <span className="text-slate-200 truncate">
                      <strong>{ev.targetLabel}</strong> — {ev.actionSummary}
                    </span>
                  </div>
                ))}
            </div>
          </div>

          <div className="border border-slate-800 rounded bg-[#0B0F17] overflow-hidden">
            <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] font-semibold text-emerald-300">
              <span>Debounced MNA Electrical Telemetry Deltas</span>
              <span className="font-mono text-slate-400 tabular-nums">
                {sessionState.telemetryDeltas.length} logged
              </span>
            </div>
            <div className="max-h-40 overflow-y-auto divide-y divide-slate-800/70 font-mono text-[10.5px]">
              {sessionState.telemetryDeltas.length === 0 ? (
                <div className="p-3 text-slate-500">
                  No telemetry transitions recorded yet in this session.
                </div>
              ) : (
                sessionState.telemetryDeltas
                  .slice(-25)
                  .reverse()
                  .map((td) => (
                    <div key={td.seq} className="px-2.5 py-1.5 flex items-start gap-2">
                      <span className="text-slate-500 tabular-nums shrink-0">
                        #{td.seq} {formatElapsed(td.elapsedMs)}
                      </span>
                      <span className="text-emerald-400 font-bold shrink-0">{td.parameter}</span>
                      <span className="text-slate-300 truncate">
                        {td.previousValue} → <strong className="text-white">{td.currentValue}</strong>
                      </span>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3-Day Retained Session Audit Vault & Central Knowledge Harvest Table */}
      <div className="p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100">
              3-Day Retained Session PDF Archive &amp; Central Knowledge Harvest (Auto-Compile on Finish, Reset, Logout &amp; Export)
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              Retained Reports (72h TTL): <strong className="text-white">{retainedReports.length}</strong>
            </span>
            <button
              type="button"
              data-testid="verify-3day-ttl-sweep-btn"
              disabled={isSweeping}
              onClick={() => void handleRunRetentionSweep()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[10.5px] font-mono text-slate-300 cursor-pointer"
              title="Run 3-day retention TTL cleanup sweep across IndexedDB and Firestore"
            >
              <RefreshCw className={`w-3 h-3 ${isSweeping ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Verify 3-Day TTL Sweep</span>
            </button>
          </div>
        </div>

        {retainedReports.length === 0 ? (
          <div className="rounded border border-slate-800 bg-slate-950/70 p-3.5 text-xs text-slate-400 flex items-center justify-between gap-3">
            <span>
              No archived session PDFs in the 3-day retention vault yet. Reports are automatically compiled and archived when you finish a session, reset the bench, sign out, or export a signed A4 PDF.
            </span>
          </div>
        ) : (
          <div className="border border-slate-800 rounded overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-[#111827] text-slate-400 font-mono text-[10px] uppercase border-b border-slate-800">
                <tr>
                  <th className="py-2 px-2.5">Report ID &amp; Trigger</th>
                  <th className="py-2 px-2.5">Technician &amp; Shop</th>
                  <th className="py-2 px-2.5">Outcome</th>
                  <th className="py-2 px-2.5 text-right">Clicks / Deltas</th>
                  <th className="py-2 px-2.5">Central DB Enriched</th>
                  <th className="py-2 px-2.5">3-Day TTL Countdown</th>
                  <th className="py-2 px-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono">
                {retainedReports.map((rep) => {
                  const ttl = formatRemainingRetentionWindow(rep.expiresAtMs);
                  const isExpanded = expandedReportId === rep.reportId;
                  return (
                    <React.Fragment key={rep.reportId}>
                      <tr className="hover:bg-slate-900/70">
                        <td className="py-2 px-2.5">
                          <div className="font-bold text-slate-100">{rep.reportId}</div>
                          <div className="text-[10px] text-slate-400">
                            {rep.triggerReason} · {rep.sessionEndedAtIso.slice(0, 19).replace('T', ' ')}Z
                          </div>
                        </td>
                        <td className="py-2 px-2.5 font-sans">
                          <div className="font-semibold text-slate-200">
                            {rep.technicianProfile.technicianName}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {rep.technicianProfile.shopName || 'Independent Lab'} ·{' '}
                            {rep.technicianProfile.bayIdentifier || 'BAY-01'}
                          </div>
                        </td>
                        <td className="py-2 px-2.5">
                          <span
                            className={
                              rep.sessionSuccessStatus === 'RESOLVED' ||
                              rep.sessionSuccessStatus === 'TRAINING_COMPLETE'
                                ? 'text-emerald-400 font-bold'
                                : 'text-amber-400 font-bold'
                            }
                          >
                            ● {rep.sessionSuccessStatus}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums text-slate-200">
                          {rep.interactionCount} clicks / {rep.telemetryDeltaCount} Δ
                        </td>
                        <td className="py-2 px-2.5">
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <Database className="w-3 h-3 text-emerald-400" />
                            <span>+{rep.enrichedKnowledgeCount} verified</span>
                          </span>
                        </td>
                        <td className="py-2 px-2.5 tabular-nums">
                          <span
                            className={
                              ttl.expiringSoon ? 'text-amber-400 font-bold' : 'text-cyan-300'
                            }
                          >
                            {ttl.expiringSoon ? '▲ ' : '● '}
                            {ttl.label}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedReportId(isExpanded ? null : rep.reportId)
                              }
                              className="px-2 py-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[10px] text-slate-300 cursor-pointer"
                            >
                              {isExpanded ? 'Hide Audit' : 'Inspect'}
                            </button>
                            <button
                              type="button"
                              data-testid={`download-retained-pdf-${rep.reportId}`}
                              onClick={() => downloadRetainedSessionPdf(rep)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-500/50 hover:bg-cyan-500/30 text-[10px] font-bold text-cyan-200 cursor-pointer"
                              title="Download retained cryptographically signed A4 PDF"
                            >
                              <Download className="w-3 h-3" />
                              <span>PDF ({rep.pageCount}p)</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-950/90">
                          <td colSpan={7} className="p-3 space-y-2 text-[10.5px]">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                              <span className="text-cyan-300 font-bold inline-flex items-center gap-1">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                SHA-256 Seal: {rep.sha256Hash}
                              </span>
                              <span className="text-slate-400">
                                Auto-Deletes at {new Date(rep.expiresAtMs).toISOString()}
                              </span>
                            </div>
                            {rep.enrichedKnowledgeItems.length > 0 && (
                              <div className="space-y-1">
                                <div className="text-emerald-400 font-bold">
                                  Central Knowledge Database Enriched Findings:
                                </div>
                                <ul className="list-disc list-inside text-slate-300 font-sans space-y-0.5">
                                  {rep.enrichedKnowledgeItems.map((item, idx) => (
                                    <li key={idx}>{item}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
