/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  EcuPin,
  WireConnection,
  BenchComponent,
  MultimeterState,
  InjectedFault,
  FaultType,
  DiagnosticTroubleCode,
} from '../types/ecu';
import {
  Scissors,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Link2,
  Disc,
  Sliders,
  Trash2,
  Activity,
  Check,
  X,
  ArrowRight,
  GripVertical,
  Layers,
  Pencil,
  Search,
  Share2,
  AlertTriangle,
  ZapOff,
  Sun,
  Moon,
  Download,
  Printer,
  Maximize2,
  Minimize2,
  GitBranch,
  Map as MapIcon,
  LayoutGrid,
  MoreHorizontal,
} from 'lucide-react';
import { recordRenderCycle } from '../utils/perfMonitor';
import { BenchComponentLibrarySidebar } from './BenchComponentLibrarySidebar';
import {
  createBenchComponentFromTemplate,
  LibraryComponentTemplate,
} from '../data/benchComponentLibrary';
import {
  isCustomWireConnection,
  MAX_WIRE_LABEL_LENGTH,
  normalizeWireLabelInput,
} from '../utils/wireLabelUtils';
import { RotaryEncoderDial } from './HardwareControls';
import { LabDrawerIcon } from './icons/LabDrawerIcons';
import { evaluateTopologySearch } from '../simulation/telemetry/harnessDiagnostics';
import { computeWireFlowDurationSec, useUiEffectsMode } from '../utils/uiEffects';
import type { RpmEmulatorState } from '../utils/vehicleEcuRegistry';
import type { GaugeTransportMode } from '../simulation/telemetry/telemetryTypes';
import { HarnessDiagnosticsDeck } from './harness/HarnessDiagnosticsDeck';
import { VisualTopologyGraph } from './harness/VisualTopologyGraph';
import {
  formatProbeMoveBadge,
  useProbeTransitionMotion,
} from './harness/useProbeTransitionMotion';
import { ProbeTransitionOverlay } from './harness/ProbeTransitionOverlay';
import { WireOverviewMapPanel } from './harness/WireOverviewMapPanel';
import { formatStandardConnectionTag } from '../simulation/telemetry/efiHarnessStandard';
import {
  CAD_LAYER_DEFINITIONS,
  type CadCircuitLayerKey,
  classifyDeviceViewport,
  computeAlignedComponentPositions,
  computeCalibratedPinCoords,
  computeOrthogonalWireRoutes,
  computeSchematicFitZoom,
  computeZoneCoordinate,
  DEFAULT_VISIBLE_LAYERS,
  detectComponentOverlaps,
  exportSchematicToSvg,
  printSvgViaHiddenFrame,
  SCHEMATIC_LAYOUT,
  triggerSvgDownload,
  useSchematicTheme,
  type WireRoutingMode,
  type WireTagDensity,
} from './harness/schematicCadEngine';
import { SchematicComponentSymbol } from './harness/SchematicComponentSymbols';
import {
  SchematicInspectorRail,
  SchematicLayerRail,
  SchematicMinimap,
  type StudioPanelPresentation,
} from './harness/SchematicStudioPanels';

interface WiringCanvasProps {
  pins: EcuPin[];
  wires: WireConnection[];
  components: BenchComponent[];
  nodeVoltages: Record<string, number>;
  wireCurrentsMa?: Record<string, number>;
  faults?: InjectedFault[];
  activeDTCs?: DiagnosticTroubleCode[];
  isSupplyTripped?: boolean;
  rpmEmulator?: RpmEmulatorState;
  gaugeTransportMode?: GaugeTransportMode;
  expandedDiagnosticsByDefault?: boolean;
  isFullView?: boolean;
  onOpenFullView?: () => void;
  selectedPinId: string | null;
  onSelectPin: (pinId: string) => void;
  onAddWire: (sourcePinId: string, targetPinId: string, color?: string, label?: string) => void;
  onToggleCutWire: (wireId: string) => void;
  onDeleteWire: (wireId: string) => void;
  onRenameWire?: (wireId: string, newLabel: string) => void;
  onAddFault?: (pinId: string, faultType: FaultType, description: string) => void;
  onRemoveFault?: (pinId: string) => void;
  onClearAllFaults?: () => void;
  multimeter: MultimeterState;
  onAttachProbe: (color: 'red' | 'black', pinId: string, label: string) => void;
  onUpdateComponentState: (compId: string, updates: Record<string, number | boolean | string>) => void;
  isPowerOn: boolean;
  onOpenEcuPinouts?: () => void;
  simulationSpeed?: number;
  ecuProfileLabel?: string;
  hasInjectorFault?: boolean;
  onAddComponent?: (comp: BenchComponent) => void;
  onDeleteComponent?: (compId: string) => void;
  onUpdateComponentPosition?: (compId: string, x: number, y: number) => void;
}

const EMPTY_FAULTS: InjectedFault[] = [];
const EMPTY_DTCS: DiagnosticTroubleCode[] = [];
const EMPTY_CURRENTS: Record<string, number> = {};

const CANVAS_W = SCHEMATIC_LAYOUT.CANVAS_W;
const CANVAS_H = SCHEMATIC_LAYOUT.CANVAS_H;
const FRAME_PAD = SCHEMATIC_LAYOUT.FRAME_PAD;
const SHEET_W = SCHEMATIC_LAYOUT.SHEET_W;
const SHEET_H = SCHEMATIC_LAYOUT.SHEET_H;

const QUICK_PIN_FAULT_PRESETS: Array<{
  type: Exclude<FaultType, 'NONE' | 'HIGH_RESISTANCE_1K'>;
  shortCode: string;
  label: string;
  description: string;
  severity: 'critical' | 'warning';
}> = [
  {
    type: 'OPEN_CIRCUIT',
    shortCode: 'OPEN',
    label: 'Open Circuit (Break)',
    description: 'High impedance / disconnected terminal',
    severity: 'warning',
  },
  {
    type: 'SHORT_TO_GND',
    shortCode: 'GND!',
    label: 'Short to GND (KL31)',
    description: '0V hard short to chassis ground',
    severity: 'critical',
  },
  {
    type: 'SHORT_TO_VBAT',
    shortCode: 'VBAT!',
    label: 'Short to VBAT (+12V)',
    description: 'Direct battery voltage short',
    severity: 'critical',
  },
  {
    type: 'HIGH_RESISTANCE_50R',
    shortCode: '+50Ω',
    label: 'Corrosion (+50Ω)',
    description: 'Voltage drop across corroded connector pin',
    severity: 'warning',
  },
  {
    type: 'HIGH_RESISTANCE_250R',
    shortCode: '+250Ω',
    label: 'Severe Corrosion (+250Ω)',
    description: 'Severe voltage starvation at load',
    severity: 'warning',
  },
];

function getPinFaultMeta(faultType: FaultType): {
  shortCode: string;
  label: string;
  severity: 'critical' | 'warning';
} {
  const preset = QUICK_PIN_FAULT_PRESETS.find((p) => p.type === faultType);
  if (preset) {
    return {
      shortCode: preset.shortCode,
      label: preset.label,
      severity: preset.severity,
    };
  }
  if (faultType === 'HIGH_RESISTANCE_1K') {
    return {
      shortCode: '+1kΩ',
      label: 'Extreme Corrosion (+1kΩ)',
      severity: 'warning',
    };
  }
  return {
    shortCode: 'FAULT',
    label: faultType.replace(/_/g, ' '),
    severity: 'warning',
  };
}

const AUTOMOTIVE_WIRE_COLORS = [
  { name: 'Red (+12V Power / KL30)', hex: '#ef4444', category: 'power' },
  { name: 'Brown (Ground / KL31)', hex: '#78350f', category: 'ground' },
  { name: 'Violet (Ignition Wake / KL15)', hex: '#a855f7', category: 'ignition' },
  { name: 'Yellow (5V Sensor VREF)', hex: '#eab308', category: 'reference' },
  { name: 'Green (Signal / K-Line)', hex: '#22c55e', category: 'signal' },
  { name: 'Orange (CAN High Bus)', hex: '#f97316', category: 'comms' },
  { name: 'Blue (Injector / Actuator Drive)', hex: '#3b82f6', category: 'actuator' },
  { name: 'Black (Chassis Earth Return)', hex: '#1e293b', category: 'ground' },
  { name: 'White (Auxiliary / Data)', hex: '#cbd5e1', category: 'aux' },
];

export const WiringCanvas: React.FC<WiringCanvasProps> = ({
  pins,
  wires,
  components,
  nodeVoltages,
  wireCurrentsMa = EMPTY_CURRENTS,
  faults = EMPTY_FAULTS,
  activeDTCs = EMPTY_DTCS,
  isSupplyTripped = false,
  rpmEmulator,
  gaugeTransportMode = 'STOPPED',
  expandedDiagnosticsByDefault = false,
  isFullView = false,
  onOpenFullView,
  selectedPinId,
  onSelectPin,
  onAddWire,
  onToggleCutWire,
  onDeleteWire,
  onRenameWire,
  onAddFault,
  onRemoveFault,
  onClearAllFaults,
  multimeter,
  onAttachProbe,
  onUpdateComponentState,
  isPowerOn,
  onOpenEcuPinouts,
  simulationSpeed = 1.0,
  ecuProfileLabel,
  hasInjectorFault = false,
  onAddComponent,
  onDeleteComponent,
  onUpdateComponentPosition,
}) => {
  useEffect(() => {
    recordRenderCycle('WiringCanvas');
  });

  const { themeMode, palette, toggleThemeMode } = useSchematicTheme();
  const isLight = themeMode === 'LIGHT_PAPER';

  const workspaceRootRef = useRef<HTMLDivElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const innerStageRef = useRef<HTMLDivElement>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const deviceClass = classifyDeviceViewport(workspaceWidth);
  const isMobileViewport = deviceClass === 'MOBILE';
  const railPresentation: StudioPanelPresentation =
    deviceClass === 'DESKTOP' ? 'docked' : deviceClass === 'TABLET' ? 'drawer' : 'sheet';

  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isWireOverviewOpen, setIsWireOverviewOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [focusedOverviewWireId, setFocusedOverviewWireId] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [topologyQuery, setTopologyQuery] = useState('');
  const [canvasViewMode, setCanvasViewMode] = useState<'SCHEMATIC' | 'TOPOLOGY_GRAPH'>('SCHEMATIC');
  const [isTopologyExpanded, setIsTopologyExpanded] = useState(false);

  // Full CAD Studio state (auto-docked on wide desktop, closed drawers on tablet/mobile)
  const { effectsMode } = useUiEffectsMode();
  const [isFullscreenStudio, setIsFullscreenStudio] = useState(false);
  const studioActive = isFullView || isFullscreenStudio;
  const [isLayerRailOpen, setIsLayerRailOpen] = useState(
    () => isFullView && (typeof window === 'undefined' || window.innerWidth >= 1280)
  );
  const [isInspectorRailOpen, setIsInspectorRailOpen] = useState(
    () => isFullView && (typeof window === 'undefined' || window.innerWidth >= 1280)
  );
  const [showMinimap, setShowMinimap] = useState(
    () => isFullView && (typeof window === 'undefined' || window.innerWidth >= 1024)
  );
  const [routingMode, setRoutingMode] = useState<WireRoutingMode>('ORTHOGONAL');
  const [tagDensity, setTagDensity] = useState<WireTagDensity>(() => (isFullView ? 'FULL' : 'COMPACT'));
  const [visibleLayers, setVisibleLayers] = useState<Record<CadCircuitLayerKey, boolean>>(DEFAULT_VISIBLE_LAYERS);
  const [showCurrentFlow, setShowCurrentFlow] = useState(true);
  const [showGridZones, setShowGridZones] = useState(true);
  const [cursorCoord, setCursorCoord] = useState<{ x: number; y: number; zone: string } | null>(null);
  const [viewportRect, setViewportRect] = useState<{ x: number; y: number; w: number; h: number }>({
    x: 0,
    y: 0,
    w: CANVAS_W,
    h: CANVAS_H,
  });

  // Track workspace width cleanly for responsive Desktop / Tablet / Mobile studio transitions
  useEffect(() => {
    const el = workspaceRootRef.current;
    if (!el) return;
    const syncWidth = () => {
      const w = el.clientWidth;
      if (w > 0) setWorkspaceWidth(w);
    };
    syncWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-heal legacy overlapping default coordinates (480/770) once on mount
  const didAutoHealLegacyRef = useRef(false);
  useEffect(() => {
    if (didAutoHealLegacyRef.current || !onUpdateComponentPosition) return;
    didAutoHealLegacyRef.current = true;
    const looksLikeLegacyDefaults =
      components.length >= 4 &&
      components.some((c) => c.id === 'comp-map' && c.x === 480 && c.y === 220) &&
      detectComponentOverlaps(components) > 0;
    if (looksLikeLegacyDefaults) {
      const aligned = computeAlignedComponentPositions(components);
      for (const pos of aligned) {
        onUpdateComponentPosition(pos.id, pos.x, pos.y);
      }
    }
  }, [components, onUpdateComponentPosition]);

  const handleAutoAlignComponents = useCallback(() => {
    if (!onUpdateComponentPosition) return;
    const aligned = computeAlignedComponentPositions(components);
    for (const pos of aligned) {
      onUpdateComponentPosition(pos.id, pos.x, pos.y);
    }
  }, [components, onUpdateComponentPosition]);

  // Sync Full Studio panels when entering/leaving fullscreen studio mode
  useEffect(() => {
    if (isFullscreenStudio) {
      if (deviceClass === 'DESKTOP') {
        setIsLayerRailOpen(true);
        setIsInspectorRailOpen(true);
        setShowMinimap(true);
      }
      setTagDensity('FULL');
    }
  }, [isFullscreenStudio, deviceClass]);

  const toggleLayerRail = useCallback(() => {
    setIsLayerRailOpen((prev) => {
      const next = !prev;
      if (next && railPresentation !== 'docked') {
        setIsInspectorRailOpen(false);
      }
      return next;
    });
  }, [railPresentation]);

  const toggleInspectorRail = useCallback(() => {
    setIsInspectorRailOpen((prev) => {
      const next = !prev;
      if (next && railPresentation !== 'docked') {
        setIsLayerRailOpen(false);
      }
      return next;
    });
  }, [railPresentation]);

  useEffect(() => {
    if (!isFullscreenStudio) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreenStudio(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreenStudio]);

  const [zoomLevel, setZoomLevel] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 0.32 : 0.72
  );
  const hasUserZoomedRef = useRef(false);

  const computeFitZoom = useCallback(
    (container: HTMLDivElement | null) => {
      if (!container) return 0.72;
      return computeSchematicFitZoom({
        containerWidth: container.clientWidth,
        containerHeight: container.clientHeight,
        showGridZones,
        paddingPx: isMobileViewport ? 12 : 20,
      });
    },
    [showGridZones, isMobileViewport]
  );

  const syncMinimapViewport = useCallback(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const padOffset = showGridZones ? FRAME_PAD : 0;
    const x = Math.max(0, el.scrollLeft / zoomLevel - padOffset);
    const y = Math.max(0, el.scrollTop / zoomLevel - padOffset);
    const w = Math.min(CANVAS_W, el.clientWidth / zoomLevel);
    const h = Math.min(CANVAS_H, el.clientHeight / zoomLevel);
    setViewportRect({ x, y, w, h });
  }, [zoomLevel, showGridZones]);

  useEffect(() => {
    if (canvasViewMode !== 'SCHEMATIC') return;
    const container = canvasContainerRef.current;
    if (!container) return;

    const applyAutoFit = () => {
      if (!hasUserZoomedRef.current) {
        const next = computeFitZoom(container);
        setZoomLevel((prev) => (Math.abs(prev - next) >= 0.01 ? next : prev));
      }
      syncMinimapViewport();
    };

    applyAutoFit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      applyAutoFit();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [canvasViewMode, computeFitZoom, syncMinimapViewport, isLayerRailOpen, isInspectorRailOpen, isFullscreenStudio]);

  useEffect(() => {
    syncMinimapViewport();
  }, [zoomLevel, syncMinimapViewport]);

  const handleManualZoomDelta = useCallback((delta: number) => {
    hasUserZoomedRef.current = true;
    setZoomLevel((prev) => Math.max(0.24, Math.min(1.8, +(prev + delta).toFixed(2))));
  }, []);

  const handleFitCanvas = useCallback(() => {
    hasUserZoomedRef.current = false;
    setZoomLevel(computeFitZoom(canvasContainerRef.current));
    if (canvasContainerRef.current) {
      canvasContainerRef.current.scrollTo({ left: 0, top: 0 });
    }
  }, [computeFitZoom]);

  const handleResetZoom = useCallback(() => {
    hasUserZoomedRef.current = true;
    setZoomLevel(1.0);
  }, []);

  const handleMinimapNavigate = useCallback(
    (canvasX: number, canvasY: number) => {
      const el = canvasContainerRef.current;
      if (!el) return;
      const padOffset = showGridZones ? FRAME_PAD : 0;
      const targetLeft = (canvasX + padOffset) * zoomLevel - el.clientWidth / 2;
      const targetTop = (canvasY + padOffset) * zoomLevel - el.clientHeight / 2;
      el.scrollTo({
        left: Math.max(0, targetLeft),
        top: Math.max(0, targetTop),
      });
      syncMinimapViewport();
    },
    [zoomLevel, showGridZones, syncMinimapViewport]
  );

  // Stage panning with middle-click or Shift + Left drag, plus native 2-finger pinch zoom on touch devices
  const panStateRef = useRef<{ startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const pinchStateRef = useRef<{ initialDistance: number; initialZoom: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      const el = canvasContainerRef.current;
      if (!el) return;
      e.preventDefault();
      setIsPanning(true);
      panStateRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
      };
    }
  };

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStateRef.current = {
        initialDistance: Math.max(10, Math.hypot(dx, dy)),
        initialZoom: zoomLevel,
      };
    }
  };

  const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scaleFactor = dist / pinchStateRef.current.initialDistance;
      hasUserZoomedRef.current = true;
      const nextZoom = Math.max(
        0.24,
        Math.min(1.8, +(pinchStateRef.current.initialZoom * scaleFactor).toFixed(2))
      );
      setZoomLevel(nextZoom);
    }
  };

  const handleStageTouchEnd = () => {
    pinchStateRef.current = null;
  };

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e: PointerEvent) => {
      const el = canvasContainerRef.current;
      const st = panStateRef.current;
      if (!el || !st) return;
      el.scrollLeft = st.scrollLeft - (e.clientX - st.startX);
      el.scrollTop = st.scrollTop - (e.clientY - st.startY);
      syncMinimapViewport();
    };
    const onUp = () => {
      setIsPanning(false);
      panStateRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isPanning, syncMinimapViewport]);

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      handleManualZoomDelta(e.deltaY < 0 ? 0.1 : -0.1);
    }
  };

  const [wireSourcePin, setWireSourcePin] = useState<{ id: string; label: string } | null>(null);
  const [hoveredWireId, setHoveredWireId] = useState<string | null>(null);
  const [editingWireId, setEditingWireId] = useState<string | null>(null);
  const [editingWireLabelDraft, setEditingWireLabelDraft] = useState<string>('');
  const wireLabelInputRef = useRef<HTMLInputElement | null>(null);
  const [activePinMenuId, setActivePinMenuId] = useState<string | null>(null);
  const [hoveredCompCardId, setHoveredCompCardId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingWireId) return;
    if (!wires.some((w) => w.id === editingWireId)) {
      setEditingWireId(null);
      setEditingWireLabelDraft('');
      return;
    }
    const timer = window.setTimeout(() => {
      wireLabelInputRef.current?.focus();
      wireLabelInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingWireId, wires]);

  const startEditingWireLabel = (wire: WireConnection) => {
    setEditingWireId(wire.id);
    setEditingWireLabelDraft(wire.label);
    setActivePinMenuId(null);
  };

  const cancelEditingWireLabel = () => {
    setEditingWireId(null);
    setEditingWireLabelDraft('');
  };

  const commitEditingWireLabel = (wire: WireConnection) => {
    const normalized = normalizeWireLabelInput(editingWireLabelDraft);
    if (normalized && normalized !== wire.label) {
      onRenameWire?.(wire.id, normalized);
    }
    setEditingWireId(null);
    setEditingWireLabelDraft('');
  };

  // Component Dragging State
  const [draggingCompId, setDraggingCompId] = useState<string | null>(null);
  const dragStartPosRef = useRef<{ clientX: number; clientY: number; startX: number; startY: number } | null>(null);

  useEffect(() => {
    if (!draggingCompId) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!dragStartPosRef.current) return;
      const dx = (e.clientX - dragStartPosRef.current.clientX) / zoomLevel;
      const dy = (e.clientY - dragStartPosRef.current.clientY) / zoomLevel;
      const newX = Math.max(
        SCHEMATIC_LAYOUT.ECU_RIGHT_X + 24,
        Math.min(CANVAS_W - SCHEMATIC_LAYOUT.COMP_WIDTH - 12, Math.round(dragStartPosRef.current.startX + dx))
      );
      const newY = Math.max(20, Math.min(CANVAS_H - 120, Math.round(dragStartPosRef.current.startY + dy)));
      if (onUpdateComponentPosition) {
        onUpdateComponentPosition(draggingCompId, newX, newY);
      }
    };

    const handlePointerUp = () => {
      setDraggingCompId(null);
      dragStartPosRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [draggingCompId, zoomLevel, onUpdateComponentPosition]);

  const handleComponentHeaderPointerDown = (e: React.PointerEvent, comp: BenchComponent) => {
    if (e.button !== 0 || e.shiftKey) return;
    e.stopPropagation();
    setDraggingCompId(comp.id);
    dragStartPosRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: comp.x,
      startY: comp.y,
    };
  };

  // Drag-and-drop from library onto canvas
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const raw = e.dataTransfer.getData('application/json');
      if (!raw) return;
      const template: LibraryComponentTemplate = JSON.parse(raw);
      if (!template || !template.id) return;

      const stageRect = innerStageRef.current?.getBoundingClientRect();
      let targetX: number = SCHEMATIC_LAYOUT.COL1_X;
      let targetY: number = 160;
      if (stageRect && stageRect.width > 10 && stageRect.height > 10) {
        const scaleX = stageRect.width / CANVAS_W;
        const scaleY = stageRect.height / CANVAS_H;
        const cX = (e.clientX - stageRect.left) / scaleX;
        const cY = (e.clientY - stageRect.top) / scaleY;
        targetX = Math.max(
          SCHEMATIC_LAYOUT.ECU_RIGHT_X + 24,
          Math.min(CANVAS_W - SCHEMATIC_LAYOUT.COMP_WIDTH - 12, Math.round(cX - SCHEMATIC_LAYOUT.COMP_WIDTH / 2))
        );
        targetY = Math.max(24, Math.min(CANVAS_H - 140, Math.round(cY - 24)));
      }

      const newComp = createBenchComponentFromTemplate(template, targetX, targetY);
      if (onAddComponent) {
        onAddComponent(newComp);
      }
    } catch (err) {
      console.error('Failed to parse dropped template:', err);
    }
  };

  useEffect(() => {
    if (!activePinMenuId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePinMenuId(null);
    };
    const handlePointerDown = () => {
      setActivePinMenuId(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [activePinMenuId]);

  const [hoveredEcuPinId, setHoveredEcuPinId] = useState<string | null>(null);
  const [hoveredCompPinId, setHoveredCompPinId] = useState<string | null>(null);

  const [pendingWire, setPendingWire] = useState<{
    sourceId: string;
    sourceLabel: string;
    targetId: string;
    targetLabel: string;
  } | null>(null);
  const [selectedWireColor, setSelectedWireColor] = useState<string>('#ef4444');
  const [selectedWireLabel, setSelectedWireLabel] = useState<string>('Automotive Harness Wire');

  // Exact Layout Constants synced with SCHEMATIC_LAYOUT for 0.0px terminal alignment
  const ECU_BOX_X = SCHEMATIC_LAYOUT.ECU_BOX_X;
  const ECU_BOX_Y = SCHEMATIC_LAYOUT.ECU_BOX_Y;
  const ECU_BOX_WIDTH = SCHEMATIC_LAYOUT.ECU_BOX_WIDTH;
  const COMP_WIDTH = SCHEMATIC_LAYOUT.COMP_WIDTH;

  const calibratedPinCoords = useMemo(
    () => computeCalibratedPinCoords(pins, components),
    [pins, components]
  );

  // Live DOM terminal measurement locks SVG wire endpoints onto actual rendered edge terminal studs
  const [measuredPinCoords, setMeasuredPinCoords] = useState<Record<string, { x: number; y: number }>>({});

  const measureTerminalAnchors = useCallback(() => {
    const stageEl = innerStageRef.current;
    if (!stageEl || zoomLevel <= 0) return;
    const stageRect = stageEl.getBoundingClientRect();
    if (stageRect.width < 10 || stageRect.height < 10) return;
    const scaleX = stageRect.width / CANVAS_W;
    const scaleY = stageRect.height / CANVAS_H;
    if (scaleX <= 0.05 || scaleY <= 0.05) return;

    const nodes = stageEl.querySelectorAll<HTMLElement>('[data-terminal-pin-id]');
    if (nodes.length === 0) return;

    const nextMap: Record<string, { x: number; y: number }> = {};
    nodes.forEach((node) => {
      const pinId = node.dataset.terminalPinId;
      if (!pinId) return;
      const r = node.getBoundingClientRect();
      const cx = (r.left + r.width / 2 - stageRect.left) / scaleX;
      const cy = (r.top + r.height / 2 - stageRect.top) / scaleY;
      nextMap[pinId] = {
        x: Math.round(cx * 2) / 2,
        y: Math.round(cy * 2) / 2,
      };
    });

    setMeasuredPinCoords((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextMap);
      if (prevKeys.length === nextKeys.length) {
        let changed = false;
        for (const k of nextKeys) {
          const a = prev[k];
          const b = nextMap[k];
          if (!a || Math.abs(a.x - b.x) >= 0.5 || Math.abs(a.y - b.y) >= 0.5) {
            changed = true;
            break;
          }
        }
        if (!changed) return prev;
      }
      return nextMap;
    });
  }, [zoomLevel]);

  useLayoutEffect(() => {
    if (canvasViewMode !== 'SCHEMATIC') return;
    measureTerminalAnchors();
    const rafId = window.requestAnimationFrame(measureTerminalAnchors);
    return () => window.cancelAnimationFrame(rafId);
  }, [canvasViewMode, pins, components, faults, zoomLevel, showGridZones, measureTerminalAnchors]);

  const pinCoordsMap = useMemo(
    () => ({
      ...calibratedPinCoords,
      ...measuredPinCoords,
    }),
    [calibratedPinCoords, measuredPinCoords]
  );

  const DEFAULT_PIN_COORD = { x: SCHEMATIC_LAYOUT.ECU_RIGHT_X, y: 200 };
  const getPinCoords = (pinId: string): { x: number; y: number } =>
    pinCoordsMap[pinId] ?? DEFAULT_PIN_COORD;

  // Deterministic Orthogonal CAD Bus Router + SAE/DIN Wire Spec Resolver
  const routedWires = useMemo(
    () =>
      computeOrthogonalWireRoutes({
        wires,
        pins,
        pinCoordsMap,
        ecuRightX: SCHEMATIC_LAYOUT.ECU_RIGHT_X,
        canvasWidth: CANVAS_W,
        canvasHeight: CANVAS_H,
      }),
    [wires, pins, pinCoordsMap]
  );

  // Collision-free midpoint coordinates for inline-editable custom wire labels
  const customWireLabelAnchors = useMemo(() => {
    const rawItems = wires
      .filter((wire) => isCustomWireConnection(wire))
      .map((wire) => {
        const route = routedWires[wire.id];
        if (route) {
          return {
            wire,
            x: route.tagAnchor.x,
            y: route.tagAnchor.y + (wire.isCut ? 20 : 0),
          };
        }
        const start = pinCoordsMap[wire.sourcePinId] ?? DEFAULT_PIN_COORD;
        const end = pinCoordsMap[wire.targetPinId] ?? DEFAULT_PIN_COORD;
        return {
          wire,
          x: (start.x + end.x) / 2,
          y: (start.y + end.y) / 2 + (wire.isCut ? 22 : 0),
        };
      });

    const placed: { x: number; y: number }[] = [];
    return rawItems.map((item) => {
      let adjustedY = item.y;
      while (placed.some((p) => Math.abs(p.x - item.x) < 120 && Math.abs(p.y - adjustedY) < 26)) {
        adjustedY += 26;
      }
      adjustedY = Math.max(18, Math.min(670, adjustedY));
      placed.push({ x: item.x, y: adjustedY });
      return { ...item, y: adjustedY };
    });
  }, [wires, pinCoordsMap, routedWires]);

  const handlePinAction = (pinId: string, label: string) => {
    onSelectPin(pinId);
    setActivePinMenuId(activePinMenuId === pinId ? null : pinId);

    if (wireSourcePin) {
      if (wireSourcePin.id !== pinId) {
        let defaultColor = '#ef4444';
        const l = label.toLowerCase();
        if (l.includes('gnd') || l.includes('ground') || l.includes('kl31')) defaultColor = '#78350f';
        else if (l.includes('can')) defaultColor = '#f97316';
        else if (l.includes('sig') || l.includes('vta') || l.includes('signal')) defaultColor = '#22c55e';
        else if (l.includes('5v') || l.includes('vref')) defaultColor = '#eab308';
        else if (l.includes('ign') || l.includes('kl15')) defaultColor = '#a855f7';

        setPendingWire({
          sourceId: wireSourcePin.id,
          sourceLabel: wireSourcePin.label,
          targetId: pinId,
          targetLabel: label,
        });
        setSelectedWireColor(defaultColor);
        setSelectedWireLabel(`${wireSourcePin.label} -> ${label}`);
      }
      setWireSourcePin(null);
      setActivePinMenuId(null);
    }
  };

  // Probe transition animation hooks
  const targetRedCoords = multimeter.redProbe.attachedToPinId
    ? getPinCoords(multimeter.redProbe.attachedToPinId)
    : null;
  const targetBlackCoords = multimeter.blackProbe.attachedToPinId
    ? getPinCoords(multimeter.blackProbe.attachedToPinId)
    : null;

  const redAnimated = useProbeTransitionMotion({
    pinId: multimeter.redProbe.attachedToPinId,
    pinLabel: multimeter.redProbe.attachedLabel,
    targetCoords: targetRedCoords,
    color: 'red',
    originCoords: { x: 15, y: 20 },
  });
  const blackAnimated = useProbeTransitionMotion({
    pinId: multimeter.blackProbe.attachedToPinId,
    pinLabel: multimeter.blackProbe.attachedLabel,
    targetCoords: targetBlackCoords,
    color: 'black',
    originCoords: { x: 15, y: 670 },
  });

  const isSearchActive = topologyQuery.trim().length > 0;
  const topologySearch = useMemo(
    () =>
      evaluateTopologySearch({
        query: topologyQuery,
        pins,
        wires,
        components,
      }),
    [topologyQuery, pins, wires, components]
  );

  // Layer visibility helpers
  const hiddenLayerCount = useMemo(
    () => CAD_LAYER_DEFINITIONS.filter((l) => !visibleLayers[l.key]).length,
    [visibleLayers]
  );

  const handleToggleLayer = (layer: CadCircuitLayerKey) => {
    setVisibleLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const handleIsolateLayer = (layer: CadCircuitLayerKey) => {
    const next = { ...DEFAULT_VISIBLE_LAYERS };
    for (const def of CAD_LAYER_DEFINITIONS) {
      next[def.key] = def.key === layer;
    }
    setVisibleLayers(next);
  };

  const handleShowAllLayers = () => {
    setVisibleLayers({ ...DEFAULT_VISIBLE_LAYERS });
  };

  // Export & Print handlers
  const handleExportSvg = () => {
    const svgMarkup = exportSchematicToSvg({
      pins,
      components,
      wires,
      routes: routedWires,
      nodeVoltages,
      wireCurrentsMa,
      faults,
      themeMode,
      routingMode,
      ecuProfileLabel: ecuProfileLabel || 'Universal 16-Pin Trainer',
      isPowerOn,
      visibleLayers,
    });
    const slug = (ecuProfileLabel || 'ecu-schematic').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerSvgDownload(svgMarkup, `${slug}-${themeMode.toLowerCase()}.svg`);
  };

  const handlePrintSheet = () => {
    const svgMarkup = exportSchematicToSvg({
      pins,
      components,
      wires,
      routes: routedWires,
      nodeVoltages,
      wireCurrentsMa,
      faults,
      themeMode: 'LIGHT_PAPER',
      routingMode,
      ecuProfileLabel: ecuProfileLabel || 'Universal 16-Pin Trainer',
      isPowerOn,
      visibleLayers,
    });
    printSvgViaHiddenFrame(
      svgMarkup,
      `OEM Wiring Schematic — ${ecuProfileLabel || 'AutoElectric Lab PRO'}`
    );
  };

  const activeFaultCount = useMemo(
    () => faults.filter((f) => f.faultType !== 'NONE').length,
    [faults]
  );

  const outerSheetW = showGridZones ? SHEET_W : CANVAS_W;
  const outerSheetH = showGridZones ? SHEET_H : CANVAS_H;

  return (
    <div
      ref={workspaceRootRef}
      data-testid="wiring-cad-workspace"
      data-schematic-theme={themeMode}
      data-device-class={deviceClass}
      style={{
        backgroundColor: palette.panelBg,
        borderColor: palette.panelBorderStrong,
        color: palette.textPrimary,
      }}
      className={`${
        isFullscreenStudio
          ? 'fixed inset-1.5 sm:inset-2 z-50 shadow-2xl rounded-lg'
          : 'relative flex-1 min-h-0 min-w-0 rounded-xl'
      } border overflow-hidden flex flex-col select-none`}
    >
      {/* Top OEM CAD Studio Ribbon (Compact single-row primary controls + collapsible Tools popover on narrow screens) */}
      <div
        style={{
          backgroundColor: palette.panelHeaderBg,
          borderColor: palette.panelBorder,
          color: palette.textPrimary,
        }}
        className="relative shrink-0 z-30 min-h-[42px] border-b px-1.5 sm:px-2.5 py-1 flex items-center justify-between gap-1.5"
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 text-[10px] font-mono min-w-0">
          {/* View Mode Switch */}
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
            }}
            className="flex items-center gap-0.5 border rounded-md p-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => setCanvasViewMode('SCHEMATIC')}
              style={{
                backgroundColor:
                  canvasViewMode === 'SCHEMATIC' ? palette.accentCyan : 'transparent',
                color:
                  canvasViewMode === 'SCHEMATIC'
                    ? isLight
                      ? '#ffffff'
                      : '#04101D'
                    : palette.textSecondary,
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-[4px] text-[10px] font-mono font-bold uppercase whitespace-nowrap transition cursor-pointer"
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span>Schematic</span>
            </button>
            <button
              type="button"
              onClick={() => setCanvasViewMode('TOPOLOGY_GRAPH')}
              style={{
                backgroundColor:
                  canvasViewMode === 'TOPOLOGY_GRAPH' ? palette.accentCyan : 'transparent',
                color:
                  canvasViewMode === 'TOPOLOGY_GRAPH'
                    ? isLight
                      ? '#ffffff'
                      : '#04101D'
                    : palette.textSecondary,
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-[4px] text-[10px] font-mono font-bold uppercase whitespace-nowrap transition cursor-pointer"
              title="Interactive Force-Directed Topology Graph"
            >
              <Share2 className="w-3 h-3 shrink-0" />
              <span className="hidden 2xl:inline">Topology Graph</span>
              <span className="2xl:hidden">Topology</span>
            </button>
          </div>

          {/* Theme Mode Toggle (Dark OEM CAD <-> Light Workshop Paper) */}
          <button
            type="button"
            data-testid="schematic-theme-toggle"
            onClick={toggleThemeMode}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorderStrong,
              color: palette.textPrimary,
            }}
            className="flex items-center gap-1 px-2 py-1 border rounded-md text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer shrink-0 hover:opacity-90"
            title="Switch between Dark OEM CAD Blueprint and Light Workshop Paper"
          >
            {isLight ? (
              <>
                <Moon className="w-3 h-3 shrink-0" style={{ color: palette.accentCyan }} />
                <span>Dark CAD</span>
              </>
            ) : (
              <>
                <Sun className="w-3 h-3 shrink-0" style={{ color: palette.accentAmber }} />
                <span>Paper</span>
              </>
            )}
          </button>

          {/* Orthogonal / Curved Wire Routing Toggle (Desktop inline) */}
          {canvasViewMode === 'SCHEMATIC' && !isMobileViewport && (
            <button
              type="button"
              data-testid="schematic-routing-toggle"
              onClick={() =>
                setRoutingMode((m) => (m === 'ORTHOGONAL' ? 'CURVED' : 'ORTHOGONAL'))
              }
              style={{
                backgroundColor: palette.wellBg,
                borderColor:
                  routingMode === 'ORTHOGONAL' ? palette.accentCyan : palette.panelBorder,
                color:
                  routingMode === 'ORTHOGONAL' ? palette.accentCyan : palette.textSecondary,
              }}
              className="hidden lg:flex items-center gap-1 px-2 py-1 border rounded-md text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer shrink-0"
              title="Toggle Orthogonal CAD Bus Routing vs. Curved Harness Routing"
            >
              <GitBranch className="w-3 h-3 shrink-0" />
              <span>{routingMode === 'ORTHOGONAL' ? 'Ortho Bus' : 'Curved'}</span>
            </button>
          )}

          {/* Topology / Net Search (Desktop/Tablet inline, inside Tools drawer on Mobile) */}
          {!isMobileViewport && (
            <div
              style={{
                backgroundColor: palette.wellBg,
                borderColor: palette.panelBorder,
              }}
              className="relative hidden md:flex items-center border rounded-md px-2 py-1 shrink-0 overflow-hidden"
            >
              <Search className="w-3 h-3 shrink-0 mr-1.5" style={{ color: palette.textMuted }} />
              <input
                type="text"
                value={topologyQuery}
                onChange={(e) => setTopologyQuery(e.target.value)}
                placeholder="Search pins / nets..."
                aria-label="Search harness topology"
                style={{ color: palette.textPrimary }}
                className="w-24 xl:w-28 2xl:w-36 min-w-0 bg-transparent text-[10.5px] font-mono focus:outline-none"
              />
              {isSearchActive && (
                <>
                  <span
                    className="text-[9.5px] font-bold tabular-nums px-1 shrink-0"
                    style={{ color: palette.accentAmber }}
                  >
                    {topologySearch.totalMatches}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTopologyQuery('')}
                    style={{ color: palette.textMuted }}
                    className="cursor-pointer"
                    aria-label="Clear topology search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          )}

          {wireSourcePin && (
            <div
              className="flex items-center gap-1.5 font-semibold truncate"
              style={{ color: palette.accentAmber }}
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Connect &ldquo;{wireSourcePin.label}&rdquo; &rarr; Tap target
              </span>
              <button
                type="button"
                onClick={() => setWireSourcePin(null)}
                style={{ color: palette.textSecondary }}
                className="text-[10px] underline ml-1 shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {(redAnimated.isMoving || blackAnimated.isMoving) && (
            <div
              style={{
                backgroundColor: palette.wellBg,
                borderColor: palette.panelBorderStrong,
              }}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border text-[10px] font-mono shrink-0"
              aria-live="polite"
            >
              <span
                className="font-bold"
                style={{
                  color: redAnimated.isMoving ? palette.accentCrimson : palette.textPrimary,
                }}
              >
                {redAnimated.isMoving
                  ? `RED: ${formatProbeMoveBadge(redAnimated.fromLabel, redAnimated.toLabel)}`
                  : `COM: ${formatProbeMoveBadge(blackAnimated.fromLabel, blackAnimated.toLabel)}`}
              </span>
            </div>
          )}
        </div>

        {/* Right CAD Studio Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {canvasViewMode === 'SCHEMATIC' && (
            <div
              style={{
                backgroundColor: palette.wellBg,
                borderColor: palette.panelBorder,
              }}
              className="flex items-center gap-0.5 border p-0.5 rounded-md"
            >
              <button
                type="button"
                onClick={toggleLayerRail}
                aria-expanded={isLayerRailOpen}
                style={{
                  backgroundColor: isLayerRailOpen ? palette.panelHeaderBg : 'transparent',
                  color: isLayerRailOpen ? palette.accentCyan : palette.textSecondary,
                }}
                className="flex items-center gap-1 px-1.5 py-1 rounded-[4px] text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer"
                title="Toggle Circuit Layers & Corridor Filter Rail"
              >
                <Layers className="w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0" />
                <span className="hidden sm:inline">Layers</span>
                {hiddenLayerCount > 0 && (
                  <span style={{ color: palette.accentAmber }} className="tabular-nums">
                    ({CAD_LAYER_DEFINITIONS.length - hiddenLayerCount})
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={toggleInspectorRail}
                aria-expanded={isInspectorRailOpen}
                style={{
                  backgroundColor: isInspectorRailOpen ? palette.panelHeaderBg : 'transparent',
                  color: isInspectorRailOpen ? palette.accentAmber : palette.textSecondary,
                }}
                className="flex items-center gap-1 px-1.5 py-1 rounded-[4px] text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer"
                title="Toggle Live Electrical Inspector Rail"
              >
                <Sliders className="w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0" />
                <span className="hidden sm:inline">Inspect</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMinimap((prev) => !prev)}
                style={{
                  backgroundColor: showMinimap ? palette.panelHeaderBg : 'transparent',
                  color: showMinimap ? palette.accentCyan : palette.textSecondary,
                }}
                className="hidden lg:flex p-1 rounded-[4px] cursor-pointer"
                title="Toggle Viewport Minimap"
                aria-label="Toggle viewport minimap"
              >
                <MapIcon className="w-3.5 h-3.5" />
              </button>

              {onUpdateComponentPosition && (
                <button
                  type="button"
                  data-testid="schematic-auto-align-btn"
                  onClick={handleAutoAlignComponents}
                  style={{ color: palette.textSecondary }}
                  className="hidden xl:flex items-center gap-1 px-1.5 py-1 rounded-[4px] text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer hover:opacity-85"
                  title="Snap all components to aligned zero-overlap CAD columns"
                >
                  <LayoutGrid className="w-3 h-3 shrink-0" />
                  <span>Align</span>
                </button>
              )}
            </div>
          )}

          {/* Wire Map & Parts Library (Desktop inline) */}
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
            }}
            className="hidden lg:flex items-center gap-0.5 border p-0.5 rounded-md"
          >
            <button
              type="button"
              onClick={() => setIsWireOverviewOpen((prev) => !prev)}
              aria-expanded={isWireOverviewOpen}
              style={{
                backgroundColor: isWireOverviewOpen ? palette.panelHeaderBg : 'transparent',
                color: isWireOverviewOpen ? palette.accentAmber : palette.textPrimary,
              }}
              className="flex items-center gap-1 px-1.5 py-1 rounded-[4px] text-[10px] font-mono font-bold whitespace-nowrap transition cursor-pointer"
              title="Open Searchable Wire Overview Map Panel"
            >
              <LabDrawerIcon name="split-drawer" size={24} className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Wire Map</span>
              <span className="2xl:hidden">Wires</span>
              <span
                className="text-[10px] font-bold tabular-nums"
                style={{ color: palette.accentEmerald }}
              >
                ({wires.filter((w) => !w.isCut).length})
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsLibraryOpen((prev) => !prev)}
              style={{
                backgroundColor: isLibraryOpen ? palette.panelHeaderBg : 'transparent',
                color: isLibraryOpen ? palette.accentAmber : palette.textPrimary,
              }}
              className="flex items-center gap-1 px-1.5 py-1 rounded-[4px] text-[10px] font-mono font-bold whitespace-nowrap transition cursor-pointer"
              title="Open Searchable Bench Component Library"
            >
              <LabDrawerIcon name="multi-comp" size={24} className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Bench Library</span>
              <span className="2xl:hidden">Parts</span>
              {components.filter((c) => c.isAuxiliary).length > 0 && (
                <span
                  className="text-[10px] font-bold tabular-nums"
                  style={{ color: palette.accentAmber }}
                >
                  ({components.filter((c) => c.isAuxiliary).length})
                </span>
              )}
            </button>
          </div>

          {/* Export SVG & Print Sheet (Desktop inline) */}
          {canvasViewMode === 'SCHEMATIC' && (
            <div
              style={{
                backgroundColor: palette.wellBg,
                borderColor: palette.panelBorder,
              }}
              className="hidden xl:flex items-center gap-0.5 border p-0.5 rounded-md"
            >
              <button
                type="button"
                data-testid="schematic-export-svg-btn"
                onClick={handleExportSvg}
                style={{ color: palette.textSecondary }}
                className="flex items-center gap-1 px-1.5 py-1 rounded-[4px] text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer hover:opacity-85"
                title="Download Clean Vector SVG Schematic"
              >
                <Download className="w-3 h-3 shrink-0" />
                <span>SVG</span>
              </button>
              <button
                type="button"
                data-testid="schematic-print-btn"
                onClick={handlePrintSheet}
                style={{ color: palette.textSecondary }}
                className="p-1 rounded-[4px] cursor-pointer hover:opacity-85"
                title="Print Light Workshop Paper Service Sheet"
                aria-label="Print wiring diagram service sheet"
              >
                <Printer className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Zoom / Fit / Reset / Fullscreen Studio */}
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
              color: palette.textPrimary,
            }}
            className="flex items-center gap-0.5 border p-0.5 rounded-md"
          >
            <button
              type="button"
              onClick={() => handleManualZoomDelta(-0.1)}
              style={{ color: palette.textSecondary }}
              className="hidden sm:flex p-1 rounded-[4px] cursor-pointer hover:opacity-80"
              title="Zoom Out"
              aria-label="Zoom out harness schematic"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="hidden md:inline text-[10px] font-mono px-1 tabular-nums min-w-[34px] text-center">
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              type="button"
              onClick={() => handleManualZoomDelta(0.1)}
              style={{ color: palette.textSecondary }}
              className="hidden sm:flex p-1 rounded-[4px] cursor-pointer hover:opacity-80"
              title="Zoom In"
              aria-label="Zoom in harness schematic"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitCanvas}
              style={{
                backgroundColor: palette.panelHeaderBg,
                borderColor: palette.panelBorder,
                color: palette.accentCyan,
              }}
              className="px-1.5 py-0.5 text-[10px] font-mono font-bold border rounded-[4px] cursor-pointer whitespace-nowrap"
              title="Auto-Fit Full Harness to Stage"
            >
              Fit
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              style={{ color: palette.textSecondary }}
              className="hidden md:flex p-1 rounded-[4px] cursor-pointer hover:opacity-80"
              title="Reset View 100%"
              aria-label="Reset zoom to 100 percent"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {/* Compact Collapsible CAD Tools Drawer Button for Mobile/Tablet/Compact Laptop */}
            <button
              type="button"
              data-testid="schematic-tools-overflow-btn"
              onClick={() => setIsToolsMenuOpen((prev) => !prev)}
              aria-expanded={isToolsMenuOpen}
              style={{
                backgroundColor: isToolsMenuOpen ? palette.panelHeaderBg : 'transparent',
                color: isToolsMenuOpen ? palette.accentAmber : palette.textSecondary,
              }}
              className="xl:hidden p-1 rounded-[4px] cursor-pointer hover:opacity-85"
              title="More CAD Tools (Search, Routing, Align, Export, Print)"
              aria-label="Open CAD tools menu"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              data-testid="schematic-fullscreen-toggle"
              onClick={() => {
                if (!isFullView && !isFullscreenStudio && onOpenFullView) {
                  onOpenFullView();
                } else {
                  setIsFullscreenStudio((prev) => !prev);
                }
              }}
              style={{
                backgroundColor: isFullscreenStudio ? palette.panelHeaderBg : 'transparent',
                color: isFullscreenStudio ? palette.accentAmber : palette.accentCyan,
              }}
              className="p-1 rounded-[4px] cursor-pointer hover:opacity-85 ml-0.5"
              title={
                isFullscreenStudio
                  ? 'Exit Fullscreen CAD Studio (Esc)'
                  : !isFullView && onOpenFullView
                  ? 'Open Full View Wiring Diagram CAD Studio'
                  : 'Expand to Fullscreen CAD Studio'
              }
              aria-label={isFullscreenStudio ? 'Exit Fullscreen CAD Studio' : 'Open Full View CAD Studio'}
            >
              {isFullscreenStudio ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Compact CAD Tools Drawer (for Mobile / Tablet / Compact Laptop) */}
        {isToolsMenuOpen && (
          <div
            data-testid="schematic-tools-popover"
            style={{
              backgroundColor: palette.panelBg,
              borderColor: palette.panelBorderStrong,
              color: palette.textPrimary,
            }}
            className="xl:hidden absolute right-2 top-full mt-1 z-50 w-[268px] max-w-[calc(100vw-16px)] border rounded-md p-2.5 shadow-2xl flex flex-col gap-2 font-mono text-[10.5px]"
          >
            <div className="flex items-center justify-between border-b pb-1.5" style={{ borderColor: palette.panelBorder }}>
              <span className="font-bold uppercase tracking-wider text-[10px]">CAD Studio Tools</span>
              <button
                type="button"
                onClick={() => setIsToolsMenuOpen(false)}
                className="p-1 cursor-pointer"
                style={{ color: palette.textMuted }}
                aria-label="Close CAD tools menu"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Search Input inside Tools Drawer for Mobile */}
            <div
              style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
              className="flex items-center border rounded-[3px] px-2 py-1.5"
            >
              <Search className="w-3.5 h-3.5 mr-1.5 shrink-0" style={{ color: palette.textMuted }} />
              <input
                type="text"
                value={topologyQuery}
                onChange={(e) => setTopologyQuery(e.target.value)}
                placeholder="Search pins, wires, sensors..."
                className="flex-1 min-w-0 bg-transparent text-[11px] focus:outline-none"
                style={{ color: palette.textPrimary }}
              />
              {topologyQuery && (
                <button
                  type="button"
                  onClick={() => setTopologyQuery('')}
                  className="p-0.5 cursor-pointer"
                  style={{ color: palette.textMuted }}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Zoom Controls */}
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() => handleManualZoomDelta(-0.1)}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                className="py-1.5 border rounded-[3px] flex items-center justify-center cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitCanvas}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.accentCyan, color: palette.accentCyan }}
                className="py-1.5 border rounded-[3px] font-bold text-[10px] cursor-pointer"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                className="py-1.5 border rounded-[3px] font-bold text-[10px] tabular-nums cursor-pointer"
              >
                100%
              </button>
              <button
                type="button"
                onClick={() => handleManualZoomDelta(0.1)}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                className="py-1.5 border rounded-[3px] flex items-center justify-center cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {canvasViewMode === 'SCHEMATIC' && (
                <button
                  type="button"
                  onClick={() => setRoutingMode((m) => (m === 'ORTHOGONAL' ? 'CURVED' : 'ORTHOGONAL'))}
                  style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder, color: palette.accentCyan }}
                  className="px-2 py-1.5 border rounded-[3px] flex items-center gap-1.5 font-bold cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5 shrink-0" />
                  <span>{routingMode === 'ORTHOGONAL' ? 'Ortho Bus' : 'Curved'}</span>
                </button>
              )}
              {onUpdateComponentPosition && (
                <button
                  type="button"
                  onClick={() => {
                    handleAutoAlignComponents();
                    setIsToolsMenuOpen(false);
                  }}
                  style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                  className="px-2 py-1.5 border rounded-[3px] flex items-center gap-1.5 font-bold cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                  <span>Auto-Align</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsWireOverviewOpen((v) => !v);
                  setIsToolsMenuOpen(false);
                }}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                className="px-2 py-1.5 border rounded-[3px] flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <span>Wire Map ({wires.filter((w) => !w.isCut).length})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLibraryOpen((v) => !v);
                  setIsToolsMenuOpen(false);
                }}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                className="px-2 py-1.5 border rounded-[3px] flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <span>Parts Library</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMinimap((v) => !v);
                  setIsToolsMenuOpen(false);
                }}
                style={{ backgroundColor: palette.wellBg, borderColor: showMinimap ? palette.accentCyan : palette.panelBorder }}
                className="px-2 py-1.5 border rounded-[3px] flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <MapIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Minimap</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleExportSvg();
                  setIsToolsMenuOpen(false);
                }}
                style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
                className="px-2 py-1.5 border rounded-[3px] flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Export SVG</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                handlePrintSheet();
                setIsToolsMenuOpen(false);
              }}
              style={{ backgroundColor: palette.panelHeaderBg, borderColor: palette.panelBorderStrong }}
              className="w-full px-2 py-1.5 border rounded-[3px] flex items-center justify-center gap-1.5 font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Print Service Sheet</span>
            </button>
          </div>
        )}
      </div>

      {/* 3D-Synced Connection Tag Bar */}
      {selectedPinId && (() => {
        const tag = formatStandardConnectionTag(selectedPinId, pins);
        return (
          <div
            data-testid="wiring-standard-connection-tag"
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
            }}
            className="flex items-center justify-between gap-2 px-3 py-1 border-b text-[10px] font-mono shrink-0"
            title="Standardized EFI Connection Tag (Synced with 3D Digital Twin)"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="text-[9px] uppercase tracking-wider shrink-0"
                style={{ color: palette.textMuted }}
              >
                3D-Synced Pin Tag
              </span>
              <span
                className="font-semibold truncate"
                style={{ color: palette.accentCyan }}
              >
                {tag.formattedTag}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span
                className="text-[9px] hidden sm:inline"
                style={{ color: palette.accentAmber }}
              >
                {tag.corridor.replace(/_/g, ' ')}
              </span>
              {studioActive && (
                <span className="text-[9px] hidden md:inline" style={{ color: palette.textMuted }}>
                  Shift+Drag: Pan · Ctrl+Wheel: Zoom
                </span>
              )}
            </div>
          </div>
        );
      })()}

      {canvasViewMode === 'TOPOLOGY_GRAPH' ? (
        <div className="flex-1 min-h-0 min-w-0 p-1.5 sm:p-2 flex flex-col">
          <VisualTopologyGraph
            pins={pins}
            components={components}
            wires={wires}
            nodeVoltages={nodeVoltages}
            wireCurrentsMa={wireCurrentsMa}
            faults={faults}
            isPowerOn={isPowerOn}
            onToggleCutWire={onToggleCutWire}
            onRemoveWire={onDeleteWire}
            onAttachProbe={onAttachProbe}
            onSelectPin={onSelectPin}
            onStartWireFromPin={(p) => setWireSourcePin(p)}
            multimeter={multimeter}
            selectedPinId={selectedPinId}
            searchQuery={topologyQuery}
            onSearchQueryChange={setTopologyQuery}
            expanded={isTopologyExpanded}
            onToggleExpanded={() => setIsTopologyExpanded((prev) => !prev)}
          />
        </div>
      ) : (
        /* Full CAD Studio Adaptive Body: Docked 3-Col (Desktop) / Slide-Over Drawers (Tablet) / Bottom Sheets (Mobile) */
        <div className="flex-1 min-h-0 min-w-0 flex overflow-hidden relative">
          {isLayerRailOpen && (
            <SchematicLayerRail
              palette={palette}
              visibleLayers={visibleLayers}
              onToggleLayer={handleToggleLayer}
              onIsolateLayer={handleIsolateLayer}
              onShowAllLayers={handleShowAllLayers}
              showCurrentFlow={showCurrentFlow}
              onToggleCurrentFlow={() => setShowCurrentFlow((v) => !v)}
              showGridZones={showGridZones}
              onToggleGridZones={() => setShowGridZones((v) => !v)}
              tagDensity={tagDensity}
              onChangeTagDensity={setTagDensity}
              wires={wires}
              routes={routedWires}
              faults={faults}
              presentation={railPresentation}
              onClose={() => setIsLayerRailOpen(false)}
            />
          )}

          {/* Main Centered Drafting Viewport with Touch Pinch-Zoom & Pan */}
          <div className="relative flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
            <div
              ref={canvasContainerRef}
              onScroll={syncMinimapViewport}
              onWheel={handleStageWheel}
              onPointerDown={handleStagePointerDown}
              onTouchStart={handleStageTouchStart}
              onTouchMove={handleStageTouchMove}
              onTouchEnd={handleStageTouchEnd}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              style={{ backgroundColor: palette.stageBg }}
              className={`flex-1 min-h-0 overflow-auto touch-pan-x touch-pan-y ${
                isPanning ? 'cursor-grabbing' : 'cursor-crosshair'
              }`}
            >
              <div className="min-w-full min-h-full flex items-center justify-center p-1.5 sm:p-2.5">
                <div
                  style={{
                    width: `${Math.round(outerSheetW * zoomLevel)}px`,
                    height: `${Math.round(outerSheetH * zoomLevel)}px`,
                  }}
                  className="relative shrink-0"
                >
                  <div
                    style={{
                      transform: `scale(${zoomLevel})`,
                      transformOrigin: 'top left',
                      width: `${outerSheetW}px`,
                      height: `${outerSheetH}px`,
                      backgroundColor: showGridZones ? palette.frameBg : palette.sheetBg,
                      border: `1px solid ${palette.sheetBorder}`,
                    }}
                    className="relative transition-transform duration-100 shadow-lg"
                  >
                  {/* DIN/IEC Alphanumeric Sheet Border (1-8 / A-F) */}
                  {showGridZones && (
                    <svg
                      className="absolute inset-0 pointer-events-none z-0"
                      width={SHEET_W}
                      height={SHEET_H}
                      viewBox={`0 0 ${SHEET_W} ${SHEET_H}`}
                    >
                      <rect
                        x={FRAME_PAD}
                        y={FRAME_PAD}
                        width={CANVAS_W}
                        height={CANVAS_H}
                        fill={palette.sheetBg}
                        stroke={palette.sheetBorder}
                        strokeWidth="1.2"
                      />
                      {Array.from({ length: 8 }).map((_, c) => {
                        const cx = FRAME_PAD + ((c + 0.5) * CANVAS_W) / 8;
                        const divX = FRAME_PAD + (c * CANVAS_W) / 8;
                        return (
                          <g key={`col-${c}`}>
                            {c > 0 && (
                              <>
                                <line x1={divX} y1={0} x2={divX} y2={FRAME_PAD} stroke={palette.sheetBorder} strokeWidth="0.7" />
                                <line x1={divX} y1={SHEET_H - FRAME_PAD} x2={divX} y2={SHEET_H} stroke={palette.sheetBorder} strokeWidth="0.7" />
                              </>
                            )}
                            <text
                              x={cx}
                              y={15}
                              fill={palette.frameText}
                              fontSize="9.5"
                              fontFamily="monospace"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              {c + 1}
                            </text>
                            <text
                              x={cx}
                              y={SHEET_H - 8}
                              fill={palette.frameText}
                              fontSize="9.5"
                              fontFamily="monospace"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              {c + 1}
                            </text>
                          </g>
                        );
                      })}
                      {Array.from({ length: 6 }).map((_, r) => {
                        const cy = FRAME_PAD + ((r + 0.5) * CANVAS_H) / 6 + 3;
                        const divY = FRAME_PAD + (r * CANVAS_H) / 6;
                        const letter = String.fromCharCode(65 + r);
                        return (
                          <g key={`row-${r}`}>
                            {r > 0 && (
                              <>
                                <line x1={0} y1={divY} x2={FRAME_PAD} y2={divY} stroke={palette.sheetBorder} strokeWidth="0.7" />
                                <line x1={SHEET_W - FRAME_PAD} y1={divY} x2={SHEET_W} y2={divY} stroke={palette.sheetBorder} strokeWidth="0.7" />
                              </>
                            )}
                            <text
                              x={12}
                              y={cy}
                              fill={palette.frameText}
                              fontSize="9.5"
                              fontFamily="monospace"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              {letter}
                            </text>
                            <text
                              x={SHEET_W - 12}
                              y={cy}
                              fill={palette.frameText}
                              fontSize="9.5"
                              fontFamily="monospace"
                              fontWeight="bold"
                              textAnchor="middle"
                            >
                              {letter}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  )}

                  {/* Inner 1140x740 Active Coordinate Workspace */}
                  <div
                    ref={innerStageRef}
                    style={{
                      position: 'absolute',
                      left: `${showGridZones ? FRAME_PAD : 0}px`,
                      top: `${showGridZones ? FRAME_PAD : 0}px`,
                      width: `${CANVAS_W}px`,
                      height: `${CANVAS_H}px`,
                    }}
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const cx = Math.max(0, Math.min(CANVAS_W, Math.round((e.clientX - rect.left) / zoomLevel)));
                      const cy = Math.max(0, Math.min(CANVAS_H, Math.round((e.clientY - rect.top) / zoomLevel)));
                      setCursorCoord({ x: cx, y: cy, zone: computeZoneCoordinate(cx, cy, CANVAS_W, CANVAS_H) });
                    }}
                    onMouseLeave={() => setCursorCoord(null)}
                  >
                    {/* SVG Schematic Drafting & Wire Layer */}
                    <svg
                      width={CANVAS_W}
                      height={CANVAS_H}
                      viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
                      className="absolute inset-0 pointer-events-auto z-10 overflow-visible"
                    >
                      <defs>
                        <pattern id={`cadGridMinor-${themeMode}`} width="14" height="14" patternUnits="userSpaceOnUse">
                          <path d="M 14 0 L 0 0 0 14" fill="none" stroke={palette.gridMinor} strokeWidth="0.55" />
                        </pattern>
                        <pattern id={`cadGridMajor-${themeMode}`} width="56" height="56" patternUnits="userSpaceOnUse">
                          <rect width="56" height="56" fill={`url(#cadGridMinor-${themeMode})`} />
                          <path d="M 56 0 L 0 0 0 56" fill="none" stroke={palette.gridMajor} strokeWidth="0.85" />
                          <circle cx="0" cy="0" r="1.1" fill={palette.gridDot} />
                        </pattern>
                      </defs>
                      <rect width="100%" height="100%" fill={`url(#cadGridMajor-${themeMode})`} />

                      {/* Automotive Harness Conductors (Orthogonal Bus or Curved) */}
                      {wires.map((wire) => {
                        const route = routedWires[wire.id];
                        if (!route) return null;
                        if (!visibleLayers[route.spec.layerKey]) return null;

                        const start = getPinCoords(wire.sourcePinId);
                        const end = getPinCoords(wire.targetPinId);
                        const pathD =
                          routingMode === 'ORTHOGONAL' ? route.orthogonalPathD : route.curvedPathD;

                        const isHovered =
                          hoveredWireId === wire.id ||
                          focusedOverviewWireId === wire.id ||
                          selectedWireId === wire.id;
                        const isSearchMatch =
                          !isSearchActive || topologySearch.matchingWireIds.has(wire.id);

                        const srcVolt = nodeVoltages[wire.sourcePinId] ?? 0;
                        const tgtVolt = nodeVoltages[wire.targetPinId] ?? 0;
                        const avgVolt = (srcVolt + tgtVolt) / 2;
                        const currentMa = Math.abs(wireCurrentsMa[wire.id] ?? 0);
                        const isEnergized = isPowerOn && !wire.isCut && avgVolt > 0.4;
                        const isCustom = route.spec.isCustom;

                        const showSpecTag =
                          !isCustom &&
                          (wire.isCut ||
                            isHovered ||
                            tagDensity === 'FULL' ||
                            tagDensity === 'COMPACT');

                        const tagText = wire.isCut
                          ? `${route.spec.circuitCode} · OPEN`
                          : tagDensity === 'FULL' || isHovered
                          ? `${route.spec.circuitCode} ${route.spec.specCompact} · ${avgVolt.toFixed(1)}V${currentMa >= 1 ? ` ${currentMa.toFixed(0)}mA` : ''}`
                          : `${route.spec.circuitCode} · ${avgVolt.toFixed(1)}V`;

                        const tagWidth = Math.max(66, Math.round(tagText.length * 5.2 + 16));

                        return (
                          <g
                            key={wire.id}
                            className="cursor-pointer group"
                            onMouseEnter={() => setHoveredWireId(wire.id)}
                            onMouseLeave={() => setHoveredWireId(null)}
                            opacity={isSearchMatch ? 1 : 0.16}
                          >
                            {/* Broad invisible click target */}
                            <path
                              d={pathD}
                              fill="none"
                              stroke="transparent"
                              strokeWidth="15"
                              onClick={() => {
                                setSelectedWireId(wire.id);
                                onToggleCutWire(wire.id);
                              }}
                            />

                            {/* Outer contrast insulation casing */}
                            <path
                              d={pathD}
                              fill="none"
                              stroke={isHovered ? palette.accentAmber : palette.wireCasingStroke}
                              strokeWidth={isHovered ? '6.2' : '4.8'}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              opacity={wire.isCut ? 0.32 : isLight ? 0.88 : 0.9}
                            />

                            {/* Primary SAE insulation jacket */}
                            <path
                              d={pathD}
                              fill="none"
                              stroke={wire.isCut ? palette.wireCutStroke : route.spec.primaryColorHex}
                              strokeWidth={isHovered ? '3.4' : '2.7'}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeDasharray={wire.isCut ? '6,6' : undefined}
                            />

                            {/* Secondary tracer stripe / twisted-pair CAN hatching */}
                            {!wire.isCut && route.spec.tracerColorHex && (
                              <path
                                d={pathD}
                                fill="none"
                                stroke={route.spec.tracerColorHex}
                                strokeWidth={route.spec.isTwistedPair ? '1.4' : '1.1'}
                                strokeDasharray={route.spec.isTwistedPair ? '3,5' : '5,9'}
                                opacity="0.9"
                                className="pointer-events-none"
                              />
                            )}

                            {/* Controlled directional current flow stream (velocity scales with live MNA current) */}
                            {(() => {
                              const baseDur = computeWireFlowDurationSec(
                                currentMa,
                                isEnergized,
                                wire.isCut,
                                effectsMode
                              );
                              if (!showCurrentFlow || baseDur === null) return null;
                              const adjDur = Math.max(0.24, baseDur / Math.max(0.25, simulationSpeed));
                              return (
                                <path
                                  d={pathD}
                                  fill="none"
                                  stroke={isLight ? '#0f172a' : '#ffffff'}
                                  strokeWidth="1.4"
                                  strokeDasharray="4,22"
                                  className="animate-electron-flow pointer-events-none motion-reduce:animate-none"
                                  style={{
                                    animationDuration: `${adjDur.toFixed(2)}s`,
                                  }}
                                  opacity={isLight ? 0.55 : 0.88}
                                />
                              );
                            })()}

                            {/* Machined Terminal Crimp Lugs */}
                            <circle
                              cx={start.x}
                              cy={start.y}
                              r="3.8"
                              fill={wire.isCut ? palette.wireCutStroke : route.spec.primaryColorHex}
                              stroke={palette.wireCasingStroke}
                              strokeWidth="1.2"
                            />
                            <circle
                              cx={end.x}
                              cy={end.y}
                              r="3.8"
                              fill={wire.isCut ? palette.wireCutStroke : route.spec.primaryColorHex}
                              stroke={palette.wireCasingStroke}
                              strokeWidth="1.2"
                            />

                            {/* Cut Wire Break Marker */}
                            {wire.isCut && (
                              <g
                                transform={`translate(${route.cutBadgeAnchor.x}, ${route.cutBadgeAnchor.y})`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedWireId(wire.id);
                                  onToggleCutWire(wire.id);
                                }}
                              >
                                <circle
                                  r="10.5"
                                  fill={palette.accentCrimson}
                                  stroke={palette.sheetBg}
                                  strokeWidth="1.5"
                                />
                                <Scissors className="w-3 h-3 text-white -translate-x-[6px] -translate-y-[6px]" />
                              </g>
                            )}

                            {/* Collision-Resolved On-Wire CAD Spec & Telemetry Flag */}
                            {showSpecTag && (
                              <g
                                transform={`translate(${route.tagAnchor.x}, ${route.tagAnchor.y})`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedWireId(wire.id);
                                  setIsInspectorRailOpen(true);
                                }}
                                className="cursor-pointer"
                              >
                                <rect
                                  x={-tagWidth / 2}
                                  y="-8.5"
                                  width={tagWidth}
                                  height="17"
                                  rx="2"
                                  fill={palette.tagBg}
                                  stroke={
                                    wire.isCut
                                      ? palette.accentCrimson
                                      : isHovered
                                      ? palette.accentAmber
                                      : palette.tagBorder
                                  }
                                  strokeWidth={isHovered ? '1.3' : '0.85'}
                                />
                                <rect
                                  x={-tagWidth / 2 + 2.5}
                                  y="-5.5"
                                  width="4"
                                  height="11"
                                  rx="1"
                                  fill={wire.isCut ? palette.accentCrimson : route.spec.primaryColorHex}
                                />
                                <text
                                  x="3"
                                  y="3"
                                  fill={wire.isCut ? palette.accentCrimson : palette.tagText}
                                  fontSize="8.2"
                                  fontFamily="monospace"
                                  fontWeight="bold"
                                  textAnchor="middle"
                                >
                                  {tagText}
                                </text>
                              </g>
                            )}

                            {/* Action Hint Tooltip on Hover */}
                            {isHovered && editingWireId !== wire.id && (
                              <g
                                transform={`translate(${route.tagAnchor.x}, ${Math.max(22, route.tagAnchor.y - 22)})`}
                                className="pointer-events-none"
                              >
                                <rect
                                  x="-96"
                                  y="-11"
                                  width="192"
                                  height="21"
                                  rx="2"
                                  fill={palette.panelHeaderBg}
                                  stroke={palette.accentAmber}
                                  strokeWidth="1.1"
                                />
                                <text
                                  x="0"
                                  y="3"
                                  fill={palette.textPrimary}
                                  fontSize="8.8"
                                  fontFamily="monospace"
                                  fontWeight="bold"
                                  textAnchor="middle"
                                >
                                  {wire.isCut
                                    ? 'Click Wire: Repair · Tag: Inspect'
                                    : 'Click Wire: Cut Open · Tag: Inspect'}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}

                      {/* Concentric Probe-Lock Confirmation Ripples at Active DMM Terminals */}
                      {effectsMode !== 'reduced' && (
                        <g className="pointer-events-none">
                          {multimeter.redProbe.attachedToPinId &&
                            pinCoordsMap[multimeter.redProbe.attachedToPinId] && (
                              <circle
                                key={`red-lock-${multimeter.redProbe.attachedToPinId}`}
                                cx={pinCoordsMap[multimeter.redProbe.attachedToPinId].x}
                                cy={pinCoordsMap[multimeter.redProbe.attachedToPinId].y}
                                r="7"
                                fill="none"
                                stroke="#f43f5e"
                                strokeWidth="1.8"
                                className="oem-probe-lock-ripple"
                              />
                            )}
                          {multimeter.blackProbe.attachedToPinId &&
                            pinCoordsMap[multimeter.blackProbe.attachedToPinId] && (
                              <circle
                                key={`black-lock-${multimeter.blackProbe.attachedToPinId}`}
                                cx={pinCoordsMap[multimeter.blackProbe.attachedToPinId].x}
                                cy={pinCoordsMap[multimeter.blackProbe.attachedToPinId].y}
                                r="7"
                                fill="none"
                                stroke="#19c8f5"
                                strokeWidth="1.8"
                                className="oem-probe-lock-ripple"
                              />
                            )}
                        </g>
                      )}

                      {/* Bottom-Right OEM Engineering Title Block */}
                      {showGridZones && (
                        <g
                          transform={`translate(${CANVAS_W - SCHEMATIC_LAYOUT.TITLE_BLOCK_W - SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN}, ${CANVAS_H - SCHEMATIC_LAYOUT.TITLE_BLOCK_H - SCHEMATIC_LAYOUT.TITLE_BLOCK_MARGIN})`}
                          className="pointer-events-none"
                        >
                          <rect
                            x="0"
                            y="0"
                            width={SCHEMATIC_LAYOUT.TITLE_BLOCK_W}
                            height={SCHEMATIC_LAYOUT.TITLE_BLOCK_H}
                            fill={palette.titleBlockBg}
                            stroke={palette.titleBlockBorder}
                            strokeWidth="1.2"
                          />
                          <line
                            x1="0"
                            y1="20"
                            x2={SCHEMATIC_LAYOUT.TITLE_BLOCK_W}
                            y2="20"
                            stroke={palette.titleBlockBorder}
                            strokeWidth="0.8"
                          />
                          <line
                            x1="172"
                            y1="20"
                            x2="172"
                            y2={SCHEMATIC_LAYOUT.TITLE_BLOCK_H}
                            stroke={palette.titleBlockBorder}
                            strokeWidth="0.8"
                          />
                          <text
                            x="7"
                            y="13"
                            fill={palette.textPrimary}
                            fontSize="8.8"
                            fontFamily="monospace"
                            fontWeight="bold"
                          >
                            AUTOELECTRIC LAB PRO · OEM CAD SCHEMATIC
                          </text>
                          <text
                            x="7"
                            y="33"
                            fill={palette.textSecondary}
                            fontSize="8.2"
                            fontFamily="monospace"
                          >
                            ECU: {(ecuProfileLabel || 'Universal 16-Pin').slice(0, 24)}
                          </text>
                          <text
                            x="7"
                            y="46"
                            fill={palette.textMuted}
                            fontSize="7.6"
                            fontFamily="monospace"
                          >
                            STD: SAE J1128 / IEC 60617
                          </text>
                          <text
                            x="175"
                            y="33"
                            fill={isPowerOn ? palette.accentEmerald : palette.textMuted}
                            fontSize="8.2"
                            fontFamily="monospace"
                            fontWeight="bold"
                          >
                            BUS: {isPowerOn ? 'ENERGIZED' : 'STANDBY'}
                          </text>
                          <text
                            x="175"
                            y="46"
                            fill={activeFaultCount > 0 ? palette.accentCrimson : palette.textMuted}
                            fontSize="7.6"
                            fontFamily="monospace"
                            fontWeight={activeFaultCount > 0 ? 'bold' : 'normal'}
                          >
                            WIRES: {wires.length} · FLT: {activeFaultCount}
                          </text>
                        </g>
                      )}

                      {/* Animated Virtual Multimeter Probe Leads */}
                      <ProbeTransitionOverlay
                        color="red"
                        motionState={redAnimated}
                        leadOrigin={{ x: 15, y: 20 }}
                        instanceId="schematic"
                      />
                      <ProbeTransitionOverlay
                        color="black"
                        motionState={blackAnimated}
                        leadOrigin={{ x: 15, y: 670 }}
                        instanceId="schematic"
                      />
                    </svg>

                    {/* HTML Overlay 1: ECU Module & Breakout Terminal Block */}
                    <div
                      style={{
                        position: 'absolute',
                        top: `${ECU_BOX_Y}px`,
                        left: `${ECU_BOX_X}px`,
                        width: `${ECU_BOX_WIDTH}px`,
                        backgroundColor: palette.panelBg,
                        borderColor: palette.panelBorderStrong,
                        color: palette.textPrimary,
                      }}
                      className="border rounded-[3px] p-3 shadow-lg z-10"
                    >
                      <div
                        style={{ borderColor: palette.panelBorder }}
                        className="h-[36px] flex items-center justify-between border-b pb-2 mb-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="text-[9px] font-mono font-bold px-1 py-0.5 rounded-[2px] border"
                            style={{
                              borderColor: isPowerOn ? palette.accentEmerald : palette.panelBorder,
                              color: isPowerOn ? palette.accentEmerald : palette.textMuted,
                              backgroundColor: palette.wellBg,
                            }}
                          >
                            {isPowerOn ? 'ON' : 'OFF'}
                          </span>
                          <span className="text-xs font-mono font-bold">ECU BREAKOUT</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {onOpenEcuPinouts && (
                            <button
                              type="button"
                              onClick={onOpenEcuPinouts}
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.panelBorderStrong,
                                color: palette.accentCyan,
                              }}
                              className="border text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-[2px] transition cursor-pointer hover:opacity-85"
                              title="Inspect Actual ECU Connector Socket & Pinout Tracking"
                            >
                              Socket View
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1">
                        {pins.map((pin, pinIndex) => {
                          const isSelected = selectedPinId === pin.id;
                          const isWireSource = wireSourcePin?.id === pin.id;
                          const isMenuOpen = activePinMenuId === pin.id;
                          const isPinSearchMatch =
                            !isSearchActive || topologySearch.matchingPinIds.has(pin.id);
                          const v =
                            nodeVoltages[pin.id] !== undefined
                              ? nodeVoltages[pin.id]
                              : pin.nominalVoltage;

                          const isRedProbe = multimeter.redProbe.attachedToPinId === pin.id;
                          const isBlackProbe = multimeter.blackProbe.attachedToPinId === pin.id;

                          const activePinFault = faults.find(
                            (f) => f.pinId === pin.id && f.faultType !== 'NONE'
                          );
                          const activeFaultMeta = activePinFault
                            ? getPinFaultMeta(activePinFault.faultType)
                            : null;
                          const isCriticalFault = activeFaultMeta?.severity === 'critical';

                          const categoryStripe =
                            pin.category === 'power'
                              ? '#ef4444'
                              : pin.category === 'ground'
                              ? '#64748b'
                              : pin.category === 'reference'
                              ? '#eab308'
                              : pin.category === 'communication'
                              ? '#f97316'
                              : pin.category === 'actuator_out'
                              ? '#22c55e'
                              : '#06b6d4';

                          const rowBorderColor = activePinFault
                            ? isCriticalFault
                              ? palette.accentCrimson
                              : palette.accentAmber
                            : isSelected || isWireSource
                            ? palette.accentAmber
                            : isSearchActive && isPinSearchMatch
                            ? palette.accentEmerald
                            : palette.wellBorder;

                          return (
                            <div
                              key={pin.id}
                              className={`group relative h-[32px] transition-opacity ${
                                isPinSearchMatch ? 'opacity-100' : 'opacity-30'
                              }`}
                              onMouseEnter={() => setHoveredEcuPinId(pin.id)}
                              onMouseLeave={() => setHoveredEcuPinId(null)}
                            >
                              <div
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={() => handlePinAction(pin.id, pin.label)}
                                style={{
                                  backgroundColor: activePinFault
                                    ? isLight
                                      ? isCriticalFault
                                        ? '#fff1f2'
                                        : '#fffbeb'
                                      : isCriticalFault
                                      ? 'rgba(136, 19, 55, 0.42)'
                                      : 'rgba(120, 53, 15, 0.38)'
                                    : palette.wellBg,
                                  borderColor: rowBorderColor,
                                  color: palette.textPrimary,
                                }}
                                className={`h-full flex items-center justify-between px-1.5 rounded-[2px] border text-[11px] font-mono cursor-pointer transition ${
                                  isSelected || isWireSource ? 'font-bold ring-1 ring-amber-400' : ''
                                }`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0 truncate">
                                  <span
                                    className="w-1 h-4 rounded-[1px] shrink-0"
                                    style={{ backgroundColor: categoryStripe }}
                                  />
                                  <span
                                    className="text-[10px] font-mono w-4 shrink-0 tabular-nums"
                                    style={{
                                      color: activePinFault
                                        ? isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber
                                        : palette.textMuted,
                                    }}
                                  >
                                    {String(pin.pinNumber).padStart(2, '0')}
                                  </span>
                                  <span className="font-semibold truncate">{pin.label}</span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {activePinFault && activeFaultMeta && (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      style={{
                                        borderColor: isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber,
                                        color: isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber,
                                        backgroundColor: palette.panelBg,
                                      }}
                                      className="inline-flex items-center gap-0.5 rounded-[2px] border px-1 py-0.5 text-[8.5px] font-bold tracking-tight"
                                      title={`Active Fault: ${activeFaultMeta.label} (${activePinFault.description})`}
                                    >
                                      <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                      <span>{activeFaultMeta.shortCode}</span>
                                      {onRemoveFault && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onRemoveFault(pin.id);
                                          }}
                                          aria-label={`Clear ${activeFaultMeta.label} fault on Pin ${pin.pinNumber} (${pin.label})`}
                                          title={`Clear ${activeFaultMeta.label} fault`}
                                          className="ml-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-[2px] hover:opacity-75 cursor-pointer"
                                        >
                                          <X className="w-2.5 h-2.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {onAddFault && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onSelectPin(pin.id);
                                        setActivePinMenuId((prev) =>
                                          prev === pin.id ? null : pin.id
                                        );
                                      }}
                                      aria-label={`Quick Fault menu for Pin ${pin.pinNumber} (${pin.label})`}
                                      title={
                                        activePinFault && activeFaultMeta
                                          ? `Fault Active (${activeFaultMeta.label}) — Click to change or clear fault`
                                          : `Quick Fault Menu — Inject short or open circuit on ${pin.label}`
                                      }
                                      style={{
                                        borderColor: activePinFault
                                          ? isCriticalFault
                                            ? palette.accentCrimson
                                            : palette.accentAmber
                                          : isMenuOpen
                                          ? palette.accentAmber
                                          : palette.panelBorder,
                                        backgroundColor: palette.panelBg,
                                        color: activePinFault
                                          ? isCriticalFault
                                            ? palette.accentCrimson
                                            : palette.accentAmber
                                          : palette.textMuted,
                                      }}
                                      className="inline-flex h-5 w-5 items-center justify-center rounded-[2px] border transition cursor-pointer opacity-80 group-hover:opacity-100"
                                    >
                                      <ZapOff className="w-2.5 h-2.5" />
                                    </button>
                                  )}

                                  <span
                                    className="text-[10px] tabular-nums font-bold"
                                    style={{
                                      color: activePinFault
                                        ? isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber
                                        : palette.textSecondary,
                                    }}
                                  >
                                    {v.toFixed(1)}V
                                  </span>

                                  {/* Machined Terminal Cavity Lug */}
                                  <div
                                    style={{
                                      backgroundColor: isWireSource
                                        ? palette.accentAmber
                                        : isRedProbe
                                        ? '#ef4444'
                                        : isBlackProbe
                                        ? '#334155'
                                        : activePinFault
                                        ? isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber
                                        : palette.panelHeaderBg,
                                      borderColor:
                                        isRedProbe || isBlackProbe || isWireSource
                                          ? '#ffffff'
                                          : palette.panelBorderStrong,
                                    }}
                                    className="w-3.5 h-3.5 rounded-full border flex items-center justify-center"
                                  >
                                    <div
                                      className="w-1.5 h-1.5 rounded-full"
                                      style={{
                                        backgroundColor:
                                          isRedProbe || isBlackProbe
                                            ? '#ffffff'
                                            : palette.sheetBg,
                                      }}
                                    />
                                  </div>
                                </div>

                                {(isRedProbe || isBlackProbe) && (
                                  <div className="absolute -left-3 flex flex-col gap-0.5">
                                    {isRedProbe && (
                                      <div className="w-2.5 h-2.5 rounded-full bg-rose-600 border border-white" />
                                    )}
                                    {isBlackProbe && (
                                      <div className="w-2.5 h-2.5 rounded-full bg-slate-800 border border-white" />
                                    )}
                                  </div>
                                )}

                                {/* Flush Edge-Mounted Terminal Anchor Stud (measured live for 0px wire lock) */}
                                <span
                                  data-terminal-pin-id={pin.id}
                                  aria-hidden="true"
                                  style={{
                                    backgroundColor: activePinFault
                                      ? isCriticalFault
                                        ? palette.accentCrimson
                                        : palette.accentAmber
                                      : palette.panelHeaderBg,
                                    borderColor: palette.panelBorderStrong,
                                  }}
                                  className="pointer-events-none absolute -right-[17px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border z-20"
                                />
                              </div>

                              {/* Hover Technical Callout */}
                              {hoveredEcuPinId === pin.id && !isMenuOpen && !wireSourcePin && (
                                <div
                                  style={{
                                    backgroundColor: palette.panelBg,
                                    borderColor: palette.panelBorderStrong,
                                    color: palette.textPrimary,
                                  }}
                                  className="absolute left-[244px] top-1/2 -translate-y-1/2 z-40 w-64 border rounded-[3px] p-2.5 shadow-xl pointer-events-none"
                                >
                                  <div
                                    style={{ borderColor: palette.panelBorder }}
                                    className="flex items-center justify-between border-b pb-1.5 mb-1.5"
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        style={{
                                          backgroundColor: palette.wellBg,
                                          borderColor: palette.accentAmber,
                                          color: palette.accentAmber,
                                        }}
                                        className="w-5 h-5 rounded-[2px] border font-bold flex items-center justify-center text-[10px]"
                                      >
                                        #{pin.pinNumber}
                                      </span>
                                      <span className="font-bold text-xs tracking-tight">
                                        {pin.label}
                                      </span>
                                    </div>
                                    <span
                                      style={{
                                        backgroundColor: palette.wellBg,
                                        borderColor: palette.wellBorder,
                                        color: palette.textSecondary,
                                      }}
                                      className="text-[9px] font-semibold uppercase border px-1.5 py-0.5 rounded-[2px]"
                                    >
                                      {pin.category.replace('_', ' ')}
                                    </span>
                                  </div>

                                  {activePinFault && activeFaultMeta && (
                                    <div
                                      style={{
                                        borderColor: isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber,
                                        color: isCriticalFault
                                          ? palette.accentCrimson
                                          : palette.accentAmber,
                                      }}
                                      className="mb-2 rounded-[2px] border px-2 py-1.5 text-[10px]"
                                    >
                                      <div className="flex items-center justify-between font-bold uppercase text-[9.5px]">
                                        <span className="inline-flex items-center gap-1">
                                          <AlertTriangle className="w-3 h-3 shrink-0" />
                                          <span>FAULT: {activeFaultMeta.shortCode}</span>
                                        </span>
                                        <span>CLICK × TO CLEAR</span>
                                      </div>
                                      <div className="mt-0.5 text-[9.5px]" style={{ color: palette.textSecondary }}>
                                        {activeFaultMeta.label} — {activePinFault.description}
                                      </div>
                                    </div>
                                  )}

                                  <div className="text-[11px] font-semibold mb-1 leading-tight">
                                    {pin.name}
                                  </div>
                                  <div
                                    className="text-[10px] font-sans leading-relaxed mb-2"
                                    style={{ color: palette.textSecondary }}
                                  >
                                    {pin.description}
                                  </div>
                                  <div
                                    style={{
                                      backgroundColor: palette.wellBg,
                                      borderColor: palette.wellBorder,
                                    }}
                                    className="p-1.5 rounded-[2px] border flex items-center justify-between text-[10px]"
                                  >
                                    <div className="flex flex-col">
                                      <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                        LIVE VOLTAGE
                                      </span>
                                      <span
                                        className="font-bold text-xs tabular-nums"
                                        style={{ color: palette.accentAmber }}
                                      >
                                        {v.toFixed(2)} V
                                      </span>
                                    </div>
                                    <div className="flex flex-col text-right">
                                      <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                        NOMINAL / Z
                                      </span>
                                      <span className="font-medium text-[10px] tabular-nums">
                                        {pin.nominalVoltage.toFixed(1)}V ·{' '}
                                        {pin.internalResistance >= 1000
                                          ? `${(pin.internalResistance / 1000).toFixed(1)}kΩ`
                                          : `${pin.internalResistance}Ω`}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {/* Contextual Pin Menu Popover + Quick Fault Injection (Flip-aware for bottom pins) */}
                              {isMenuOpen && (
                                <div
                                  onPointerDown={(e) => e.stopPropagation()}
                                  style={{
                                    backgroundColor: palette.panelBg,
                                    borderColor: palette.panelBorderStrong,
                                    color: palette.textPrimary,
                                  }}
                                  className={`absolute left-[234px] ${
                                    pinIndex >= pins.length - 5 ? 'bottom-0' : 'top-0'
                                  } z-30 w-56 border rounded-[3px] p-1.5 shadow-2xl flex flex-col gap-1 text-[10px] font-mono`}
                                >
                                  <div
                                    style={{ borderColor: palette.panelBorder }}
                                    className="flex items-center justify-between border-b px-1.5 pb-1"
                                  >
                                    <span className="text-[9.5px] font-bold uppercase tracking-wider">
                                      Pin #{pin.pinNumber} · {pin.label}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setActivePinMenuId(null)}
                                      aria-label="Close pin menu"
                                      style={{ color: palette.textMuted }}
                                      className="rounded-[2px] p-0.5 cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      onAttachProbe('red', pin.id, `${pin.label} (${pin.name})`);
                                      setActivePinMenuId(null);
                                    }}
                                    style={{ color: palette.accentCrimson }}
                                    className="px-2 py-1 text-left rounded-[2px] flex items-center gap-1.5 cursor-pointer hover:opacity-80"
                                  >
                                    <Disc className="w-3 h-3 shrink-0" />
                                    <span>Attach Red Probe (+)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onAttachProbe('black', pin.id, `${pin.label} (${pin.name})`);
                                      setActivePinMenuId(null);
                                    }}
                                    style={{ color: palette.textSecondary }}
                                    className="px-2 py-1 text-left rounded-[2px] flex items-center gap-1.5 cursor-pointer hover:opacity-80"
                                  >
                                    <Disc className="w-3 h-3 shrink-0" />
                                    <span>Attach Black COM (-)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWireSourcePin({ id: pin.id, label: pin.label });
                                      setActivePinMenuId(null);
                                    }}
                                    style={{ color: palette.accentAmber }}
                                    className="px-2 py-1 text-left rounded-[2px] flex items-center gap-1.5 cursor-pointer hover:opacity-80"
                                  >
                                    <Link2 className="w-3 h-3 shrink-0" />
                                    <span>Route Wire From Here</span>
                                  </button>

                                  {(onAddFault || onRemoveFault) && (
                                    <div
                                      style={{ borderColor: palette.panelBorder }}
                                      className="mt-1 border-t pt-1.5 flex flex-col gap-1"
                                    >
                                      <div className="flex items-center justify-between px-1.5">
                                        <span
                                          className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider"
                                          style={{ color: palette.accentAmber }}
                                        >
                                          <ZapOff className="w-2.5 h-2.5" />
                                          <span>Quick Fault Injection</span>
                                        </span>
                                      </div>

                                      {activePinFault && onRemoveFault && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onRemoveFault(pin.id);
                                            setActivePinMenuId(null);
                                          }}
                                          style={{
                                            borderColor: palette.accentEmerald,
                                            color: palette.accentEmerald,
                                          }}
                                          className="px-2 py-1 text-left font-bold border rounded-[2px] flex items-center justify-between gap-1.5 cursor-pointer"
                                        >
                                          <span className="inline-flex items-center gap-1.5">
                                            <Check className="w-3 h-3 shrink-0" />
                                            <span>Clear Fault (Restore)</span>
                                          </span>
                                          <span className="text-[8.5px] uppercase">OK</span>
                                        </button>
                                      )}

                                      {onAddFault &&
                                        QUICK_PIN_FAULT_PRESETS.map((preset) => {
                                          const isThisFaultActive =
                                            activePinFault?.faultType === preset.type;
                                          const isCrit = preset.severity === 'critical';
                                          const tone = isCrit
                                            ? palette.accentCrimson
                                            : palette.accentAmber;
                                          return (
                                            <button
                                              key={preset.type}
                                              type="button"
                                              onClick={() => {
                                                if (isThisFaultActive && onRemoveFault) {
                                                  onRemoveFault(pin.id);
                                                } else {
                                                  onAddFault(
                                                    pin.id,
                                                    preset.type,
                                                    preset.description
                                                  );
                                                }
                                                setActivePinMenuId(null);
                                              }}
                                              style={{
                                                borderColor: isThisFaultActive
                                                  ? tone
                                                  : 'transparent',
                                                color: tone,
                                                backgroundColor: isThisFaultActive
                                                  ? palette.wellBg
                                                  : 'transparent',
                                              }}
                                              className="px-2 py-1 text-left rounded-[2px] border flex items-center justify-between gap-1.5 transition cursor-pointer hover:opacity-85"
                                              title={preset.description}
                                            >
                                              <span className="inline-flex items-center gap-1.5 truncate">
                                                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                                <span className="truncate">{preset.label}</span>
                                              </span>
                                              <span className="shrink-0 text-[8.5px] font-bold">
                                                {preset.shortCode}
                                              </span>
                                            </button>
                                          );
                                        })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* HTML Overlay 2: Bench Components with Embedded IEC/SAE Schematic Symbols */}
                    {components.map((comp) => {
                      const p0 = comp.pins[0]?.id ? nodeVoltages[comp.pins[0].id] ?? 0 : 0;
                      const p1 = comp.pins[1]?.id ? nodeVoltages[comp.pins[1].id] ?? 0 : p0;
                      const vDrop = Math.abs(p0 - p1);
                      const estResistance =
                        comp.type === 'resistor'
                          ? Number(comp.state?.resistanceOhms || 1000)
                          : comp.type === 'led'
                          ? 680
                          : comp.type === 'diode'
                          ? 100000
                          : 50;
                      const currentMa = estResistance > 0 ? (vDrop / estResistance) * 1000 : 0;
                      const powerMw = vDrop * currentMa;
                      const estTempC = 25 + powerMw / 50;

                      const isCompSearchMatch =
                        !isSearchActive ||
                        topologySearch.matchingComponentIds.has(comp.id) ||
                        comp.pins.some((cp) => topologySearch.matchingPinIds.has(cp.id));

                      const compEnergized = isPowerOn && (p0 > 0.4 || p1 > 0.4);
                      const compFault = comp.id === 'comp-inj' && hasInjectorFault;

                      return (
                        <div
                          key={comp.id}
                          style={{
                            position: 'absolute',
                            left: `${comp.x}px`,
                            top: `${comp.y}px`,
                            width: `${COMP_WIDTH}px`,
                            backgroundColor: palette.panelBg,
                            borderColor:
                              isSearchActive && isCompSearchMatch
                                ? palette.accentAmber
                                : compFault
                                ? palette.accentCrimson
                                : palette.panelBorderStrong,
                            color: palette.textPrimary,
                          }}
                          className={`border rounded-[3px] p-3 shadow-lg z-10 group/compCard transition-opacity ${
                            isCompSearchMatch ? 'opacity-100' : 'opacity-30'
                          }`}
                          onMouseEnter={() => setHoveredCompCardId(comp.id)}
                          onMouseLeave={() => setHoveredCompCardId(null)}
                        >
                          {/* Hover Operational Telemetry Card (Flip-aware for top-row components) */}
                          {hoveredCompCardId === comp.id && (
                            <div
                              style={{
                                backgroundColor: palette.panelBg,
                                borderColor: palette.panelBorderStrong,
                                color: palette.textPrimary,
                              }}
                              className={`absolute ${
                                comp.y < 150 ? 'top-full mt-2' : '-top-2.5 translate-y-[-100%]'
                              } left-0 right-0 z-50 border rounded-[3px] p-2.5 shadow-xl pointer-events-none text-xs font-mono`}
                            >
                              <div
                                style={{ borderColor: palette.panelBorder }}
                                className="flex items-center justify-between border-b pb-1.5 mb-1.5"
                              >
                                <span className="font-bold uppercase tracking-wider text-[10.5px] truncate">
                                  {comp.name}
                                </span>
                                <span
                                  className="text-[9px] uppercase font-bold"
                                  style={{
                                    color: compEnergized
                                      ? palette.accentEmerald
                                      : palette.textMuted,
                                  }}
                                >
                                  {compEnergized ? 'LIVE' : 'IDLE'}
                                </span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                                <div
                                  style={{
                                    backgroundColor: palette.wellBg,
                                    borderColor: palette.wellBorder,
                                  }}
                                  className="p-1.5 rounded-[2px] border flex flex-col"
                                >
                                  <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                    Voltage Drop
                                  </span>
                                  <span className="font-bold tabular-nums" style={{ color: palette.accentAmber }}>
                                    {vDrop.toFixed(2)} V
                                  </span>
                                </div>
                                <div
                                  style={{
                                    backgroundColor: palette.wellBg,
                                    borderColor: palette.wellBorder,
                                  }}
                                  className="p-1.5 rounded-[2px] border flex flex-col"
                                >
                                  <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                    Current Load
                                  </span>
                                  <span className="font-bold tabular-nums" style={{ color: palette.accentEmerald }}>
                                    {currentMa.toFixed(1)} mA
                                  </span>
                                </div>
                                <div
                                  style={{
                                    backgroundColor: palette.wellBg,
                                    borderColor: palette.wellBorder,
                                  }}
                                  className="p-1.5 rounded-[2px] border flex flex-col"
                                >
                                  <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                    Est. Temp
                                  </span>
                                  <span
                                    className="font-bold tabular-nums"
                                    style={{
                                      color:
                                        estTempC >= 85
                                          ? palette.accentCrimson
                                          : estTempC >= 60
                                          ? palette.accentAmber
                                          : palette.textPrimary,
                                    }}
                                  >
                                    {estTempC.toFixed(1)} °C
                                  </span>
                                </div>
                                <div
                                  style={{
                                    backgroundColor: palette.wellBg,
                                    borderColor: palette.wellBorder,
                                  }}
                                  className="p-1.5 rounded-[2px] border flex flex-col"
                                >
                                  <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                    State
                                  </span>
                                  <span
                                    className="font-semibold truncate"
                                    style={{ color: palette.accentCyan }}
                                  >
                                    {comp.type === 'led'
                                      ? vDrop >= 1.7
                                        ? 'EMITTING'
                                        : 'OFF'
                                      : comp.type === 'switch'
                                      ? comp.state?.isOpen
                                        ? 'OPEN'
                                        : 'CLOSED'
                                      : comp.id.includes('inj')
                                      ? hasInjectorFault
                                        ? 'FAULTED'
                                        : isPowerOn
                                        ? 'PULSING'
                                        : 'STANDBY'
                                      : comp.type === 'potentiometer'
                                      ? `${comp.state?.wiperPercent ?? 50}% Wiper`
                                      : comp.id.includes('tps')
                                      ? `${comp.state?.throttleAnglePercent ?? 20}% TPS`
                                      : comp.id.includes('map')
                                      ? `${comp.state?.pressureKpa ?? 42} kPa`
                                      : comp.id.includes('ect')
                                      ? `${comp.state?.tempCelsius ?? 85}°C`
                                      : 'ACTIVE'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Draggable Component Header + Inline IEC/SAE Schematic Symbol */}
                          <div
                            onPointerDown={(e) => handleComponentHeaderPointerDown(e, comp)}
                            style={{ borderColor: palette.panelBorder }}
                            className="h-[34px] flex items-center justify-between border-b pb-1.5 mb-2 cursor-grab active:cursor-grabbing group/header"
                            title="Drag component header to reposition on bench"
                          >
                            <div className="flex items-center gap-1 min-w-0 pr-1">
                              <GripVertical
                                className="w-3.5 h-3.5 shrink-0"
                                style={{ color: palette.textMuted }}
                              />
                              <span className="text-xs font-mono font-bold truncate">
                                {comp.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <SchematicComponentSymbol
                                component={comp}
                                palette={palette}
                                isPowerOn={isPowerOn}
                                isEnergized={compEnergized}
                                hasFault={compFault}
                              />
                              {comp.isAuxiliary && onDeleteComponent && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteComponent(comp.id);
                                  }}
                                  style={{ color: palette.textMuted }}
                                  className="p-1 rounded-[2px] hover:text-rose-500 transition cursor-pointer"
                                  title="Remove component from bench"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Component Terminal Rows */}
                          <div className="flex flex-col gap-1 mb-2">
                            {comp.pins.map((cp) => {
                              const isSelected = selectedPinId === cp.id;
                              const isWireSource = wireSourcePin?.id === cp.id;
                              const isMenuOpen = activePinMenuId === cp.id;
                              const v =
                                nodeVoltages[cp.id] !== undefined ? nodeVoltages[cp.id] : 0.0;
                              const isRedProbe = multimeter.redProbe.attachedToPinId === cp.id;
                              const isBlackProbe = multimeter.blackProbe.attachedToPinId === cp.id;

                              return (
                                <div
                                  key={cp.id}
                                  className="relative h-[30px]"
                                  onMouseEnter={() => setHoveredCompPinId(cp.id)}
                                  onMouseLeave={() => setHoveredCompPinId(null)}
                                >
                                  <div
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={() =>
                                      handlePinAction(cp.id, `${comp.name}: ${cp.label}`)
                                    }
                                    style={{
                                      backgroundColor: palette.wellBg,
                                      borderColor:
                                        isSelected || isWireSource
                                          ? palette.accentAmber
                                          : palette.wellBorder,
                                      color: palette.textPrimary,
                                    }}
                                    className={`h-full flex items-center justify-between px-2 rounded-[2px] border text-[10px] font-mono cursor-pointer transition ${
                                      isSelected || isWireSource
                                        ? 'ring-1 ring-amber-400 font-bold'
                                        : ''
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div
                                        style={{
                                          backgroundColor: isWireSource
                                            ? palette.accentAmber
                                            : isRedProbe
                                            ? '#ef4444'
                                            : isBlackProbe
                                            ? '#334155'
                                            : palette.panelHeaderBg,
                                          borderColor:
                                            isRedProbe || isBlackProbe || isWireSource
                                              ? '#ffffff'
                                              : palette.panelBorderStrong,
                                        }}
                                        className="w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0"
                                      >
                                        <div
                                          className="w-1.5 h-1.5 rounded-full"
                                          style={{
                                            backgroundColor:
                                              isRedProbe || isBlackProbe
                                                ? '#ffffff'
                                                : palette.sheetBg,
                                          }}
                                        />
                                      </div>
                                      <span className="truncate">{cp.label}</span>
                                    </div>
                                    <span
                                      className="tabular-nums font-bold shrink-0"
                                      style={{ color: palette.textSecondary }}
                                    >
                                      {v.toFixed(2)}V
                                    </span>

                                    {/* Flush Left-Edge Terminal Anchor Stud (measured live for 0px wire lock) */}
                                    <span
                                      data-terminal-pin-id={cp.id}
                                      aria-hidden="true"
                                      style={{
                                        backgroundColor: palette.panelHeaderBg,
                                        borderColor: palette.panelBorderStrong,
                                      }}
                                      className="pointer-events-none absolute -left-[17px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border z-20"
                                    />
                                  </div>

                                  {hoveredCompPinId === cp.id && !isMenuOpen && !wireSourcePin && (
                                    <div
                                      style={{
                                        backgroundColor: palette.panelBg,
                                        borderColor: palette.panelBorderStrong,
                                        color: palette.textPrimary,
                                      }}
                                      className={`absolute ${
                                        comp.x > CANVAS_W * 0.55 ? 'right-[230px]' : 'left-[230px]'
                                      } top-1/2 -translate-y-1/2 z-40 w-52 border rounded-[3px] p-2 shadow-xl pointer-events-none`}
                                    >
                                      <div
                                        style={{ borderColor: palette.panelBorder }}
                                        className="flex items-center justify-between border-b pb-1 mb-1"
                                      >
                                        <span className="font-bold text-[10.5px] truncate">
                                          {comp.name}
                                        </span>
                                        <span
                                          className="text-[8.5px] uppercase font-bold"
                                          style={{ color: palette.textMuted }}
                                        >
                                          {cp.type}
                                        </span>
                                      </div>
                                      <div className="text-[10px] mb-1">
                                        Terminal: <strong>{cp.label}</strong>
                                      </div>
                                      <div
                                        style={{
                                          backgroundColor: palette.wellBg,
                                          borderColor: palette.wellBorder,
                                        }}
                                        className="p-1.5 rounded-[2px] border flex items-center justify-between text-[10px]"
                                      >
                                        <span className="text-[8.5px] uppercase" style={{ color: palette.textMuted }}>
                                          LIVE VOLTAGE
                                        </span>
                                        <span
                                          className="font-bold tabular-nums"
                                          style={{ color: palette.accentAmber }}
                                        >
                                          {v.toFixed(2)} V
                                        </span>
                                      </div>
                                    </div>
                                  )}

                                  {isMenuOpen && (
                                    <div
                                      onPointerDown={(e) => e.stopPropagation()}
                                      style={{
                                        backgroundColor: palette.panelBg,
                                        borderColor: palette.panelBorderStrong,
                                        color: palette.textPrimary,
                                      }}
                                      className={`absolute ${
                                        comp.x > CANVAS_W * 0.55 ? 'right-[230px]' : 'left-[230px]'
                                      } ${
                                        comp.y > CANVAS_H * 0.65 ? 'bottom-0' : 'top-0'
                                      } z-30 w-44 border rounded-[2px] p-1.5 shadow-2xl flex flex-col gap-1 text-[10px] font-mono`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onAttachProbe('red', cp.id, `${comp.name}: ${cp.label}`);
                                          setActivePinMenuId(null);
                                        }}
                                        style={{ color: palette.accentCrimson }}
                                        className="px-2 py-1 text-left rounded-[2px] flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Disc className="w-3 h-3" />
                                        <span>Attach Red Probe (+)</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onAttachProbe('black', cp.id, `${comp.name}: ${cp.label}`);
                                          setActivePinMenuId(null);
                                        }}
                                        style={{ color: palette.textSecondary }}
                                        className="px-2 py-1 text-left rounded-[2px] flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Disc className="w-3 h-3" />
                                        <span>Attach Black COM (-)</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setWireSourcePin({
                                            id: cp.id,
                                            label: `${comp.name}: ${cp.label}`,
                                          });
                                          setActivePinMenuId(null);
                                        }}
                                        style={{ color: palette.accentAmber }}
                                        className="px-2 py-1 text-left rounded-[2px] flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Link2 className="w-3 h-3" />
                                        <span>Route Wire From Here</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Live Physical Component Controls */}
                          {comp.id === 'comp-tps' && (
                            <div
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.wellBorder,
                              }}
                              className="p-2 rounded-[2px] border text-[10px] font-mono flex flex-col gap-1 mt-1"
                            >
                              <RotaryEncoderDial
                                label="THROTTLE ANGLE"
                                value={(comp.state?.throttleAnglePercent as number) ?? 20}
                                min={0}
                                max={100}
                                step={1}
                                unit="%"
                                accent="amber"
                                size="sm"
                                inlineFlankButtons={{
                                  dec: { label: '-5%', delta: -5 },
                                  inc: { label: '+5%', delta: 5 },
                                }}
                                onChange={(nextVal) =>
                                  onUpdateComponentState(comp.id, {
                                    throttleAnglePercent: nextVal,
                                  })
                                }
                              />
                              <div
                                className="text-[9px] flex justify-between"
                                style={{ color: palette.textMuted }}
                              >
                                <span>Closed (0.5V)</span>
                                <span>WOT (4.5V)</span>
                              </div>
                            </div>
                          )}

                          {comp.id === 'comp-map' && (
                            <div
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.wellBorder,
                              }}
                              className="p-2 rounded-[2px] border text-[10px] font-mono flex flex-col gap-1 mt-1"
                            >
                              <RotaryEncoderDial
                                label="MANIFOLD PRESS"
                                value={(comp.state?.pressureKpa as number) ?? 42}
                                min={20}
                                max={100}
                                step={1}
                                unit="kPa"
                                accent="green"
                                size="sm"
                                inlineFlankButtons={{
                                  dec: { label: '-5', delta: -5 },
                                  inc: { label: '+5', delta: 5 },
                                }}
                                onChange={(nextVal) =>
                                  onUpdateComponentState(comp.id, { pressureKpa: nextVal })
                                }
                              />
                              <div
                                className="text-[9px] flex justify-between"
                                style={{ color: palette.textMuted }}
                              >
                                <span>Idle Vac (20 kPa)</span>
                                <span>Atmo (100 kPa)</span>
                              </div>
                            </div>
                          )}

                          {comp.id === 'comp-ect' && (
                            <div
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.wellBorder,
                              }}
                              className="p-2 rounded-[2px] border text-[10px] font-mono flex flex-col gap-1 mt-1"
                            >
                              <RotaryEncoderDial
                                label="COOLANT TEMP"
                                value={(comp.state?.tempCelsius as number) ?? 85}
                                min={10}
                                max={115}
                                step={1}
                                unit="°C"
                                accent="amber"
                                size="sm"
                                inlineFlankButtons={{
                                  dec: { label: '-5°', delta: -5 },
                                  inc: { label: '+5°', delta: 5 },
                                }}
                                onChange={(nextVal) =>
                                  onUpdateComponentState(comp.id, { tempCelsius: nextVal })
                                }
                              />
                              <div
                                className="text-[9px] flex justify-between"
                                style={{ color: palette.textMuted }}
                              >
                                <span>Cold (10°C / 2.5kΩ)</span>
                                <span>Hot (90°C / 250Ω)</span>
                              </div>
                            </div>
                          )}

                          {comp.id === 'comp-inj' && (() => {
                            const isFiring = Boolean(comp.state?.isFiring ?? true);
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                              >
                                <span style={{ color: palette.textMuted }}>PULSE:</span>
                                {!isPowerOn ? (
                                  <span style={{ color: palette.textMuted }} className="font-semibold">
                                    STANDBY (0V)
                                  </span>
                                ) : hasInjectorFault ? (
                                  <span style={{ color: palette.accentCrimson }} className="font-bold">
                                    FAULTED (P0201)
                                  </span>
                                ) : isFiring ? (
                                  <span style={{ color: palette.accentEmerald }} className="font-bold">
                                    ● PULSING 2.5ms
                                  </span>
                                ) : (
                                  <span style={{ color: palette.accentAmber }} className="font-semibold">
                                    PAUSED
                                  </span>
                                )}
                              </div>
                            );
                          })()}

                          {comp.id === 'comp-relay' && (() => {
                            const isLatched = Boolean(comp.state?.isLatched ?? true);
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                              >
                                <span style={{ color: palette.textMuted }}>CONTACTS:</span>
                                {isPowerOn && isLatched ? (
                                  <span style={{ color: palette.accentEmerald }} className="font-bold">
                                    LATCHED 30&rarr;87
                                  </span>
                                ) : (
                                  <span style={{ color: palette.accentAmber }} className="font-bold">
                                    OPEN 30-/-87
                                  </span>
                                )}
                              </div>
                            );
                          })()}

                          {comp.id === 'comp-can' && (
                            <div
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.wellBorder,
                              }}
                              className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                            >
                              <span style={{ color: palette.textMuted }}>TERM:</span>
                              <span style={{ color: palette.accentEmerald }} className="font-bold">
                                120Ω SPLIT (ISO 11898)
                              </span>
                            </div>
                          )}

                          {comp.type === 'led' && (() => {
                            const pAnodeId = comp.pins[0]?.id;
                            const pCathodeId = comp.pins[1]?.id;
                            const vAnode = pAnodeId ? nodeVoltages[pAnodeId] ?? 0 : 0;
                            const vCathode = pCathodeId ? nodeVoltages[pCathodeId] ?? 0 : 0;
                            const vDiff = vAnode - vCathode;
                            const isLit = isPowerOn && vDiff >= 1.7;
                            const ledColor = (comp.state?.color as string) || 'green';
                            const ballastR = Number(comp.state?.seriesResistorOhms ?? 680);
                            const ledMa = isLit ? Math.max(0, ((vDiff - 1.8) / ballastR) * 1000) : 0;
                            const ledBg =
                              ledColor === 'red'
                                ? '#ef4444'
                                : ledColor === 'blue'
                                ? '#38bdf8'
                                : ledColor === 'purple'
                                ? '#a855f7'
                                : '#22c55e';
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                              >
                                <div className="flex items-center gap-2">
                                  <div
                                    className="w-3.5 h-3.5 rounded-full border"
                                    style={{
                                      backgroundColor: isLit ? ledBg : palette.panelHeaderBg,
                                      borderColor: palette.panelBorderStrong,
                                    }}
                                  />
                                  <span style={{ color: palette.textMuted }}>LED:</span>
                                </div>
                                {isLit ? (
                                  <span
                                    className="font-bold tabular-nums"
                                    style={{ color: palette.accentEmerald }}
                                  >
                                    ON ({vDiff.toFixed(1)}V / {ledMa.toFixed(0)}mA)
                                  </span>
                                ) : (
                                  <span style={{ color: palette.textMuted }}>OFF (0 mA)</span>
                                )}
                              </div>
                            );
                          })()}

                          {comp.type === 'switch' && (() => {
                            const isOpen = Boolean(comp.state?.isOpen);
                            const isFused = Boolean(
                              comp.libraryTemplateId === 'lib-jumper-fused-10a'
                            );
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                              >
                                <span style={{ color: palette.textMuted }}>
                                  {isFused ? 'FUSED JUMPER:' : 'CONTACT:'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateComponentState(comp.id, { isOpen: !isOpen })
                                  }
                                  style={{
                                    borderColor: isOpen
                                      ? palette.accentAmber
                                      : palette.accentEmerald,
                                    color: isOpen ? palette.accentAmber : palette.accentEmerald,
                                    backgroundColor: palette.panelBg,
                                  }}
                                  className="px-2 py-0.5 rounded-[2px] border font-bold cursor-pointer"
                                >
                                  {isOpen ? 'OPEN' : 'CLOSED'}
                                </button>
                              </div>
                            );
                          })()}

                          {comp.type === 'resistor' && comp.isAuxiliary && (
                            <div
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.wellBorder,
                              }}
                              className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                            >
                              <span style={{ color: palette.textMuted }}>RESISTANCE:</span>
                              <span className="font-bold tabular-nums">
                                {Number(comp.state?.resistanceOhms) >= 1000
                                  ? `${(Number(comp.state?.resistanceOhms) / 1000).toFixed(1)} kΩ`
                                  : `${comp.state?.resistanceOhms ?? 1000} Ω`}
                              </span>
                            </div>
                          )}

                          {comp.type === 'diode' && (() => {
                            const dp0 = comp.pins[0]?.id;
                            const dp1 = comp.pins[1]?.id;
                            const dv0 = dp0 ? nodeVoltages[dp0] ?? 0 : 0;
                            const dv1 = dp1 ? nodeVoltages[dp1] ?? 0 : 0;
                            const vf = dv0 - dv1;
                            const isForward = isPowerOn && vf > 0.3;
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                              >
                                <span style={{ color: palette.textMuted }}>STATE:</span>
                                <span
                                  className="font-bold"
                                  style={{
                                    color: isForward ? palette.accentEmerald : palette.textMuted,
                                  }}
                                >
                                  {isForward ? `FORWARD (${vf.toFixed(2)}V)` : 'BLOCKING'}
                                </span>
                              </div>
                            );
                          })()}

                          {comp.type === 'potentiometer' && (() => {
                            const wiperVal = (comp.state?.wiperPercent as number) ?? 50;
                            const wiperPinId = comp.pins[1]?.id;
                            const wiperVolt = wiperPinId ? nodeVoltages[wiperPinId] ?? 0 : 0;
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex flex-col gap-1 mt-1"
                              >
                                <RotaryEncoderDial
                                  label={`WIPER (${wiperVolt.toFixed(2)}V)`}
                                  value={wiperVal}
                                  min={0}
                                  max={100}
                                  step={1}
                                  unit="%"
                                  accent="steel"
                                  size="sm"
                                  inlineFlankButtons={{
                                    dec: { label: '-5%', delta: -5 },
                                    inc: { label: '+5%', delta: 5 },
                                  }}
                                  onChange={(nextVal) =>
                                    onUpdateComponentState(comp.id, { wiperPercent: nextVal })
                                  }
                                />
                              </div>
                            );
                          })()}

                          {comp.type === 'capacitor' && (
                            <div
                              style={{
                                backgroundColor: palette.wellBg,
                                borderColor: palette.wellBorder,
                              }}
                              className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                            >
                              <span style={{ color: palette.textMuted }}>FILTER:</span>
                              <span className="font-bold" style={{ color: palette.accentEmerald }}>
                                {comp.state?.capacitanceUf
                                  ? `${comp.state.capacitanceUf} µF`
                                  : '100 nF MLCC'}
                              </span>
                            </div>
                          )}

                          {comp.type === 'load' && (() => {
                            const lp0 = comp.pins[0]?.id;
                            const lp1 = comp.pins[1]?.id;
                            const lv0 = lp0 ? nodeVoltages[lp0] ?? 0 : 0;
                            const lv1 = lp1 ? nodeVoltages[lp1] ?? 0 : 0;
                            const lvDrop = Math.abs(lv0 - lv1);
                            const isLit = isPowerOn && lvDrop > 2.0;
                            const isLamp =
                              comp.id.includes('lamp') || comp.libraryTemplateId?.includes('lamp');
                            return (
                              <div
                                style={{
                                  backgroundColor: palette.wellBg,
                                  borderColor: palette.wellBorder,
                                }}
                                className="p-2 rounded-[2px] border text-[10px] font-mono flex items-center justify-between mt-1"
                              >
                                <span style={{ color: palette.textMuted }}>
                                  {isLamp ? 'FILAMENT:' : 'SOLENOID:'}
                                </span>
                                <span
                                  className="font-bold"
                                  style={{
                                    color: isLit ? palette.accentAmber : palette.textMuted,
                                  }}
                                >
                                  {isLit
                                    ? isLamp
                                      ? '● 21W GLOWING'
                                      : '● DUMMY SINKING'
                                    : 'COLD (0W)'}
                                </span>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}

                    {/* HTML Overlay 3: Inline-Editable Labels on Custom Wire Connections */}
                    {customWireLabelAnchors.length > 0 && (
                      <div className="absolute inset-0 pointer-events-none z-20">
                        {customWireLabelAnchors.map(({ wire, x, y }) => {
                          const route = routedWires[wire.id];
                          if (route && !visibleLayers[route.spec.layerKey]) return null;
                          const isEditing = editingWireId === wire.id;
                          return (
                            <div
                              key={`wire-label-${wire.id}`}
                              style={{
                                position: 'absolute',
                                left: `${x}px`,
                                top: `${y}px`,
                                transform: 'translate(-50%, -50%)',
                              }}
                              className="pointer-events-auto"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              onMouseEnter={() => setHoveredWireId(wire.id)}
                              onMouseLeave={() =>
                                setHoveredWireId((prev) => (prev === wire.id ? null : prev))
                              }
                            >
                              {isEditing ? (
                                <div
                                  style={{
                                    backgroundColor: palette.panelBg,
                                    borderColor: palette.accentAmber,
                                  }}
                                  className="flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 shadow-xl"
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0 border border-white/40"
                                    style={{
                                      backgroundColor: wire.isCut ? '#64748b' : wire.color,
                                    }}
                                  />
                                  <input
                                    ref={wireLabelInputRef}
                                    type="text"
                                    aria-label={`Rename wire ${wire.label}`}
                                    maxLength={MAX_WIRE_LABEL_LENGTH}
                                    value={editingWireLabelDraft}
                                    onChange={(e) => setEditingWireLabelDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitEditingWireLabel(wire);
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        cancelEditingWireLabel();
                                      }
                                    }}
                                    onBlur={() => commitEditingWireLabel(wire)}
                                    style={{
                                      backgroundColor: palette.wellBg,
                                      borderColor: palette.panelBorderStrong,
                                      color: palette.textPrimary,
                                    }}
                                    className="w-40 text-[10px] font-mono px-1.5 py-0.5 rounded-[2px] border focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => commitEditingWireLabel(wire)}
                                    style={{ color: palette.accentEmerald }}
                                    className="p-0.5 rounded-[2px] cursor-pointer"
                                    title="Save wire label"
                                    aria-label="Save wire label"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => cancelEditingWireLabel()}
                                    style={{ color: palette.textMuted }}
                                    className="p-0.5 rounded-[2px] cursor-pointer"
                                    title="Cancel rename"
                                    aria-label="Cancel rename"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startEditingWireLabel(wire)}
                                  title={`${wire.label} — Click to rename custom wire`}
                                  aria-label={`Rename custom wire: ${wire.label}`}
                                  style={{
                                    backgroundColor: palette.tagBg,
                                    borderColor: wire.isCut
                                      ? palette.accentCrimson
                                      : palette.tagBorder,
                                    color: palette.tagText,
                                  }}
                                  className="group/wireLabel flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[10px] font-mono shadow-md transition cursor-pointer"
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0 border border-white/40"
                                    style={{
                                      backgroundColor: wire.isCut ? '#64748b' : wire.color,
                                    }}
                                  />
                                  <span className="max-w-[170px] truncate">{wire.label}</span>
                                  <Pencil
                                    className="w-2.5 h-2.5 shrink-0"
                                    style={{ color: palette.textMuted }}
                                  />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              </div>
            </div>

            {/* Bottom-Left Live CAD Coordinate & Zone Telemetry Bar */}
            <div
              style={{
                backgroundColor: palette.minimapBg,
                borderColor: palette.panelBorderStrong,
                color: palette.textSecondary,
              }}
              className="absolute bottom-2.5 left-2.5 z-20 hidden sm:flex items-center gap-2 border rounded-[3px] px-2 py-1 text-[9.5px] font-mono pointer-events-none tabular-nums"
            >
              <span style={{ color: palette.accentCyan }} className="font-bold">
                {cursorCoord ? `ZONE ${cursorCoord.zone}` : 'CAD STAGE'}
              </span>
              {cursorCoord && (
                <span>
                  X:{cursorCoord.x} Y:{cursorCoord.y}
                </span>
              )}
              <span>·</span>
              <span>{routingMode === 'ORTHOGONAL' ? 'ORTHO BUS' : 'CURVED'}</span>
              <span>·</span>
              <span>{isLight ? 'PAPER' : 'DARK CAD'}</span>
            </div>

            {/* Bottom-Right Interactive Viewport Minimap */}
            {showMinimap && (
              <SchematicMinimap
                palette={palette}
                canvasWidth={CANVAS_W}
                canvasHeight={CANVAS_H}
                pins={pins}
                components={components}
                wires={wires}
                routes={routedWires}
                visibleLayers={visibleLayers}
                faults={faults}
                multimeter={multimeter}
                pinCoordsMap={pinCoordsMap}
                viewportRect={viewportRect}
                onNavigateToPoint={handleMinimapNavigate}
              />
            )}
          </div>

          {/* Right Electrical Inspector Rail (Docked on Desktop, Slide-over Drawer on Tablet, Bottom Sheet on Mobile) */}
          {isInspectorRailOpen && (
            <SchematicInspectorRail
              palette={palette}
              pins={pins}
              components={components}
              wires={wires}
              routes={routedWires}
              nodeVoltages={nodeVoltages}
              wireCurrentsMa={wireCurrentsMa}
              faults={faults}
              activeDTCs={activeDTCs}
              selectedPinId={selectedPinId}
              selectedWireId={selectedWireId}
              multimeter={multimeter}
              isPowerOn={isPowerOn}
              onSelectPin={onSelectPin}
              onSelectWire={setSelectedWireId}
              onAttachProbe={onAttachProbe}
              onToggleCutWire={onToggleCutWire}
              onStartWireFromPin={(p) => setWireSourcePin(p)}
              onAddFault={onAddFault}
              onRemoveFault={onRemoveFault}
              onOpenEcuPinouts={onOpenEcuPinouts}
              presentation={railPresentation}
              onClose={() => setIsInspectorRailOpen(false)}
            />
          )}
        </div>
      )}

      {/* Docked 3-Module Harness Diagnostics Console */}
      <HarnessDiagnosticsDeck
        pins={pins}
        wires={wires}
        nodeVoltages={nodeVoltages}
        wireCurrentsMa={wireCurrentsMa}
        faults={faults}
        activeDTCs={activeDTCs}
        selectedPinId={selectedPinId}
        isPowerOn={isPowerOn}
        isSupplyTripped={isSupplyTripped}
        rpmEmulator={rpmEmulator}
        gaugeTransportMode={gaugeTransportMode}
        expandedByDefault={expandedDiagnosticsByDefault}
        onSelectPin={onSelectPin}
        onAttachProbe={onAttachProbe}
        onToggleCutWire={onToggleCutWire}
        onRemoveFault={onRemoveFault}
        onClearAllFaults={onClearAllFaults}
        onOpenEcuPinouts={onOpenEcuPinouts}
        onToggleTopologyGraph={() =>
          setCanvasViewMode((m) => (m === 'SCHEMATIC' ? 'TOPOLOGY_GRAPH' : 'SCHEMATIC'))
        }
        isTopologyGraphActive={canvasViewMode === 'TOPOLOGY_GRAPH'}
      />

      {/* Wire Color Selector Modal Dialog */}
      {pendingWire && (
        <div className="absolute inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#151921] border border-[#4a5466] rounded-[3px] p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 font-mono text-slate-100">
            <div className="flex items-center justify-between border-b border-[#2b323e] pb-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-bold text-slate-100 uppercase tracking-wide">
                  New Harness Wire Connection
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingWire(null)}
                className="text-slate-400 hover:text-white p-1 rounded-[2px] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-3 text-xs">
              <div className="hw-lcd-well p-2.5 rounded-[2px] flex items-center justify-between">
                <div>
                  <span className="text-[9px] text-slate-500 block">SOURCE TERMINAL</span>
                  <span className="font-bold text-emerald-300">{pendingWire.sourceLabel}</span>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-500" />
                <div className="text-right">
                  <span className="text-[9px] text-slate-500 block">TARGET TERMINAL</span>
                  <span className="font-bold text-amber-300">{pendingWire.targetLabel}</span>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-slate-400 font-bold uppercase">
                  Wire Harness Label / Circuit Note:
                </label>
                <input
                  type="text"
                  maxLength={MAX_WIRE_LABEL_LENGTH}
                  value={selectedWireLabel}
                  onChange={(e) => setSelectedWireLabel(e.target.value)}
                  className="bg-[#0d1016] border border-[#323a48] rounded-[2px] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] text-slate-400 font-bold uppercase">
                  Automotive Wire Color Standard:
                </label>
                <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto p-1 bg-[#0d1016] rounded-[2px] border border-[#2c3340]">
                  {AUTOMOTIVE_WIRE_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c.hex}
                      onClick={() => setSelectedWireColor(c.hex)}
                      className={`flex items-center gap-2 p-2 rounded-[2px] border text-left transition cursor-pointer ${
                        selectedWireColor === c.hex
                          ? 'bg-[#252d3a] border-amber-400 text-white'
                          : 'bg-[#151a22] border-[#2c3340] text-slate-300 hover:border-[#465164]'
                      }`}
                    >
                      <div
                        className="w-4 h-4 rounded-full border border-white/40 shrink-0"
                        style={{ backgroundColor: c.hex }}
                      />
                      <div className="flex flex-col truncate">
                        <span className="font-bold text-[11px] truncate">
                          {c.name.split(' ')[0]}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate">
                          {c.name.split('(')[1]?.replace(')', '') || c.category}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2b323e]">
              <button
                type="button"
                onClick={() => setPendingWire(null)}
                className="hw-btn px-3 py-1.5 text-xs rounded-[2px] text-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddWire(
                    pendingWire.sourceId,
                    pendingWire.targetId,
                    selectedWireColor,
                    selectedWireLabel
                  );
                  setPendingWire(null);
                }}
                className="hw-btn hw-btn-amber px-4 py-1.5 text-xs rounded-[2px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Route Color-Coded Wire</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wire Overview Map Panel */}
      <WireOverviewMapPanel
        isOpen={isWireOverviewOpen}
        onClose={() => {
          setIsWireOverviewOpen(false);
          setFocusedOverviewWireId(null);
        }}
        pins={pins}
        components={components}
        wires={wires}
        nodeVoltages={nodeVoltages}
        wireCurrentsMa={wireCurrentsMa}
        isPowerOn={isPowerOn}
        focusedWireId={focusedOverviewWireId}
        onFocusWire={setFocusedOverviewWireId}
        onSelectPin={onSelectPin}
        onAttachProbe={onAttachProbe}
        onToggleCutWire={onToggleCutWire}
        onDeleteWire={onDeleteWire}
      />

      {/* Searchable Bench Component Library Sidebar */}
      <BenchComponentLibrarySidebar
        isOpen={isLibraryOpen}
        onClose={() => setIsLibraryOpen(false)}
        onAddComponent={(newComp) => {
          onAddComponent?.(newComp);
        }}
        placedComponents={components}
        onDeleteComponent={(compId) => {
          onDeleteComponent?.(compId);
        }}
        onUpdateComponentState={onUpdateComponentState}
      />
    </div>
  );
};
