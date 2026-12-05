/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  AdminSessionProfile,
  AdminTrialAuditSummary,
  ClientClaimedFreeTrialDevice,
  ClientStaffIssuerRecord,
  ClientTrialAuditEvent,
  ClientTrialPinRecord,
  DeviceTrialEligibility,
  fetchAdminTrialPinsList,
  fetchTrialDeviceStatus,
  getAdminPinToken,
  getAdminSessionProfile,
  loginAdminWithGoogleClient,
  PublicTrialDeviceUsage,
  readDurableFreeTrialHint,
  readLocalFreeTrialHint,
  redeemTrialPinClient,
  registerSelfServiceTrialClient,
  setActiveTrialToken,
  setAdminPinToken,
  StaffRole,
  subscribeAdminSessionChanges,
  subscribeTrialLockEvents,
  TrialRegistrationError,
} from '../services/trialPinClientService';
import { useAuth } from './AuthContext';
import { isVerifiedOwnerEmail } from '../constants/branding';

export type AccessCapabilityMode =
  | 'ADMIN'
  | 'TRIAL_ACTIVE'
  | 'TRIAL_EXPIRED'
  | 'TRIAL_REVOKED'
  | 'SESSION_REPLACED'
  | 'UNLICENSED';

export type AccessModalTab = 'TRIAL_PIN' | 'ADMIN_GEN';

interface TrialAccessContextValue {
  accessReady: boolean;
  accessMode: AccessCapabilityMode;
  trialRecord: ClientTrialPinRecord | null;
  deviceTrialEligibility: DeviceTrialEligibility | null;
  replacedByDeviceLabel: string | null;
  lastTakeoverNotice: string | null;
  clearTakeoverNotice: () => void;
  expiresAtMs: number | null;
  remainingSeconds: number | null;
  isLowTimeWarning: boolean;
  activeDeviceCount: number;
  activeTotalActivations: number;
  activeUsageHistory: PublicTrialDeviceUsage[];
  hasActiveProAccess: boolean;
  isBenchEntryAuthorized: boolean;
  canUseAi: boolean;
  canUseExports: boolean;
  isAdminUnlocked: boolean;
  isMasterAdminOrOwner: boolean;
  staffRole: StaffRole | null;
  staffDisplayName: string | null;
  isSuperAdmin: boolean;
  adminAuditTrials: ClientTrialPinRecord[];
  adminAuditLog: ClientTrialAuditEvent[];
  adminAuditSummary: AdminTrialAuditSummary | null;
  adminStaffIssuers: ClientStaffIssuerRecord[];
  adminClaimedDevices: ClientClaimedFreeTrialDevice[];
  adminAuditServerSkewMs: number;
  adminAuditLoading: boolean;
  adminAuditError: string | null;
  refreshAdminAuditData: () => Promise<void>;
  loginAdminWithGoogle: () => Promise<AdminSessionProfile>;
  lockNotice: string | null;
  isModalOpen: boolean;
  initialModalTab: AccessModalTab;
  openAccessModal: (options?: { tab?: AccessModalTab; notice?: string }) => void;
  closeAccessModal: () => void;
  clearLockNotice: () => void;
  redeemTrialPin: (pin: string, deviceLabel?: string) => Promise<{
    newlyActivated: boolean;
    tookOverFromLabel: string | null;
    trial: ClientTrialPinRecord;
  }>;
  registerSelfServiceTrial: (params: {
    technicianName: string;
    bayLabel?: string;
    deferEntry?: boolean;
  }) => Promise<{
    trial: ClientTrialPinRecord;
    plainPin: string;
    formattedPin: string;
  }>;
  confirmPendingTrialEntry: () => void;
  refreshAccessStatus: () => Promise<void>;
  markAdminSessionActive: (active: boolean) => void;
  enterBenchAsAdmin: () => void;
  lockBenchSession: () => void;
}

const TrialAccessContext = createContext<TrialAccessContextValue>({
  accessReady: false,
  accessMode: 'UNLICENSED',
  trialRecord: null,
  deviceTrialEligibility: null,
  replacedByDeviceLabel: null,
  lastTakeoverNotice: null,
  clearTakeoverNotice: () => {},
  expiresAtMs: null,
  remainingSeconds: null,
  isLowTimeWarning: false,
  activeDeviceCount: 0,
  activeTotalActivations: 0,
  activeUsageHistory: [],
  hasActiveProAccess: false,
  isBenchEntryAuthorized: false,
  canUseAi: false,
  canUseExports: false,
  isAdminUnlocked: false,
  isMasterAdminOrOwner: false,
  staffRole: null,
  staffDisplayName: null,
  isSuperAdmin: false,
  adminAuditTrials: [],
  adminAuditLog: [],
  adminAuditSummary: null,
  adminStaffIssuers: [],
  adminClaimedDevices: [],
  adminAuditServerSkewMs: 0,
  adminAuditLoading: false,
  adminAuditError: null,
  refreshAdminAuditData: async () => {},
  loginAdminWithGoogle: async () => {
    throw new Error('TrialAccessProvider not mounted');
  },
  lockNotice: null,
  isModalOpen: false,
  initialModalTab: 'TRIAL_PIN',
  openAccessModal: () => {},
  closeAccessModal: () => {},
  clearLockNotice: () => {},
  redeemTrialPin: async () => {
    throw new Error('TrialAccessProvider not mounted');
  },
  registerSelfServiceTrial: async () => {
    throw new Error('TrialAccessProvider not mounted');
  },
  confirmPendingTrialEntry: () => {},
  refreshAccessStatus: async () => {},
  markAdminSessionActive: () => {},
  enterBenchAsAdmin: () => {},
  lockBenchSession: () => {},
});

export function formatTrialCountdown(totalSeconds: number | null): string {
  if (totalSeconds === null || totalSeconds <= 0) return '00:00:00';
  const days = Math.floor(totalSeconds / 86400);
  const hrs = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const hms = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

export const TrialAccessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user: googleUser, authReady: firebaseAuthReady } = useAuth();
  const isGoogleSignedIn = Boolean(googleUser && googleUser.emailVerified);
  const isOwnerGoogleAccount = Boolean(
    googleUser && googleUser.emailVerified && isVerifiedOwnerEmail(googleUser.email)
  );
  const [accessReady, setAccessReady] = useState(false);
  const [accessMode, setAccessMode] = useState<AccessCapabilityMode>('UNLICENSED');
  const [trialRecord, setTrialRecord] = useState<ClientTrialPinRecord | null>(null);
  const [deviceTrialEligibility, setDeviceTrialEligibility] =
    useState<DeviceTrialEligibility | null>(() => readLocalFreeTrialHint());
  const [replacedByDeviceLabel, setReplacedByDeviceLabel] = useState<string | null>(null);
  const [lastTakeoverNotice, setLastTakeoverNotice] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [serverSkewMs, setServerSkewMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [pendingSelfServiceEntry, setPendingSelfServiceEntry] = useState(false);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(() => Boolean(getAdminPinToken()));
  const [adminProfile, setAdminProfile] = useState<AdminSessionProfile | null>(() =>
    getAdminSessionProfile()
  );
  const [adminEnteredBench, setAdminEnteredBench] = useState(false);
  const [isManuallyLocked, setIsManuallyLocked] = useState(false);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [initialModalTab, setInitialModalTab] = useState<AccessModalTab>('TRIAL_PIN');
  const [adminAuditTrials, setAdminAuditTrials] = useState<ClientTrialPinRecord[]>([]);
  const [adminAuditLog, setAdminAuditLog] = useState<ClientTrialAuditEvent[]>([]);
  const [adminAuditSummary, setAdminAuditSummary] = useState<AdminTrialAuditSummary | null>(null);
  const [adminStaffIssuers, setAdminStaffIssuers] = useState<ClientStaffIssuerRecord[]>([]);
  const [adminClaimedDevices, setAdminClaimedDevices] = useState<ClientClaimedFreeTrialDevice[]>(
    []
  );
  const [adminAuditServerSkewMs, setAdminAuditServerSkewMs] = useState(0);
  const [adminAuditLoading, setAdminAuditLoading] = useState(false);
  const [adminAuditError, setAdminAuditError] = useState<string | null>(null);

  const computeRemaining = useCallback(
    (targetExpiryMs: number | null, skewMs: number): number | null => {
      if (!targetExpiryMs) return null;
      const estimatedServerNow = Date.now() + skewMs;
      return Math.max(0, Math.floor((targetExpiryMs - estimatedServerNow) / 1000));
    },
    []
  );

  const refreshAccessStatus = useCallback(async () => {
    try {
      // 1. Check Master Admin / Staff in-memory PIN session
      if (getAdminPinToken()) {
        setIsAdminUnlocked(true);
        setAdminProfile(getAdminSessionProfile());
        setAccessMode('ADMIN');
        setTrialRecord(null);
        setExpiresAtMs(null);
        setRemainingSeconds(null);
        setReplacedByDeviceLabel(null);
        setLockNotice(null);
        return;
      }

      // 2. Check 8-digit Access PIN status & one-device free-trial eligibility
      const trialStatus = await fetchTrialDeviceStatus();
      const skew = trialStatus.serverNowMs - Date.now();
      setServerSkewMs(skew);
      setTrialRecord(trialStatus.trial);
      if (trialStatus.deviceTrialEligibility) {
        setDeviceTrialEligibility(trialStatus.deviceTrialEligibility);
      }

      if (
        trialStatus.accessState === 'TRIAL_ACTIVE' &&
        trialStatus.hasAccess &&
        Boolean(trialStatus.trialToken) &&
        trialStatus.trial?.expiresAtMs
      ) {
        setAccessMode('TRIAL_ACTIVE');
        setExpiresAtMs(trialStatus.trial.expiresAtMs);
        setRemainingSeconds(computeRemaining(trialStatus.trial.expiresAtMs, skew));
        setReplacedByDeviceLabel(null);
        setLockNotice(null);
      } else if (trialStatus.accessState === 'SESSION_REPLACED') {
        const takeoverDevice = trialStatus.replacedByDeviceLabel ?? null;
        setActiveTrialToken(null);
        setAccessMode('SESSION_REPLACED');
        setExpiresAtMs(null);
        setRemainingSeconds(0);
        setReplacedByDeviceLabel(takeoverDevice);
        setLockNotice(
          takeoverDevice
            ? `Session Ended — This account was signed in on ${takeoverDevice}, so this workstation was automatically logged out.`
            : 'Session Ended — This account was signed in on another device, so this workstation was automatically logged out.'
        );
        setIsModalOpen(false);
      } else if (trialStatus.accessState === 'TRIAL_EXPIRED') {
        setAccessMode('TRIAL_EXPIRED');
        setExpiresAtMs(trialStatus.trial?.expiresAtMs ?? null);
        setRemainingSeconds(0);
        setReplacedByDeviceLabel(null);
      } else if (trialStatus.accessState === 'TRIAL_REVOKED') {
        setAccessMode('TRIAL_REVOKED');
        setExpiresAtMs(trialStatus.trial?.expiresAtMs ?? null);
        setRemainingSeconds(0);
        setReplacedByDeviceLabel(null);
      } else {
        setAccessMode('UNLICENSED');
        setExpiresAtMs(null);
        setRemainingSeconds(null);
        setReplacedByDeviceLabel(null);
      }
    } catch {
      // Non-fatal offline tolerance: restore durable IndexedDB claim hint if localStorage was cleared
      const durableHint = await readDurableFreeTrialHint();
      if (durableHint) {
        setDeviceTrialEligibility((prev) => prev ?? durableHint);
      }
    } finally {
      setAccessReady(true);
    }
  }, [computeRemaining]);

  useEffect(() => {
    void refreshAccessStatus();
  }, [refreshAccessStatus]);

  // Listen for server 401/403 TRIAL_EXPIRED / TRIAL_REVOKED / SESSION_REPLACED events on any AI route
  useEffect(() => {
    return subscribeTrialLockEvents((code, message, meta) => {
      if (code === 'SESSION_REPLACED') {
        setAccessMode('SESSION_REPLACED');
        setReplacedByDeviceLabel(meta?.replacedByDeviceLabel ?? null);
        setRemainingSeconds(0);
        setLockNotice(
          meta?.replacedByDeviceLabel
            ? `Session Ended — This account was signed in on ${meta.replacedByDeviceLabel}, so this workstation was automatically logged out.`
            : message ||
                'Session Ended — This account was signed in on another device, so this workstation was automatically logged out.'
        );
      } else {
        setAccessMode(code === 'TRIAL_REVOKED' ? 'TRIAL_REVOKED' : 'TRIAL_EXPIRED');
        setReplacedByDeviceLabel(null);
        setRemainingSeconds(0);
        setLockNotice(message);
      }
      setInitialModalTab('TRIAL_PIN');
      setIsModalOpen(false);
    });
  }, []);

  // Keep React admin session state in sync if in-memory admin token is cleared on 401/expiry/revocation
  useEffect(() => {
    return subscribeAdminSessionChanges((unlocked, profile) => {
      setIsAdminUnlocked(unlocked);
      setAdminProfile(unlocked ? profile : null);
      if (!unlocked) {
        setAdminEnteredBench(false);
        setAdminAuditTrials([]);
        setAdminAuditLog([]);
        setAdminAuditSummary(null);
        setAdminStaffIssuers([]);
        setAdminClaimedDevices([]);
        void refreshAccessStatus();
      } else {
        setAccessMode('ADMIN');
        setLockNotice(null);
      }
    });
  }, [refreshAccessStatus]);

  // 1-second live countdown ticker + automatic expiry transition when clock hits zero
  useEffect(() => {
    if (accessMode !== 'TRIAL_ACTIVE' || !expiresAtMs) return;

    const tick = () => {
      const rem = computeRemaining(expiresAtMs, serverSkewMs);
      setRemainingSeconds(rem);
      if (rem !== null && rem <= 0) {
        setActiveTrialToken(null);
        setAccessMode('TRIAL_EXPIRED');
        setLockNotice(
          'Your access PIN session has expired. AI tools and local exports are now locked.'
        );
        setIsModalOpen(false);
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [accessMode, computeRemaining, expiresAtMs, serverSkewMs]);

  // Active-session heartbeat (15s + focus/visibility) to enforce prompt auto-logout on cross-device takeover
  useEffect(() => {
    if (accessMode !== 'TRIAL_ACTIVE') return;

    const pollSession = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshAccessStatus();
    };

    const intervalId = window.setInterval(pollSession, 15_000);
    const onFocus = () => void refreshAccessStatus();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshAccessStatus();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [accessMode, refreshAccessStatus]);

  const openAccessModal = useCallback(
    (options?: { tab?: AccessModalTab; notice?: string }) => {
      if (options?.tab) {
        setInitialModalTab(options.tab);
      } else if (accessMode === 'ADMIN') {
        setInitialModalTab('ADMIN_GEN');
      } else {
        setInitialModalTab('TRIAL_PIN');
      }
      if (options?.notice) {
        setLockNotice(options.notice);
      }
      setIsModalOpen(true);
    },
    [accessMode]
  );

  const closeAccessModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const clearLockNotice = useCallback(() => {
    setLockNotice(null);
  }, []);

  const clearTakeoverNotice = useCallback(() => {
    setLastTakeoverNotice(null);
  }, []);

  const redeemTrialPin = useCallback(
    async (pin: string, deviceLabel?: string) => {
      const res = await redeemTrialPinClient(pin, deviceLabel);
      const skew = res.serverNowMs - Date.now();
      setServerSkewMs(skew);
      setTrialRecord(res.trial);
      setExpiresAtMs(res.trial.expiresAtMs);
      setRemainingSeconds(computeRemaining(res.trial.expiresAtMs, skew));
      setAccessMode('TRIAL_ACTIVE');
      setReplacedByDeviceLabel(null);
      setIsManuallyLocked(false);
      setLockNotice(null);
      if (res.tookOverFromLabel) {
        setLastTakeoverNotice(
          `Session transferred from ${res.tookOverFromLabel}. Previous workstation was automatically logged out.`
        );
      } else {
        setLastTakeoverNotice(null);
      }
      return {
        newlyActivated: res.newlyActivated,
        tookOverFromLabel: res.tookOverFromLabel,
        trial: res.trial,
      };
    },
    [computeRemaining]
  );

  const registerSelfServiceTrial = useCallback(
    async (params: { technicianName: string; bayLabel?: string; deferEntry?: boolean }) => {
      try {
        const res = await registerSelfServiceTrialClient(params);
        const skew = res.serverNowMs - Date.now();
        setServerSkewMs(skew);
        setTrialRecord(res.trial);
        setExpiresAtMs(res.trial.expiresAtMs);
        setRemainingSeconds(computeRemaining(res.trial.expiresAtMs, skew));
        if (res.deviceTrialEligibility) {
          setDeviceTrialEligibility(res.deviceTrialEligibility);
        }
        setAccessMode('TRIAL_ACTIVE');
        setReplacedByDeviceLabel(null);
        setPendingSelfServiceEntry(Boolean(params.deferEntry));
        setIsManuallyLocked(false);
        setLockNotice(null);
        return {
          trial: res.trial,
          plainPin: res.plainPin,
          formattedPin: res.formattedPin,
        };
      } catch (err: unknown) {
        if (err instanceof TrialRegistrationError && err.deviceTrialEligibility) {
          setDeviceTrialEligibility(err.deviceTrialEligibility);
        }
        throw err;
      }
    },
    [computeRemaining]
  );

  const confirmPendingTrialEntry = useCallback(() => {
    setPendingSelfServiceEntry(false);
    setIsManuallyLocked(false);
    setLockNotice(null);
  }, []);

  const refreshAdminAuditData = useCallback(async () => {
    setAdminAuditLoading(true);
    setAdminAuditError(null);
    try {
      const snapshot = await fetchAdminTrialPinsList();
      setAdminAuditTrials(snapshot.trials);
      setAdminAuditLog(snapshot.auditLog);
      setAdminAuditSummary(snapshot.summary);
      setAdminStaffIssuers(snapshot.staffIssuers);
      setAdminClaimedDevices(snapshot.claimedFreeTrialDevices);
      setAdminAuditServerSkewMs(snapshot.serverNowMs - Date.now());
      setAdminProfile((prev) => ({
        role: snapshot.role,
        staffId: prev?.staffId ?? null,
        displayName: snapshot.displayName,
        email: prev?.email ?? null,
      }));
      setIsAdminUnlocked(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to load admin audit log.';
      setAdminAuditError(message);
      if (message.toLowerCase().includes('expired') || message.toLowerCase().includes('unlock')) {
        setIsAdminUnlocked(false);
        setAdminProfile(null);
        setAdminAuditTrials([]);
        setAdminAuditLog([]);
        setAdminAuditSummary(null);
        setAdminStaffIssuers([]);
        setAdminClaimedDevices([]);
      }
    } finally {
      setAdminAuditLoading(false);
    }
  }, []);

  const loginAdminWithGoogle = useCallback(async () => {
    const result = await loginAdminWithGoogleClient();
    setAdminProfile(result.profile);
    setIsAdminUnlocked(true);
    setAccessMode('ADMIN');
    setLockNotice(null);
    return result.profile;
  }, []);

  const markAdminSessionActive = useCallback(
    (active: boolean) => {
      setIsAdminUnlocked(active);
      if (!active) {
        setAdminPinToken(null);
        setAdminProfile(null);
        setAdminEnteredBench(false);
        setAdminAuditTrials([]);
        setAdminAuditLog([]);
        setAdminAuditSummary(null);
        setAdminStaffIssuers([]);
        setAdminClaimedDevices([]);
        setAdminAuditError(null);
        void refreshAccessStatus();
      } else {
        setAdminProfile(getAdminSessionProfile());
        setAccessMode('ADMIN');
        setLockNotice(null);
      }
    },
    [refreshAccessStatus]
  );

  const enterBenchAsAdmin = useCallback(() => {
    setIsManuallyLocked(false);
    setAdminEnteredBench(true);
    setAccessMode('ADMIN');
    setLockNotice(null);
    setIsModalOpen(false);
  }, []);

  const lockBenchSession = useCallback(() => {
    setIsManuallyLocked(true);
    setAdminEnteredBench(false);
    setIsModalOpen(false);
  }, []);

  const isLowTimeWarning =
    accessMode === 'TRIAL_ACTIVE' &&
    remainingSeconds !== null &&
    remainingSeconds > 0 &&
    remainingSeconds < 1800;

  const activeDeviceCount = trialRecord?.totalDevicesUsed ?? (trialRecord?.boundDeviceId ? 1 : 0);
  const activeTotalActivations = trialRecord?.totalActivations ?? (trialRecord?.activatedAtMs ? 1 : 0);
  const activeUsageHistory = useMemo(
    () => trialRecord?.usageHistory ?? [],
    [trialRecord?.usageHistory]
  );

  useEffect(() => {
    if (isGoogleSignedIn) {
      setIsManuallyLocked(false);
      setLockNotice(null);
    }
  }, [isGoogleSignedIn]);

  const hasActiveProAccess =
    isGoogleSignedIn ||
    accessMode === 'ADMIN' ||
    (accessMode === 'TRIAL_ACTIVE' && (remainingSeconds === null || remainingSeconds > 0));

  // Authorize Bench Lab entry via verified Google Sign-In, Staff/Trial Access PIN, or Staff/Master Admin PIN
  const isBenchEntryAuthorized =
    !isManuallyLocked &&
    !pendingSelfServiceEntry &&
    (isGoogleSignedIn ||
      (accessMode === 'ADMIN' && adminEnteredBench) ||
      (accessMode === 'TRIAL_ACTIVE' && (remainingSeconds === null || remainingSeconds > 0)));

  const staffRole: StaffRole | null = isAdminUnlocked
    ? (adminProfile?.role ?? 'SUPER_ADMIN')
    : isOwnerGoogleAccount
      ? 'SUPER_ADMIN'
      : null;

  const staffDisplayName: string | null = isAdminUnlocked
    ? (adminProfile?.displayName ?? (staffRole === 'SUPER_ADMIN' ? 'Super Admin' : staffRole))
    : isOwnerGoogleAccount
      ? googleUser?.displayName || 'Super Admin'
      : null;

  const isSuperAdmin = Boolean(
    (isAdminUnlocked && (adminProfile?.role ?? 'SUPER_ADMIN') === 'SUPER_ADMIN') ||
      isOwnerGoogleAccount
  );

  const isMasterAdminOrOwner = Boolean(
    isAdminUnlocked || accessMode === 'ADMIN' || isOwnerGoogleAccount
  );

  // Lock AI & Exports strictly when not holding active verified account or PIN access
  const canUseAi = hasActiveProAccess;
  const canUseExports = hasActiveProAccess;
  const effectiveAccessReady = accessReady && firebaseAuthReady;

  const value = useMemo<TrialAccessContextValue>(
    () => ({
      accessReady: effectiveAccessReady,
      accessMode,
      trialRecord,
      deviceTrialEligibility,
      replacedByDeviceLabel,
      lastTakeoverNotice,
      clearTakeoverNotice,
      expiresAtMs,
      remainingSeconds,
      isLowTimeWarning,
      activeDeviceCount,
      activeTotalActivations,
      activeUsageHistory,
      hasActiveProAccess,
      isBenchEntryAuthorized,
      canUseAi,
      canUseExports,
      isAdminUnlocked,
      isMasterAdminOrOwner,
      staffRole,
      staffDisplayName,
      isSuperAdmin,
      adminAuditTrials,
      adminAuditLog,
      adminAuditSummary,
      adminStaffIssuers,
      adminClaimedDevices,
      adminAuditServerSkewMs,
      adminAuditLoading,
      adminAuditError,
      refreshAdminAuditData,
      loginAdminWithGoogle,
      lockNotice,
      isModalOpen,
      initialModalTab,
      openAccessModal,
      closeAccessModal,
      clearLockNotice,
      redeemTrialPin,
      registerSelfServiceTrial,
      confirmPendingTrialEntry,
      refreshAccessStatus,
      markAdminSessionActive,
      enterBenchAsAdmin,
      lockBenchSession,
    }),
    [
      effectiveAccessReady,
      accessMode,
      trialRecord,
      deviceTrialEligibility,
      replacedByDeviceLabel,
      lastTakeoverNotice,
      clearTakeoverNotice,
      expiresAtMs,
      remainingSeconds,
      isLowTimeWarning,
      activeDeviceCount,
      activeTotalActivations,
      activeUsageHistory,
      hasActiveProAccess,
      isBenchEntryAuthorized,
      canUseAi,
      canUseExports,
      isAdminUnlocked,
      isMasterAdminOrOwner,
      staffRole,
      staffDisplayName,
      isSuperAdmin,
      adminAuditTrials,
      adminAuditLog,
      adminAuditSummary,
      adminStaffIssuers,
      adminClaimedDevices,
      adminAuditServerSkewMs,
      adminAuditLoading,
      adminAuditError,
      refreshAdminAuditData,
      loginAdminWithGoogle,
      lockNotice,
      isModalOpen,
      initialModalTab,
      openAccessModal,
      closeAccessModal,
      clearLockNotice,
      redeemTrialPin,
      registerSelfServiceTrial,
      confirmPendingTrialEntry,
      refreshAccessStatus,
      markAdminSessionActive,
      enterBenchAsAdmin,
      lockBenchSession,
    ]
  );

  return <TrialAccessContext.Provider value={value}>{children}</TrialAccessContext.Provider>;
};

export function useTrialAccess(): TrialAccessContextValue {
  return useContext(TrialAccessContext);
}
