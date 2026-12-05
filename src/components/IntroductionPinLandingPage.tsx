/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Delete,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Unlock,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  APP_ACADEMY_BANNER_SRC,
  APP_HERO_BANNER_SRC,
  APP_RAMTI_CREST_SRC,
  CREATOR_CREDENTIALS,
  RAMTI_SUBTITLE_INLINE,
} from '../constants/branding';
import {
  RAMTI_CORE_AND_HARDWARE_ICONS,
  RamtiModuleIcon,
  RamtiStudioVisualCard,
  RamtiVectorEmblem,
} from './icons/RamtiBrandAssets';
import {
  isUiSoundEnabled,
  playAccessGrantedChime,
  playCockpitTabDetent,
  playPinKeypadClick,
  playSystemLockSound,
  subscribeUiSoundPreference,
  toggleUiSoundEnabled,
} from '../utils/audioFeedback';
import { useAuth } from '../context/AuthContext';
import { useTrialAccess } from '../context/TrialAccessContext';
import {
  getDefaultWorkstationLabel,
  getOrCreateWorkstationDeviceId,
} from '../services/licenseClientService';
import {
  AdminPinConfigStatus,
  changeAdminMasterPinClient,
  ClientTrialPinRecord,
  fetchAdminPinConfigStatus,
  fetchAdminTrialPinsList,
  formatStaffRoleLabel,
  formatTrialDurationLabel,
  generateAdminTrialPinClient,
  loginAdminMasterPinClient,
  logoutAdminSessionClient,
  resetAdminTrialDeviceClient,
  revokeAdminTrialPinClient,
  setAdminPinToken,
  setupFirstRunAdminPinClient,
  STAFF_DURATION_PRESETS,
  TrialDurationHours,
  TrialRegistrationError,
} from '../services/trialPinClientService';

type LandingGateTab = 'SELF_SERVICE_TRIAL' | 'PIN_ENTRY' | 'ADMIN_MASTER';

const KEYPAD_KEYS: ReadonlyArray<{ label: string; value: string; aria: string }> = [
  { label: '1', value: '1', aria: 'Digit 1' },
  { label: '2', value: '2', aria: 'Digit 2' },
  { label: '3', value: '3', aria: 'Digit 3' },
  { label: '4', value: '4', aria: 'Digit 4' },
  { label: '5', value: '5', aria: 'Digit 5' },
  { label: '6', value: '6', aria: 'Digit 6' },
  { label: '7', value: '7', aria: 'Digit 7' },
  { label: '8', value: '8', aria: 'Digit 8' },
  { label: '9', value: '9', aria: 'Digit 9' },
  { label: 'Clear', value: 'CLEAR', aria: 'Clear all PIN digits' },
  { label: '0', value: '0', aria: 'Digit 0' },
  { label: 'Del', value: 'BACKSPACE', aria: 'Delete last digit' },
];

const LAB_CAPABILITIES = [
  {
    number: '01',
    title: 'MNA Electrical Bench',
    detail:
      '0–30V programmable KL30/KL15 power supply, OCP protection, fault injection matrix, and live Digital Multimeter probing.',
  },
  {
    number: '02',
    title: 'Oscilloscope & Signal Lab',
    detail:
      'Dual-channel waveform capture for injector MOSFET flyback, 60-2 CKP/CMP crank timing, PWM actuators, and CAN bus telemetry.',
  },
  {
    number: '03',
    title: '3D ECU Twin & PCB Vision',
    detail:
      'Explodable ECU enclosure, interactive harness topology map, and SMD board optical inspection with thermal tracking.',
  },
  {
    number: '04',
    title: 'Grounded OEM Diagnostics',
    detail:
      'VIN recall decoding via NHTSA, step-by-step DTC isolation playbooks, offline PH fault database, and printable repair reports.',
  },
] as const;

function formatShortTime(ms: number | null): string {
  if (!ms) return 'Not activated';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const IntroductionPinLandingPage: React.FC = () => {
  const shouldReduceMotion = useReducedMotion();
  const {
    user: googleUser,
    signInWithGoogle,
    isSigningIn,
    authError,
    authErrorDetails,
    clearAuthError,
  } = useAuth();
  const {
    accessMode,
    trialRecord,
    deviceTrialEligibility,
    replacedByDeviceLabel,
    lockNotice,
    isAdminUnlocked,
    isMasterAdminOrOwner,
    staffRole,
    staffDisplayName,
    isSuperAdmin,
    clearLockNotice,
    redeemTrialPin,
    registerSelfServiceTrial,
    confirmPendingTrialEntry,
    markAdminSessionActive,
    enterBenchAsAdmin,
    loginAdminWithGoogle,
  } = useTrialAccess();

  const [landingStage, setLandingStage] = useState<'WELCOME_INTRO' | 'PIN_GATE'>(() =>
    accessMode === 'TRIAL_EXPIRED' ||
    accessMode === 'TRIAL_REVOKED' ||
    accessMode === 'SESSION_REPLACED' ||
    Boolean(lockNotice)
      ? 'PIN_GATE'
      : 'WELCOME_INTRO'
  );
  const [activeTab, setActiveTab] = useState<LandingGateTab>(() =>
    accessMode === 'SESSION_REPLACED' ? 'PIN_ENTRY' : 'SELF_SERVICE_TRIAL'
  );
  const [techName, setTechName] = useState('');
  const [techBay, setTechBay] = useState(() => getDefaultWorkstationLabel());
  const [isRegisteringSelfService, setIsRegisteringSelfService] = useState(false);
  const [registeredPass, setRegisteredPass] = useState<{
    pin: string;
    formattedPin: string;
    technicianName: string;
    bayLabel: string;
  } | null>(null);
  const [copiedPassPin, setCopiedPassPin] = useState(false);
  const copyPinTimeoutRef = useRef<number | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [crestFailed, setCrestFailed] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [bottomBannerFailed, setBottomBannerFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const handleCopyUnauthorizedDomain = useCallback(async (hostname: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(hostname);
      }
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2200);
    } catch {
      setCopiedDomain(false);
    }
  }, []);

  // Technician 8-digit PIN state + Voice Assistance & Cooldown Lockout
  const [pinDigits, setPinDigits] = useState('');
  const [showTechnicianPin, setShowTechnicianPin] = useState(false);
  const [voicePromptsEnabled, setVoicePromptsEnabled] = useState(true);
  const [voiceStatusCaption, setVoiceStatusCaption] = useState(
    'Welcome to AutoElectric Lab Pro. Your intelligent automotive electronics bench laboratory is ready.'
  );
  const [welcomeAudioPlayed, setWelcomeAudioPlayed] = useState(false);
  const [failedPinAttempts, setFailedPinAttempts] = useState(0);
  const [pinCooldownUntilMs, setPinCooldownUntilMs] = useState<number>(0);
  const [cooldownNowMs, setCooldownNowMs] = useState<number>(() => Date.now());
  const [deviceLabel, setDeviceLabel] = useState(() => getDefaultWorkstationLabel());
  const pinInputRef = useRef<HTMLInputElement>(null);

  const speakSafeLandingPrompt = useCallback(
    (safeMessage: string) => {
      setVoiceStatusCaption(safeMessage);
      if (
        !voicePromptsEnabled ||
        !isUiSoundEnabled() ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        return false;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(safeMessage);
        utter.rate = 0.98;
        utter.pitch = 0.96;
        window.speechSynthesis.speak(utter);
        return true;
      } catch {
        return false;
      }
    },
    [voicePromptsEnabled]
  );

  // Attempt non-intrusive welcome greeting on startup; fallback button remains available if browser blocks autoplay
  useEffect(() => {
    if (landingStage !== 'WELCOME_INTRO' || welcomeAudioPlayed) return;
    const ok = speakSafeLandingPrompt(
      'Welcome to AutoElectric Lab Pro. Your intelligent automotive electronics bench laboratory is ready.'
    );
    if (ok) {
      setWelcomeAudioPlayed(true);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore speech cancel error
        }
      }
    };
  }, [landingStage, welcomeAudioPlayed, speakSafeLandingPrompt]);

  useEffect(() => {
    if (pinCooldownUntilMs <= Date.now()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setCooldownNowMs(now);
      if (now >= pinCooldownUntilMs) {
        window.clearInterval(timer);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [pinCooldownUntilMs]);

  useEffect(() => {
    return () => {
      if (copyPinTimeoutRef.current !== null) {
        window.clearTimeout(copyPinTimeoutRef.current);
      }
    };
  }, []);

  const pinCooldownRemainingSec = Math.max(0, Math.ceil((pinCooldownUntilMs - cooldownNowMs) / 1000));

  // Admin Master state
  const [adminConfig, setAdminConfig] = useState<AdminPinConfigStatus | null>(null);
  const [adminConfigLoading, setAdminConfigLoading] = useState(false);
  const [adminConfigError, setAdminConfigError] = useState<string | null>(null);
  const [masterPinInput, setMasterPinInput] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [showMasterPin, setShowMasterPin] = useState(false);
  const [showChangePinForm, setShowChangePinForm] = useState(false);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [newPinConfirm, setNewPinConfirm] = useState('');
  const [trialDurationHours, setTrialDurationHours] = useState<TrialDurationHours>(4);
  const [trialNotes, setTrialNotes] = useState('');
  const [generatedPinBanner, setGeneratedPinBanner] = useState<{
    formattedPin: string;
    plainPin: string;
    durationHours: number;
  } | null>(null);
  const [adminTrials, setAdminTrials] = useState<ClientTrialPinRecord[]>([]);

  const workstationId = useMemo(() => getOrCreateWorkstationDeviceId(), []);

  const loadAdminConfigAndList = useCallback(async () => {
    setAdminConfigLoading(true);
    setAdminConfigError(null);
    try {
      const cfg = await fetchAdminPinConfigStatus();
      setAdminConfig(cfg);
      if (isAdminUnlocked) {
        const list = await fetchAdminTrialPinsList();
        setAdminTrials(list.trials);
      }
    } catch (err: unknown) {
      setAdminConfigError(
        err instanceof Error ? err.message : 'Unable to reach server Admin PIN configuration.'
      );
    } finally {
      setAdminConfigLoading(false);
    }
  }, [isAdminUnlocked]);

  const [uiSfxEnabled, setUiSfxEnabledState] = useState<boolean>(() => isUiSoundEnabled());

  useEffect(() => {
    return subscribeUiSoundPreference(setUiSfxEnabledState);
  }, []);

  useEffect(() => {
    void loadAdminConfigAndList();
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [loadAdminConfigAndList]);

  useEffect(() => {
    if (
      authError ||
      lockNotice ||
      accessMode === 'TRIAL_EXPIRED' ||
      accessMode === 'TRIAL_REVOKED' ||
      accessMode === 'SESSION_REPLACED'
    ) {
      setLandingStage('PIN_GATE');
      if (accessMode === 'SESSION_REPLACED') {
        setActiveTab('PIN_ENTRY');
      }
    }
  }, [authError, lockNotice, accessMode]);

  const handleSelfServiceSubmit = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const trimmedName = techName.trim();
      if (!trimmedName || trimmedName.length < 2) {
        setErrorMsg('Please enter your technician name (at least 2 characters).');
        return;
      }
      setIsRegisteringSelfService(true);
      setErrorMsg(null);
      setSuccessMsg(null);
      try {
        const res = await registerSelfServiceTrial({
          technicianName: trimmedName,
          bayLabel: techBay.trim() || getDefaultWorkstationLabel(),
          deferEntry: true,
        });
        playAccessGrantedChime();
        setRegisteredPass({
          pin: res.plainPin,
          formattedPin: res.formattedPin,
          technicianName: trimmedName,
          bayLabel: techBay.trim() || getDefaultWorkstationLabel(),
        });
        setSuccessMsg(
          `4-Hour Free Pass activated for ${trimmedName}! PIN: ${res.formattedPin} (saved for workstation recovery).`
        );
      } catch (err: unknown) {
        if (err instanceof TrialRegistrationError && err.code === 'DEVICE_TRIAL_ALREADY_USED') {
          setErrorMsg(null);
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to complete trial registration.';
          setErrorMsg(msg);
        }
        playSystemLockSound();
      } finally {
        setIsRegisteringSelfService(false);
      }
    },
    [techName, techBay, registerSelfServiceTrial]
  );

  const handleEnterLaboratoryToPinGate = useCallback(
    (targetTab: LandingGateTab = 'SELF_SERVICE_TRIAL') => {
      playCockpitTabDetent();
      setActiveTab(targetTab);
      setLandingStage('PIN_GATE');
      speakSafeLandingPrompt(
        targetTab === 'ADMIN_MASTER'
          ? 'Admin Master console active. Enter your administrator credentials.'
          : targetTab === 'SELF_SERVICE_TRIAL'
            ? 'Technician self-service registration active. Enter your name for an instant four-hour free trial pass.'
            : 'Secure PIN console ready. Please enter your eight-digit access code.'
      );
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          document.getElementById('pin-verification-gate')?.scrollIntoView({
            behavior: shouldReduceMotion ? 'auto' : 'smooth',
            block: 'start',
          });
          if (targetTab === 'PIN_ENTRY' && window.matchMedia('(min-width: 1024px)').matches) {
            pinInputRef.current?.focus({ preventScroll: true });
          }
        });
      }
    },
    [shouldReduceMotion, speakSafeLandingPrompt]
  );

  useEffect(() => {
    if (
      landingStage === 'PIN_GATE' &&
      activeTab === 'PIN_ENTRY' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 1024px)').matches
    ) {
      pinInputRef.current?.focus({ preventScroll: true });
    }
  }, [activeTab, landingStage]);

  const handleKeypadPress = (value: string) => {
    if (pinCooldownRemainingSec > 0) return;
    setErrorMsg(null);
    if (value === 'CLEAR') {
      playPinKeypadClick('clear');
      setPinDigits('');
      speakSafeLandingPrompt('PIN entry cleared.');
      pinInputRef.current?.focus();
      return;
    }
    if (value === 'BACKSPACE') {
      playPinKeypadClick('backspace');
      setPinDigits((prev) => prev.slice(0, -1));
      pinInputRef.current?.focus();
      return;
    }
    if (/^\d$/.test(value)) {
      if (pinDigits.length >= 8) return;
      playPinKeypadClick('digit');
      const next = pinDigits + value;
      setPinDigits(next);
      // Announce count milestone only — NEVER speak the PIN digits!
      if (next.length === 4) {
        speakSafeLandingPrompt('Four of eight digits entered.');
      } else if (next.length === 8) {
        speakSafeLandingPrompt('All eight digits entered. Select Verify PIN to unlock the laboratory.');
      }
    }
  };

  const handleVerifyPinAndEnter = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pinCooldownRemainingSec > 0) {
      playSystemLockSound('error');
      setErrorMsg(`Security cooldown active. Please wait ${pinCooldownRemainingSec}s before retrying.`);
      return;
    }
    if (pinDigits.length !== 8) {
      playSystemLockSound('error');
      setErrorMsg('Enter all 8 numeric digits issued by your Admin Master.');
      speakSafeLandingPrompt('Incomplete PIN. Please enter all eight digits.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await redeemTrialPin(pinDigits, deviceLabel);
      playAccessGrantedChime();
      speakSafeLandingPrompt('Authentication verified. Initializing AutoElectric Lab Pro workstation.');
      setFailedPinAttempts(0);
      clearLockNotice();
      setPinDigits('');
    } catch (err: unknown) {
      playSystemLockSound('error');
      const nextFails = failedPinAttempts + 1;
      setFailedPinAttempts(nextFails);
      if (nextFails >= 5) {
        const until = Date.now() + 15_000;
        setPinCooldownUntilMs(until);
        setCooldownNowMs(Date.now());
        speakSafeLandingPrompt(
          'Multiple unsuccessful PIN attempts detected. Keypad locked for fifteen seconds.'
        );
      } else {
        speakSafeLandingPrompt(
          'PIN verification failed. Please confirm your active code with the Admin Master.'
        );
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'PIN verification failed. Confirm the 8-digit PIN with your Admin Master.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFirstRunAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleaned = masterPinInput.replace(/\D/g, '');
    const confirmCleaned = setupPinConfirm.replace(/\D/g, '');
    if (cleaned.length < 6 || cleaned.length > 12) {
      playSystemLockSound('error');
      setErrorMsg('Master Admin PIN must be 6 to 12 numeric digits.');
      return;
    }
    if (cleaned !== confirmCleaned) {
      playSystemLockSound('error');
      setErrorMsg('Confirmation PIN does not match.');
      return;
    }
    setLoading(true);
    try {
      await setupFirstRunAdminPinClient(cleaned);
      playAccessGrantedChime();
      setMasterPinInput('');
      setSetupPinConfirm('');
      setShowMasterPin(false);
      setAdminConfig({
        masterEnvConfigured: false,
        adminClaimed: true,
        setupEnabled: false,
        pinInitialized: true,
      });
      markAdminSessionActive(true);
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg('Master Admin PIN configured. Generate an 8-digit trial PIN or enter the bench lab.');
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to configure Master Admin PIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminMasterLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!masterPinInput.trim()) {
      playSystemLockSound('error');
      setErrorMsg('Enter your Super Admin, Admin, or Professor PIN.');
      return;
    }
    setLoading(true);
    try {
      const result = await loginAdminMasterPinClient(masterPinInput.trim());
      playAccessGrantedChime();
      setMasterPinInput('');
      setShowMasterPin(false);
      markAdminSessionActive(true);
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg(
        `${formatStaffRoleLabel(result.profile.role)} (${result.profile.displayName}) authenticated. Generate 4h–1y access PINs below or enter the bench lab.`
      );
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Incorrect Staff or Master Admin PIN.');
      void loadAdminConfigAndList();
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleStaffLogin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (!googleUser) {
        await signInWithGoogle();
      }
      const profile = await loginAdminWithGoogle();
      playAccessGrantedChime();
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg(
        `${formatStaffRoleLabel(profile.role)} (${profile.displayName}) authenticated via Google.`
      );
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google account is not assigned as Super Admin, Admin, or Professor.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleChangeMasterPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanedNew = newPinInput.replace(/\D/g, '');
    const cleanedConfirm = newPinConfirm.replace(/\D/g, '');
    if (!currentPinInput.trim()) {
      playSystemLockSound('error');
      setErrorMsg('Enter your current Master Admin PIN.');
      return;
    }
    if (cleanedNew.length < 6 || cleanedNew.length > 12) {
      playSystemLockSound('error');
      setErrorMsg('New Master Admin PIN must be 6 to 12 numeric digits.');
      return;
    }
    if (cleanedNew !== cleanedConfirm) {
      playSystemLockSound('error');
      setErrorMsg('New Master Admin PIN confirmation does not match.');
      return;
    }
    setLoading(true);
    try {
      await changeAdminMasterPinClient(currentPinInput.trim(), cleanedNew);
      playAccessGrantedChime();
      setCurrentPinInput('');
      setNewPinInput('');
      setNewPinConfirm('');
      setShowChangePinForm(false);
      setSuccessMsg('Master Admin PIN updated. Earlier sessions have been invalidated.');
    } catch (err: unknown) {
      playSystemLockSound('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update Master Admin PIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await generateAdminTrialPinClient({
        durationHours: trialDurationHours,
        unusedExpiryHours: 72,
        notes: trialNotes.trim() || undefined,
      });
      setGeneratedPinBanner({
        formattedPin: res.formattedPin,
        plainPin: res.plainPin,
        durationHours: res.trial.durationHours,
      });
      setTrialNotes('');
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg(
        `Issued ${res.formattedPin} (${formatTrialDurationLabel(res.trial.durationHours, 'full')} switchable single-session pass).`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate 8-digit access PIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleRevoke = async (rec: ClientTrialPinRecord) => {
    const nextRevoked = rec.status !== 'REVOKED';
    setLoading(true);
    setErrorMsg(null);
    try {
      await revokeAdminTrialPinClient(
        rec.trialId,
        nextRevoked,
        nextRevoked ? 'Revoked by Admin Master' : undefined
      );
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg(nextRevoked ? 'Trial PIN revoked.' : 'Trial PIN restored.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update PIN status.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetDevice = async (trialId: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await resetAdminTrialDeviceClient(trialId);
      const list = await fetchAdminTrialPinsList();
      setAdminTrials(list.trials);
      setSuccessMsg('Device binding cleared (0/1). Ready for technician login.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset device binding.');
    } finally {
      setLoading(false);
    }
  };

  const handleLockAdmin = () => {
    playSystemLockSound('lock');
    void logoutAdminSessionClient();
    setAdminPinToken(null);
    markAdminSessionActive(false);
    setAdminTrials([]);
    setGeneratedPinBanner(null);
    setShowChangePinForm(false);
    setCurrentPinInput('');
    setNewPinInput('');
    setNewPinConfirm('');
    setSuccessMsg('Admin Master session locked and token revoked.');
    void loadAdminConfigAndList();
  };

  const handleCopyPin = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setSuccessMsg(`Copied PIN ${value} to clipboard.`);
    } catch {
      setErrorMsg('Clipboard unavailable in this browser.');
    }
  };

  const handleUseGeneratedPinInEntry = (plainPin: string) => {
    setPinDigits(plainPin);
    setActiveTab('PIN_ENTRY');
    setErrorMsg(null);
    setSuccessMsg('PIN loaded. Click "Verify PIN & Enter Bench Lab" to start the timed session.');
  };

  const pinSlots = Array.from({ length: 8 }, (_, idx) => pinDigits[idx] ?? '');
  const isExpiredOrRevoked = accessMode === 'TRIAL_EXPIRED' || accessMode === 'TRIAL_REVOKED';
  const isSessionReplaced = accessMode === 'SESSION_REPLACED';
  const hasUsedFreeTrialOnDevice = Boolean(deviceTrialEligibility?.hasUsedFreeTrial);

  return (
    <div className="relative isolate min-h-[100dvh] w-full overflow-x-hidden aelp-luxury-shell text-[#EAF3FF] font-body flex flex-col">
      {/* Background cover blend with dark industrial metallic/carbon-fiber RAMTi canvas */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        {!bgFailed && (
          <img
            src={APP_RAMTI_CREST_SRC}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="hud-cover-backdrop-img opacity-20"
          />
        )}
        <div className="hud-cover-backdrop-scrim" />
      </div>

      {/* Strict 3-Zone Top Bar — Responsive Mobile, Tablet & Desktop Alignment */}
      <header className="sticky top-0 z-30 w-full border-b border-[#203653]/80 bg-[#070C16]/92 backdrop-blur-[20px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] overflow-hidden"
        >
          <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-[#19C8F5]/80 to-transparent animate-hud-laser-sweep" />
        </div>
        <div className="mx-auto flex max-w-[1220px] min-w-0 items-center justify-between gap-2 sm:gap-4 lg:gap-8 px-3 sm:px-6 py-2.5 sm:py-3.5">
          {/* Zone 1: Clean single-line RAMTi brand wordmark */}
          <button
            type="button"
            onClick={() => {
              playCockpitTabDetent();
              setLandingStage('WELCOME_INTRO');
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: shouldReduceMotion ? 'auto' : 'smooth' });
              }
            }}
            className="flex min-w-0 items-center gap-2 sm:gap-3 text-left text-[#EAF3FF] focus-visible:outline-2 focus-visible:outline-[#19C8F5] cursor-pointer"
          >
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#19C8F5]/55 bg-[#050A12] shadow-[0_0_14px_rgba(25,200,245,0.2)]">
              {!logoFailed ? (
                <img
                  src={APP_RAMTI_CREST_SRC}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-full w-full object-contain p-0.5"
                />
              ) : (
                <RamtiVectorEmblem size={26} variant="flat-white" className="relative z-10" />
              )}
            </div>
            <div className="min-w-0 leading-none">
              <div className="flex min-w-0 items-baseline gap-1 sm:gap-1.5">
                <span className="font-hud text-xs sm:text-sm font-extrabold tracking-[0.18em] text-[#19C8F5] shrink-0">
                  RAMTi
                </span>
                <span className="sm:hidden font-hud text-[14px] font-bold tracking-wide text-[#EAF3FF] truncate">
                  AutoElec PRO
                </span>
                <span className="hidden sm:inline font-hud text-lg font-bold tracking-wide text-[#EAF3FF] truncate">
                  AutoElectric Lab PRO
                </span>
              </div>
              <span className="hidden md:block mt-0.5 font-body text-[10px] tracking-[0.12em] text-[#BCCDEF] truncate">
                {RAMTI_SUBTITLE_INLINE}
              </span>
            </div>
          </button>

          {/* Zone 2: Concise single-line navigation links (Desktop lg+) */}
          <nav
            aria-label="Landing sections"
            className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#91A4BD]"
          >
            <button
              type="button"
              onClick={() => {
                playCockpitTabDetent();
                setLandingStage('WELCOME_INTRO');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#EAF3FF] hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'WELCOME_INTRO' ? 'text-[#EAF3FF] underline' : ''
              }`}
            >
              Introduction
            </button>
            <button
              type="button"
              onClick={() => handleEnterLaboratoryToPinGate('SELF_SERVICE_TRIAL')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#EAF3FF] hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'PIN_GATE' && activeTab === 'SELF_SERVICE_TRIAL' ? 'text-[#19C8F5] underline' : ''
              }`}
            >
              Free 30m Pass
            </button>
            <button
              type="button"
              onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#EAF3FF] hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'PIN_GATE' && activeTab === 'PIN_ENTRY' ? 'text-[#EAF3FF] underline' : ''
              }`}
            >
              PIN Entry
            </button>
            <a
              href="#bench-modules"
              onClick={() => playCockpitTabDetent()}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#EAF3FF] hover:underline underline-offset-4"
            >
              Studios &amp; Modules
            </a>
            <button
              type="button"
              onClick={() => handleEnterLaboratoryToPinGate('ADMIN_MASTER')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#EAF3FF] hover:underline underline-offset-4 cursor-pointer ${
                landingStage === 'PIN_GATE' && activeTab === 'ADMIN_MASTER' ? 'text-[#FFB020] underline' : ''
              }`}
            >
              Admin Master
            </button>
          </nav>

          {/* Zone 3: Tactile Cockpit SFX Switch + Primary Action */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => toggleUiSoundEnabled()}
              aria-pressed={uiSfxEnabled}
              aria-label={uiSfxEnabled ? 'Mute cockpit tactile sound effects' : 'Enable cockpit tactile sound effects'}
              title={uiSfxEnabled ? 'Cockpit Tactile Audio: ON (Click to mute)' : 'Cockpit Tactile Audio: MUTED (Click to enable)'}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                uiSfxEnabled
                  ? 'border-[#19C8F5]/45 bg-[#0E192A] text-[#19C8F5] hover:border-[#19C8F5]'
                  : 'border-[#203653] bg-[#08101C] text-[#6F849F] hover:text-[#EAF3FF]'
              }`}
            >
              {uiSfxEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            </button>
            {landingStage === 'WELCOME_INTRO' ? (
              <button
                type="button"
                onClick={() => handleEnterLaboratoryToPinGate('SELF_SERVICE_TRIAL')}
                className="aelp-enter-cta whitespace-nowrap shrink-0 rounded-md px-3 sm:px-4 py-2 text-xs font-bold uppercase tracking-wider cursor-pointer min-h-[40px] inline-flex items-center gap-1.5"
              >
                <span>Enter Laboratory</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  playCockpitTabDetent();
                  setActiveTab((prev) => (prev === 'ADMIN_MASTER' ? 'SELF_SERVICE_TRIAL' : 'ADMIN_MASTER'));
                }}
                className="whitespace-nowrap shrink-0 rounded-md border border-[#203653] bg-[#0E192A] px-2.5 sm:px-4 py-2 text-xs font-semibold text-[#EAF3FF] transition-colors hover:border-[#19C8F5]/70 hover:text-white cursor-pointer min-h-[40px]"
              >
                {activeTab === 'ADMIN_MASTER' ? 'Self-Service Pass' : 'Admin Master'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1220px] flex-1 px-4 sm:px-6 py-6 sm:py-8 space-y-8 sm:space-y-10">
        {/* ====================================================================
            EXPERIENCE A — PROFESSIONAL INTRODUCTION / WELCOME STAGE (PRE-PIN)
            Appears FIRST on launch before transitioning to the PIN Auth Gate
           ==================================================================== */}
        {landingStage === 'WELCOME_INTRO' && (
          <motion.section
            data-testid="welcome-introduction-stage"
            aria-label="AutoElectric Lab Pro Introduction"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="aelp-instrument-panel relative overflow-hidden rounded-2xl p-6 sm:p-8 lg:p-10"
          >
            <div className="dso-alloy-top-rail" aria-hidden="true" />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              {/* Left 7 Cols: Executive Automotive Laboratory Identity & Enter Action */}
              <div className="lg:col-span-7 space-y-5">
                <div className="inline-flex flex-wrap items-center gap-2 rounded-md border border-[#19C8F5]/35 bg-[#07111F]/90 px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#19C8F5]">
                  <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>RAMTi Automotive Electronics Engineering Laboratory</span>
                </div>

                <h2
                  className="font-hud font-bold tracking-tight text-[#F4F8FF] leading-[1.06]"
                  style={{
                    fontSize: 'clamp(2.1rem, 3.9vw, 3.45rem)',
                    textWrap: 'balance',
                  }}
                >
                  Precision ECU Bench Simulation &amp; Diagnostic Instrumentation
                </h2>

                <p className="max-w-[60ch] text-sm sm:text-base text-[#9FB2CC] leading-relaxed">
                  AutoElectric Lab PRO unifies real-time Modified Nodal Analysis (MNA) circuit physics,
                  dual-channel digital storage oscilloscopes with 118 OEM reference waveforms, a closed-loop
                  3D Engine Management System digital twin, and optical PCB component diagnostics inside a
                  PIN-authenticated virtual laboratory workstation.
                </p>

                {/* Primary Enter Laboratory + Welcome Audio Fallback + Skip Intro Row */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="enter-laboratory-btn"
                    onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                    className="aelp-enter-cta inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-lg px-6 py-3 font-hud text-sm font-bold uppercase tracking-[0.12em] cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Enter Laboratory</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid="play-welcome-audio-btn"
                    onClick={() => {
                      playAccessGrantedChime();
                      setWelcomeAudioPlayed(true);
                      speakSafeLandingPrompt(
                        'Welcome to AutoElectric Lab Pro. Your intelligent automotive electronics bench laboratory is ready.'
                      );
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[#19C8F5]/45 bg-[#091628]/90 px-4 py-3 text-xs font-semibold text-[#EAF3FF] hover:border-[#19C8F5] transition-colors cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4 text-[#19C8F5]" aria-hidden="true" />
                    <span>Welcome Audio</span>
                  </button>

                  <button
                    type="button"
                    data-testid="skip-introduction-btn"
                    onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg border border-[#2B3E5C] bg-[#0B1322]/90 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#B8CAE2] hover:border-[#19C8F5]/60 hover:text-white transition-colors cursor-pointer"
                  >
                    <span>Skip Introduction</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Subtle Animated Oscilloscope Signal & PCB Trace Strip */}
                <div className="aelp-alloy-subpanel rounded-xl p-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] text-[#8FA4C0] mb-1">
                    <span>LIVE SPLASH SIGNAL PREVIEW · CKP 60-2 &amp; INJECTOR FLYBACK</span>
                    <span className="text-[#19C8F5] font-semibold">SIMULATED WAVEFORM</span>
                  </div>
                  <svg
                    viewBox="0 0 520 44"
                    preserveAspectRatio="none"
                    className="h-10 w-full rounded bg-[#04070D] border border-[#17263B]"
                    aria-hidden="true"
                  >
                    <line x1="0" y1="22" x2="520" y2="22" stroke="#122238" strokeWidth="1" strokeDasharray="3 3" />
                    <path
                      d="M0 24 L28 24 L34 10 L40 34 L46 24 L82 24 L88 8 L94 36 L100 24 L145 24 L150 4 L156 32 L164 20 L185 24 L235 24 L242 10 L248 34 L254 24 L308 24 L314 5 L320 33 L328 21 L365 24 L415 24 L422 9 L428 35 L434 24 L480 24 L486 6 L492 32 L520 24"
                      fill="none"
                      stroke="#19C8F5"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                {/* Laboratory Scope & Integrity Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 font-mono text-[10.5px]">
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#7F93B0] uppercase text-[9px]">Physics Solver</div>
                    <div className="text-[#EAF3FF] font-bold mt-0.5">MNA 0–30V / OCP</div>
                  </div>
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#7F93B0] uppercase text-[9px]">OEM Reference</div>
                    <div className="text-[#20D889] font-bold mt-0.5">118 Scope Guides</div>
                  </div>
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#7F93B0] uppercase text-[9px]">Digital Twin</div>
                    <div className="text-[#19C8F5] font-bold mt-0.5">3D EFI / 4-Cyl Rig</div>
                  </div>
                  <div className="aelp-alloy-subpanel rounded-lg px-3 py-2">
                    <div className="text-[#7F93B0] uppercase text-[9px]">Environment</div>
                    <div className="text-[#FFB020] font-bold mt-0.5">Virtual Simulation</div>
                  </div>
                </div>
              </div>

              {/* Right 5 Cols: Official Brushed-Metallic Carbon RAMTi Emblem Pedestal */}
              <div className="lg:col-span-5 flex flex-col items-center justify-center">
                <div className="aelp-alloy-subpanel relative w-full max-w-[390px] overflow-hidden rounded-2xl p-4 sm:p-5 shadow-2xl">
                  {!crestFailed ? (
                    <img
                      src={APP_RAMTI_CREST_SRC}
                      alt="RAMTi — Ruben AutoMotive Modern Technology Innovation"
                      onError={() => setCrestFailed(true)}
                      className="w-full max-h-[300px] object-contain mx-auto rounded-xl"
                    />
                  ) : (
                    <div className="py-10 flex items-center justify-center">
                      <RamtiVectorEmblem size={110} variant="flat-white" showWordmark showSubtitle />
                    </div>
                  )}
                  <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 font-mono text-[10px] text-[#91A4BD]">
                    <span>RAMTi VERIFIED WORKSTATION</span>
                    <span className="text-[#19C8F5] font-semibold">PIN AUTH REQUIRED</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.section>
        )}

        {/* Top Cover Banner #1 — Contained Without Cropping */}
        {!bannerFailed && (
          <motion.div
            data-testid="landing-top-cover-banner"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
            className="overflow-hidden rounded-xl border border-[#203653] bg-[#060C16]/95 p-2 sm:p-3 shadow-2xl"
          >
            <img
              src={APP_HERO_BANNER_SRC}
              alt="Auto-Electronics Repair — Expert Diagnostics & Wiring, Module & Computer Repair"
              onError={() => setBannerFailed(true)}
              className="w-full max-h-[260px] object-contain object-center block mx-auto"
            />
          </motion.div>
        )}

        {/* Asymmetric Two-Column Hero & PIN Gate (Revealed upon clicking ENTER LABORATORY) */}
        <section
          id="pin-verification-gate"
          className={
            landingStage === 'PIN_GATE'
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start'
              : 'hidden'
          }
        >
          {/* Left Column: Introduction & Strict Access Policy */}
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
            className="lg:col-span-6 space-y-6 pt-1"
          >
            <p className="text-xs font-medium text-[#91A4BD] tracking-wide">
              RAMTi · AutoElectric Lab Pro · Automotive Bench Simulation · PIN-Gated Workstation
            </p>

            <h1
              className="font-hud font-bold tracking-tight text-[#EAF3FF] leading-[1.08]"
              style={{
                fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)',
                textWrap: 'balance',
              }}
            >
              Verify Your Admin PIN to Enter the Bench Lab
            </h1>

            <p className="max-w-[58ch] text-base text-[#91A4BD] leading-relaxed">
              Entry into AutoElectric Lab PRO is restricted. Technicians require an 8-digit verification PIN issued by the Admin Master before accessing the programmable ECU power supply, Modified Nodal Analysis circuit solver, oscilloscope, 3D harness twin, PCB optical scanner, and diagnostic reports.
            </p>

            {/* Hairline Key-Value Policy Table (Zero Cards-Within-Cards) */}
            <div className="border-t border-[#203653] pt-5 space-y-3.5 text-sm">
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#203653]/60 pb-3">
                <span className="font-medium text-[#91A4BD]">Free Trial Rule</span>
                <span className="font-mono text-xs sm:text-sm text-[#EAF3FF]">
                  1 complimentary 30-minute pass per device (device-locked)
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#203653]/60 pb-3">
                <span className="font-medium text-[#91A4BD]">Extended Passes</span>
                <span className="font-mono text-xs sm:text-sm text-[#EAF3FF] tabular-nums">
                  4h–1 year issued by Super Admin, Admin, or Professor
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#203653]/60 pb-3">
                <span className="font-medium text-[#91A4BD]">Multi-Device Policy</span>
                <span className="font-mono text-xs sm:text-sm text-[#EAF3FF] tabular-nums">
                  Staff passes switch devices · 1 active session ({workstationId.slice(0, 12)}...)
                </span>
              </div>
            </div>

            {/* Direct Download for Principal System Architecture Blueprint PDF (Visible Exclusively to Owner / Master Admin) */}
            {isMasterAdminOrOwner && (
              <div
                data-testid="master-admin-blueprint-download-zone"
                className="pt-1 flex flex-wrap items-center gap-3"
              >
                <button
                  type="button"
                  data-testid="download-system-blueprint-pdf-btn"
                  onClick={() => {
                    void import('../services/systemBlueprintPdfService').then((m) =>
                      m.generateSystemBlueprintPdf()
                    );
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#19C8F5]/55 bg-[#0E2238]/90 px-4 py-2 text-xs font-semibold text-[#EAF3FF] hover:border-[#19C8F5] hover:bg-[#14304E] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-4 w-4 text-[#19C8F5]" aria-hidden="true" />
                  <span>Download System Blueprint (PDF)</span>
                </button>
                <a
                  href="/AutoElectric_Lab_PRO_System_Blueprint.pdf"
                  download="AutoElectric_Lab_PRO_System_Blueprint.pdf"
                  className="font-mono text-xs text-[#91A4BD] hover:text-[#19C8F5] underline underline-offset-4 whitespace-nowrap"
                >
                  Direct A4 PDF File
                </a>
              </div>
            )}
          </motion.div>

          {/* Right Column: Primary Focal Anchor — 30px Glassmorphic RAMTi PIN Verification Gate Console */}
          <motion.div
            data-testid="landing-pin-glass-console"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: shouldReduceMotion ? 0 : 0.36,
              delay: 0.06,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative overflow-hidden lg:col-span-6 rounded-2xl border border-[#BCCDEF]/30 bg-[#0A1220]/76 p-5 sm:p-6 space-y-5 backdrop-blur-[30px] shadow-[0_24px_72px_rgba(2,10,24,0.88),0_0_42px_rgba(25,200,245,0.1)]"
          >
            {/* Top futuristic laser hairline accent */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#19C8F5]/85 to-transparent"
            />

            {/* Centered Primary RAMTi Trademark Emblem Flanked by Symmetrical Circuit Trace Wings & Telemetry Readouts */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[#203653]/75 pt-1 pb-2">
              {/* Left Decorative Circuit Trace Wing */}
              <div
                data-testid="ramti-emblem-left-wing"
                aria-hidden="true"
                className="hidden sm:flex flex-col items-end justify-center gap-1.5 pr-1 select-none"
              >
                <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#19C8F5]/90 tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#19C8F5] shadow-[0_0_8px_#19C8F5]" />
                  <span>MNA · 16-BIT DSP</span>
                </div>
                <svg
                  viewBox="0 0 140 44"
                  className="w-full max-w-[145px] h-11 overflow-visible"
                  fill="none"
                >
                  <path
                    d="M4 10 H66 L84 22 H136"
                    stroke="#19C8F5"
                    strokeWidth="1.4"
                    strokeOpacity="0.75"
                  />
                  <path
                    d="M16 24 H54 L68 34 H126"
                    stroke="#BCCDEF"
                    strokeWidth="1.1"
                    strokeOpacity="0.45"
                  />
                  <path
                    d="M32 38 H92 L104 28 H136"
                    stroke="#19C8F5"
                    strokeWidth="1.1"
                    strokeDasharray="3 3"
                    strokeOpacity="0.55"
                  />
                  <circle cx="4" cy="10" r="2.6" fill="#19C8F5" />
                  <circle cx="16" cy="24" r="2.2" fill="#BCCDEF" />
                  <circle cx="32" cy="38" r="2.2" fill="#19C8F5" />
                  <circle cx="136" cy="22" r="2.8" fill="#EAF3FF" />
                </svg>
                <div className="font-mono text-[9px] tracking-[0.12em] text-[#91A4BD] tabular-nums">
                  VREF: 5.00V · LOCK
                </div>
              </div>

              {/* Center Primary RAMTi Emblem */}
              <div className="flex flex-col items-center justify-center shrink-0">
                <RamtiVectorEmblem
                  size={56}
                  variant="flat-white"
                  showWordmark
                  showSubtitle
                />
              </div>

              {/* Right Decorative Circuit Trace Wing */}
              <div
                data-testid="ramti-emblem-right-wing"
                aria-hidden="true"
                className="hidden sm:flex flex-col items-start justify-center gap-1.5 pl-1 select-none"
              >
                <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#19C8F5]/90 tabular-nums">
                  <span>ISO 11898 · CAN-FD</span>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#19C8F5] shadow-[0_0_8px_#19C8F5]" />
                </div>
                <svg
                  viewBox="0 0 140 44"
                  className="w-full max-w-[145px] h-11 overflow-visible"
                  fill="none"
                >
                  <path
                    d="M136 10 H74 L56 22 H4"
                    stroke="#19C8F5"
                    strokeWidth="1.4"
                    strokeOpacity="0.75"
                  />
                  <path
                    d="M124 24 H86 L72 34 H14"
                    stroke="#BCCDEF"
                    strokeWidth="1.1"
                    strokeOpacity="0.45"
                  />
                  <path
                    d="M108 38 H48 L36 28 H4"
                    stroke="#19C8F5"
                    strokeWidth="1.1"
                    strokeDasharray="3 3"
                    strokeOpacity="0.55"
                  />
                  <circle cx="136" cy="10" r="2.6" fill="#19C8F5" />
                  <circle cx="124" cy="24" r="2.2" fill="#BCCDEF" />
                  <circle cx="108" cy="38" r="2.2" fill="#19C8F5" />
                  <circle cx="4" cy="22" r="2.8" fill="#EAF3FF" />
                </svg>
                <div className="font-mono text-[9px] tracking-[0.12em] text-[#91A4BD] tabular-nums">
                  SYNC: 500kbps · OK
                </div>
              </div>
            </div>

            {/* Explicit Glowing Gate Status Badge (Text + Icon, never color alone) */}
            <div
              data-testid="landing-status-badge"
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs backdrop-blur-md transition-colors ${
                isExpiredOrRevoked
                  ? 'border-[#FF4D62]/60 bg-[#2A0E15]/85 text-[#FFC2CA] shadow-[0_0_24px_rgba(255,77,98,0.18)]'
                  : isSessionReplaced
                    ? 'border-[#FFB020]/60 bg-[#231907]/85 text-[#FFE0A3] shadow-[0_0_24px_rgba(255,176,32,0.16)]'
                    : isAdminUnlocked
                      ? 'border-[#20D889]/55 bg-[#0A261B]/80 text-[#9BF3CB] shadow-[0_0_24px_rgba(32,216,137,0.15)]'
                      : 'border-[#19C8F5]/35 bg-[#0E192A]/85 text-[#C7DCF5] shadow-[0_0_24px_rgba(25,200,245,0.14)]'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                {isExpiredOrRevoked ? (
                  <AlertTriangle className="h-4 w-4 text-[#FF4D62] shrink-0" aria-hidden="true" />
                ) : isSessionReplaced ? (
                  <AlertTriangle className="h-4 w-4 text-[#FFB020] shrink-0" aria-hidden="true" />
                ) : isAdminUnlocked ? (
                  <Unlock className="h-4 w-4 text-[#20D889] shrink-0" aria-hidden="true" />
                ) : (
                  <Lock className="h-4 w-4 text-[#FFB020] shrink-0" aria-hidden="true" />
                )}
                <span>
                  {accessMode === 'TRIAL_REVOKED'
                    ? 'Bench Lab Locked · Access PIN Revoked'
                    : accessMode === 'TRIAL_EXPIRED'
                      ? 'Bench Lab Locked · Session Expired'
                      : isSessionReplaced
                        ? 'Auto-Logged Out · Signed In On Another Device'
                        : isAdminUnlocked
                          ? `${formatStaffRoleLabel(staffRole)} Verified · Ready to Enter Bench Lab`
                          : 'Bench Lab Locked · Verification Required'}
                </span>
              </span>
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#19C8F5] tabular-nums">
                {trialRecord?.maskedPin ? trialRecord.maskedPin : 'AES/SHA-256'}
              </span>
            </div>

            {/* Instant Google Account Sign-In with Firestore Cloud Sync */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => {
                  setErrorMsg(null);
                  void signInWithGoogle();
                }}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#19C8F5]/65 bg-[#0E2238] px-4 py-2.5 text-sm font-semibold text-[#EAF3FF] hover:bg-[#14304E] hover:border-[#19C8F5] disabled:opacity-60 transition cursor-pointer"
              >
                <LogIn className="h-4 w-4 text-[#19C8F5]" aria-hidden="true" />
                <span>
                  {isSigningIn
                    ? 'Signing in with Google...'
                    : 'Sign in with Google · Enter Bench Lab & Cloud Sync'}
                </span>
              </button>
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#6F849F]">
                <span className="h-px flex-1 bg-[#203653]" />
                <span>OR USE 8-DIGIT PIN / ADMIN MASTER</span>
                <span className="h-px flex-1 bg-[#203653]" />
              </div>
            </div>

            {/* Segmented Mode Tabs (Free 30m Pass, Enter PIN, Admin Master) */}
            <div
              role="tablist"
              aria-label="Verification method"
              className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#203653] bg-[#050A12] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'SELF_SERVICE_TRIAL'}
                onClick={() => {
                  setActiveTab('SELF_SERVICE_TRIAL');
                  setErrorMsg(null);
                }}
                className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === 'SELF_SERVICE_TRIAL'
                    ? 'bg-[#0E192A] text-[#19C8F5] border border-[#19C8F5]/40'
                    : 'text-[#91A4BD] hover:text-[#EAF3FF]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#19C8F5]" aria-hidden="true" />
                <span>Free 30m Pass</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'PIN_ENTRY'}
                onClick={() => {
                  setActiveTab('PIN_ENTRY');
                  setErrorMsg(null);
                }}
                className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === 'PIN_ENTRY'
                    ? 'bg-[#0E192A] text-[#19C8F5] border border-[#19C8F5]/40'
                    : 'text-[#91A4BD] hover:text-[#EAF3FF]'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Enter PIN</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ADMIN_MASTER'}
                onClick={() => {
                  setActiveTab('ADMIN_MASTER');
                  setErrorMsg(null);
                  void loadAdminConfigAndList();
                }}
                className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === 'ADMIN_MASTER'
                    ? 'bg-[#0E192A] text-[#FFB020] border border-[#FFB020]/45'
                    : 'text-[#91A4BD] hover:text-[#EAF3FF]'
                }`}
              >
                {isAdminUnlocked ? (
                  <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Staff / Admin</span>
              </button>
            </div>

            {/* Feedback & Lock Alerts */}
            {(lockNotice || errorMsg || authError) && (
              <div
                role="alert"
                data-testid={isSessionReplaced && !errorMsg && !authError ? 'session-replaced-banner' : undefined}
                className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-2.5 ${
                  isSessionReplaced && !errorMsg && !authError
                    ? 'border-[#FFB020]/55 bg-[#231907] text-[#FFE0A3]'
                    : 'border-[#FF4D62]/50 bg-[#2A0E15] text-[#FFC2CA]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      isSessionReplaced && !errorMsg && !authError
                        ? 'text-[#FFB020]'
                        : 'text-[#FF4D62]'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="space-y-1 leading-relaxed">
                    <div>{errorMsg || authError || lockNotice}</div>
                    {isSessionReplaced && !errorMsg && !authError && (
                      <div className="font-mono text-[11px] text-[#FFD88A]/90">
                        {replacedByDeviceLabel
                          ? `Active workstation: ${replacedByDeviceLabel}. Re-enter your 8-digit PIN below to transfer access back to this workstation.`
                          : 'Re-enter your 8-digit PIN below to transfer the single active session back to this workstation.'}
                      </div>
                    )}
                  </div>
                </div>

                {!errorMsg &&
                  authErrorDetails?.code === 'auth/unauthorized-domain' &&
                  authErrorDetails.hostname && (
                    <div
                      data-testid="unauthorized-domain-recovery"
                      className="pt-2 border-t border-[#FF4D62]/30 space-y-2"
                    >
                      <div className="font-mono text-[11px] text-[#FFE0E5] break-all tabular-nums">
                        {authErrorDetails.hostname}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyUnauthorizedDomain(authErrorDetails.hostname!)
                          }
                          data-testid="copy-unauthorized-domain-btn"
                          className="min-h-[40px] px-3 py-1.5 rounded-md border border-[#FF8A99]/55 bg-[#3D141F] hover:bg-[#4E1A28] font-mono text-[11px] font-semibold text-[#FFF0F2] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{copiedDomain ? 'Domain Copied' : 'Copy Domain'}</span>
                        </button>

                        {authErrorDetails.consoleAuthorizedDomainsUrl && (
                          <a
                            href={authErrorDetails.consoleAuthorizedDomainsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="open-firebase-auth-settings-link"
                            className="min-h-[40px] px-3 py-1.5 rounded-md border border-[#19C8F5]/55 bg-[#0E192A] hover:bg-[#14253D] font-mono text-[11px] font-semibold text-[#19C8F5] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open Firebase Settings</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={clearAuthError}
                          className="min-h-[40px] px-2.5 py-1.5 font-mono text-[11px] text-[#FFC2CA]/85 hover:text-white underline cursor-pointer whitespace-nowrap"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-[#20D889]/45 bg-[#0A261B] px-3.5 py-2.5 text-xs text-[#8DF0C1]"
              >
                <CheckCircle2 className="h-4 w-4 text-[#20D889] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* SELF-SERVICE PASS ACTIVATED DIALOG */}
            {registeredPass && (
              <div
                role="region"
                aria-label="30-Minute Trial Pass Credentials"
                className="rounded-xl border border-[#19C8F5]/60 bg-[#061220] p-4 space-y-3.5 shadow-2xl shadow-[#19C8F5]/15"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-[#20D889] shrink-0" aria-hidden="true" />
                    <div>
                      <h4 className="font-hud text-sm font-bold text-[#EAF3FF] tracking-wide">
                        30-Minute Free Pass Activated
                      </h4>
                      <p className="font-mono text-xs text-[#91A4BD]">
                        Assigned to <span className="text-[#EAF3FF] font-semibold">{registeredPass.technicianName}</span> · <span className="text-[#19C8F5]">{registeredPass.bayLabel}</span>
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-[#19C8F5]/15 border border-[#19C8F5]/40 px-2 py-0.5 font-mono text-[11px] font-bold text-[#19C8F5]">
                    <Clock className="w-3 h-3" aria-hidden="true" /> 30 Minutes
                  </span>
                </div>

                <div className="rounded-lg border border-[#203653] bg-[#0A1628] p-3 text-center space-y-1">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#91A4BD]">
                    Your 8-Digit Backup PIN
                  </div>
                  <div className="font-mono text-2xl font-black tracking-widest text-[#19C8F5] select-all">
                    {registeredPass.formattedPin}
                  </div>
                  <p className="text-[11px] text-[#91A4BD]">
                    This PIN is now automatically active on this workstation. Save this code to resume if you switch browsers.
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                        try {
                          await navigator.clipboard.writeText(registeredPass.pin);
                          setCopiedPassPin(true);
                          if (copyPinTimeoutRef.current !== null) {
                            window.clearTimeout(copyPinTimeoutRef.current);
                          }
                          copyPinTimeoutRef.current = window.setTimeout(() => {
                            copyPinTimeoutRef.current = null;
                            setCopiedPassPin(false);
                          }, 2000);
                        } catch {
                          setErrorMsg('Clipboard unavailable — please select and copy the 8-digit PIN manually.');
                        }
                      }
                    }}
                    className="flex-1 min-h-[42px] px-3 py-2 rounded-lg border border-[#203653] bg-[#0E192A] hover:bg-[#152438] text-xs font-mono font-semibold text-[#EAF3FF] inline-flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#19C8F5]" aria-hidden="true" />
                    <span>{copiedPassPin ? 'PIN Copied!' : 'Copy PIN'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRegisteredPass(null);
                      confirmPendingTrialEntry();
                    }}
                    className="flex-1 min-h-[42px] px-4 py-2 rounded-lg bg-[#19C8F5] hover:bg-[#38BDF8] text-xs font-bold text-[#050A12] inline-flex items-center justify-center gap-2 transition cursor-pointer shadow-lg shadow-[#19C8F5]/25"
                  >
                    <span>Enter Bench Lab</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {/* TAB: SELF-SERVICE 30-MINUTE TRIAL REGISTRATION (ONE DEVICE, ONE TRIAL ONLY) */}
            {activeTab === 'SELF_SERVICE_TRIAL' && !registeredPass && (
              hasUsedFreeTrialOnDevice ? (
                <div
                  data-testid="device-trial-already-used-card"
                  className="rounded-xl border border-[#FFB020]/50 bg-[#181207]/90 p-4 space-y-3.5"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="h-5 w-5 text-[#FFB020] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <h3 className="font-hud text-sm font-bold text-[#FFE0A3] tracking-wide">
                        Device Free Trial Already Used
                      </h3>
                      <p className="text-xs leading-relaxed text-[#D9E8FA]">
                        Each device is limited to one complimentary 30-minute free trial. This workstation
                        is marked as having already registered a trial account and cannot generate
                        another free trial.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#203653] bg-[#060C16] p-3 font-mono text-[11px] tabular-nums space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#91A4BD]">Marked Device</span>
                      <span className="text-[#EAF3FF] font-semibold">
                        {deviceTrialEligibility?.maskedDeviceId || `${workstationId.slice(0, 14)}...`}
                      </span>
                    </div>
                    {deviceTrialEligibility?.claimedAtMs && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#91A4BD]">Trial Claimed</span>
                        <span className="text-[#FFB020] font-semibold">
                          {new Date(deviceTrialEligibility.claimedAtMs).toLocaleString()}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#91A4BD]">Next Step</span>
                      <span className="text-[#19C8F5]">Redeem Staff-Issued 8-Digit PIN</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="switch-to-staff-pin-entry-btn"
                    onClick={() => {
                      playCockpitTabDetent();
                      setActiveTab('PIN_ENTRY');
                      setErrorMsg(null);
                      window.requestAnimationFrame(() => pinInputRef.current?.focus());
                    }}
                    className="w-full min-h-[44px] rounded-lg bg-[#1677FF] hover:bg-[#3B8BFF] text-white font-hud font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>Enter Staff-Issued Access PIN</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <p className="text-[11px] text-[#91A4BD] leading-relaxed text-center">
                    Extended accounts (4 hours to 1 year) are issued by a Super Admin, Admin, or
                    Professor and can switch across devices (one active session at a time).
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSelfServiceSubmit} className="space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="self-service-tech-name"
                        className="block text-sm font-semibold text-[#EAF3FF]"
                      >
                        Technician Name / Trainee ID
                      </label>
                      <span className="font-mono text-[11px] text-[#19C8F5] font-medium">
                        1 Trial Per Device
                      </span>
                    </div>
                    <div className="relative">
                      <User
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6F849F]"
                        aria-hidden="true"
                      />
                      <input
                        id="self-service-tech-name"
                        type="text"
                        value={techName}
                        onChange={(e) => {
                          setTechName(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="e.g. Ruben Llego / Diagnostic Tech"
                        maxLength={80}
                        autoComplete="name"
                        className="w-full min-h-[44px] rounded-lg border border-[#203653] bg-[#050A12] pl-10 pr-3 text-sm text-[#EAF3FF] placeholder-[#6F849F] focus:border-[#19C8F5] focus:outline-none focus:ring-1 focus:ring-[#19C8F5]"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="self-service-bay-label"
                      className="block text-xs font-semibold text-[#91A4BD]"
                    >
                      Shop Bay / Workstation Label
                    </label>
                    <div className="relative">
                      <Laptop
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6F849F]"
                        aria-hidden="true"
                      />
                      <input
                        id="self-service-bay-label"
                        type="text"
                        value={techBay}
                        onChange={(e) => setTechBay(e.target.value)}
                        placeholder="e.g. Bay 2 Scope Cart"
                        maxLength={80}
                        className="w-full min-h-[44px] rounded-lg border border-[#203653] bg-[#050A12] pl-10 pr-3 font-mono text-xs text-[#EAF3FF] placeholder-[#6F849F] focus:border-[#19C8F5] focus:outline-none focus:ring-1 focus:ring-[#19C8F5]"
                      />
                    </div>
                  </div>

                  {/* Locked 30-Minute Duration Badge */}
                  <div className="rounded-lg border border-[#19C8F5]/35 bg-[#081729]/80 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#19C8F5]">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Free Trial Window: 30 Minutes Only</span>
                      </div>
                      <span className="font-mono text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-[#19C8F5]/20 text-[#19C8F5] border border-[#19C8F5]/40">
                        One Per Device
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#91A4BD]">
                      Each device receives one complimentary 30-minute trial locked to this workstation.
                      Longer durations (4 hours to 1 year) with switchable multi-device access are
                      issued by a Super Admin, Admin, or Professor.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={isRegisteringSelfService || !techName.trim()}
                    className="w-full min-h-[46px] rounded-lg bg-[#19C8F5] hover:bg-[#38BDF8] disabled:opacity-50 text-[#050A12] font-hud font-bold text-sm tracking-wider uppercase inline-flex items-center justify-center gap-2 transition cursor-pointer shadow-lg shadow-[#19C8F5]/20"
                  >
                    {isRegisteringSelfService ? (
                      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4 text-[#050A12]" aria-hidden="true" />
                    )}
                    <span>
                      {isRegisteringSelfService ? 'Activating 30-Minute Pass...' : 'Activate 30-Minute Free Pass'}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              )
            )}

            {/* TAB 2: TECHNICIAN 8-DIGIT PIN ENTRY */}
            {activeTab === 'PIN_ENTRY' && (
              <form onSubmit={handleVerifyPinAndEnter} className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <label
                      htmlFor="landing-pin-input"
                      className="block text-sm font-semibold text-[#EAF3FF]"
                    >
                      8-Digit Access PIN
                    </label>
                    <p className="text-xs text-[#91A4BD] mt-0.5">
                      Type on your keyboard, paste XXXX-XXXX, or tap the numeric keypad below.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid="toggle-show-technician-pin-btn"
                      onClick={() => setShowTechnicianPin((v) => !v)}
                      aria-pressed={showTechnicianPin}
                      className="inline-flex items-center gap-1 rounded-md border border-[#203653] bg-[#07101E] px-2 py-1 font-mono text-[10.5px] font-semibold text-[#CFE0F5] hover:border-[#19C8F5]/60 cursor-pointer"
                    >
                      {showTechnicianPin ? (
                        <EyeOff className="h-3.5 w-3.5 text-[#19C8F5]" />
                      ) : (
                        <Eye className="h-3.5 w-3.5 text-[#19C8F5]" />
                      )}
                      <span>{showTechnicianPin ? 'Hide PIN' : 'Show PIN'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoicePromptsEnabled((v) => !v)}
                      aria-pressed={voicePromptsEnabled}
                      title={voicePromptsEnabled ? 'Mute PIN voice guidance' : 'Enable PIN voice guidance'}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10.5px] font-semibold cursor-pointer ${
                        voicePromptsEnabled
                          ? 'border-[#19C8F5]/50 bg-[#0B1C31] text-[#19C8F5]'
                          : 'border-[#203653] bg-[#07101E] text-[#7B8FA8]'
                      }`}
                    >
                      {voicePromptsEnabled ? (
                        <Volume2 className="h-3.5 w-3.5" />
                      ) : (
                        <VolumeX className="h-3.5 w-3.5" />
                      )}
                      <span>Voice</span>
                    </button>
                  </div>
                </div>

                {/* Accessible Text Alternative for Voice Guidance & Failed-Attempt Status */}
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-2 rounded-md border border-[#1E314D] bg-[#060C17]/90 px-3 py-1.5 font-mono text-[10.5px] text-[#A8BDD8]"
                >
                  <span className="truncate">{voiceStatusCaption}</span>
                  {failedPinAttempts > 0 && (
                    <span className="shrink-0 text-[#FFB020] font-bold tabular-nums">
                      {pinCooldownRemainingSec > 0
                        ? `LOCK ${pinCooldownRemainingSec}s`
                        : `Attempts: ${failedPinAttempts}/5`}
                    </span>
                  )}
                </div>

                {/* 8-Slot Segmented Readout with Show/Hide PIN Masking */}
                <div
                  className="grid grid-cols-9 items-center gap-1.5"
                  onClick={() => pinInputRef.current?.focus()}
                >
                  {pinSlots.slice(0, 4).map((digit, i) => (
                    <motion.div
                      key={i}
                      animate={
                        shouldReduceMotion
                          ? undefined
                          : digit
                            ? { scale: [1, 1.04, 1] }
                            : undefined
                      }
                      transition={{ duration: 0.14 }}
                      className={`flex h-12 items-center justify-center rounded-lg border font-mono text-xl font-bold tabular-nums transition-all backdrop-blur-sm ${
                        digit
                          ? 'border-[#19C8F5]/85 bg-[#0E2238]/90 text-[#EAF3FF] shadow-[0_0_16px_rgba(25,200,245,0.22)]'
                          : 'border-[#203653]/85 bg-[#050A12]/80 text-[#4E6480]'
                      }`}
                    >
                      {digit ? (showTechnicianPin ? digit : '●') : '•'}
                    </motion.div>
                  ))}
                  <div className="flex items-center justify-center font-mono text-lg text-[#91A4BD]">
                    —
                  </div>
                  {pinSlots.slice(4, 8).map((digit, i) => (
                    <motion.div
                      key={i + 4}
                      animate={
                        shouldReduceMotion
                          ? undefined
                          : digit
                            ? { scale: [1, 1.04, 1] }
                            : undefined
                      }
                      transition={{ duration: 0.14 }}
                      className={`flex h-12 items-center justify-center rounded-lg border font-mono text-xl font-bold tabular-nums transition-all backdrop-blur-sm ${
                        digit
                          ? 'border-[#19C8F5]/85 bg-[#0E2238]/90 text-[#EAF3FF] shadow-[0_0_16px_rgba(25,200,245,0.22)]'
                          : 'border-[#203653]/85 bg-[#050A12]/80 text-[#4E6480]'
                      }`}
                    >
                      {digit ? (showTechnicianPin ? digit : '●') : '•'}
                    </motion.div>
                  ))}
                </div>

                {/* Direct Keyboard / Paste Input */}
                <input
                  id="landing-pin-input"
                  ref={pinInputRef}
                  type={showTechnicianPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  disabled={pinCooldownRemainingSec > 0}
                  value={pinDigits}
                  onChange={(e) => {
                    const next = e.target.value.replace(/\D/g, '').slice(0, 8);
                    if (next.length > pinDigits.length) {
                      playPinKeypadClick('digit');
                    } else if (next.length < pinDigits.length) {
                      playPinKeypadClick('backspace');
                    }
                    setPinDigits(next);
                    setErrorMsg(null);
                  }}
                  placeholder="Enter or paste 8-digit PIN (e.g. 48291736)"
                  className="w-full rounded-lg border border-[#203653] bg-[#050A12]/85 px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#EAF3FF] placeholder:text-[#5F748E] focus:border-[#19C8F5] focus:shadow-[0_0_18px_rgba(25,200,245,0.18)] focus:outline-none backdrop-blur-sm"
                />

                {/* Tactile 3x4 Glass Keypad */}
                <div className="grid grid-cols-3 gap-2">
                  {KEYPAD_KEYS.map((key) => (
                    <motion.button
                      key={key.value}
                      type="button"
                      aria-label={key.aria}
                      disabled={pinCooldownRemainingSec > 0}
                      whileTap={shouldReduceMotion || pinCooldownRemainingSec > 0 ? undefined : { scale: 0.96 }}
                      transition={{ duration: 0.08 }}
                      onClick={() => handleKeypadPress(key.value)}
                      className={`min-h-[46px] rounded-lg border font-mono text-sm font-semibold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center backdrop-blur-sm ${
                        key.value === 'CLEAR' || key.value === 'BACKSPACE'
                          ? 'border-[#203653]/85 bg-[#08101C]/85 text-[#91A4BD] hover:border-[#FFB020]/65 hover:text-[#FFB020]'
                          : 'border-[#203653]/90 bg-[#0E192A]/85 text-[#EAF3FF] hover:border-[#19C8F5]/75 hover:bg-[#13243B]/90 hover:shadow-[0_0_14px_rgba(25,200,245,0.15)]'
                      }`}
                    >
                      {key.value === 'BACKSPACE' ? (
                        <Delete className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        key.label
                      )}
                    </motion.button>
                  ))}
                </div>

                {/* Workstation Label + Submit */}
                <div className="space-y-3 pt-1">
                  <label className="block">
                    <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[#91A4BD]">
                      <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Workstation Name (Active Session Label)</span>
                    </span>
                    <input
                      type="text"
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      maxLength={80}
                      className="w-full rounded-md border border-[#203653] bg-[#050A12] px-3 py-2 text-xs text-[#EAF3FF] focus:border-[#19C8F5] focus:outline-none"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={loading || pinDigits.length !== 8}
                    className="w-full min-h-[48px] rounded-md bg-[#1677FF] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#3B8BFF] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>
                      {loading ? 'Verifying PIN...' : 'Verify PIN & Enter Bench Lab'}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setSuccessMsg(null);
                        setActiveTab('ADMIN_MASTER');
                      }}
                      className="text-xs text-[#91A4BD] hover:text-[#FFB020] transition-colors cursor-pointer"
                    >
                      Super Admin, Admin, or Professor?{' '}
                      <span className="underline text-[#FFB020] font-medium">
                        Switch to Staff &amp; Admin Console
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 2: ADMIN MASTER CONSOLE */}
            {activeTab === 'ADMIN_MASTER' && (
              <div className="space-y-4">
                {!isAdminUnlocked ? (
                  adminConfig === null ? (
                    <div className="rounded-md border border-[#203653] bg-[#050A12] px-4 py-5 text-center font-mono text-xs text-[#91A4BD] space-y-3">
                      <div>
                        {adminConfigError
                          ? adminConfigError
                          : 'Checking server Master Admin PIN status...'}
                      </div>
                      {adminConfigError && (
                        <button
                          type="button"
                          onClick={() => void loadAdminConfigAndList()}
                          disabled={adminConfigLoading}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#19C8F5]/50 bg-[#0E192A] px-3 py-1.5 font-mono text-xs font-semibold text-[#19C8F5] hover:bg-[#13243B] cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${adminConfigLoading ? 'animate-spin' : ''}`} />
                          <span>Retry Connection</span>
                        </button>
                      )}
                    </div>
                  ) : adminConfig.setupEnabled && !adminConfig.pinInitialized ? (
                    <form onSubmit={handleFirstRunAdminSetup} className="space-y-3.5">
                      <div>
                        <h2 className="text-sm font-semibold text-[#FFB020]">
                          First-Run Master Admin PIN Setup
                        </h2>
                        <p className="text-xs text-[#91A4BD] mt-1">
                          No Master Admin PIN has been claimed on this server yet. Choose a 6–12 digit Master PIN so you can generate 3h–1y trial PINs for technicians.
                        </p>
                      </div>
                      <div className="space-y-2.5">
                        <div className="relative">
                          <input
                            type={showMasterPin ? 'text' : 'password'}
                            name="vecl-admin-setup-pin"
                            inputMode="numeric"
                            autoComplete="new-password"
                            value={masterPinInput}
                            onChange={(e) => setMasterPinInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                            placeholder="Choose Master Admin PIN (6–12 digits)"
                            className="w-full rounded-md border border-[#203653] bg-[#050A12] pl-3.5 pr-10 py-2.5 font-mono text-sm text-[#EAF3FF] placeholder:text-[#5F748E] focus:border-[#FFB020] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowMasterPin((v) => !v)}
                            aria-label={showMasterPin ? 'Hide Master PIN' : 'Show Master PIN'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#91A4BD] hover:text-[#EAF3FF] cursor-pointer"
                          >
                            {showMasterPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <input
                          type={showMasterPin ? 'text' : 'password'}
                          name="vecl-admin-setup-pin-confirm"
                          inputMode="numeric"
                          autoComplete="new-password"
                          value={setupPinConfirm}
                          onChange={(e) => setSetupPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 12))}
                          placeholder="Confirm Master Admin PIN"
                          className="w-full rounded-md border border-[#203653] bg-[#050A12] px-3.5 py-2.5 font-mono text-sm text-[#EAF3FF] placeholder:text-[#5F748E] focus:border-[#FFB020] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full min-h-[46px] rounded-md bg-[#FFB020] px-4 py-2.5 text-sm font-semibold text-[#060B14] transition-colors hover:bg-[#FFC24D] disabled:opacity-50 cursor-pointer"
                      >
                        {loading ? 'Saving Master PIN...' : 'Claim Master Admin PIN'}
                      </button>
                    </form>
                  ) : !adminConfig.pinInitialized ? (
                    <div className="space-y-3 rounded-md border border-[#FFB020]/50 bg-[#1B1408] p-4">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#FFB020]">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Master Admin PIN Not Configured</span>
                      </div>
                      <p className="text-xs text-[#D9E8FA] leading-relaxed">
                        First-run web PIN setup is disabled in this environment and no server Master Admin PIN secret is configured yet. Set the Master Admin PIN in your server environment settings and restart the server.
                      </p>
                      <button
                        type="button"
                        onClick={() => void loadAdminConfigAndList()}
                        disabled={adminConfigLoading}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#FFB020]/60 bg-[#050A12] px-3 py-1.5 font-mono text-xs font-semibold text-[#FFB020] hover:bg-[#0E192A] cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${adminConfigLoading ? 'animate-spin' : ''}`} />
                        <span>Re-check Server Config</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleAdminMasterLogin} className="space-y-3.5">
                      <div>
                        <h2 className="text-sm font-semibold text-[#EAF3FF]">
                          Super Admin, Admin &amp; Professor Console
                        </h2>
                        <p className="text-xs text-[#91A4BD] mt-1">
                          Enter your Master Admin PIN or assigned Staff PIN (Admin / Professor) to issue 4h–1y switchable passes, or unlock with your assigned Google account.
                        </p>
                      </div>
                      {adminConfig.envPinPolicyError && (
                        <div className="rounded-md border border-[#FFB020]/55 bg-[#1B1408] p-3 text-xs text-[#FFE0A3] leading-relaxed space-y-1">
                          <div className="flex items-center gap-1.5 font-semibold text-[#FFB020]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Strict Production Secret Policy Notice</span>
                          </div>
                          <p>
                            {adminConfig.envPinPolicyError === 'ADMIN_ENV_PIN_TOO_WEAK'
                              ? 'Your server Master Admin PIN secret is shorter than the 10-character minimum required in strict production mode. Update your Master Admin PIN secret to at least 10 characters (or disable strict secrets mode) and restart the server.'
                              : 'Your server signing secret is missing or under 32 characters in strict production mode. Configure a 32+ character signing secret (or disable strict secrets mode) and restart the server.'}
                          </p>
                        </div>
                      )}
                      <div className="relative">
                        <input
                          type={showMasterPin ? 'text' : 'password'}
                          name="vecl-admin-master-pin"
                          autoComplete="off"
                          spellCheck={false}
                          value={masterPinInput}
                          onChange={(e) => setMasterPinInput(e.target.value)}
                          placeholder="Enter Super Admin, Admin, or Professor PIN"
                          className="w-full rounded-md border border-[#203653] bg-[#050A12] pl-3.5 pr-10 py-2.5 font-mono text-sm text-[#EAF3FF] placeholder:text-[#5F748E] focus:border-[#FFB020] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowMasterPin((v) => !v)}
                          aria-label={showMasterPin ? 'Hide Staff PIN' : 'Show Staff PIN'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#91A4BD] hover:text-[#EAF3FF] cursor-pointer"
                        >
                          {showMasterPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={loading || !masterPinInput.trim()}
                        className="w-full min-h-[46px] rounded-md bg-[#FFB020] px-4 py-2.5 text-sm font-semibold text-[#060B14] transition-colors hover:bg-[#FFC24D] disabled:opacity-50 cursor-pointer"
                      >
                        {loading ? 'Verifying...' : 'Unlock Staff & Admin Console'}
                      </button>

                      <button
                        type="button"
                        disabled={loading || isSigningIn}
                        onClick={() => void handleGoogleStaffLogin()}
                        className="w-full min-h-[42px] rounded-md border border-[#203653] bg-[#0E192A] px-4 py-2 text-xs font-semibold text-[#EAF3FF] hover:border-[#19C8F5]/70 hover:bg-[#132238] disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <LogIn className="h-3.5 w-3.5 text-[#19C8F5]" aria-hidden="true" />
                        <span>Unlock with Assigned Google Staff Account</span>
                      </button>
                    </form>
                  )
                ) : (
                  <div className="space-y-4">
                    {/* Admin Quick Entry + Role Badge + Lock Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#203653]">
                      <span className="flex items-center gap-2 text-xs font-semibold text-[#20D889]">
                        <Unlock className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{staffDisplayName || formatStaffRoleLabel(staffRole)}</span>
                        <span className="rounded border border-[#FFB020]/50 bg-[#FFB020]/12 px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#FFB020]">
                          {formatStaffRoleLabel(staffRole)}
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            playAccessGrantedChime();
                            enterBenchAsAdmin();
                          }}
                          className="min-h-[38px] rounded-md bg-[#1677FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#3B8BFF] cursor-pointer flex items-center gap-1.5"
                        >
                          <span>Enter Bench Lab</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isSuperAdmin && !adminConfig?.masterEnvConfigured && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowChangePinForm((v) => !v);
                              setErrorMsg(null);
                            }}
                            className="min-h-[38px] rounded-md border border-[#203653] bg-[#0E192A] px-3 py-1.5 text-xs font-medium text-[#FFB020] hover:border-[#FFB020]/60 cursor-pointer"
                          >
                            {showChangePinForm ? 'Cancel PIN Change' : 'Change PIN'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleLockAdmin}
                          className="min-h-[38px] rounded-md border border-[#203653] bg-[#0E192A] px-3 py-1.5 text-xs font-medium text-[#91A4BD] hover:text-white cursor-pointer"
                        >
                          Lock
                        </button>
                      </div>
                    </div>

                    {isSuperAdmin && showChangePinForm && !adminConfig?.masterEnvConfigured && (
                      <form
                        onSubmit={handleChangeMasterPin}
                        className="rounded-lg border border-[#FFB020]/45 bg-[#050A12] p-3.5 space-y-2.5"
                      >
                        <div className="text-xs font-semibold text-[#FFB020]">
                          Update Claimed Master Admin PIN
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="password"
                            value={currentPinInput}
                            onChange={(e) => setCurrentPinInput(e.target.value)}
                            placeholder="Current PIN"
                            className="rounded-md border border-[#203653] bg-[#0A1220] px-3 py-2 font-mono text-xs text-[#EAF3FF] focus:border-[#FFB020] focus:outline-none"
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            value={newPinInput}
                            onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                            placeholder="New PIN (6–12 digits)"
                            className="rounded-md border border-[#203653] bg-[#0A1220] px-3 py-2 font-mono text-xs text-[#EAF3FF] focus:border-[#FFB020] focus:outline-none"
                          />
                          <input
                            type="password"
                            inputMode="numeric"
                            value={newPinConfirm}
                            onChange={(e) => setNewPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 12))}
                            placeholder="Confirm new PIN"
                            className="rounded-md border border-[#203653] bg-[#0A1220] px-3 py-2 font-mono text-xs text-[#EAF3FF] focus:border-[#FFB020] focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={loading}
                          className="min-h-[36px] rounded-md bg-[#FFB020] px-3.5 py-1.5 text-xs font-bold text-[#060B14] hover:bg-[#FFC24D] disabled:opacity-50 cursor-pointer"
                        >
                          {loading ? 'Updating PIN...' : 'Save New Master PIN'}
                        </button>
                      </form>
                    )}

                    {/* Issue New 8-Digit Staff-Issued Pass (4h to 1 Year) */}
                    <form onSubmit={handleGeneratePin} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[#EAF3FF]">
                          Generate 8-Digit Access PIN (4h–1y)
                        </span>
                        <span className="text-[11px] font-mono text-[#19C8F5]">
                          Switchable devices · 1 active session
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {STAFF_DURATION_PRESETS.map((preset) => (
                          <button
                            key={preset.hours}
                            type="button"
                            onClick={() => setTrialDurationHours(preset.hours)}
                            title={preset.fullLabel}
                            className={`min-h-[38px] rounded-md border px-2 font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                              trialDurationHours === preset.hours
                                ? 'border-[#FFB020] bg-[#261D0D] text-[#FFB020]'
                                : 'border-[#203653] bg-[#050A12] text-[#91A4BD] hover:text-[#EAF3FF]'
                            }`}
                          >
                            {preset.fullLabel}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={trialNotes}
                          onChange={(e) => setTrialNotes(e.target.value)}
                          placeholder="Student / Technician / Bay note (optional)"
                          maxLength={100}
                          className="flex-1 rounded-md border border-[#203653] bg-[#050A12] px-3 py-2 text-xs text-[#EAF3FF] placeholder:text-[#5F748E] focus:border-[#FFB020] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={loading}
                          className="min-h-[40px] rounded-md bg-[#FFB020] px-4 py-2 text-xs font-bold text-[#060B14] hover:bg-[#FFC24D] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Issue PIN</span>
                        </button>
                      </div>
                    </form>

                    {/* Newly Issued PIN Readout */}
                    {generatedPinBanner && (
                      <div className="rounded-lg border border-[#FFB020]/60 bg-[#1B1408] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between text-xs text-[#FFD88A]">
                          <span>
                            Issued {formatTrialDurationLabel(generatedPinBanner.durationHours, 'full')} PIN
                          </span>
                          <span className="font-mono">Switchable · 1 Active Session</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-2xl font-bold tracking-wider text-white tabular-nums">
                            {generatedPinBanner.formattedPin}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCopyPin(generatedPinBanner.formattedPin)}
                              className="min-h-[36px] rounded-md border border-[#203653] bg-[#0E192A] px-3 py-1.5 text-xs font-medium text-[#EAF3FF] hover:border-[#19C8F5] cursor-pointer flex items-center gap-1.5"
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUseGeneratedPinInEntry(generatedPinBanner.plainPin)
                              }
                              className="min-h-[36px] rounded-md bg-[#1677FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B8BFF] cursor-pointer"
                            >
                              Use PIN
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Issued Trial PINs List */}
                    <div className="space-y-2 border-t border-[#203653] pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#EAF3FF]">
                          Issued Access PIN Registry ({adminTrials.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => void loadAdminConfigAndList()}
                          className="text-xs text-[#19C8F5] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          <span>Refresh</span>
                        </button>
                      </div>

                      {adminTrials.length === 0 ? (
                        <p className="text-xs text-[#91A4BD] py-2">
                          No 8-digit access PINs issued yet.
                        </p>
                      ) : (
                        <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                          {adminTrials.slice(0, 10).map((rec) => (
                            <div
                              key={rec.trialId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#203653] bg-[#050A12] px-3 py-2 text-xs font-mono tabular-nums"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-[#EAF3FF]">{rec.maskedPin}</span>
                                  <span className="text-[#91A4BD]">
                                    {formatTrialDurationLabel(rec.durationHours, 'short')}
                                  </span>
                                  <span className="rounded border border-[#203653] bg-[#0A1220] px-1.5 py-0.2 text-[9.5px] text-[#B8CAE2]">
                                    {formatStaffRoleLabel(rec.issuedByRole)}
                                  </span>
                                  <span
                                    className={
                                      rec.status === 'ACTIVE'
                                        ? 'text-[#20D889]'
                                        : rec.status === 'UNUSED'
                                          ? 'text-[#19C8F5]'
                                          : 'text-[#FF4D62]'
                                    }
                                  >
                                    {rec.status}
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-[#91A4BD] font-body truncate">
                                  {rec.notes || rec.boundDeviceLabel || 'Unbound'} · Exp:{' '}
                                  {formatShortTime(rec.expiresAtMs)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 font-body">
                                {rec.boundDeviceId && (
                                  <button
                                    type="button"
                                    onClick={() => void handleResetDevice(rec.trialId)}
                                    className="rounded border border-[#203653] bg-[#0E192A] px-2 py-1 text-[11px] text-[#EAF3FF] hover:border-[#19C8F5] cursor-pointer flex items-center gap-1"
                                    title="Reset single-device binding"
                                  >
                                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                    <span>Reset</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleToggleRevoke(rec)}
                                  className="rounded border border-[#203653] bg-[#0E192A] px-2 py-1 text-[11px] text-[#FF8B99] hover:border-[#FF4D62] cursor-pointer"
                                >
                                  {rec.status === 'REVOKED' ? 'Restore' : 'Revoke'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

          </motion.div>
        </section>

        {/* Equal 50/50 Side-by-Side Split: RAMTi Specialized Studios + Core Navigation & Hardware Instrument Iconography */}
        <section id="bench-modules" className="border-t border-[#203653] pt-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-hud text-xl font-bold text-[#EAF3FF]">
                RAMTi Specialized Studios &amp; Hardware Instrument Suite
              </h2>
              <p className="text-sm text-[#91A4BD]">
                Side-by-side diagnostic studios and 15 flat-vector hardware modules unlocked upon Admin PIN verification.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-[#91A4BD]">
              <Clock className="h-3.5 w-3.5 text-[#19C8F5]" aria-hidden="true" />
              <span>Full Pro access active for assigned duration (3h–1y) once verified</span>
            </div>
          </div>

          {/* 50/50 Desktop Two-Column Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left 50%: RAMTi Specialized Studios & Bench Workstation (6 Branded Studio Visual Cards) */}
            <div className="lg:col-span-6 flex flex-col rounded-xl border border-[#203653] bg-[#0A1220]/85 p-4 backdrop-blur-md space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#203653]/70 pb-2">
                <span className="font-hud text-xs font-bold uppercase tracking-[0.16em] text-[#19C8F5]">
                  RAMTi Specialized Studios &amp; Bench Workstation
                </span>
                <span className="font-mono text-[11px] text-[#91A4BD]">
                  6 Specialized Studio Modules
                </span>
              </div>

              <div
                data-testid="landing-ramti-studios-grid"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 flex-1 content-between"
              >
                <RamtiStudioVisualCard
                  studio="academy_lab"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="scenario_lookup"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="ai_diagnostic_studio"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="bench_fault_isolation"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="harness_ecu_pinouts"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
                <RamtiStudioVisualCard
                  studio="pcb_scanners"
                  onClick={() => handleEnterLaboratoryToPinGate('PIN_ENTRY')}
                />
              </div>
            </div>

            {/* Right 50%: Core Navigation & Hardware Instrument Iconography (15 Flat-Vector Modules) */}
            <div
              data-testid="landing-ramti-module-icons-grid"
              className="lg:col-span-6 flex flex-col rounded-xl border border-[#203653] bg-[#0A1220]/85 p-4 backdrop-blur-md space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#203653]/70 pb-2">
                <span className="font-hud text-xs font-bold uppercase tracking-[0.16em] text-[#19C8F5]">
                  Core Navigation &amp; Hardware Instrument Iconography
                </span>
                <span className="font-mono text-[11px] text-[#91A4BD]">
                  15 Specialized Flat-Vector Modules
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 flex-1 content-between">
                {RAMTI_CORE_AND_HARDWARE_ICONS.slice(0, 15).map((mod) => (
                  <div
                    key={mod.id}
                    className="flex items-center gap-2.5 rounded-lg border border-[#203653]/80 bg-[#060C16]/90 px-2.5 py-2.5"
                  >
                    <RamtiModuleIcon name={mod.id} size={22} />
                    <div className="min-w-0">
                      <div className="truncate font-hud text-xs font-bold text-[#EAF3FF]">
                        {mod.label}
                      </div>
                      <div className="truncate font-mono text-[9.5px] text-[#91A4BD]">
                        {mod.subtitle}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {LAB_CAPABILITIES.map((item) => (
              <article
                key={item.number}
                className="rounded-lg border border-[#203653] bg-[#0A1220]/90 p-4 space-y-2"
              >
                <div className="font-mono text-xs font-semibold text-[#19C8F5] tabular-nums">
                  {item.number}.
                </div>
                <h3 className="font-hud text-base font-bold text-[#EAF3FF]">
                  {item.title}
                </h3>
                <p className="text-xs text-[#91A4BD] leading-relaxed">
                  {item.detail}
                </p>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#203653] bg-[#080F1B]/90 backdrop-blur-sm py-4 px-4 sm:px-6 text-xs text-[#91A4BD]">
        <div className="mx-auto flex max-w-[1220px] flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            RAMTi · AutoElectric Lab PRO · {CREATOR_CREDENTIALS.shortOrg} · Lead Architect:{' '}
            {CREATOR_CREDENTIALS.leaders[0]?.name}
          </span>
          <span className="font-mono text-[11px] tabular-nums">
            Workstation ID: {workstationId}
          </span>
        </div>
      </footer>

      {/* Bottom Cover Banner #2 — Placed at Very Bottom Below Footer & Contained Without Cropping */}
      {!bottomBannerFailed && (
        <div
          data-testid="landing-bottom-cover-banner"
          className="w-full border-t border-[#203653]/80 bg-[#050A12]/95 px-4 sm:px-6 py-5"
        >
          <div className="mx-auto max-w-[1220px] overflow-hidden rounded-xl border border-[#19C8F5]/40 bg-[#060C16]/95 p-2 sm:p-3 shadow-2xl">
            <img
              src={APP_ACADEMY_BANNER_SRC}
              alt="AUTOELECTRIC LAB PRO | Academy Lab — Explore Course Modules, Interactive Simulations, Diagnostic Training, Certification"
              onError={() => setBottomBannerFailed(true)}
              className="w-full max-h-[260px] object-contain object-center block mx-auto"
            />
          </div>
        </div>
      )}
    </div>
  );
};
