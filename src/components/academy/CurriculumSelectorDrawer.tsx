/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  FileText,
  GraduationCap,
  KeyRound,
  Lock,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ACADEMY_CURRICULUM_MODULES,
  ACADEMY_TRAINING_LEVELS,
  type LabModule,
} from '../../data/academy/universityCurriculum';
import type { BilingualLang } from '../../types/aiAssistant';
import { useAuth } from '../../context/AuthContext';
import { useTrialAccess } from '../../context/TrialAccessContext';
import {
  fetchServerVerifiedAcademyPermissions,
  resolveAcademyPermissionsClientFallback,
  type AcademyPermissions,
} from '../../services/academyRbacService';

interface CurriculumSelectorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lang: BilingualLang;
  activeModuleId: string | null;
  completedExerciseCodes?: string[];
  onStartLabExercise: (module: LabModule) => void;
  onOpenInstructorVerifier?: () => void;
  onOpenProtectedRepairGuides?: () => void;
  onOpenAdminUserManager?: () => void;
}

export const CurriculumSelectorDrawer: React.FC<CurriculumSelectorDrawerProps> = ({
  isOpen,
  onClose,
  lang,
  activeModuleId,
  completedExerciseCodes = [],
  onStartLabExercise,
  onOpenInstructorVerifier,
  onOpenProtectedRepairGuides,
  onOpenAdminUserManager,
}) => {
  const { user } = useAuth();
  const {
    accessMode,
    trialRecord,
    isAdminUnlocked,
    isMasterAdminOrOwner,
  } = useTrialAccess();

  const clientFallback = useMemo(
    () =>
      resolveAcademyPermissionsClientFallback({
        isMasterAdminOrOwner,
        isAdminUnlocked,
        isSignedInWithGoogle: Boolean(user?.emailVerified || user?.uid),
        accessMode,
        trialDurationHours: trialRecord?.durationHours ?? null,
      }),
    [isMasterAdminOrOwner, isAdminUnlocked, user, accessMode, trialRecord?.durationHours]
  );

  const [permissions, setPermissions] = useState<AcademyPermissions>(clientFallback);

  useEffect(() => {
    setPermissions(clientFallback);
    if (!isOpen) return;
    let cancelled = false;
    void fetchServerVerifiedAcademyPermissions(clientFallback).then((verified) => {
      if (!cancelled) setPermissions(verified);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, clientFallback]);

  if (!isOpen) return null;

  const completedSet = new Set(completedExerciseCodes.map((c) => c.toUpperCase()));
  const completedCount = ACADEMY_CURRICULUM_MODULES.filter((m) =>
    completedSet.has(m.exerciseCode.toUpperCase())
  ).length;

  const roleBadgeStyle =
    permissions.roleBadgeTone === 'amber'
      ? 'border-amber-400/60 bg-amber-950/60 text-amber-200'
      : permissions.roleBadgeTone === 'cyan'
      ? 'border-cyan-400/60 bg-cyan-950/60 text-cyan-200'
      : permissions.roleBadgeTone === 'emerald'
      ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-200'
      : 'border-slate-600 bg-slate-900 text-slate-300';

  return (
    <div
      data-testid="curriculum-selector-drawer"
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Academy Bench Role-Based Curriculum & Assessment Matrix"
    >
      <div className="w-full max-w-6xl max-h-[92dvh] rounded-xl aelp-instrument-panel shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#08101E] gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-cyan-500/50 bg-cyan-950/60 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-hud text-sm sm:text-base font-bold tracking-wide text-slate-100 truncate">
                  Academy Bench — Role-Based Training &amp; Assessment
                </h2>
                <span
                  data-testid="academy-rbac-role-badge"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] font-bold uppercase ${roleBadgeStyle}`}
                >
                  <ShieldCheck className="w-3 h-3" />
                  <span>{permissions.roleLabel}</span>
                </span>
              </div>
              <p className="font-mono text-[10.5px] text-slate-400 truncate">
                Verified MNA Physics · Cold-Check Safety Order · Anti-Cheating SHA-256 Exam PDF
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Protected Repair Guides (Instructor / Admin / Certified Tech) */}
            {onOpenProtectedRepairGuides && (
              <button
                type="button"
                disabled={!permissions.canAccessProtectedRepairGuides}
                onClick={() => {
                  if (!permissions.canAccessProtectedRepairGuides) return;
                  onClose();
                  onOpenProtectedRepairGuides();
                }}
                title={
                  permissions.canAccessProtectedRepairGuides
                    ? 'Open Protected OEM Repair Guides & Reference Manuals'
                    : 'Locked in Student Assessment Mode — requires Technician, Instructor, or Admin role'
                }
                className="hw-btn px-2.5 py-1.5 rounded-md font-mono text-[10.5px] inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {permissions.canAccessProtectedRepairGuides ? (
                  <FileText className="w-3.5 h-3.5 text-cyan-300" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>Repair Guides</span>
              </button>
            )}

            {/* Instructor QR Verifier (Gated by RBAC: Instructor / Administrator only) */}
            {onOpenInstructorVerifier && (
              <button
                type="button"
                data-testid="academy-instructor-verifier-btn"
                disabled={!permissions.canUseInstructorQrVerifier}
                onClick={() => {
                  if (!permissions.canUseInstructorQrVerifier) return;
                  onOpenInstructorVerifier();
                }}
                title={
                  permissions.canUseInstructorQrVerifier
                    ? 'Verify Student SHA-256 Practical Exam QR Signatures'
                    : 'Restricted to Instructor & Administrator roles'
                }
                className={`hw-btn px-2.5 py-1.5 rounded-md font-mono text-[10.5px] inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                  permissions.canUseInstructorQrVerifier ? 'hw-btn-amber' : ''
                }`}
              >
                {permissions.canUseInstructorQrVerifier ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>Instructor QR Verifier</span>
              </button>
            )}

            {/* Admin User & PIN Management (Administrator exclusively) */}
            {permissions.canManageUsersAndPins && onOpenAdminUserManager && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdminUserManager();
                }}
                className="hw-btn px-2.5 py-1.5 rounded-md border-amber-400/55 text-amber-200 font-mono text-[10.5px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-300" />
                <span>Manage Users &amp; PINs</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
              aria-label="Close Curriculum Selector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Role Permissions & Training Progress Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#060B15] px-4 py-2 font-mono text-[10.5px]">
          <div className="flex flex-wrap items-center gap-3 text-slate-300">
            <span>
              Role Scope:{' '}
              <strong className="text-cyan-300">
                {permissions.role === 'ADMINISTRATOR'
                  ? 'Full Lab + Instructor Verifier + User/PIN Admin'
                  : permissions.role === 'INSTRUCTOR'
                  ? 'Curriculum Control + QR Exam Verifier + Protected Manuals'
                  : permissions.role === 'TECHNICIAN'
                  ? 'Bench Modules + Protected Repair Manuals'
                  : 'Guided Practical Assessments (Answer Keys & Manuals Locked)'}
              </strong>
            </span>
            {permissions.serverVerified && (
              <span className="rounded border border-emerald-500/40 bg-emerald-950/50 px-1.5 py-0.5 text-[9px] text-emerald-300">
                Backend RBAC Verified
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400">Training Progress:</span>
            <span className="font-bold text-emerald-300 tabular-nums">
              {completedCount} / {ACADEMY_CURRICULUM_MODULES.length} Assessed
            </span>
          </div>
        </div>

        {/* 3-Column Difficulty Selector Grid */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
          {ACADEMY_TRAINING_LEVELS.map((tier) => {
            const tierModules = ACADEMY_CURRICULUM_MODULES.filter((m) => m.level === tier.id);
            const accentBorder =
              tier.accentTone === 'emerald'
                ? 'border-emerald-500/45 bg-emerald-950/15'
                : tier.accentTone === 'amber'
                  ? 'border-amber-500/45 bg-amber-950/15'
                  : 'border-rose-500/45 bg-rose-950/15';
            const badgeClass =
              tier.accentTone === 'emerald'
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                : tier.accentTone === 'amber'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                  : 'bg-rose-500/20 text-rose-200 border-rose-500/50';

            return (
              <section
                key={tier.id}
                data-tier-column={tier.id}
                className={`rounded-xl border p-3 flex flex-col gap-3 ${accentBorder}`}
              >
                <div className="space-y-1 border-b border-slate-800/80 pb-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold uppercase ${badgeClass}`}
                    >
                      {tier.shortLabel}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {tierModules.length} Modules
                    </span>
                  </div>
                  <h3 className="font-hud text-sm font-bold text-slate-100">
                    {tier.titleTaglish}
                  </h3>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {tier.subtitleTaglish}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {tierModules.map((mod) => {
                    const isActive = activeModuleId === mod.id;
                    const isCompleted = completedSet.has(mod.exerciseCode.toUpperCase());
                    return (
                      <article
                        key={mod.id}
                        className={`rounded-lg border p-3 space-y-2 transition-colors ${
                          isActive
                            ? 'border-cyan-400 bg-cyan-950/35'
                            : 'border-slate-800 bg-slate-900/75 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-cyan-300">
                            {isCompleted && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                            <span>{mod.exerciseCode}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-[9.5px] text-slate-300 truncate max-w-[170px]">
                            <Cpu className="w-3 h-3 text-cyan-400 shrink-0" />
                            <span className="truncate">{mod.targetUnit}</span>
                          </span>
                        </div>

                        <h4 className="font-hud text-xs font-bold text-slate-100 leading-snug">
                          {mod.titleTaglish}
                        </h4>
                        <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                          {mod.objectiveTaglish}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="font-mono text-[10px] text-slate-400 inline-flex items-center gap-1">
                            <BookOpen className="w-3 h-3" />
                            {mod.steps.length} steps
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onStartLabExercise(mod);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-cyan-500/70 bg-cyan-600/25 hover:bg-cyan-500/35 text-cyan-100 font-mono text-[10.5px] font-semibold cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>
                              {lang === 'TL' ? 'Start Lab Exercise' : 'Start Lab Exercise'}
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
