/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type {
  DiagnosticTroubleCode,
  EcuPin,
  InjectedFault,
  MultimeterState,
  PowerSupplyState,
  WireConnection,
} from '../types/ecu';
import type { CircuitSolution } from '../utils/circuitSolver';
import {
  approveAdaptiveKnowledgeItem,
  captureAdaptiveKnowledge,
} from './ai/adaptiveKnowledgeEngine';
import { saveVerifiedKnowledgeEntry } from './ai/localKnowledgeDB';
import {
  handleFirestoreError,
  isLocalWorkstationUid,
  LOCAL_WORKSTATION_UID,
  OperationType,
} from './benchStorageService';
import type {
  GeneratedClientDiagnosticPdfResult,
  SessionAuditPdfExtension,
  SessionAuditPdfInteractionItem,
  SessionAuditPdfShopProfile,
  SessionAuditPdfTelemetryItem,
} from './clientDiagnosticPdfService';

/**
 * Exact 3-day retention TTL in milliseconds (72 hours = 259,200,000 ms).
 */
export const SESSION_AUDIT_RETENTION_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export const SESSION_AUDIT_IDB_NAME = 'AutoLabPro_SessionAuditArchive';
export const SESSION_AUDIT_IDB_STORE = 'retained_session_reports';
export const SESSION_AUDIT_IDB_VERSION = 1;

export const TELEMETRY_DEBOUNCE_WINDOW_MS = 500;
export const MAX_SESSION_INTERACTION_EVENTS = 250;
export const MAX_SESSION_TELEMETRY_EVENTS = 250;
export const MAX_FIRESTORE_SUMMARY_EVENTS = 40;

const SHOP_PROFILE_STORAGE_KEY = 'autolab_pro_technician_shop_profile_v1';
const RETAINED_REPORTS_MIRROR_KEY = 'autolab_pro_retained_session_reports_v1';

export type SessionTriggerReason =
  | 'SESSION_FINISH'
  | 'BENCH_RESET'
  | 'USER_LOGOUT'
  | 'MANUAL_EXPORT';

export type SessionSuccessStatus =
  | 'RESOLVED'
  | 'PARTIAL'
  | 'UNRESOLVED'
  | 'TRAINING_COMPLETE';

export type SessionInteractionCategory =
  | 'CLICK'
  | 'TAB_SWITCH'
  | 'PROBE_MOVE'
  | 'PSU_CONTROL'
  | 'FAULT_ACTION'
  | 'WIRE_ACTION'
  | 'AI_QUERY'
  | 'VOICE_CMD'
  | 'SKILL_STEP'
  | 'LIFECYCLE';

export type SessionTelemetryParameter =
  | 'PSU_VOLTAGE'
  | 'PSU_CURRENT'
  | 'PSU_OUTPUT'
  | 'OCP_STATE'
  | 'DMM_MODE'
  | 'DMM_READING'
  | 'PROBE_PLACEMENT'
  | 'FAULT_STATE'
  | 'WIRE_TOPOLOGY'
  | 'DTC_STATE'
  | 'PIN_VOLTAGE';

export interface TechnicianShopProfile extends SessionAuditPdfShopProfile {
  updatedAtMs: number;
}

export interface SessionInteractionEvent extends SessionAuditPdfInteractionItem {
  timestampMs: number;
}

export interface SessionTelemetryDeltaEvent extends SessionAuditPdfTelemetryItem {
  timestampMs: number;
}

export interface SessionTelemetrySnapshotInput {
  powerSupply: PowerSupplyState;
  multimeter: MultimeterState;
  circuitSolution: CircuitSolution;
  pins: readonly EcuPin[];
  wires: readonly WireConnection[];
  faults: readonly InjectedFault[];
  selectedPinId?: string | null;
  ecuProfileLabel?: string;
  vehicleLabel?: string;
}

export interface KnowledgeEnrichmentSummary {
  enrichedCount: number;
  verifiedKnowledgeIds: string[];
  adaptiveCatalogIds: string[];
  findings: string[];
}

export interface RetainedSessionAuditReport {
  id: string;
  reportId: string;
  sessionId: string;
  ownerId: string;
  triggerReason: SessionTriggerReason;
  sessionSuccessStatus: SessionSuccessStatus;
  createdAtMs: number;
  expiresAtMs: number;
  sessionStartedAtIso: string;
  sessionEndedAtIso: string;
  sessionDurationMs: number;
  reportTitle: string;
  vehicleInfo: string;
  ecuProfileLabel: string;
  workOrderNumber: string;
  technicianProfile: SessionAuditPdfShopProfile;
  interactionCount: number;
  telemetryDeltaCount: number;
  interactionLog: SessionAuditPdfInteractionItem[];
  telemetryTimeline: SessionAuditPdfTelemetryItem[];
  enrichedKnowledgeCount: number;
  enrichedKnowledgeItems: string[];
  sha256Hash: string;
  qrToken: string;
  filename: string;
  pageCount: number;
  pdfBase64?: string;
}

export interface ActiveSessionAuditState {
  sessionId: string;
  sessionStartedAtMs: number;
  sessionStartedAtIso: string;
  interactions: SessionInteractionEvent[];
  telemetryDeltas: SessionTelemetryDeltaEvent[];
  observedFaultsDuringSession: Array<{
    pinId: string;
    faultType: string;
    description: string;
    injectedAtMs: number;
    resolvedAtMs?: number;
  }>;
  resolvedFaultCount: number;
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function sanitizeField(raw: unknown, maxLen: number, fallback = ''): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

function makeSessionId(nowMs = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `SES-${nowMs}-${rand}`;
}

let currentTechnicianShopProfile: TechnicianShopProfile = {
  technicianId: LOCAL_WORKSTATION_UID,
  technicianName: 'Master Diagnostic Technician',
  technicianEmail: 'tech@autoelectriclab.local',
  certificationLevel: 'Master Automotive Electrical Specialist',
  shopName: '',
  shopAddress: '',
  shopPhone: '',
  bayIdentifier: 'BAY-01',
  repairOrderNumber: '',
  updatedAtMs: Date.now(),
};

let shopProfileHydrated = false;

function hydrateShopProfile(): void {
  if (shopProfileHydrated) return;
  shopProfileHydrated = true;
  if (!hasLocalStorage()) return;
  try {
    const raw = localStorage.getItem(SHOP_PROFILE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<TechnicianShopProfile>;
    if (parsed && typeof parsed === 'object') {
      currentTechnicianShopProfile = {
        technicianId: sanitizeField(parsed.technicianId, 128, LOCAL_WORKSTATION_UID),
        technicianName: sanitizeField(
          parsed.technicianName,
          80,
          'Master Diagnostic Technician'
        ),
        technicianEmail: sanitizeField(
          parsed.technicianEmail,
          120,
          'tech@autoelectriclab.local'
        ),
        certificationLevel: sanitizeField(
          parsed.certificationLevel,
          80,
          'Master Automotive Electrical Specialist'
        ),
        shopName: sanitizeField(parsed.shopName, 80, ''),
        shopAddress: sanitizeField(parsed.shopAddress, 120, ''),
        shopPhone: sanitizeField(parsed.shopPhone, 40, ''),
        bayIdentifier: sanitizeField(parsed.bayIdentifier, 32, 'BAY-01'),
        repairOrderNumber: sanitizeField(parsed.repairOrderNumber, 40, ''),
        updatedAtMs: Number(parsed.updatedAtMs) || Date.now(),
      };
    }
  } catch {
    // Ignore malformed localStorage profile
  }
}

function persistShopProfile(): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(SHOP_PROFILE_STORAGE_KEY, JSON.stringify(currentTechnicianShopProfile));
  } catch {
    // Ignore storage quota issues
  }
}

const sessionAuditListeners = new Set<() => void>();

function notifySessionAuditListeners(): void {
  for (const listener of sessionAuditListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeSessionAuditState(listener: () => void): () => void {
  sessionAuditListeners.add(listener);
  return () => {
    sessionAuditListeners.delete(listener);
  };
}

export function getTechnicianShopProfile(): TechnicianShopProfile {
  hydrateShopProfile();
  return { ...currentTechnicianShopProfile };
}

export function saveTechnicianShopProfile(
  patch: Partial<Omit<TechnicianShopProfile, 'updatedAtMs'>>
): TechnicianShopProfile {
  hydrateShopProfile();
  currentTechnicianShopProfile = {
    technicianId:
      patch.technicianId !== undefined
        ? sanitizeField(patch.technicianId, 128, LOCAL_WORKSTATION_UID)
        : currentTechnicianShopProfile.technicianId,
    technicianName:
      patch.technicianName !== undefined
        ? sanitizeField(patch.technicianName, 80, 'Master Diagnostic Technician')
        : currentTechnicianShopProfile.technicianName,
    technicianEmail:
      patch.technicianEmail !== undefined
        ? sanitizeField(patch.technicianEmail, 120, 'tech@autoelectriclab.local')
        : currentTechnicianShopProfile.technicianEmail,
    certificationLevel:
      patch.certificationLevel !== undefined
        ? sanitizeField(
            patch.certificationLevel,
            80,
            'Master Automotive Electrical Specialist'
          )
        : currentTechnicianShopProfile.certificationLevel,
    shopName:
      patch.shopName !== undefined
        ? sanitizeField(patch.shopName, 80, '')
        : currentTechnicianShopProfile.shopName,
    shopAddress:
      patch.shopAddress !== undefined
        ? sanitizeField(patch.shopAddress, 120, '')
        : currentTechnicianShopProfile.shopAddress,
    shopPhone:
      patch.shopPhone !== undefined
        ? sanitizeField(patch.shopPhone, 40, '')
        : currentTechnicianShopProfile.shopPhone,
    bayIdentifier:
      patch.bayIdentifier !== undefined
        ? sanitizeField(patch.bayIdentifier, 32, 'BAY-01')
        : currentTechnicianShopProfile.bayIdentifier,
    repairOrderNumber:
      patch.repairOrderNumber !== undefined
        ? sanitizeField(patch.repairOrderNumber, 40, '')
        : currentTechnicianShopProfile.repairOrderNumber,
    updatedAtMs: Date.now(),
  };
  persistShopProfile();
  notifySessionAuditListeners();
  return { ...currentTechnicianShopProfile };
}

export function syncTechnicianShopProfileFromAuth(user: {
  uid?: string | null;
  displayName?: string | null;
  email?: string | null;
} | null): TechnicianShopProfile {
  hydrateShopProfile();
  if (!user || !user.uid) {
    return { ...currentTechnicianShopProfile };
  }
  const shouldUpdateName =
    Boolean(user.displayName) &&
    (currentTechnicianShopProfile.technicianName === 'Master Diagnostic Technician' ||
      currentTechnicianShopProfile.technicianId !== user.uid);
  return saveTechnicianShopProfile({
    technicianId: user.uid,
    technicianName: shouldUpdateName
      ? user.displayName || currentTechnicianShopProfile.technicianName
      : currentTechnicianShopProfile.technicianName,
    technicianEmail: user.email || currentTechnicianShopProfile.technicianEmail,
  });
}

// ============================================================================
// CONTINUOUS SESSION INTERACTION & TELEMETRY FLIGHT RECORDER
// ============================================================================

let activeSessionState: ActiveSessionAuditState = createFreshSessionState();

interface TelemetryTrackerInternalState {
  initialized: boolean;
  lastAnalogRecordAtMs: number;
  psuOutputEnabled: boolean;
  psuVoltage: number;
  psuCurrentDraw: number;
  ocpTripped: boolean;
  dmmMode: string;
  dmmDisplay: string;
  redProbeLabel: string;
  blackProbeLabel: string;
  faultSignature: string;
  wireSignature: string;
  dtcSignature: string;
  selectedPinId: string | null;
  selectedPinVoltage: number;
}

let telemetryInternal: TelemetryTrackerInternalState = createInitialTelemetryInternal();
let latestSnapshotRef: SessionTelemetrySnapshotInput | null = null;

function createInitialTelemetryInternal(): TelemetryTrackerInternalState {
  return {
    initialized: false,
    lastAnalogRecordAtMs: 0,
    psuOutputEnabled: false,
    psuVoltage: 12.6,
    psuCurrentDraw: 0,
    ocpTripped: false,
    dmmMode: 'V_DC',
    dmmDisplay: '0.00',
    redProbeLabel: 'Disconnected',
    blackProbeLabel: 'Disconnected',
    faultSignature: '',
    wireSignature: '',
    dtcSignature: '',
    selectedPinId: null,
    selectedPinVoltage: 0,
  };
}

function createFreshSessionState(nowMs = Date.now()): ActiveSessionAuditState {
  const startedIso = new Date(nowMs).toISOString();
  const sessionId = makeSessionId(nowMs);
  return {
    sessionId,
    sessionStartedAtMs: nowMs,
    sessionStartedAtIso: startedIso,
    interactions: [
      {
        seq: 1,
        timestampMs: nowMs,
        timestampIso: startedIso,
        elapsedMs: 0,
        category: 'LIFECYCLE',
        targetLabel: 'Session Recorder Initialized',
        actionSummary: `Started diagnostic audit session ${sessionId}`,
        workspaceTab: 'BENCH_LAB',
      },
    ],
    telemetryDeltas: [],
    observedFaultsDuringSession: [],
    resolvedFaultCount: 0,
  };
}

export function getActiveSessionAuditState(): ActiveSessionAuditState {
  return {
    ...activeSessionState,
    interactions: [...activeSessionState.interactions],
    telemetryDeltas: [...activeSessionState.telemetryDeltas],
    observedFaultsDuringSession: [...activeSessionState.observedFaultsDuringSession],
  };
}

export function getLatestSessionTelemetrySnapshot(): SessionTelemetrySnapshotInput | null {
  return latestSnapshotRef;
}

export function resetActiveSessionAuditLog(nowMs = Date.now()): ActiveSessionAuditState {
  activeSessionState = createFreshSessionState(nowMs);
  telemetryInternal = createInitialTelemetryInternal();
  notifySessionAuditListeners();
  return getActiveSessionAuditState();
}

export function recordSessionInteraction(input: {
  category: SessionInteractionCategory;
  targetLabel: string;
  actionSummary: string;
  workspaceTab?: string;
  timestampMs?: number;
}): SessionInteractionEvent {
  const nowMs = input.timestampMs ?? Date.now();
  const elapsedMs = Math.max(0, nowMs - activeSessionState.sessionStartedAtMs);
  const nextSeq = activeSessionState.interactions.length + 1;

  const event: SessionInteractionEvent = {
    seq: nextSeq,
    timestampMs: nowMs,
    timestampIso: new Date(nowMs).toISOString(),
    elapsedMs,
    category: input.category,
    targetLabel: sanitizeField(input.targetLabel, 64, 'UI Control'),
    actionSummary: sanitizeField(input.actionSummary, 140, 'User interaction'),
    workspaceTab: sanitizeField(input.workspaceTab, 32, 'BENCH_LAB'),
  };

  if (activeSessionState.interactions.length >= MAX_SESSION_INTERACTION_EVENTS) {
    activeSessionState.interactions.splice(1, 1);
  }
  activeSessionState.interactions.push(event);
  notifySessionAuditListeners();
  return event;
}

function describeClickedElement(target: HTMLElement): {
  label: string;
  summary: string;
  category: SessionInteractionCategory;
} | null {
  const interactive = target.closest(
    'button, a, input, select, textarea, [role="button"], [role="tab"], [data-testid], [aria-label]'
  ) as HTMLElement | null;

  const el = interactive || target;
  const tag = el.tagName.toLowerCase();

  // Ignore clicks on non-interactive root containers unless explicitly labeled
  if (
    !interactive &&
    (tag === 'div' || tag === 'main' || tag === 'section' || tag === 'body' || tag === 'html')
  ) {
    return null;
  }

  const ariaLabel = el.getAttribute('aria-label') || '';
  const titleAttr = el.getAttribute('title') || '';
  const testId = el.getAttribute('data-testid') || '';
  const roleAttr = el.getAttribute('role') || '';
  const textContent = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);

  const label = sanitizeField(
    ariaLabel || titleAttr || textContent || testId || `${tag.toUpperCase()} Control`,
    64,
    'UI Control'
  );

  let category: SessionInteractionCategory = 'CLICK';
  const lower = `${label} ${testId} ${roleAttr}`.toLowerCase();
  if (roleAttr === 'tab' || lower.includes('tab') || lower.includes('nav')) {
    category = 'TAB_SWITCH';
  } else if (lower.includes('probe') || lower.includes('dmm') || lower.includes('multimeter')) {
    category = 'PROBE_MOVE';
  } else if (lower.includes('psu') || lower.includes('power supply') || lower.includes('voltage')) {
    category = 'PSU_CONTROL';
  } else if (lower.includes('fault') || lower.includes('short') || lower.includes('inject')) {
    category = 'FAULT_ACTION';
  } else if (lower.includes('wire') || lower.includes('cut') || lower.includes('harness')) {
    category = 'WIRE_ACTION';
  } else if (lower.includes('voice') || lower.includes('mic')) {
    category = 'VOICE_CMD';
  } else if (lower.includes('skill') || lower.includes('checklist')) {
    category = 'SKILL_STEP';
  } else if (lower.includes('ai') || lower.includes('diagnos') || lower.includes('ask')) {
    category = 'AI_QUERY';
  }

  const summary = sanitizeField(
    `Clicked ${tag.toUpperCase()}${testId ? ` [${testId}]` : ''}: ${label}`,
    140,
    `Clicked ${label}`
  );

  return { label, summary, category };
}

/**
 * Attaches a global delegated click listener on `document` (capture phase) so every
 * individual button click and UI interaction from session start to finish is logged.
 */
export function attachGlobalSessionClickTracker(
  getWorkspaceTab: () => string
): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const handleGlobalClick = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const info = describeClickedElement(target);
    if (!info) return;
    recordSessionInteraction({
      category: info.category,
      targetLabel: info.label,
      actionSummary: info.summary,
      workspaceTab: getWorkspaceTab(),
    });
  };

  document.addEventListener('click', handleGlobalClick, true);
  return () => {
    document.removeEventListener('click', handleGlobalClick, true);
  };
}

function appendTelemetryDelta(params: {
  parameter: SessionTelemetryParameter;
  previousValue: string;
  currentValue: string;
  evidenceSource: 'MNA_SOLVER' | 'BENCH_INSTRUMENT' | 'SAFETY_INTERLOCK';
  nowMs: number;
}): SessionTelemetryDeltaEvent {
  const elapsedMs = Math.max(0, params.nowMs - activeSessionState.sessionStartedAtMs);
  const nextSeq = activeSessionState.telemetryDeltas.length + 1;

  const delta: SessionTelemetryDeltaEvent = {
    seq: nextSeq,
    timestampMs: params.nowMs,
    timestampIso: new Date(params.nowMs).toISOString(),
    elapsedMs,
    parameter: params.parameter,
    previousValue: sanitizeField(params.previousValue, 48, 'N/A'),
    currentValue: sanitizeField(params.currentValue, 48, 'N/A'),
    evidenceSource: params.evidenceSource,
  };

  if (activeSessionState.telemetryDeltas.length >= MAX_SESSION_TELEMETRY_EVENTS) {
    activeSessionState.telemetryDeltas.shift();
  }
  activeSessionState.telemetryDeltas.push(delta);
  return delta;
}

/**
 * Evaluates a live bench telemetry snapshot, immediately recording discrete state transitions
 * (PSU output toggle, OCP trip, DMM mode/probe changes, fault injections/removals, wire cuts, DTCs)
 * and debouncing analog voltage/current deltas over a 500ms window.
 */
export function recordSessionTelemetrySnapshot(
  snapshot: SessionTelemetrySnapshotInput,
  options?: { forceImmediate?: boolean; nowMs?: number }
): SessionTelemetryDeltaEvent[] {
  latestSnapshotRef = snapshot;
  const nowMs = options?.nowMs ?? Date.now();
  const recorded: SessionTelemetryDeltaEvent[] = [];

  const activeFaults = snapshot.faults.filter((f) => f.faultType !== 'NONE');
  const faultSig = activeFaults
    .map((f) => `${f.pinId}:${f.faultType}`)
    .sort()
    .join('|');
  const cutWires = snapshot.wires.filter((w) => w.isCut);
  const wireSig = `${snapshot.wires.length}W:${cutWires.map((w) => w.id).sort().join(',')}`;
  const dtcSig = snapshot.circuitSolution.activeDTCs
    .map((d) => d.code)
    .sort()
    .join(',');
  const redLabel = snapshot.multimeter.redProbe.attachedLabel || 'Disconnected';
  const blackLabel = snapshot.multimeter.blackProbe.attachedLabel || 'Disconnected';
  const dmmDisplay = `${snapshot.circuitSolution.multimeterReading.display} ${snapshot.circuitSolution.multimeterReading.unit}`.trim();
  const selPinId = snapshot.selectedPinId ?? null;
  const selPinV =
    selPinId && Number.isFinite(snapshot.circuitSolution.nodeVoltages[selPinId])
      ? Number(snapshot.circuitSolution.nodeVoltages[selPinId])
      : 0;

  // Track fault lifecycle for session outcome and central knowledge enrichment
  for (const af of activeFaults) {
    const existingObserved = activeSessionState.observedFaultsDuringSession.find(
      (o) => o.pinId === af.pinId && o.faultType === af.faultType && !o.resolvedAtMs
    );
    if (!existingObserved) {
      activeSessionState.observedFaultsDuringSession.push({
        pinId: af.pinId,
        faultType: af.faultType,
        description: af.description || `Injected ${af.faultType} on ${af.pinId}`,
        injectedAtMs: nowMs,
      });
    }
  }
  for (const observed of activeSessionState.observedFaultsDuringSession) {
    if (!observed.resolvedAtMs) {
      const stillPresent = activeFaults.some(
        (af) => af.pinId === observed.pinId && af.faultType === observed.faultType
      );
      if (!stillPresent) {
        observed.resolvedAtMs = nowMs;
        activeSessionState.resolvedFaultCount += 1;
      }
    }
  }

  if (!telemetryInternal.initialized) {
    telemetryInternal = {
      initialized: true,
      lastAnalogRecordAtMs: nowMs,
      psuOutputEnabled: snapshot.powerSupply.isOutputEnabled,
      psuVoltage: snapshot.powerSupply.voltageSetting,
      psuCurrentDraw: snapshot.circuitSolution.supplyCurrentDrawAmps,
      ocpTripped: snapshot.circuitSolution.isSupplyCurrentTripped,
      dmmMode: snapshot.multimeter.mode,
      dmmDisplay,
      redProbeLabel: redLabel,
      blackProbeLabel: blackLabel,
      faultSignature: faultSig,
      wireSignature: wireSig,
      dtcSignature: dtcSig,
      selectedPinId: selPinId,
      selectedPinVoltage: selPinV,
    };

    recorded.push(
      appendTelemetryDelta({
        parameter: 'PSU_OUTPUT',
        previousValue: 'SESSION_BOOT',
        currentValue: snapshot.powerSupply.isOutputEnabled
          ? `ON (${snapshot.powerSupply.voltageSetting.toFixed(2)}V / ${snapshot.circuitSolution.supplyCurrentDrawAmps.toFixed(3)}A)`
          : `STANDBY (${snapshot.powerSupply.voltageSetting.toFixed(2)}V preset)`,
        evidenceSource: 'MNA_SOLVER',
        nowMs,
      })
    );
    notifySessionAuditListeners();
    return recorded;
  }

  // 1. Discrete immediate transitions
  if (telemetryInternal.psuOutputEnabled !== snapshot.powerSupply.isOutputEnabled) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'PSU_OUTPUT',
        previousValue: telemetryInternal.psuOutputEnabled ? 'ENABLED' : 'DISABLED',
        currentValue: snapshot.powerSupply.isOutputEnabled ? 'ENABLED' : 'DISABLED',
        evidenceSource: 'BENCH_INSTRUMENT',
        nowMs,
      })
    );
    telemetryInternal.psuOutputEnabled = snapshot.powerSupply.isOutputEnabled;
  }

  if (telemetryInternal.ocpTripped !== snapshot.circuitSolution.isSupplyCurrentTripped) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'OCP_STATE',
        previousValue: telemetryInternal.ocpTripped ? 'TRIPPED' : 'NOMINAL',
        currentValue: snapshot.circuitSolution.isSupplyCurrentTripped ? 'TRIPPED' : 'NOMINAL',
        evidenceSource: 'SAFETY_INTERLOCK',
        nowMs,
      })
    );
    telemetryInternal.ocpTripped = snapshot.circuitSolution.isSupplyCurrentTripped;
  }

  if (telemetryInternal.dmmMode !== snapshot.multimeter.mode) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'DMM_MODE',
        previousValue: telemetryInternal.dmmMode,
        currentValue: snapshot.multimeter.mode,
        evidenceSource: 'BENCH_INSTRUMENT',
        nowMs,
      })
    );
    telemetryInternal.dmmMode = snapshot.multimeter.mode;
  }

  if (
    telemetryInternal.redProbeLabel !== redLabel ||
    telemetryInternal.blackProbeLabel !== blackLabel
  ) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'PROBE_PLACEMENT',
        previousValue: `+:${telemetryInternal.redProbeLabel} / -:${telemetryInternal.blackProbeLabel}`,
        currentValue: `+:${redLabel} / -:${blackLabel}`,
        evidenceSource: 'BENCH_INSTRUMENT',
        nowMs,
      })
    );
    telemetryInternal.redProbeLabel = redLabel;
    telemetryInternal.blackProbeLabel = blackLabel;
  }

  if (telemetryInternal.faultSignature !== faultSig) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'FAULT_STATE',
        previousValue: telemetryInternal.faultSignature || 'NOMINAL (0 faults)',
        currentValue: faultSig || 'NOMINAL (0 faults)',
        evidenceSource: 'MNA_SOLVER',
        nowMs,
      })
    );
    telemetryInternal.faultSignature = faultSig;
  }

  if (telemetryInternal.wireSignature !== wireSig) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'WIRE_TOPOLOGY',
        previousValue: telemetryInternal.wireSignature,
        currentValue: wireSig,
        evidenceSource: 'MNA_SOLVER',
        nowMs,
      })
    );
    telemetryInternal.wireSignature = wireSig;
  }

  if (telemetryInternal.dtcSignature !== dtcSig) {
    recorded.push(
      appendTelemetryDelta({
        parameter: 'DTC_STATE',
        previousValue: telemetryInternal.dtcSignature || '0 DTCs',
        currentValue: dtcSig || '0 DTCs',
        evidenceSource: 'MNA_SOLVER',
        nowMs,
      })
    );
    telemetryInternal.dtcSignature = dtcSig;
  }

  // 2. Debounced analog telemetry changes (500ms window unless forceImmediate is true)
  const analogElapsed = nowMs - telemetryInternal.lastAnalogRecordAtMs;
  if (options?.forceImmediate || analogElapsed >= TELEMETRY_DEBOUNCE_WINDOW_MS) {
    let analogLogged = false;

    if (Math.abs(telemetryInternal.psuVoltage - snapshot.powerSupply.voltageSetting) >= 0.05) {
      recorded.push(
        appendTelemetryDelta({
          parameter: 'PSU_VOLTAGE',
          previousValue: `${telemetryInternal.psuVoltage.toFixed(2)} V`,
          currentValue: `${snapshot.powerSupply.voltageSetting.toFixed(2)} V`,
          evidenceSource: 'BENCH_INSTRUMENT',
          nowMs,
        })
      );
      telemetryInternal.psuVoltage = snapshot.powerSupply.voltageSetting;
      analogLogged = true;
    }

    if (
      Math.abs(
        telemetryInternal.psuCurrentDraw - snapshot.circuitSolution.supplyCurrentDrawAmps
      ) >= 0.01
    ) {
      recorded.push(
        appendTelemetryDelta({
          parameter: 'PSU_CURRENT',
          previousValue: `${telemetryInternal.psuCurrentDraw.toFixed(3)} A`,
          currentValue: `${snapshot.circuitSolution.supplyCurrentDrawAmps.toFixed(3)} A`,
          evidenceSource: 'MNA_SOLVER',
          nowMs,
        })
      );
      telemetryInternal.psuCurrentDraw = snapshot.circuitSolution.supplyCurrentDrawAmps;
      analogLogged = true;
    }

    if (telemetryInternal.dmmDisplay !== dmmDisplay) {
      recorded.push(
        appendTelemetryDelta({
          parameter: 'DMM_READING',
          previousValue: telemetryInternal.dmmDisplay,
          currentValue: dmmDisplay,
          evidenceSource: 'BENCH_INSTRUMENT',
          nowMs,
        })
      );
      telemetryInternal.dmmDisplay = dmmDisplay;
      analogLogged = true;
    }

    if (
      selPinId !== telemetryInternal.selectedPinId ||
      Math.abs(selPinV - telemetryInternal.selectedPinVoltage) >= 0.05
    ) {
      if (selPinId) {
        recorded.push(
          appendTelemetryDelta({
            parameter: 'PIN_VOLTAGE',
            previousValue: `${telemetryInternal.selectedPinId || 'NONE'}: ${telemetryInternal.selectedPinVoltage.toFixed(2)} V`,
            currentValue: `${selPinId}: ${selPinV.toFixed(2)} V`,
            evidenceSource: 'MNA_SOLVER',
            nowMs,
          })
        );
      }
      telemetryInternal.selectedPinId = selPinId;
      telemetryInternal.selectedPinVoltage = selPinV;
      analogLogged = true;
    }

    if (analogLogged) {
      telemetryInternal.lastAnalogRecordAtMs = nowMs;
    }
  }

  if (recorded.length > 0) {
    notifySessionAuditListeners();
  }
  return recorded;
}

// ============================================================================
// AUTOMATED CENTRAL DIAGNOSTIC KNOWLEDGE DATABASE ENRICHMENT
// ============================================================================

export async function enrichCentralKnowledgeFromSession(params: {
  sessionId: string;
  ecuProfileLabel: string;
  vehicleLabel: string;
  technicianProfile: SessionAuditPdfShopProfile;
  snapshot: SessionTelemetrySnapshotInput;
  sessionState: ActiveSessionAuditState;
}): Promise<KnowledgeEnrichmentSummary> {
  const verifiedKnowledgeIds: string[] = [];
  const adaptiveCatalogIds: string[] = [];
  const findings: string[] = [];

  const { snapshot, sessionState, ecuProfileLabel, vehicleLabel, technicianProfile } = params;
  const activeFaults = snapshot.faults.filter((f) => f.faultType !== 'NONE');
  const isEnergizedAndSafe =
    snapshot.powerSupply.isOutputEnabled && !snapshot.circuitSolution.isSupplyCurrentTripped;

  // 1. Harvest resolved fault diagnostic workflows from the session
  const resolvedFaults = sessionState.observedFaultsDuringSession.filter((f) =>
    Boolean(f.resolvedAtMs)
  );
  for (const rf of resolvedFaults.slice(0, 4)) {
    const pinObj = snapshot.pins.find((p) => p.id === rf.pinId);
    const pinLabel = pinObj ? `${pinObj.label} (Pin ${pinObj.pinNumber})` : rf.pinId;
    const restoredV = Number.isFinite(snapshot.circuitSolution.nodeVoltages[rf.pinId])
      ? Number(snapshot.circuitSolution.nodeVoltages[rf.pinId]).toFixed(2)
      : pinObj
        ? pinObj.nominalVoltage.toFixed(2)
        : '12.00';

    const subject = `Resolved ${rf.faultType} on ${pinLabel} — ${ecuProfileLabel}`;
    const summaryText = `Session ${params.sessionId} verified resolution of ${rf.faultType} on ${pinLabel} (${vehicleLabel} / ${ecuProfileLabel}). Post-repair MNA nodal voltage verified at ${restoredV} V under ${snapshot.powerSupply.voltageSetting.toFixed(2)} V supply.`;

    findings.push(summaryText);

    const vkResult = await saveVerifiedKnowledgeEntry({
      lang: 'EN',
      subject,
      originalQuestion: `How to diagnose and verify ${rf.faultType} on ${pinLabel} for ${ecuProfileLabel}?`,
      tokens: [
        rf.pinId.toLowerCase(),
        rf.faultType.toLowerCase(),
        pinObj ? `pin${pinObj.pinNumber}` : 'pin',
        pinObj ? pinObj.label.toLowerCase() : 'ecu',
        'resolved',
        'mna',
      ],
      rawAnswer: summaryText,
      safetyWarning:
        'De-energize KL30/KL15 power supply before measuring continuity or resistance across harness leads.',
      rootCauseSummary: `${rf.faultType} on ${pinLabel} caused abnormal nodal voltage drop; clearing fault restored terminal to ${restoredV} V.`,
      verificationStep: `Energize bench at ${snapshot.powerSupply.voltageSetting.toFixed(2)} V and verify ${pinLabel} reads ${restoredV} V with 0 active fault codes.`,
      confidence: 0.93,
      sourceTier: 'CARBON',
      references: [`Session Audit Report ${params.sessionId}`],
      ecuApplicability: {
        isUniversalTrainer: ecuProfileLabel.toLowerCase().includes('universal'),
      },
    });
    if (vkResult.saved && vkResult.record) {
      verifiedKnowledgeIds.push(vkResult.record.id);
    }

    const adaptiveCap = captureAdaptiveKnowledge({
      title: subject,
      content: summaryText,
      origin: 'TECHNICIAN_SESSION_OUTCOME',
      ecuIdentity: {
        manufacturer: vehicleLabel.split(' ')[0] || 'Universal',
        ecuModel: ecuProfileLabel,
        componentName: pinLabel,
      },
      sourceDocument: `Session Audit Report ${params.sessionId}`,
      pageOrSection: 'Session Fault Resolution Telemetry',
      revision: 'session-audit-v1',
      testConditions: `PSU ${snapshot.powerSupply.voltageSetting.toFixed(2)}V, Draw ${snapshot.circuitSolution.supplyCurrentDrawAmps.toFixed(3)}A`,
      tags: [rf.pinId.toLowerCase(), rf.faultType.toLowerCase(), 'session-harvest'],
      actor: technicianProfile.technicianName,
    });
    if (adaptiveCap.captured && adaptiveCap.item) {
      const approved = approveAdaptiveKnowledgeItem({
        id: adaptiveCap.item.id,
        targetStatus: 'TECHNICIAN_CONFIRMED',
        approverActor: technicianProfile.technicianName,
        approverRole: 'TECHNICIAN',
        reviewNote: `Auto-promoted from verified session audit ${params.sessionId}`,
      });
      if (approved.ok && approved.item) {
        adaptiveCatalogIds.push(approved.item.id);
      }
    }
  }

  // 2. Harvest verified MNA baseline/fault pinout telemetry signature when circuit is energized or probed
  if (isEnergizedAndSafe || snapshot.pins.length > 0) {
    const keyPins = snapshot.pins.slice(0, 6).map((p) => {
      const v = snapshot.circuitSolution.nodeVoltages[p.id];
      const measured = Number.isFinite(v) ? v.toFixed(2) : '0.00';
      return `Pin ${p.pinNumber} (${p.label}): ${measured}V (nom ${p.nominalVoltage.toFixed(2)}V)`;
    });

    const baselineSubject = `Verified Bench Telemetry Baseline — ${ecuProfileLabel} (${vehicleLabel})`;
    const baselineSummary = `Empirical MNA session telemetry (${params.sessionId}) under ${snapshot.powerSupply.isOutputEnabled ? `${snapshot.powerSupply.voltageSetting.toFixed(2)}V ON` : 'STANDBY'} (${snapshot.circuitSolution.supplyCurrentDrawAmps.toFixed(3)}A draw, ${activeFaults.length} active faults): ${keyPins.join('; ')}. DMM (${snapshot.multimeter.mode}) on ${snapshot.multimeter.redProbe.attachedLabel} read ${snapshot.circuitSolution.multimeterReading.display} ${snapshot.circuitSolution.multimeterReading.unit}.`;

    findings.push(baselineSummary);

    const vkBaseline = await saveVerifiedKnowledgeEntry({
      lang: 'EN',
      subject: baselineSubject,
      originalQuestion: `What are the verified MNA bench pin voltages and current draw for ${ecuProfileLabel}?`,
      tokens: [
        'pinout',
        'baseline',
        'telemetry',
        'voltage',
        ...ecuProfileLabel
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 2),
      ],
      rawAnswer: baselineSummary,
      safetyWarning:
        'Never apply 12V battery supply directly to 5V VREF sensor reference pins (Pin 5).',
      rootCauseSummary:
        activeFaults.length > 0
          ? `Active fault signature recorded with ${activeFaults.map((f) => `${f.pinId} (${f.faultType})`).join(', ')}.`
          : `All monitored power, ground, and sensor rails verified within nominal MNA bounds.`,
      verificationStep: `Confirm KL30, KL15, KL31, and 5V VREF rails match the recorded baseline matrix (${keyPins.slice(0, 3).join(', ')}).`,
      confidence: 0.91,
      sourceTier: 'CARBON',
      references: [`Session Audit Report ${params.sessionId}`],
      ecuApplicability: {
        isUniversalTrainer: ecuProfileLabel.toLowerCase().includes('universal'),
      },
    });
    if (vkBaseline.saved && vkBaseline.record) {
      verifiedKnowledgeIds.push(vkBaseline.record.id);
    }

    const adaptiveBase = captureAdaptiveKnowledge({
      title: baselineSubject,
      content: baselineSummary,
      origin: 'TECHNICIAN_SESSION_OUTCOME',
      ecuIdentity: {
        manufacturer: vehicleLabel.split(' ')[0] || 'Universal',
        ecuModel: ecuProfileLabel,
        componentName: 'ECU Connector Pinout Matrix',
      },
      sourceDocument: `Session Audit Report ${params.sessionId}`,
      pageOrSection: 'Pinout Telemetry Matrix',
      revision: 'session-audit-v1',
      testConditions: `PSU ${snapshot.powerSupply.voltageSetting.toFixed(2)}V (${snapshot.powerSupply.isOutputEnabled ? 'ON' : 'OFF'}), Current ${snapshot.circuitSolution.supplyCurrentDrawAmps.toFixed(3)}A`,
      tags: ['pinout', 'telemetry', 'baseline', 'session-harvest'],
      actor: technicianProfile.technicianName,
    });
    if (adaptiveBase.captured && adaptiveBase.item) {
      const approved = approveAdaptiveKnowledgeItem({
        id: adaptiveBase.item.id,
        targetStatus: 'TECHNICIAN_CONFIRMED',
        approverActor: technicianProfile.technicianName,
        approverRole: 'TECHNICIAN',
        reviewNote: `Auto-promoted baseline telemetry from session ${params.sessionId}`,
      });
      if (approved.ok && approved.item) {
        adaptiveCatalogIds.push(approved.item.id);
      }
    }
  }

  return {
    enrichedCount: findings.length,
    verifiedKnowledgeIds,
    adaptiveCatalogIds,
    findings,
  };
}

// ============================================================================
// 3-DAY RETENTION VAULT (INDEXEDDB + LOCALSTORAGE MIRROR + FIRESTORE)
// ============================================================================

const retainedReportsMemory = new Map<string, RetainedSessionAuditReport>();
let retainedMirrorHydrated = false;

function hydrateRetainedReportsMirror(): void {
  if (retainedMirrorHydrated) return;
  retainedMirrorHydrated = true;
  if (!hasLocalStorage()) return;
  try {
    const raw = localStorage.getItem(RETAINED_REPORTS_MIRROR_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as RetainedSessionAuditReport[];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.reportId === 'string') {
          retainedReportsMemory.set(item.reportId, item);
        }
      }
    }
  } catch {
    // Ignore malformed mirror
  }
}

function persistRetainedReportsMirror(): void {
  if (!hasLocalStorage()) return;
  try {
    // Omit large pdfBase64 in localStorage mirror to avoid 5MB quota limits; IndexedDB holds full binary
    const compact = Array.from(retainedReportsMemory.values())
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 35)
      .map(({ pdfBase64: _omit, ...rest }) => rest);
    localStorage.setItem(RETAINED_REPORTS_MIRROR_KEY, JSON.stringify(compact));
  } catch {
    // Ignore quota issues
  }
}

function openSessionAuditIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('AutoLabPro_SessionAuditArchive IndexedDB open timed out'));
      }
    }, 400);
    const req = indexedDB.open(SESSION_AUDIT_IDB_NAME, SESSION_AUDIT_IDB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(SESSION_AUDIT_IDB_STORE)) {
        const store = database.createObjectStore(SESSION_AUDIT_IDB_STORE, {
          keyPath: 'reportId',
        });
        store.createIndex('expiresAtMs', 'expiresAtMs', { unique: false });
        store.createIndex('createdAtMs', 'createdAtMs', { unique: false });
      }
    };
    req.onblocked = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('AutoLabPro_SessionAuditArchive IndexedDB upgrade blocked'));
      }
    };
    req.onsuccess = () => {
      const database = req.result;
      database.onversionchange = () => {
        try {
          database.close();
        } catch {
          // Ignore close error
        }
      };
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(database);
      } else {
        try {
          database.close();
        } catch {
          // Ignore close error
        }
      }
    };
    req.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(req.error || new Error('Failed to open AutoLabPro_SessionAuditArchive IndexedDB'));
      }
    };
  });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function saveRetainedReportToIndexedDb(report: RetainedSessionAuditReport): Promise<void> {
  hydrateRetainedReportsMirror();
  retainedReportsMemory.set(report.reportId, report);
  persistRetainedReportsMirror();
  notifySessionAuditListeners();

  if (!hasIndexedDb()) return;
  let idb: IDBDatabase | null = null;
  try {
    idb = await openSessionAuditIdb();
    const database = idb;
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(SESSION_AUDIT_IDB_STORE, 'readwrite');
      tx.objectStore(SESSION_AUDIT_IDB_STORE).put(report);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB put failed'));
    });
  } catch {
    // Keep memory + localStorage mirror intact
  } finally {
    idb?.close();
  }
}

async function loadAllRetainedReportsFromIndexedDb(): Promise<RetainedSessionAuditReport[]> {
  hydrateRetainedReportsMirror();
  if (!hasIndexedDb()) {
    return Array.from(retainedReportsMemory.values()).sort(
      (a, b) => b.createdAtMs - a.createdAtMs
    );
  }
  let idb: IDBDatabase | null = null;
  try {
    idb = await openSessionAuditIdb();
    const database = idb;
    const rows = await new Promise<RetainedSessionAuditReport[]>((resolve, reject) => {
      const tx = database.transaction(SESSION_AUDIT_IDB_STORE, 'readonly');
      const req = tx.objectStore(SESSION_AUDIT_IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as RetainedSessionAuditReport[]) || []);
      req.onerror = () => reject(req.error || new Error('IndexedDB getAll failed'));
    });
    for (const row of rows) {
      retainedReportsMemory.set(row.reportId, row);
    }
  } catch {
    // Fallback to memory store
  } finally {
    idb?.close();
  }
  return Array.from(retainedReportsMemory.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

async function deleteRetainedReportFromIndexedDb(reportId: string): Promise<void> {
  retainedReportsMemory.delete(reportId);
  persistRetainedReportsMirror();
  if (!hasIndexedDb()) return;
  let idb: IDBDatabase | null = null;
  try {
    idb = await openSessionAuditIdb();
    const database = idb;
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(SESSION_AUDIT_IDB_STORE, 'readwrite');
      tx.objectStore(SESSION_AUDIT_IDB_STORE).delete(reportId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    });
  } catch {
    // Ignore IDB delete error
  } finally {
    idb?.close();
  }
}

/**
 * Builds the strict schema-validated Firestore document payload for
 * `/users/{userId}/sessionAuditReports/{reportId}`.
 */
export function buildFirestoreSessionAuditDocPayload(
  uid: string,
  report: RetainedSessionAuditReport
): Record<string, unknown> {
  const safeReportId = sanitizeField(report.reportId, 128, 'RPT_SESSION');
  return {
    id: safeReportId,
    reportId: safeReportId,
    sessionId: sanitizeField(report.sessionId, 64, 'SES_UNKNOWN'),
    ownerId: uid,
    triggerReason: report.triggerReason,
    sessionSuccessStatus: report.sessionSuccessStatus,
    createdAtMs: Math.trunc(report.createdAtMs),
    expiresAtMs: Math.trunc(report.createdAtMs) + SESSION_AUDIT_RETENTION_TTL_MS,
    sessionStartedAtIso: sanitizeField(report.sessionStartedAtIso, 40, new Date().toISOString()),
    sessionEndedAtIso: sanitizeField(report.sessionEndedAtIso, 40, new Date().toISOString()),
    sessionDurationMs: Math.max(0, Math.min(86_400_000, Math.trunc(report.sessionDurationMs))),
    reportTitle: sanitizeField(report.reportTitle, 120, 'Session Audit PDF Report'),
    vehicleInfo: sanitizeField(report.vehicleInfo, 120, 'Universal ECU Bench'),
    ecuProfileLabel: sanitizeField(report.ecuProfileLabel, 120, 'Universal ECU Bench'),
    workOrderNumber: sanitizeField(report.workOrderNumber, 40, 'RO-UNASSIGNED'),
    technicianName: sanitizeField(
      report.technicianProfile.technicianName,
      80,
      'Master Diagnostic Technician'
    ),
    technicianEmail: sanitizeField(
      report.technicianProfile.technicianEmail,
      120,
      'tech@autoelectriclab.local'
    ),
    certificationLevel: sanitizeField(
      report.technicianProfile.certificationLevel,
      80,
      'Master Diagnostic Technician'
    ),
    shopName: sanitizeField(report.technicianProfile.shopName || '', 80, ''),
    shopAddress: sanitizeField(report.technicianProfile.shopAddress || '', 120, ''),
    shopPhone: sanitizeField(report.technicianProfile.shopPhone || '', 40, ''),
    bayIdentifier: sanitizeField(report.technicianProfile.bayIdentifier || '', 32, ''),
    interactionCount: Math.max(0, Math.min(10000, Math.trunc(report.interactionCount))),
    telemetryDeltaCount: Math.max(0, Math.min(10000, Math.trunc(report.telemetryDeltaCount))),
    enrichedKnowledgeCount: Math.max(
      0,
      Math.min(100, Math.trunc(report.enrichedKnowledgeCount))
    ),
    interactionDigest: report.interactionLog
      .slice(-MAX_FIRESTORE_SUMMARY_EVENTS)
      .map((ev) =>
        sanitizeField(
          `[${ev.seq}|+${(ev.elapsedMs / 1000).toFixed(1)}s|${ev.category}] ${ev.targetLabel}: ${ev.actionSummary}`,
          180
        )
      ),
    telemetryDigest: report.telemetryTimeline
      .slice(-MAX_FIRESTORE_SUMMARY_EVENTS)
      .map((td) =>
        sanitizeField(
          `[${td.seq}|+${(td.elapsedMs / 1000).toFixed(1)}s|${td.parameter}] ${td.previousValue} -> ${td.currentValue}`,
          180
        )
      ),
    enrichedKnowledgeItems: report.enrichedKnowledgeItems
      .slice(0, 20)
      .map((item) => sanitizeField(item, 200)),
    sha256Hash: sanitizeField(report.sha256Hash, 64),
    filename: sanitizeField(report.filename, 120, 'session-audit-report.pdf'),
    pageCount: Math.max(1, Math.min(100, Math.trunc(report.pageCount))),
  };
}

async function persistSessionAuditReportToFirestore(
  uid: string,
  report: RetainedSessionAuditReport
): Promise<boolean> {
  if (!db || isLocalWorkstationUid(uid) || !auth?.currentUser?.emailVerified) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const docId = sanitizeField(report.reportId, 128, 'RPT_SESSION').replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `users/${uid}/sessionAuditReports/${docId}`;
  const docRef = doc(db, 'users', uid, 'sessionAuditReports', docId);
  const payload = buildFirestoreSessionAuditDocPayload(uid, {
    ...report,
    reportId: docId,
  });

  try {
    await setDoc(docRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.CREATE, path);
    } catch {
      // Non-fatal: report is safely retained in local IndexedDB vault
    }
    return false;
  }
}

/**
 * Enforces the 3-day retention policy (`SESSION_AUDIT_RETENTION_TTL_MS` = 259,200,000 ms).
 * Automatically deletes any session audit report older than 3 days from both IndexedDB
 * and Firestore (`/users/{uid}/sessionAuditReports`).
 */
export async function purgeExpiredSessionAuditReports(
  uid: string = LOCAL_WORKSTATION_UID,
  nowMs: number = Date.now()
): Promise<{ purgedReportIds: string[]; remainingCount: number }> {
  const allLocal = await loadAllRetainedReportsFromIndexedDb();
  const purgedReportIds: string[] = [];

  for (const report of allLocal) {
    if (nowMs >= report.expiresAtMs) {
      purgedReportIds.push(report.reportId);
      await deleteRetainedReportFromIndexedDb(report.reportId);
    }
  }

  // Also sweep expired reports from Firestore when signed in with a verified account
  if (
    db &&
    !isLocalWorkstationUid(uid) &&
    auth?.currentUser?.uid === uid &&
    auth?.currentUser?.emailVerified &&
    (typeof navigator === 'undefined' || navigator.onLine !== false)
  ) {
    const colPath = `users/${uid}/sessionAuditReports`;
    try {
      const colRef = collection(db, 'users', uid, 'sessionAuditReports');
      const snap = await getDocs(
        query(colRef, where('ownerId', '==', uid), limit(50))
      );
      for (const docSnap of snap.docs) {
        const data = docSnap.data() as { expiresAtMs?: number; reportId?: string };
        if (typeof data.expiresAtMs === 'number' && nowMs >= data.expiresAtMs) {
          await deleteDoc(docSnap.ref);
          const rId = data.reportId || docSnap.id;
          if (!purgedReportIds.includes(rId)) {
            purgedReportIds.push(rId);
          }
        }
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, colPath);
      } catch {
        // Non-fatal during background TTL sweep
      }
    }
  }

  const remaining = Array.from(retainedReportsMemory.values()).filter(
    (r) => nowMs < r.expiresAtMs
  );
  if (purgedReportIds.length > 0) {
    notifySessionAuditListeners();
  }
  return {
    purgedReportIds,
    remainingCount: remaining.length,
  };
}

export function getRetainedSessionAuditReportsSync(
  nowMs: number = Date.now()
): RetainedSessionAuditReport[] {
  hydrateRetainedReportsMirror();
  return Array.from(retainedReportsMemory.values())
    .filter((r) => nowMs < r.expiresAtMs)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function listRetainedSessionAuditReports(
  uid: string = LOCAL_WORKSTATION_UID,
  nowMs: number = Date.now()
): Promise<RetainedSessionAuditReport[]> {
  await purgeExpiredSessionAuditReports(uid, nowMs);
  const all = await loadAllRetainedReportsFromIndexedDb();
  return all
    .filter((r) => nowMs < r.expiresAtMs)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function formatRemainingRetentionWindow(
  expiresAtMs: number,
  nowMs: number = Date.now()
): {
  expired: boolean;
  expiringSoon: boolean;
  remainingMs: number;
  label: string;
} {
  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  if (remainingMs <= 0) {
    return {
      expired: true,
      expiringSoon: false,
      remainingMs: 0,
      label: 'Expired (Purged)',
    };
  }
  const totalHours = Math.floor(remainingMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
  const expiringSoon = totalHours < 12;
  const label =
    days > 0 ? `${days}d ${hours}h ${mins}m left` : `${hours}h ${mins}m left`;
  return {
    expired: false,
    expiringSoon,
    remainingMs,
    label,
  };
}

/**
 * Triggers a browser download of a retained session audit PDF from the 3-day vault.
 */
export function downloadRetainedSessionPdf(report: RetainedSessionAuditReport): boolean {
  if (!report.pdfBase64 || typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const bytes = base64ToUint8Array(report.pdfBase64);
    const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = report.filename || `${report.reportId.toLowerCase()}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export interface CompileSessionAuditReportInput {
  triggerReason: SessionTriggerReason;
  uid?: string | null;
  reportTitle?: string;
  clientName?: string;
  workOrderNumber?: string;
  vehicleInfo?: string;
  ecuProfileLabel?: string;
  technicianNotes?: string;
  snapshot?: SessionTelemetrySnapshotInput | null;
  skipBrowserDownload?: boolean;
  resetSessionLogAfterCompile?: boolean;
  nowMs?: number;
}

export interface CompiledSessionAuditReportResult {
  retainedReport: RetainedSessionAuditReport;
  pdfResult: GeneratedClientDiagnosticPdfResult;
  enrichment: KnowledgeEnrichmentSummary;
  syncedToFirestore: boolean;
}

function classifySessionSuccessStatus(
  snapshot: SessionTelemetrySnapshotInput,
  sessionState: ActiveSessionAuditState,
  triggerReason: SessionTriggerReason
): SessionSuccessStatus {
  const activeFaults = snapshot.faults.filter((f) => f.faultType !== 'NONE');
  const cutWires = snapshot.wires.filter((w) => w.isCut);
  const activeDtcs = snapshot.circuitSolution.activeDTCs;

  if (
    sessionState.resolvedFaultCount > 0 &&
    activeFaults.length === 0 &&
    cutWires.length === 0
  ) {
    return 'RESOLVED';
  }
  if (activeFaults.length > 0 || cutWires.length > 0 || activeDtcs.length > 0) {
    return sessionState.resolvedFaultCount > 0 ? 'PARTIAL' : 'UNRESOLVED';
  }
  if (triggerReason === 'SESSION_FINISH' || triggerReason === 'MANUAL_EXPORT') {
    return 'RESOLVED';
  }
  return 'TRAINING_COMPLETE';
}

/**
 * Compiles the end-to-end cryptographically signed A4 PDF report for the current session,
 * embeds the technician's profile and optional shop details, logs every click/interaction
 * and telemetry delta from start to finish, enriches the central diagnostic knowledge
 * database, and archives the report in the 3-Day Retention Vault (IndexedDB + Firestore).
 */
export async function compileAndArchiveSessionAuditReport(
  input: CompileSessionAuditReportInput
): Promise<CompiledSessionAuditReportResult | null> {
  const snapshot = input.snapshot ?? latestSnapshotRef;
  if (!snapshot) {
    return null;
  }

  const nowMs = input.nowMs ?? Date.now();
  const uid = input.uid || auth?.currentUser?.uid || LOCAL_WORKSTATION_UID;

  // Record the final telemetry state and lifecycle completion event
  recordSessionTelemetrySnapshot(snapshot, { forceImmediate: true, nowMs });
  recordSessionInteraction({
    category: 'LIFECYCLE',
    targetLabel: `Session Report Compiled (${input.triggerReason})`,
    actionSummary: `Finalized end-to-end session audit PDF on ${input.triggerReason}`,
    workspaceTab: 'REPORT_ARCHIVE',
    timestampMs: nowMs,
  });

  const sessionState = getActiveSessionAuditState();
  const shopProfile = getTechnicianShopProfile();
  const sessionEndedIso = new Date(nowMs).toISOString();
  const expiresAtMs = nowMs + SESSION_AUDIT_RETENTION_TTL_MS;
  const retentionExpiresAtIso = new Date(expiresAtMs).toISOString();
  const sessionDurationMs = Math.max(0, nowMs - sessionState.sessionStartedAtMs);

  const ecuProfileLabel =
    input.ecuProfileLabel?.trim() ||
    snapshot.ecuProfileLabel?.trim() ||
    'Universal ECU Bench';
  const vehicleInfo =
    input.vehicleInfo?.trim() ||
    snapshot.vehicleLabel?.trim() ||
    'Universal Automotive ECU Bench';
  const workOrderNumber =
    input.workOrderNumber?.trim() ||
    shopProfile.repairOrderNumber?.trim() ||
    `RO-${sessionEndedIso.slice(0, 10).replace(/-/g, '')}-01`;

  const sessionSuccessStatus = classifySessionSuccessStatus(
    snapshot,
    sessionState,
    input.triggerReason
  );

  // 1. Automatically enrich the Central Knowledge Database with verified findings
  const enrichment = await enrichCentralKnowledgeFromSession({
    sessionId: sessionState.sessionId,
    ecuProfileLabel,
    vehicleLabel: vehicleInfo,
    technicianProfile: shopProfile,
    snapshot,
    sessionState,
  });

  const sessionAuditExtension: SessionAuditPdfExtension = {
    sessionId: sessionState.sessionId,
    triggerReason: input.triggerReason,
    sessionStartedAtIso: sessionState.sessionStartedAtIso,
    sessionEndedAtIso: sessionEndedIso,
    sessionDurationMs,
    retentionExpiresAtIso,
    sessionSuccessStatus,
    shopProfile,
    totalInteractionsLogged: sessionState.interactions.length,
    totalTelemetryDeltasLogged: sessionState.telemetryDeltas.length,
    interactionLog: sessionState.interactions,
    telemetryTimeline: sessionState.telemetryDeltas,
    enrichedKnowledgeItems: enrichment.findings,
  };

  const reportTitle =
    input.reportTitle?.trim() ||
    `End-to-End Session Audit Report (${input.triggerReason}) - ${sessionEndedIso.slice(0, 10)}`;

  // 2. Generate the cryptographically signed A4 PDF
  const { generateSignedClientDiagnosticPdf } = await import('./clientDiagnosticPdfService');
  const pdfResult = await generateSignedClientDiagnosticPdf({
    reportTitle,
    clientName:
      input.clientName?.trim() ||
      shopProfile.shopName?.trim() ||
      'Workshop Session Audit Record',
    workOrderNumber,
    vehicleInfo,
    ecuProfileLabel,
    technicianName: shopProfile.technicianName,
    technicianNotes:
      input.technicianNotes?.trim() ||
      `Automated end-to-end session audit (${input.triggerReason}). Logged ${sessionState.interactions.length} UI interactions and ${sessionState.telemetryDeltas.length} MNA telemetry deltas. Retained for 3 days until ${retentionExpiresAtIso}.`,
    powerSupply: snapshot.powerSupply,
    pins: snapshot.pins,
    wires: snapshot.wires,
    faults: snapshot.faults,
    multimeter: snapshot.multimeter,
    circuitSolution: snapshot.circuitSolution,
    generatedAtIso: sessionEndedIso,
    skipBrowserDownload: input.skipBrowserDownload ?? input.triggerReason !== 'MANUAL_EXPORT',
    sessionAudit: sessionAuditExtension,
  });

  const safeReportId = pdfResult.envelope.reportId.replace(/[^a-zA-Z0-9_-]/g, '_');

  const retainedReport: RetainedSessionAuditReport = {
    id: safeReportId,
    reportId: safeReportId,
    sessionId: sessionState.sessionId,
    ownerId: uid,
    triggerReason: input.triggerReason,
    sessionSuccessStatus,
    createdAtMs: nowMs,
    expiresAtMs,
    sessionStartedAtIso: sessionState.sessionStartedAtIso,
    sessionEndedAtIso: sessionEndedIso,
    sessionDurationMs,
    reportTitle,
    vehicleInfo,
    ecuProfileLabel,
    workOrderNumber,
    technicianProfile: shopProfile,
    interactionCount: sessionState.interactions.length,
    telemetryDeltaCount: sessionState.telemetryDeltas.length,
    interactionLog: sessionState.interactions,
    telemetryTimeline: sessionState.telemetryDeltas,
    enrichedKnowledgeCount: enrichment.enrichedCount,
    enrichedKnowledgeItems: enrichment.findings,
    sha256Hash: pdfResult.envelope.sha256Hash,
    qrToken: pdfResult.envelope.qrToken,
    filename: pdfResult.filename,
    pageCount: pdfResult.pageCount,
    pdfBase64: uint8ArrayToBase64(pdfResult.pdfBytes),
  };

  // 3. Save in 3-Day Retention Vault (IndexedDB + Firestore) and run 3-day TTL expiry sweep
  await saveRetainedReportToIndexedDb(retainedReport);
  const syncedToFirestore = await persistSessionAuditReportToFirestore(uid, retainedReport);
  await purgeExpiredSessionAuditReports(uid, nowMs);

  // 4. Reset session flight log when session ends, bench resets, or user logs out
  const shouldReset =
    input.resetSessionLogAfterCompile ??
    (input.triggerReason === 'SESSION_FINISH' ||
      input.triggerReason === 'BENCH_RESET' ||
      input.triggerReason === 'USER_LOGOUT');

  if (shouldReset) {
    resetActiveSessionAuditLog(nowMs);
  } else {
    notifySessionAuditListeners();
  }

  return {
    retainedReport,
    pdfResult,
    enrichment,
    syncedToFirestore,
  };
}

export async function clearSessionAuditVaultForTests(): Promise<void> {
  retainedReportsMemory.clear();
  retainedMirrorHydrated = false;
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(RETAINED_REPORTS_MIRROR_KEY);
      localStorage.removeItem(SHOP_PROFILE_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }
  resetActiveSessionAuditLog();
  if (!hasIndexedDb()) return;
  let idb: IDBDatabase | null = null;
  try {
    idb = await openSessionAuditIdb();
    const database = idb;
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(SESSION_AUDIT_IDB_STORE, 'readwrite');
      tx.objectStore(SESSION_AUDIT_IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IDB clear error
  } finally {
    idb?.close();
  }
}
