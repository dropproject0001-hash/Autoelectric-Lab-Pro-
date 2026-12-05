/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { useCallback, useEffect, useState } from 'react';
import type { BenchComponent, EcuPin, InjectedFault, WireConnection } from '../../types/ecu';
import {
  classifyPinCircuitGroup,
  EFI_FUNCTIONAL_COLOR_STANDARD,
  type EfiCircuitGroupKey,
  type EfiTrunkCorridor,
} from '../../simulation/telemetry/efiHarnessStandard';
import { isCustomWireConnection } from '../../utils/wireLabelUtils';

export type SchematicThemeMode = 'DARK_CAD' | 'LIGHT_PAPER';
export type WireRoutingMode = 'ORTHOGONAL' | 'CURVED';
export type WireTagDensity = 'FULL' | 'COMPACT' | 'CLEAN';

/**
 * Single source of truth for CAD sheet dimensions, card geometry, and exact
 * border + padding + header + row-center offsets so DOM rendering, live SVG
 * wiring, minimap, and vector SVG export align with 0.0px tolerance.
 */
export const SCHEMATIC_LAYOUT = {
  CANVAS_W: 1140,
  CANVAS_H: 740,
  FRAME_PAD: 24,
  SHEET_W: 1188, // 1140 + 24 * 2
  SHEET_H: 788,  // 740 + 24 * 2
  ECU_BOX_X: 24,
  ECU_BOX_Y: 24,
  ECU_BOX_WIDTH: 244,
  ECU_RIGHT_X: 268, // 24 + 244
  // border(1) + p-3(12) + header(36) + mb-2(8) = 57px to first pin row top
  ECU_FIRST_ROW_OFFSET: 57,
  ECU_ROW_HEIGHT: 32,
  ECU_ROW_GAP: 4,
  ECU_ROW_PITCH: 36, // 32 + 4
  COMP_WIDTH: 236,
  // border(1) + p-3(12) + header(34) + mb-2(8) = 55px to first terminal row top
  COMP_FIRST_ROW_OFFSET: 55,
  COMP_ROW_HEIGHT: 30,
  COMP_ROW_GAP: 4,
  COMP_ROW_PITCH: 34, // 30 + 4
  COL1_X: 516,
  COL2_X: 860,
  TITLE_BLOCK_W: 280,
  TITLE_BLOCK_H: 56,
  TITLE_BLOCK_MARGIN: 6,
} as const;

export type DeviceViewportClass = 'MOBILE' | 'TABLET' | 'DESKTOP';

export function classifyDeviceViewport(widthPx: number): DeviceViewportClass {
  if (widthPx < 768) return 'MOBILE';
  if (widthPx < 1280) return 'TABLET';
  return 'DESKTOP';
}

/**
 * Computes responsive auto-fit zoom across all viewports (360px phones -> 2560px monitors).
 * Never clips horizontally or vertically in Fit mode while keeping crisp typography.
 */
export function computeSchematicFitZoom(params: {
  containerWidth: number;
  containerHeight: number;
  showGridZones: boolean;
  paddingPx?: number;
}): number {
  const { containerWidth, containerHeight, showGridZones, paddingPx = 16 } = params;
  const availW = Math.max(240, containerWidth - paddingPx);
  const availH = Math.max(200, containerHeight - paddingPx);
  const targetW = showGridZones ? SCHEMATIC_LAYOUT.SHEET_W : SCHEMATIC_LAYOUT.CANVAS_W;
  const targetH = showGridZones ? SCHEMATIC_LAYOUT.SHEET_H : SCHEMATIC_LAYOUT.CANVAS_H;
  const fitW = availW / targetW;
  const fitH = availH / targetH;
  const raw = Math.min(fitW, fitH, 1.18);
  return Number(Math.max(0.24, Math.min(1.18, raw)).toFixed(3));
}

/**
 * Estimates the rendered vertical height of a bench component card so auto-alignment
 * guarantees clear vertical spacing without card collisions or title-block overlap.
 */
export function estimateComponentCardHeight(comp: BenchComponent): number {
  const pinsHeight =
    comp.pins.length * SCHEMATIC_LAYOUT.COMP_ROW_HEIGHT +
    Math.max(0, comp.pins.length - 1) * SCHEMATIC_LAYOUT.COMP_ROW_GAP;
  let controlsHeight = 16;
  if (comp.id.includes('tps') || comp.id.includes('map') || comp.id.includes('ect')) {
    controlsHeight = 62;
  } else if (comp.type === 'relay' || comp.type === 'switch' || comp.type === 'potentiometer' || comp.type === 'resistor') {
    controlsHeight = 52;
  } else if (comp.id.includes('inj') || comp.id.includes('can') || comp.type === 'led' || comp.type === 'load') {
    controlsHeight = 36;
  }
  // border(2) + padding(24) + header(34) + mb(8) + pins + mb(8) + controls
  return 2 + 24 + 34 + 8 + pinsHeight + 8 + controlsHeight;
}

/**
 * Computes exact mathematically calibrated terminal socket coordinates on the
 * inner 1140x740 CAD stage (used as fallback before DOM layout measurement
 * and as deterministic coordinates for vector SVG export).
 */
export function computeCalibratedPinCoords(
  pins: EcuPin[],
  components: BenchComponent[]
): Record<string, Point2D> {
  const map: Record<string, Point2D> = {
    'chassis-gnd': { x: SCHEMATIC_LAYOUT.ECU_RIGHT_X, y: SCHEMATIC_LAYOUT.CANVAS_H - 54 },
    'bench-vbat': { x: SCHEMATIC_LAYOUT.ECU_RIGHT_X, y: 18 },
  };

  for (let i = 0; i < pins.length; i++) {
    map[pins[i].id] = {
      x: SCHEMATIC_LAYOUT.ECU_RIGHT_X,
      y:
        SCHEMATIC_LAYOUT.ECU_BOX_Y +
        SCHEMATIC_LAYOUT.ECU_FIRST_ROW_OFFSET +
        i * SCHEMATIC_LAYOUT.ECU_ROW_PITCH +
        SCHEMATIC_LAYOUT.ECU_ROW_HEIGHT / 2,
    };
  }

  for (const comp of components) {
    for (let i = 0; i < comp.pins.length; i++) {
      map[comp.pins[i].id] = {
        x: comp.x,
        y:
          comp.y +
          SCHEMATIC_LAYOUT.COMP_FIRST_ROW_OFFSET +
          i * SCHEMATIC_LAYOUT.COMP_ROW_PITCH +
          SCHEMATIC_LAYOUT.COMP_ROW_HEIGHT / 2,
      };
    }
  }

  return map;
}

/**
 * Computes clean, zero-overlap two-column coordinates for all bench components,
 * keeping clear margin from the ECU block, routing corridors, and OEM title block.
 */
export function computeAlignedComponentPositions(
  components: BenchComponent[]
): Array<{ id: string; x: number; y: number }> {
  const col1Ids = new Set(['comp-tps', 'comp-map', 'comp-ect']);
  const col2Ids = new Set(['comp-inj', 'comp-relay', 'comp-can']);

  const col1Comps: BenchComponent[] = [];
  const col2Comps: BenchComponent[] = [];

  for (const comp of components) {
    if (col1Ids.has(comp.id)) {
      col1Comps.push(comp);
    } else if (col2Ids.has(comp.id)) {
      col2Comps.push(comp);
    } else if (comp.type === 'sensor' || comp.type === 'potentiometer') {
      col1Comps.push(comp);
    } else {
      col2Comps.push(comp);
    }
  }

  const startY = 24;
  const maxCol1Bottom = SCHEMATIC_LAYOUT.CANVAS_H - 8;
  const maxCol2Bottom =
    SCHEMATIC_LAYOUT.CANVAS_H -
    SCHEMATIC_LAYOUT.TITLE_BLOCK_H -
    SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN -
    12;

  const layoutColumn = (
    column: BenchComponent[],
    x: number,
    maxBottom: number
  ): Array<{ id: string; x: number; y: number }> => {
    if (column.length === 0) return [];
    const heights = column.map(estimateComponentCardHeight);
    const totalCardsH = heights.reduce((sum, h) => sum + h, 0);
    const availableH = maxBottom - startY;
    const gapsCount = Math.max(1, column.length - 1);
    const gapY =
      column.length > 1
        ? Math.max(6, Math.min(20, Math.floor((availableH - totalCardsH) / gapsCount)))
        : 0;

    let cursorY = startY;
    return column.map((comp, idx) => {
      const y = cursorY;
      cursorY += heights[idx] + gapY;
      return { id: comp.id, x, y };
    });
  };

  return [
    ...layoutColumn(col1Comps, SCHEMATIC_LAYOUT.COL1_X, maxCol1Bottom),
    ...layoutColumn(col2Comps, SCHEMATIC_LAYOUT.COL2_X, maxCol2Bottom),
  ];
}

/**
 * Detects whether a bench component set contains overlapping bounding boxes
 * or overlaps the bottom-right OEM title block.
 */
export function detectComponentOverlaps(components: BenchComponent[]): number {
  const rects = components.map((c) => ({
    id: c.id,
    x1: c.x,
    y1: c.y,
    x2: c.x + SCHEMATIC_LAYOUT.COMP_WIDTH,
    y2: c.y + estimateComponentCardHeight(c),
  }));

  const tbRect = {
    x1:
      SCHEMATIC_LAYOUT.CANVAS_W -
      SCHEMATIC_LAYOUT.TITLE_BLOCK_W -
      SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN,
    y1:
      SCHEMATIC_LAYOUT.CANVAS_H -
      SCHEMATIC_LAYOUT.TITLE_BLOCK_H -
      SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN,
    x2: SCHEMATIC_LAYOUT.CANVAS_W - SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN,
    y2: SCHEMATIC_LAYOUT.CANVAS_H - SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN,
  };

  let overlaps = 0;
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (a.x1 < tbRect.x2 && a.x2 > tbRect.x1 && a.y1 < tbRect.y2 && a.y2 > tbRect.y1) {
      overlaps += 1;
    }
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      if (a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1) {
        overlaps += 1;
      }
    }
  }
  return overlaps;
}

export type CadCircuitLayerKey =
  | 'POWER_KL30'
  | 'IGNITION_KL15'
  | 'GROUND_KL31'
  | 'SENSORS_5V'
  | 'ACTUATORS'
  | 'CAN_BUS'
  | 'CUSTOM';

export interface CadLayerDefinition {
  key: CadCircuitLayerKey;
  label: string;
  shortLabel: string;
  swatchHex: string;
  standardRef: string;
}

export const CAD_LAYER_DEFINITIONS: readonly CadLayerDefinition[] = [
  {
    key: 'POWER_KL30',
    label: 'Constant Power (KL30)',
    shortLabel: 'KL30',
    swatchHex: '#ef4444',
    standardRef: 'RD 2.5mm²',
  },
  {
    key: 'IGNITION_KL15',
    label: 'Switched Ignition (KL15)',
    shortLabel: 'KL15',
    swatchHex: '#f59e0b',
    standardRef: 'YL/OR 1.5mm²',
  },
  {
    key: 'GROUND_KL31',
    label: 'Ground Bus (KL31 / SGND)',
    shortLabel: 'GND',
    swatchHex: '#64748b',
    standardRef: 'BK/BR 2.5mm²',
  },
  {
    key: 'SENSORS_5V',
    label: '5V Sensors & VREF',
    shortLabel: '5V SENS',
    swatchHex: '#06b6d4',
    standardRef: 'BL/GY 0.5mm²',
  },
  {
    key: 'ACTUATORS',
    label: 'Actuator Drivers',
    shortLabel: 'ACTUATOR',
    swatchHex: '#22c55e',
    standardRef: 'GN/VT 1.0mm²',
  },
  {
    key: 'CAN_BUS',
    label: 'HS-CAN Bus (Twisted)',
    shortLabel: 'CAN',
    swatchHex: '#f97316',
    standardRef: 'TN/WT 0.35mm²',
  },
  {
    key: 'CUSTOM',
    label: 'Custom Bench Jumpers',
    shortLabel: 'CUSTOM',
    swatchHex: '#a855f7',
    standardRef: 'AUX 0.75mm²',
  },
] as const;

export const DEFAULT_VISIBLE_LAYERS: Record<CadCircuitLayerKey, boolean> = {
  POWER_KL30: true,
  IGNITION_KL15: true,
  GROUND_KL31: true,
  SENSORS_5V: true,
  ACTUATORS: true,
  CAN_BUS: true,
  CUSTOM: true,
};

export interface SchematicThemePalette {
  mode: SchematicThemeMode;
  stageBg: string;
  sheetBg: string;
  sheetBorder: string;
  frameBg: string;
  frameText: string;
  gridMinor: string;
  gridMajor: string;
  gridDot: string;
  panelBg: string;
  panelHeaderBg: string;
  panelBorder: string;
  panelBorderStrong: string;
  wellBg: string;
  wellBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentCyan: string;
  accentAmber: string;
  accentEmerald: string;
  accentCrimson: string;
  wireCasingStroke: string;
  wireCutStroke: string;
  tagBg: string;
  tagBorder: string;
  tagText: string;
  tagTelemetryText: string;
  symbolStroke: string;
  symbolFill: string;
  titleBlockBg: string;
  titleBlockBorder: string;
  minimapBg: string;
  minimapViewportStroke: string;
  minimapViewportFill: string;
}

export const SCHEMATIC_THEMES: Record<SchematicThemeMode, SchematicThemePalette> = {
  DARK_CAD: {
    mode: 'DARK_CAD',
    stageBg: '#060A12',
    sheetBg: '#080E18',
    sheetBorder: '#243A59',
    frameBg: '#0B1322',
    frameText: '#7D97B8',
    gridMinor: 'rgba(100, 157, 220, 0.055)',
    gridMajor: 'rgba(100, 157, 220, 0.13)',
    gridDot: 'rgba(148, 184, 228, 0.2)',
    panelBg: '#0D1523',
    panelHeaderBg: '#121E32',
    panelBorder: '#213552',
    panelBorderStrong: '#345580',
    wellBg: '#070C15',
    wellBorder: '#1A2B44',
    textPrimary: '#EAF3FF',
    textSecondary: '#B8CCE3',
    textMuted: '#7891B0',
    accentCyan: '#19C8F5',
    accentAmber: '#FFB020',
    accentEmerald: '#20D889',
    accentCrimson: '#FF4D62',
    wireCasingStroke: '#04070D',
    wireCutStroke: '#475569',
    tagBg: '#09111E',
    tagBorder: '#2B4263',
    tagText: '#E2EEFC',
    tagTelemetryText: '#38BDF8',
    symbolStroke: '#93C5FD',
    symbolFill: '#0B1424',
    titleBlockBg: '#0A1220',
    titleBlockBorder: '#2A4365',
    minimapBg: 'rgba(7, 12, 21, 0.94)',
    minimapViewportStroke: '#19C8F5',
    minimapViewportFill: 'rgba(25, 200, 245, 0.12)',
  },
  LIGHT_PAPER: {
    mode: 'LIGHT_PAPER',
    stageBg: '#E6EBF2',
    sheetBg: '#FAFBFD',
    sheetBorder: '#334155',
    frameBg: '#EFF3F8',
    frameText: '#334155',
    gridMinor: 'rgba(51, 65, 85, 0.06)',
    gridMajor: 'rgba(51, 65, 85, 0.14)',
    gridDot: 'rgba(30, 41, 59, 0.18)',
    panelBg: '#FFFFFF',
    panelHeaderBg: '#F1F5F9',
    panelBorder: '#94A3B8',
    panelBorderStrong: '#334155',
    wellBg: '#F8FAFC',
    wellBorder: '#CBD5E1',
    textPrimary: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#64748B',
    accentCyan: '#0369A1',
    accentAmber: '#B45309',
    accentEmerald: '#047857',
    accentCrimson: '#BE123C',
    wireCasingStroke: '#0F172A',
    wireCutStroke: '#94A3B8',
    tagBg: '#FFFFFF',
    tagBorder: '#64748B',
    tagText: '#0F172A',
    tagTelemetryText: '#0369A1',
    symbolStroke: '#0F172A',
    symbolFill: '#F8FAFC',
    titleBlockBg: '#F8FAFC',
    titleBlockBorder: '#334155',
    minimapBg: 'rgba(255, 255, 255, 0.95)',
    minimapViewportStroke: '#0369A1',
    minimapViewportFill: 'rgba(3, 105, 161, 0.12)',
  },
};

const THEME_STORAGE_KEY = 'ael_schematic_theme_mode';
const THEME_SYNC_EVENT = 'ael-schematic-theme-change';

export function readStoredSchematicTheme(): SchematicThemeMode {
  if (typeof window === 'undefined') return 'DARK_CAD';
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'LIGHT_PAPER' || val === 'DARK_CAD') return val;
  } catch {
    // ignore storage errors in restricted iframes
  }
  return 'DARK_CAD';
}

export function writeStoredSchematicTheme(mode: SchematicThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    window.dispatchEvent(new CustomEvent<SchematicThemeMode>(THEME_SYNC_EVENT, { detail: mode }));
  } catch {
    // ignore storage errors
  }
}

export function useSchematicTheme(): {
  themeMode: SchematicThemeMode;
  palette: SchematicThemePalette;
  setThemeMode: (mode: SchematicThemeMode) => void;
  toggleThemeMode: () => void;
} {
  const [themeMode, setThemeState] = useState<SchematicThemeMode>(readStoredSchematicTheme);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<SchematicThemeMode>).detail;
      if (detail === 'DARK_CAD' || detail === 'LIGHT_PAPER') {
        setThemeState(detail);
      }
    };
    window.addEventListener(THEME_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(THEME_SYNC_EVENT, handleSync);
  }, []);

  const setThemeMode = useCallback((mode: SchematicThemeMode) => {
    setThemeState(mode);
    writeStoredSchematicTheme(mode);
  }, []);

  const toggleThemeMode = useCallback(() => {
    setThemeState((prev) => {
      const next: SchematicThemeMode = prev === 'DARK_CAD' ? 'LIGHT_PAPER' : 'DARK_CAD';
      writeStoredSchematicTheme(next);
      return next;
    });
  }, []);

  return {
    themeMode,
    palette: SCHEMATIC_THEMES[themeMode],
    setThemeMode,
    toggleThemeMode,
  };
}

export interface WireCadSpec {
  wireId: string;
  circuitCode: string;
  layerKey: CadCircuitLayerKey;
  circuitGroup: EfiCircuitGroupKey;
  corridor: EfiTrunkCorridor;
  primaryColorHex: string;
  tracerColorHex: string | null;
  saeColorCode: string;
  gaugeMm2: string;
  specCompact: string;
  isTwistedPair: boolean;
  isCustom: boolean;
  emiRule: string;
}

function mapGroupToLayerKey(group: EfiCircuitGroupKey, isCustom: boolean): CadCircuitLayerKey {
  if (isCustom) return 'CUSTOM';
  switch (group) {
    case 'CONSTANT_POWER_KL30':
      return 'POWER_KL30';
    case 'SWITCHED_IGNITION_KL15':
      return 'IGNITION_KL15';
    case 'CHASSIS_ECU_GROUND':
      return 'GROUND_KL31';
    case 'SENSOR_VREF_5V':
      return 'SENSORS_5V';
    case 'ACTUATOR_DRIVERS':
      return 'ACTUATORS';
    case 'CAN_BUS_COMMS':
      return 'CAN_BUS';
  }
}

function inferSaeColorFromHex(hex: string): { code: string; tracer: string | null } {
  const norm = hex.trim().toLowerCase();
  switch (norm) {
    case '#ef4444':
    case '#dc2626':
      return { code: 'RD', tracer: null };
    case '#f59e0b':
      return { code: 'YL', tracer: '#f97316' };
    case '#eab308':
      return { code: 'YL', tracer: null };
    case '#f97316':
      return { code: 'OR', tracer: '#f8fafc' };
    case '#22c55e':
    case '#16a34a':
      return { code: 'GN', tracer: null };
    case '#10b981':
      return { code: 'GN/BK', tracer: '#0f172a' };
    case '#3b82f6':
    case '#2563eb':
      return { code: 'BL', tracer: null };
    case '#38bdf8':
    case '#06b6d4':
      return { code: 'LB', tracer: '#e2e8f0' };
    case '#a855f7':
    case '#8b5cf6':
      return { code: 'VT', tracer: '#f8fafc' };
    case '#78350f':
    case '#92400e':
      return { code: 'BR', tracer: null };
    case '#1e293b':
    case '#0f172a':
    case '#334155':
      return { code: 'BK', tracer: null };
    case '#cbd5e1':
    case '#e2e8f0':
    case '#f8fafc':
      return { code: 'WT', tracer: '#334155' };
    case '#d6c3a5':
      return { code: 'TN', tracer: '#f8fafc' };
    default:
      return { code: 'GY', tracer: null };
  }
}

export function resolveWireCadSpec(
  wire: WireConnection,
  pins: EcuPin[],
  index: number
): WireCadSpec {
  const isCustom = isCustomWireConnection(wire);
  const srcPin = pins.find((p) => p.id === wire.sourcePinId);
  const tgtPin = pins.find((p) => p.id === wire.targetPinId);
  const combinedLabel = `${wire.label} ${srcPin?.label ?? ''} ${tgtPin?.label ?? ''}`;
  const group = classifyPinCircuitGroup(
    `${wire.sourcePinId} ${wire.targetPinId}`,
    combinedLabel
  );
  const std = EFI_FUNCTIONAL_COLOR_STANDARD[group];
  const layerKey = mapGroupToLayerKey(group, isCustom);
  const inferred = inferSaeColorFromHex(wire.color || std.cssHex);

  const lower = `${wire.sourcePinId} ${wire.targetPinId} ${wire.label}`.toLowerCase();
  const isTwistedPair =
    group === 'CAN_BUS_COMMS' || /\b(can_h|can_l|can-h|can-l|can-term)\b/.test(lower);

  let gaugeMm2 = std.gaugeMm2;
  let saeColorCode = inferred.code;
  let tracerColorHex = inferred.tracer;

  if (isCustom) {
    gaugeMm2 = '0.75mm²';
  } else if (group === 'CHASSIS_ECU_GROUND') {
    if (lower.includes('sgnd') || lower.includes('ecu-pin-6') || lower.includes('tps-gnd') || lower.includes('map-gnd') || lower.includes('ect-gnd')) {
      gaugeMm2 = '0.75mm²';
      saeColorCode = 'BR/BK';
      tracerColorHex = '#1e293b';
    } else {
      gaugeMm2 = '2.5mm²';
      saeColorCode = 'BK';
      tracerColorHex = null;
    }
  } else if (group === 'CAN_BUS_COMMS') {
    gaugeMm2 = '0.35mm²';
    const isCanLow = lower.includes('can-l') || lower.includes('can_l') || lower.includes('ecu-pin-14');
    saeColorCode = isCanLow ? 'WT/BK' : 'OR/WT';
    tracerColorHex = isCanLow ? '#334155' : '#f8fafc';
  } else if (group === 'ACTUATOR_DRIVERS') {
    gaugeMm2 = lower.includes('coil') || lower.includes('ecu-pin-11') ? '1.5mm²' : '1.0mm²';
    if (!tracerColorHex) tracerColorHex = '#f8fafc';
  } else if (group === 'SENSOR_VREF_5V') {
    gaugeMm2 = '0.5mm²';
    if (lower.includes('vref') || lower.includes('ecu-pin-5') || lower.includes('vcc')) {
      saeColorCode = 'YL/RD';
      tracerColorHex = '#ef4444';
    }
  }

  const circuitPrefix: Record<CadCircuitLayerKey, string> = {
    POWER_KL30: 'P',
    IGNITION_KL15: 'K',
    GROUND_KL31: 'G',
    SENSORS_5V: 'S',
    ACTUATORS: 'A',
    CAN_BUS: 'C',
    CUSTOM: 'X',
  };
  const circuitCode = `${circuitPrefix[layerKey]}${String(index + 1).padStart(2, '0')}`;

  return {
    wireId: wire.id,
    circuitCode,
    layerKey,
    circuitGroup: group,
    corridor: std.corridor,
    primaryColorHex: wire.color || std.cssHex,
    tracerColorHex,
    saeColorCode,
    gaugeMm2,
    specCompact: `${saeColorCode} ${gaugeMm2}`,
    isTwistedPair,
    isCustom,
    emiRule: std.emiRule,
  };
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RoutedWireGeometry {
  wireId: string;
  spec: WireCadSpec;
  orthogonalPathD: string;
  curvedPathD: string;
  waypoints: Point2D[];
  tagAnchor: Point2D;
  cutBadgeAnchor: Point2D;
  trunkX: number;
  crossingCount: number;
}

interface HorizontalSegment {
  wireId: string;
  netPins: Set<string>;
  y: number;
  x1: number;
  x2: number;
}

interface VerticalSegment {
  wireId: string;
  netPins: Set<string>;
  x: number;
  y1: number;
  y2: number;
}

function buildRoundedOrthogonalPath(
  pts: Point2D[],
  hopXsBySegment: Map<number, number[]>,
  cornerRadius = 7,
  hopRadius = 5
): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;

  for (let i = 0; i < pts.length - 1; i++) {
    const prev = i > 0 ? pts[i - 1] : null;
    const curr = pts[i];
    const next = pts[i + 1];
    const after = i + 2 < pts.length ? pts[i + 2] : null;

    const dx = next.x - curr.x;
    const dy = next.y - curr.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.5) continue;

    const ux = dx / segLen;
    const uy = dy / segLen;

    const startTrim = prev ? Math.min(cornerRadius, segLen * 0.35) : 0;
    const endTrim = after ? Math.min(cornerRadius, segLen * 0.35) : 0;

    const segStartX = curr.x + ux * startTrim;
    const segStartY = curr.y + uy * startTrim;
    const segEndX = next.x - ux * endTrim;
    const segEndY = next.y - uy * endTrim;

    // If entering from a corner, arc around curr -> segStart
    if (prev && startTrim > 0) {
      d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${segStartX.toFixed(1)} ${segStartY.toFixed(1)}`;
    }

    // Insert semicircular jumper hops on horizontal segments crossing foreign vertical trunks
    const hops = hopXsBySegment.get(i);
    if (hops && hops.length > 0 && Math.abs(dy) < 0.5 && Math.abs(dx) > hopRadius * 3) {
      const dir = dx >= 0 ? 1 : -1;
      const ordered = [...hops].sort((a, b) => (dir > 0 ? a - b : b - a));
      const minBound = Math.min(segStartX, segEndX) + hopRadius + 2;
      const maxBound = Math.max(segStartX, segEndX) - hopRadius - 2;

      let cursorX = segStartX;
      for (const hx of ordered) {
        if (hx <= minBound || hx >= maxBound) continue;
        const entryX = hx - dir * hopRadius;
        const exitX = hx + dir * hopRadius;
        // Skip overlapping hops
        if ((dir > 0 && entryX <= cursorX + 1) || (dir < 0 && entryX >= cursorX - 1)) continue;
        d += ` L ${entryX.toFixed(1)} ${curr.y.toFixed(1)}`;
        // Sweep upward (y - hopRadius) cleanly
        const sweep = dir > 0 ? 1 : 0;
        d += ` A ${hopRadius} ${hopRadius} 0 0 ${sweep} ${exitX.toFixed(1)} ${curr.y.toFixed(1)}`;
        cursorX = exitX;
      }
    }

    d += ` L ${segEndX.toFixed(1)} ${segEndY.toFixed(1)}`;
  }

  return d;
}

/**
 * Deterministic Orthogonal CAD Bus Router with organized corridor lanes,
 * jumper-arc crossing detection, and collision-resolved wire spec tag placement.
 */
export function computeOrthogonalWireRoutes(params: {
  wires: WireConnection[];
  pins: EcuPin[];
  pinCoordsMap: Record<string, Point2D>;
  ecuRightX?: number;
  canvasWidth?: number;
  canvasHeight?: number;
}): Record<string, RoutedWireGeometry> {
  const {
    wires,
    pins,
    pinCoordsMap,
    ecuRightX = SCHEMATIC_LAYOUT.ECU_RIGHT_X,
    canvasWidth = SCHEMATIC_LAYOUT.CANVAS_W,
    canvasHeight = SCHEMATIC_LAYOUT.CANVAS_H,
  } = params;

  const fallbackCoord: Point2D = { x: ecuRightX, y: 200 };

  const specs = wires.map((w, idx) => resolveWireCadSpec(w, pins, idx));

  // Assign deterministic corridor lane indices grouped by circuit layer & source Y
  const corridorOrder: Record<CadCircuitLayerKey, number> = {
    POWER_KL30: 0,
    IGNITION_KL15: 1,
    GROUND_KL31: 2,
    SENSORS_5V: 3,
    CAN_BUS: 4,
    ACTUATORS: 5,
    CUSTOM: 6,
  };

  const indexed = wires.map((wire, idx) => {
    const start = pinCoordsMap[wire.sourcePinId] ?? fallbackCoord;
    const end = pinCoordsMap[wire.targetPinId] ?? fallbackCoord;
    const spec = specs[idx];
    return { wire, spec, start, end, idx };
  });

  // Sort for clean parallel vertical trunk lane distribution
  const sortedForLanes = [...indexed].sort((a, b) => {
    const gDiff = corridorOrder[a.spec.layerKey] - corridorOrder[b.spec.layerKey];
    if (gDiff !== 0) return gDiff;
    if (a.start.y !== b.start.y) return a.start.y - b.start.y;
    return a.end.y - b.end.y;
  });

  const laneByWireId = new Map<string, number>();
  sortedForLanes.forEach((item, orderIdx) => {
    laneByWireId.set(item.wire.id, orderIdx);
  });

  const totalLanes = Math.max(1, sortedForLanes.length);

  // Build waypoints per wire
  const rawRoutes = indexed.map(({ wire, spec, start, end }) => {
    const laneIdx = laneByWireId.get(wire.id) ?? 0;
    const leftX = Math.min(start.x, end.x);
    const rightX = Math.max(start.x, end.x);
    const spanX = rightX - leftX;

    let trunkX: number;
    let waypoints: Point2D[];

    if (spanX >= 56) {
      // Keep ECU-originating vertical trunks cleanly organized inside the primary harness corridor
      // between the ECU right edge and Column 1 so trunks never drop straight through sensor cards.
      const isFromEcuToFarCol =
        leftX <= ecuRightX + 10 && rightX > SCHEMATIC_LAYOUT.COL1_X + SCHEMATIC_LAYOUT.COMP_WIDTH;
      const channelMin = Math.max(ecuRightX + 22, leftX + 24);
      const channelMax = isFromEcuToFarCol
        ? Math.max(channelMin + 30, SCHEMATIC_LAYOUT.COL1_X - 24)
        : Math.min(canvasWidth - 28, rightX - 24);
      const usableSpan = Math.max(18, channelMax - channelMin);
      const laneFrac = totalLanes === 1 ? 0.5 : laneIdx / Math.max(1, totalLanes - 1);
      trunkX = Math.round(channelMin + laneFrac * usableSpan);
      if (Math.abs(start.y - end.y) <= 2) {
        waypoints = [
          { x: start.x, y: start.y },
          { x: end.x, y: end.y },
        ];
      } else {
        waypoints = [
          { x: start.x, y: start.y },
          { x: trunkX, y: start.y },
          { x: trunkX, y: end.y },
          { x: end.x, y: end.y },
        ];
      }
    } else {
      // Same-column jumper (e.g., component-to-component or ECU-to-ECU): dog-leg outward cleanly
      const offset = 24 + (laneIdx % 6) * 12;
      trunkX = Math.max(
        ecuRightX + 16,
        Math.min(canvasWidth - 20, Math.min(start.x, end.x) - offset)
      );
      if (start.x <= ecuRightX + 6 && end.x <= ecuRightX + 6) {
        trunkX = ecuRightX + offset;
      }
      waypoints = [
        { x: start.x, y: start.y },
        { x: trunkX, y: start.y },
        { x: trunkX, y: end.y },
        { x: end.x, y: end.y },
      ];
    }

    const dx = end.x - start.x;
    const ctrl1X = start.x + dx * 0.45;
    const ctrl2X = end.x - dx * 0.45;
    const curvedPathD = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${ctrl1X.toFixed(1)} ${start.y.toFixed(1)}, ${ctrl2X.toFixed(1)} ${end.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;

    return {
      wire,
      spec,
      start,
      end,
      trunkX,
      waypoints,
      curvedPathD,
      netPins: new Set([wire.sourcePinId, wire.targetPinId]),
    };
  });

  // Collect all vertical segments for jumper-arc intersection checks
  const allVerticals: VerticalSegment[] = [];
  for (const r of rawRoutes) {
    for (let i = 0; i < r.waypoints.length - 1; i++) {
      const a = r.waypoints[i];
      const b = r.waypoints[i + 1];
      if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) > 4) {
        allVerticals.push({
          wireId: r.wire.id,
          netPins: r.netPins,
          x: a.x,
          y1: Math.min(a.y, b.y),
          y2: Math.max(a.y, b.y),
        });
      }
    }
  }

  // Detect horizontal-over-vertical crossings and place collision-free tag anchors
  const placedTags: Point2D[] = [];
  const result: Record<string, RoutedWireGeometry> = {};

  for (const r of rawRoutes) {
    const hopXsBySegment = new Map<number, number[]>();
    let crossingCount = 0;

    for (let i = 0; i < r.waypoints.length - 1; i++) {
      const a = r.waypoints[i];
      const b = r.waypoints[i + 1];
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) > 12) {
        const hSeg: HorizontalSegment = {
          wireId: r.wire.id,
          netPins: r.netPins,
          y: a.y,
          x1: Math.min(a.x, b.x),
          x2: Math.max(a.x, b.x),
        };
        const hops: number[] = [];
        for (const vSeg of allVerticals) {
          if (vSeg.wireId === hSeg.wireId) continue;
          // Skip hopping wires that share an electrical terminal node
          let sharesTerminal = false;
          for (const p of hSeg.netPins) {
            if (vSeg.netPins.has(p)) {
              sharesTerminal = true;
              break;
            }
          }
          if (sharesTerminal) continue;

          if (
            vSeg.x > hSeg.x1 + 8 &&
            vSeg.x < hSeg.x2 - 8 &&
            hSeg.y > vSeg.y1 + 6 &&
            hSeg.y < vSeg.y2 - 6
          ) {
            hops.push(vSeg.x);
            crossingCount += 1;
          }
        }
        if (hops.length > 0) {
          hopXsBySegment.set(i, hops);
        }
      }
    }

    const orthogonalPathD = buildRoundedOrthogonalPath(r.waypoints, hopXsBySegment);

    // Choose the longest horizontal segment for tag placement, fallback to vertical trunk midpoint
    let bestAnchor: Point2D = {
      x: (r.start.x + r.end.x) / 2,
      y: (r.start.y + r.end.y) / 2,
    };
    let bestSegScore = -1;
    for (let i = 0; i < r.waypoints.length - 1; i++) {
      const a = r.waypoints[i];
      const b = r.waypoints[i + 1];
      const isHoriz = Math.abs(a.y - b.y) < 0.5;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const score = isHoriz ? len * 1.4 : len * 0.65;
      if (score > bestSegScore) {
        bestSegScore = score;
        bestAnchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    }

    // Clamp inside safe stage margins and avoid overlapping prior tags
    let tagX = Math.max(ecuRightX + 46, Math.min(canvasWidth - 96, bestAnchor.x));
    let tagY = Math.max(26, Math.min(canvasHeight - 30, bestAnchor.y));

    let attempts = 0;
    while (
      attempts < 8 &&
      placedTags.some((p) => Math.abs(p.x - tagX) < 88 && Math.abs(p.y - tagY) < 20)
    ) {
      tagY += attempts % 2 === 0 ? 18 : -18;
      if (tagY < 26) tagY = 26 + attempts * 12;
      if (tagY > canvasHeight - 30) tagY = canvasHeight - 30 - attempts * 12;
      attempts += 1;
    }
    placedTags.push({ x: tagX, y: tagY });

    const cutBadgeAnchor: Point2D =
      r.waypoints.length >= 4
        ? { x: r.trunkX, y: (r.waypoints[1].y + r.waypoints[2].y) / 2 }
        : { x: (r.start.x + r.end.x) / 2, y: (r.start.y + r.end.y) / 2 };

    result[r.wire.id] = {
      wireId: r.wire.id,
      spec: r.spec,
      orthogonalPathD,
      curvedPathD: r.curvedPathD,
      waypoints: r.waypoints,
      tagAnchor: { x: Math.round(tagX), y: Math.round(tagY) },
      cutBadgeAnchor: { x: Math.round(cutBadgeAnchor.x), y: Math.round(cutBadgeAnchor.y) },
      trunkX: r.trunkX,
      crossingCount,
    };
  }

  return result;
}

/**
 * Converts a canvas (x, y) point into DIN/IEC schematic grid zone notation (e.g. "C4").
 */
export function computeZoneCoordinate(
  x: number,
  y: number,
  width: number = SCHEMATIC_LAYOUT.CANVAS_W,
  height: number = SCHEMATIC_LAYOUT.CANVAS_H,
  cols = 8,
  rows = 6
): string {
  const colIdx = Math.max(0, Math.min(cols - 1, Math.floor((x / Math.max(1, width)) * cols)));
  const rowIdx = Math.max(0, Math.min(rows - 1, Math.floor((y / Math.max(1, height)) * rows)));
  const rowChar = String.fromCharCode(65 + rowIdx); // A..F
  return `${rowChar}${colIdx + 1}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a self-contained, crisp vector SVG snapshot of the complete automotive
 * wiring diagram (suitable for `.svg` download or print-ready service sheet output).
 */
export function exportSchematicToSvg(params: {
  pins: EcuPin[];
  components: BenchComponent[];
  wires: WireConnection[];
  routes: Record<string, RoutedWireGeometry>;
  nodeVoltages: Record<string, number>;
  wireCurrentsMa: Record<string, number>;
  faults: InjectedFault[];
  themeMode: SchematicThemeMode;
  routingMode: WireRoutingMode;
  ecuProfileLabel: string;
  isPowerOn: boolean;
  visibleLayers: Record<CadCircuitLayerKey, boolean>;
}): string {
  const {
    pins,
    components,
    wires,
    routes,
    nodeVoltages,
    wireCurrentsMa,
    faults,
    themeMode,
    routingMode,
    ecuProfileLabel,
    isPowerOn,
    visibleLayers,
  } = params;

  const p = SCHEMATIC_THEMES[themeMode];
  const padX = SCHEMATIC_LAYOUT.FRAME_PAD;
  const padY = SCHEMATIC_LAYOUT.FRAME_PAD;
  const sheetW = SCHEMATIC_LAYOUT.SHEET_W;
  const sheetH = SCHEMATIC_LAYOUT.SHEET_H;
  const cols = 8;
  const rows = 6;

  const faultByPin = new Map<string, InjectedFault>();
  for (const f of faults) {
    if (f.faultType !== 'NONE') faultByPin.set(f.pinId, f);
  }

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheetW} ${sheetH}" width="${sheetW}" height="${sheetH}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">`
  );
  lines.push(`<defs>`);
  lines.push(
    `  <pattern id="cadGrid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M 28 0 L 0 0 0 28" fill="none" stroke="${p.gridMinor}" stroke-width="0.6"/></pattern>`
  );
  lines.push(`</defs>`);

  // Outer Frame & Alphanumeric Coordinate Margin
  lines.push(`<rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="${p.frameBg}"/>`);
  lines.push(
    `<rect x="${padX}" y="${padY}" width="${SCHEMATIC_LAYOUT.CANVAS_W}" height="${SCHEMATIC_LAYOUT.CANVAS_H}" fill="${p.sheetBg}" stroke="${p.sheetBorder}" stroke-width="1.5"/>`
  );
  lines.push(
    `<rect x="${padX}" y="${padY}" width="${SCHEMATIC_LAYOUT.CANVAS_W}" height="${SCHEMATIC_LAYOUT.CANVAS_H}" fill="url(#cadGrid)"/>`
  );

  const innerW = SCHEMATIC_LAYOUT.CANVAS_W;
  const innerH = SCHEMATIC_LAYOUT.CANVAS_H;
  for (let c = 0; c < cols; c++) {
    const cx = padX + ((c + 0.5) * innerW) / cols;
    const divX = padX + (c * innerW) / cols;
    if (c > 0) {
      lines.push(
        `<line x1="${divX}" y1="0" x2="${divX}" y2="${padY}" stroke="${p.sheetBorder}" stroke-width="0.8"/>`
      );
      lines.push(
        `<line x1="${divX}" y1="${sheetH - padY}" x2="${divX}" y2="${sheetH}" stroke="${p.sheetBorder}" stroke-width="0.8"/>`
      );
    }
    lines.push(
      `<text x="${cx}" y="16" fill="${p.frameText}" font-size="10" font-weight="bold" text-anchor="middle">${c + 1}</text>`
    );
    lines.push(
      `<text x="${cx}" y="${sheetH - 9}" fill="${p.frameText}" font-size="10" font-weight="bold" text-anchor="middle">${c + 1}</text>`
    );
  }
  for (let r = 0; r < rows; r++) {
    const cy = padY + ((r + 0.5) * innerH) / rows + 3;
    const divY = padY + (r * innerH) / rows;
    const letter = String.fromCharCode(65 + r);
    if (r > 0) {
      lines.push(
        `<line x1="0" y1="${divY}" x2="${padX}" y2="${divY}" stroke="${p.sheetBorder}" stroke-width="0.8"/>`
      );
      lines.push(
        `<line x1="${sheetW - padX}" y1="${divY}" x2="${sheetW}" y2="${divY}" stroke="${p.sheetBorder}" stroke-width="0.8"/>`
      );
    }
    lines.push(
      `<text x="12" y="${cy}" fill="${p.frameText}" font-size="10" font-weight="bold" text-anchor="middle">${letter}</text>`
    );
    lines.push(
      `<text x="${sheetW - 12}" y="${cy}" fill="${p.frameText}" font-size="10" font-weight="bold" text-anchor="middle">${letter}</text>`
    );
  }

  lines.push(`<g transform="translate(${padX}, ${padY})">`);

  // Wires Layer
  for (const wire of wires) {
    const route = routes[wire.id];
    if (!route) continue;
    if (!visibleLayers[route.spec.layerKey]) continue;

    const pathD = routingMode === 'ORTHOGONAL' ? route.orthogonalPathD : route.curvedPathD;
    const srcV = nodeVoltages[wire.sourcePinId] ?? 0;
    const tgtV = nodeVoltages[wire.targetPinId] ?? 0;
    const iMa = Math.abs(wireCurrentsMa[wire.id] ?? 0);

    // High-contrast outer casing
    lines.push(
      `<path d="${pathD}" fill="none" stroke="${p.wireCasingStroke}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity="${wire.isCut ? '0.35' : '0.85'}"/>`
    );
    // Primary insulation
    lines.push(
      `<path d="${pathD}" fill="none" stroke="${wire.isCut ? p.wireCutStroke : route.spec.primaryColorHex}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" ${wire.isCut ? 'stroke-dasharray="6,6"' : ''}/>`
    );
    if (!wire.isCut && route.spec.tracerColorHex) {
      lines.push(
        `<path d="${pathD}" fill="none" stroke="${route.spec.tracerColorHex}" stroke-width="1.2" stroke-dasharray="5,7"/>`
      );
    }

    // CAD Spec + Telemetry Tag
    const tagText = wire.isCut
      ? `${route.spec.circuitCode} OPEN`
      : `${route.spec.circuitCode} ${route.spec.specCompact} · ${((srcV + tgtV) / 2).toFixed(1)}V${iMa >= 1 ? ` ${iMa.toFixed(0)}mA` : ''}`;
    const tagW = Math.max(88, tagText.length * 5.2 + 12);
    lines.push(
      `<g transform="translate(${route.tagAnchor.x}, ${route.tagAnchor.y})">` +
        `<rect x="${-tagW / 2}" y="-9" width="${tagW}" height="17" rx="2" fill="${p.tagBg}" stroke="${wire.isCut ? p.accentCrimson : p.tagBorder}" stroke-width="0.9"/>` +
        `<text x="0" y="3" fill="${wire.isCut ? p.accentCrimson : p.tagText}" font-size="8.2" font-weight="bold" text-anchor="middle">${escapeXml(tagText)}</text>` +
        `</g>`
    );
  }

  // ECU Breakout Block (exact calibrated geometry matching DOM)
  const ecuX = SCHEMATIC_LAYOUT.ECU_BOX_X;
  const ecuY = SCHEMATIC_LAYOUT.ECU_BOX_Y;
  const ecuW = SCHEMATIC_LAYOUT.ECU_BOX_WIDTH;
  const ecuH =
    SCHEMATIC_LAYOUT.ECU_FIRST_ROW_OFFSET +
    pins.length * SCHEMATIC_LAYOUT.ECU_ROW_PITCH -
    SCHEMATIC_LAYOUT.ECU_ROW_GAP +
    13;
  lines.push(
    `<rect x="${ecuX}" y="${ecuY}" width="${ecuW}" height="${ecuH}" rx="3" fill="${p.panelBg}" stroke="${p.panelBorderStrong}" stroke-width="1.6"/>`
  );
  lines.push(
    `<rect x="${ecuX}" y="${ecuY}" width="${ecuW}" height="44" rx="2" fill="${p.panelHeaderBg}" stroke="${p.panelBorder}" stroke-width="1"/>`
  );
  lines.push(
    `<text x="${ecuX + 12}" y="${ecuY + 26}" fill="${p.textPrimary}" font-size="10.5" font-weight="bold">ECU BREAKOUT · ${escapeXml(ecuProfileLabel)}</text>`
  );

  pins.forEach((pin, idx) => {
    const py = ecuY + SCHEMATIC_LAYOUT.ECU_FIRST_ROW_OFFSET + idx * SCHEMATIC_LAYOUT.ECU_ROW_PITCH;
    const centerY = py + SCHEMATIC_LAYOUT.ECU_ROW_HEIGHT / 2;
    const v = nodeVoltages[pin.id] ?? pin.nominalVoltage;
    const hasFault = faultByPin.has(pin.id);
    lines.push(
      `<rect x="${ecuX + 12}" y="${py}" width="${ecuW - 24}" height="${SCHEMATIC_LAYOUT.ECU_ROW_HEIGHT}" rx="2" fill="${p.wellBg}" stroke="${hasFault ? p.accentCrimson : p.wellBorder}" stroke-width="${hasFault ? 1.5 : 0.9}"/>`
    );
    lines.push(
      `<text x="${ecuX + 18}" y="${centerY + 3.5}" fill="${p.textMuted}" font-size="9.5" font-weight="bold">${String(pin.pinNumber).padStart(2, '0')}</text>`
    );
    lines.push(
      `<text x="${ecuX + 38}" y="${centerY + 3.5}" fill="${p.textPrimary}" font-size="10" font-weight="bold">${escapeXml(pin.label)}</text>`
    );
    lines.push(
      `<text x="${ecuX + ecuW - 24}" y="${centerY + 3.5}" fill="${hasFault ? p.accentCrimson : p.accentAmber}" font-size="9.5" font-weight="bold" text-anchor="end">${v.toFixed(1)}V</text>`
    );
    lines.push(
      `<circle cx="${ecuX + ecuW}" cy="${centerY}" r="4.2" fill="${hasFault ? p.accentCrimson : p.accentCyan}" stroke="${p.panelBg}" stroke-width="1.3"/>`
    );
  });

  // Bench Component Blocks (exact calibrated geometry matching DOM)
  for (const comp of components) {
    const ch = estimateComponentCardHeight(comp);
    lines.push(
      `<rect x="${comp.x}" y="${comp.y}" width="${SCHEMATIC_LAYOUT.COMP_WIDTH}" height="${ch}" rx="3" fill="${p.panelBg}" stroke="${p.panelBorderStrong}" stroke-width="1.4"/>`
    );
    lines.push(
      `<rect x="${comp.x}" y="${comp.y}" width="${SCHEMATIC_LAYOUT.COMP_WIDTH}" height="42" rx="2" fill="${p.panelHeaderBg}" stroke="${p.panelBorder}" stroke-width="1"/>`
    );
    lines.push(
      `<text x="${comp.x + 12}" y="${comp.y + 25}" fill="${p.textPrimary}" font-size="10.2" font-weight="bold">${escapeXml(comp.name)}</text>`
    );
    comp.pins.forEach((cp, idx) => {
      const py = comp.y + SCHEMATIC_LAYOUT.COMP_FIRST_ROW_OFFSET + idx * SCHEMATIC_LAYOUT.COMP_ROW_PITCH;
      const centerY = py + SCHEMATIC_LAYOUT.COMP_ROW_HEIGHT / 2;
      const v = nodeVoltages[cp.id] ?? 0;
      lines.push(
        `<rect x="${comp.x + 12}" y="${py}" width="${SCHEMATIC_LAYOUT.COMP_WIDTH - 24}" height="${SCHEMATIC_LAYOUT.COMP_ROW_HEIGHT}" rx="2" fill="${p.wellBg}" stroke="${p.wellBorder}" stroke-width="0.9"/>`
      );
      lines.push(
        `<circle cx="${comp.x}" cy="${centerY}" r="4" fill="${p.accentCyan}" stroke="${p.panelBg}" stroke-width="1.3"/>`
      );
      lines.push(
        `<text x="${comp.x + 20}" y="${centerY + 3.5}" fill="${p.textPrimary}" font-size="9.5">${escapeXml(cp.label)}</text>`
      );
      lines.push(
        `<text x="${comp.x + SCHEMATIC_LAYOUT.COMP_WIDTH - 20}" y="${centerY + 3.5}" fill="${p.textSecondary}" font-size="9.5" text-anchor="end">${v.toFixed(2)}V</text>`
      );
    });
  }

  // Bottom-Right OEM Engineering Title Block
  const tbW = SCHEMATIC_LAYOUT.TITLE_BLOCK_W;
  const tbH = SCHEMATIC_LAYOUT.TITLE_BLOCK_H;
  const tbX = SCHEMATIC_LAYOUT.CANVAS_W - tbW - SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN;
  const tbY = SCHEMATIC_LAYOUT.CANVAS_H - tbH - SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN;
  lines.push(
    `<g transform="translate(${tbX}, ${tbY})">` +
      `<rect x="0" y="0" width="${tbW}" height="${tbH}" fill="${p.titleBlockBg}" stroke="${p.titleBlockBorder}" stroke-width="1.3"/>` +
      `<line x1="0" y1="22" x2="${tbW}" y2="22" stroke="${p.titleBlockBorder}" stroke-width="0.9"/>` +
      `<line x1="172" y1="22" x2="172" y2="${tbH}" stroke="${p.titleBlockBorder}" stroke-width="0.9"/>` +
      `<text x="8" y="15" fill="${p.textPrimary}" font-size="9.5" font-weight="bold">AUTOELECTRIC LAB PRO · OEM WIRING SCHEMATIC</text>` +
      `<text x="8" y="36" fill="${p.textSecondary}" font-size="8.5">ECU: ${escapeXml(ecuProfileLabel)}</text>` +
      `<text x="8" y="49" fill="${p.textMuted}" font-size="8">STD: SAE J1128 / IEC 60617 · ${routingMode}</text>` +
      `<text x="180" y="36" fill="${isPowerOn ? p.accentEmerald : p.textMuted}" font-size="8.5" font-weight="bold">BUS: ${isPowerOn ? 'ENERGIZED' : 'STANDBY'}</text>` +
      `<text x="180" y="49" fill="${p.textMuted}" font-size="8">NETS: ${wires.length} · FAULTS: ${faultByPin.size}</text>` +
      `</g>`
  );

  lines.push(`</g>`);
  lines.push(`</svg>`);
  return lines.join('\n');
}

export function triggerSvgDownload(svgMarkup: string, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.svg') ? filename : `${filename}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Prints a crisp Light Workshop Paper vector sheet using a hidden iframe
 * (safe inside sandboxed iframe environments without window.open popups).
 */
export function printSvgViaHiddenFrame(svgMarkup: string, documentTitle: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!doctype html>
<html>
<head>
  <title>${escapeXml(documentTitle)}</title>
  <style>
    @page { size: landscape; margin: 10mm; }
    html, body { margin: 0; padding: 0; background: #ffffff; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
    svg { max-width: 100%; max-height: 100vh; height: auto; }
  </style>
</head>
<body>${svgMarkup}</body>
</html>`);
  doc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 150);
}
