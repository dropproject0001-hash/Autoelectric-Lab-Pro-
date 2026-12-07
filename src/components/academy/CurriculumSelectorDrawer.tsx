/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Cloud,
  CloudOff,
  Compass,
  FileText,
  GraduationCap,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ACADEMY_CURRICULUM_MODULES,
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
import {
  getAcademyProgressSnapshot,
  subscribeAcademyProgress,
  syncAcademyProgressWithCloud,
  updateSelectedIndustryTrack,
  type AcademyProgressSnapshot,
} from '../../services/academyProgressService';
import {
  computeAdaptiveRecommendation,
  computeDomainMastery,
  computeStandardReadiness,
  isModuleLabCompleted,
} from '../../utils/academy/academyJourneyEngine';
import { AcademyJourneyTab } from './AcademyJourneyTab';
import { AcademyTracksTab } from './AcademyTracksTab';
import { AcademyMasteryTab } from './AcademyMasteryTab';
import { AcademyModuleQuizModal } from './AcademyModuleQuizModal';

export type AcademyHubTabId = 'JOURNEY' | 'TRACKS' | 'MASTERY';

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

  const [activeHubTab, setActiveHubTab] = useState<AcademyHubTabId>('JOURNEY');
  const [quizModule, setQuizModule] = useState<LabModule | null>(null);
  const [progressSnapshot, setProgressSnapshot] = useState<AcademyProgressSnapshot>(() =>
    getAcademyProgressSnapshot()
  );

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
    const unsub = subscribeAcademyProgress(setProgressSnapshot);
    return unsub;
  }, []);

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

  useEffect(() => {
    if (!isOpen) return;
    if (user?.uid && user?.emailVerified) {
      void syncAcademyProgressWithCloud();
    }
  }, [isOpen, user?.uid, user?.emailVerified]);

  const domainMastery = useMemo(
    () => computeDomainMastery(progressSnapshot.profile, completedExerciseCodes),
    [progressSnapshot.profile, completedExerciseCodes]
  );

  const standardReadiness = useMemo(
    () => computeStandardReadiness(progressSnapshot.profile, completedExerciseCodes),
    [progressSnapshot.profile, completedExerciseCodes]
  );

  const recommendation = useMemo(
    () => computeAdaptiveRecommendation(progressSnapshot.profile, completedExerciseCodes),
    [progressSnapshot.profile, completedExerciseCodes]
  );

  const completedCount = useMemo(
    () =>
      ACADEMY_CURRICULUM_MODULES.filter((m) =>
        isModuleLabCompleted(m, progressSnapshot.profile, completedExerciseCodes)
      ).length,
    [progressSnapshot.profile, completedExerciseCodes]
  );

  if (!isOpen) return null;

  const isSignedInVerified = Boolean(user?.uid && user?.emailVerified);

  const roleBadgeStyle =
    permissions.roleBadgeTone === 'amber'
      ? 'border-amber-400/60 bg-amber-950/60 text-amber-200'
      : permissions.roleBadgeTone === 'cyan'
        ? 'border-cyan-400/60 bg-cyan-950/60 text-cyan-200'
        : permissions.roleBadgeTone === 'emerald'
          ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-200'
          : 'border-slate-600 bg-slate-900 text-slate-300';

  const handleLaunchLab = (mod: LabModule) => {
    onStartLabExercise(mod);
    onClose();
  };

  const tabItems: Array<{
    id: AcademyHubTabId;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'JOURNEY',
      label: 'My Journey',
      icon: <Compass className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'TRACKS',
      label: 'Tracks & Modules',
      icon: <Layers className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'MASTERY',
      label: 'Mastery & Standards',
      icon: <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <div
      data-testid="curriculum-selector-drawer"
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Academy Lab Hub — Student Journey, Industry Tracks & Competency Mastery"
    >
      <div className="w-full max-w-6xl max-h-[92dvh] rounded-xl aelp-instrument-panel shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#08101E] gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-cyan-500/50 bg-cyan-950/60 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-hud text-sm sm:text-base font-bold tracking-wide text-slate-100 truncate">
                  Academy Lab Hub — Automotive Electrical Journey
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
                Hybrid TESDA NC II–III · ASE A6 · OEM L1–L3 · MNA Physics &amp; SHA-256 Practical Exam
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
              aria-label="Close Academy Lab Hub"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Bar + Progress & Cloud Sync Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#060B15] px-4 py-2 shrink-0">
          <nav
            aria-label="Academy Hub Views"
            className="flex items-center gap-1.5 overflow-x-auto"
          >
            {tabItems.map((tab) => {
              const isSelected = activeHubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`academy-hub-tab-${tab.id.toLowerCase()}`}
                  aria-current={isSelected ? 'page' : undefined}
                  onClick={() => setActiveHubTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-mono text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-cyan-400/75 bg-cyan-950/55 text-cyan-100'
                      : 'border-transparent bg-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900/70'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[10.5px] tabular-nums">
            <span className="text-slate-400">
              Assessed:{' '}
              <strong className="text-emerald-300">
                {completedCount}/{ACADEMY_CURRICULUM_MODULES.length}
              </strong>
            </span>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-slate-400">
              {progressSnapshot.syncStatus === 'CLOUD_SYNCED' ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Cloud Synced</span>
                </>
              ) : progressSnapshot.syncStatus === 'SYNCING' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                  <span className="text-cyan-300">Syncing...</span>
                </>
              ) : progressSnapshot.syncStatus === 'SYNC_ATTENTION' ? (
                <>
                  <CloudOff className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-amber-300">Offline Local</span>
                </>
              ) : (
                <span>Local Storage</span>
              )}
            </span>
          </div>
        </div>

        {/* Active Hub Tab Body */}
        <div className="flex-1 overflow-y-auto bg-[#070E1A]">
          {activeHubTab === 'JOURNEY' && (
            <AcademyJourneyTab
              lang={lang}
              profile={progressSnapshot.profile}
              completedExerciseCodes={completedExerciseCodes}
              activeModuleId={activeModuleId}
              recommendation={recommendation}
              domainMastery={domainMastery}
              onSelectTrack={updateSelectedIndustryTrack}
              onStartLabExercise={handleLaunchLab}
              onOpenModuleQuiz={setQuizModule}
              onJumpToMastery={() => setActiveHubTab('MASTERY')}
            />
          )}

          {activeHubTab === 'TRACKS' && (
            <AcademyTracksTab
              lang={lang}
              profile={progressSnapshot.profile}
              activeModuleId={activeModuleId}
              completedExerciseCodes={completedExerciseCodes}
              onStartLabExercise={handleLaunchLab}
              onOpenModuleQuiz={setQuizModule}
            />
          )}

          {activeHubTab === 'MASTERY' && (
            <AcademyMasteryTab
              profile={progressSnapshot.profile}
              completedExerciseCodes={completedExerciseCodes}
              domainMastery={domainMastery}
              standardReadiness={standardReadiness}
              syncStatus={progressSnapshot.syncStatus}
              lastSyncedAtMs={progressSnapshot.lastSyncedAtMs}
              isSignedInVerified={isSignedInVerified}
              onTriggerCloudSync={() => void syncAcademyProgressWithCloud()}
            />
          )}
        </div>
      </div>

      {/* Module-Linked Knowledge Check Quiz Modal */}
      {quizModule && (
        <AcademyModuleQuizModal
          module={quizModule}
          lang={lang}
          onClose={() => setQuizModule(null)}
          onLaunchLab={handleLaunchLab}
        />
      )}
    </div>
  );
};
