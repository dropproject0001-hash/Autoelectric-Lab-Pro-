/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Cable,
  Check,
  Cpu,
  Disc,
  Eye,
  EyeOff,
  Layers,
  Link2,
  Scissors,
  Sliders,
  Wrench,
  X,
  ZapOff,
} from 'lucide-react';
import type {
  BenchComponent,
  DiagnosticTroubleCode,
  EcuPin,
  FaultType,
  InjectedFault,
  MultimeterState,
  WireConnection,
} from '../../types/ecu';
import {
  CAD_LAYER_DEFINITIONS,
  type CadCircuitLayerKey,
  estimateComponentCardHeight,
  type RoutedWireGeometry,
  SCHEMATIC_LAYOUT,
  type SchematicThemePalette,
  type WireTagDensity,
} from './schematicCadEngine';
import { formatStandardConnectionTag } from '../../simulation/telemetry/efiHarnessStandard';

export type StudioPanelPresentation = 'docked' | 'drawer' | 'sheet';

export interface SchematicLayerRailProps {
  palette: SchematicThemePalette;
  visibleLayers: Record<CadCircuitLayerKey, boolean>;
  onToggleLayer: (layer: CadCircuitLayerKey) => void;
  onIsolateLayer: (layer: CadCircuitLayerKey) => void;
  onShowAllLayers: () => void;
  showCurrentFlow: boolean;
  onToggleCurrentFlow: () => void;
  showGridZones: boolean;
  onToggleGridZones: () => void;
  tagDensity: WireTagDensity;
  onChangeTagDensity: (density: WireTagDensity) => void;
  wires: WireConnection[];
  routes: Record<string, RoutedWireGeometry>;
  faults: InjectedFault[];
  presentation?: StudioPanelPresentation;
  onClose?: () => void;
}

export const SchematicLayerRail: React.FC<SchematicLayerRailProps> = ({
  palette,
  visibleLayers,
  onToggleLayer,
  onIsolateLayer,
  onShowAllLayers,
  showCurrentFlow,
  onToggleCurrentFlow,
  showGridZones,
  onToggleGridZones,
  tagDensity,
  onChangeTagDensity,
  wires,
  routes,
  faults,
  presentation = 'docked',
  onClose,
}) => {
  const layerStats = useMemo(() => {
    const counts: Record<CadCircuitLayerKey, { total: number; cut: number; faulted: number }> = {
      POWER_KL30: { total: 0, cut: 0, faulted: 0 },
      IGNITION_KL15: { total: 0, cut: 0, faulted: 0 },
      GROUND_KL31: { total: 0, cut: 0, faulted: 0 },
      SENSORS_5V: { total: 0, cut: 0, faulted: 0 },
      ACTUATORS: { total: 0, cut: 0, faulted: 0 },
      CAN_BUS: { total: 0, cut: 0, faulted: 0 },
      CUSTOM: { total: 0, cut: 0, faulted: 0 },
    };

    const faultedPinIds = new Set(
      faults.filter((f) => f.faultType !== 'NONE').map((f) => f.pinId)
    );

    for (const w of wires) {
      const route = routes[w.id];
      if (!route) continue;
      const bucket = counts[route.spec.layerKey];
      bucket.total += 1;
      if (w.isCut) bucket.cut += 1;
      if (faultedPinIds.has(w.sourcePinId) || faultedPinIds.has(w.targetPinId)) {
        bucket.faulted += 1;
      }
    }
    return counts;
  }, [wires, routes, faults]);

  const allVisible = CAD_LAYER_DEFINITIONS.every((l) => visibleLayers[l.key]);

  const isOverlay = presentation !== 'docked';
  const containerClass =
    presentation === 'sheet'
      ? 'absolute inset-x-0 bottom-0 z-40 max-h-[72%] rounded-t-xl border-t shadow-2xl flex flex-col min-h-0 overflow-hidden font-mono text-[10.5px]'
      : presentation === 'drawer'
      ? 'absolute inset-y-0 left-0 z-40 w-[264px] max-w-[85%] border-r shadow-2xl flex flex-col min-h-0 overflow-hidden font-mono text-[10.5px]'
      : 'w-[228px] shrink-0 border-r flex flex-col min-h-0 overflow-hidden font-mono text-[10.5px]';

  const panelBody = (
    <aside
      data-testid="schematic-layer-rail"
      data-presentation={presentation}
      aria-label="Circuit Layer Filters"
      style={{
        backgroundColor: palette.panelBg,
        borderColor: palette.panelBorderStrong,
        color: palette.textPrimary,
      }}
      className={containerClass}
    >
      {presentation === 'sheet' && (
        <div className="pt-2 pb-0.5 flex justify-center shrink-0">
          <span
            className="w-10 h-1 rounded-full"
            style={{ backgroundColor: palette.panelBorderStrong }}
          />
        </div>
      )}
      <div
        style={{
          backgroundColor: palette.panelHeaderBg,
          borderColor: palette.panelBorder,
        }}
        className="px-2.5 py-2 border-b flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: palette.accentCyan }} />
          <span className="font-bold uppercase tracking-wider text-[10px] truncate">
            Circuit Layers
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!allVisible && (
            <button
              type="button"
              onClick={onShowAllLayers}
              style={{
                borderColor: palette.panelBorderStrong,
                color: palette.accentCyan,
              }}
              className="px-2 py-1 border rounded-[2px] text-[9.5px] font-bold uppercase cursor-pointer hover:opacity-85 whitespace-nowrap"
            >
              All
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Hide layer rail"
              style={{ color: palette.textMuted }}
              className="min-w-[32px] min-h-[32px] sm:min-w-[24px] sm:min-h-[24px] flex items-center justify-center rounded-[2px] hover:opacity-80 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1.5">
        {CAD_LAYER_DEFINITIONS.map((layer) => {
          const isOn = visibleLayers[layer.key];
          const stat = layerStats[layer.key];
          const hasIssue = stat.cut > 0 || stat.faulted > 0;
          return (
            <div
              key={layer.key}
              style={{
                backgroundColor: isOn ? palette.wellBg : 'transparent',
                borderColor: hasIssue && isOn ? palette.accentCrimson : palette.wellBorder,
                opacity: isOn ? 1 : 0.55,
              }}
              className="border rounded-[2px] px-2 py-1.5 flex items-center justify-between gap-1.5 transition-opacity"
            >
              <button
                type="button"
                onClick={() => onToggleLayer(layer.key)}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                title={`Toggle ${layer.label} (${layer.standardRef})`}
              >
                {isOn ? (
                  <Eye className="w-3 h-3 shrink-0" style={{ color: palette.accentCyan }} />
                ) : (
                  <EyeOff className="w-3 h-3 shrink-0" style={{ color: palette.textMuted }} />
                )}
                <span
                  className="w-2.5 h-2.5 rounded-[1px] shrink-0 border"
                  style={{
                    backgroundColor: layer.swatchHex,
                    borderColor: palette.wireCasingStroke,
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[10px] truncate">{layer.shortLabel}</div>
                  <div
                    className="text-[8.5px] truncate"
                    style={{ color: palette.textMuted }}
                  >
                    {layer.standardRef}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <span
                  className="text-[9.5px] font-bold tabular-nums"
                  style={{
                    color: hasIssue ? palette.accentCrimson : palette.textSecondary,
                  }}
                  title={`${stat.total} wires${stat.cut ? `, ${stat.cut} open` : ''}${stat.faulted ? `, ${stat.faulted} faulted` : ''}`}
                >
                  {stat.total}
                  {hasIssue ? '!' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onIsolateLayer(layer.key)}
                  style={{
                    borderColor: palette.wellBorder,
                    color: palette.textMuted,
                  }}
                  className="px-1 py-0.5 text-[8.5px] border rounded-[2px] hover:opacity-100 opacity-75 cursor-pointer"
                  title={`Isolate only ${layer.label}`}
                >
                  Solo
                </button>
              </div>
            </div>
          );
        })}

        {/* Display Overlays */}
        <div
          style={{ borderColor: palette.panelBorder }}
          className="mt-1 pt-2 border-t flex flex-col gap-1.5"
        >
          <span
            className="text-[9px] font-bold uppercase tracking-wider px-0.5"
            style={{ color: palette.textMuted }}
          >
            CAD Overlays
          </span>

          <div className="flex flex-col gap-1">
            <span className="text-[9px]" style={{ color: palette.textSecondary }}>
              Wire Callout Density
            </span>
            <div
              style={{
                backgroundColor: palette.wellBg,
                borderColor: palette.wellBorder,
              }}
              className="grid grid-cols-3 gap-0.5 p-0.5 border rounded-[2px]"
            >
              {(
                [
                  { id: 'FULL', label: 'Full' },
                  { id: 'COMPACT', label: 'V/mA' },
                  { id: 'CLEAN', label: 'Clean' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTagDensity(opt.id)}
                  style={{
                    backgroundColor:
                      tagDensity === opt.id ? palette.panelHeaderBg : 'transparent',
                    color: tagDensity === opt.id ? palette.accentCyan : palette.textMuted,
                    borderColor:
                      tagDensity === opt.id ? palette.panelBorderStrong : 'transparent',
                  }}
                  className="py-1 text-[9px] font-bold border rounded-[2px] cursor-pointer whitespace-nowrap"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleCurrentFlow}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: showCurrentFlow ? palette.accentEmerald : palette.wellBorder,
              color: showCurrentFlow ? palette.textPrimary : palette.textMuted,
            }}
            className="px-2 py-1 border rounded-[2px] flex items-center justify-between text-[9.5px] cursor-pointer"
          >
            <span>Current Flow Stream</span>
            <span
              className="font-bold text-[9px]"
              style={{ color: showCurrentFlow ? palette.accentEmerald : palette.textMuted }}
            >
              {showCurrentFlow ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleGridZones}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: showGridZones ? palette.accentCyan : palette.wellBorder,
              color: showGridZones ? palette.textPrimary : palette.textMuted,
            }}
            className="px-2 py-1 border rounded-[2px] flex items-center justify-between text-[9.5px] cursor-pointer"
          >
            <span>DIN Grid &amp; Title Block</span>
            <span
              className="font-bold text-[9px]"
              style={{ color: showGridZones ? palette.accentCyan : palette.textMuted }}
            >
              {showGridZones ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      </div>
    </aside>
  );

  if (!isOverlay) return panelBody;
  return (
    <>
      <div
        className="absolute inset-0 z-30 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      {panelBody}
    </>
  );
};

export interface SchematicMinimapProps {
  palette: SchematicThemePalette;
  canvasWidth: number;
  canvasHeight: number;
  pins: EcuPin[];
  components: BenchComponent[];
  wires: WireConnection[];
  routes: Record<string, RoutedWireGeometry>;
  visibleLayers: Record<CadCircuitLayerKey, boolean>;
  faults: InjectedFault[];
  multimeter: MultimeterState;
  pinCoordsMap: Record<string, { x: number; y: number }>;
  viewportRect: { x: number; y: number; w: number; h: number };
  onNavigateToPoint: (canvasX: number, canvasY: number) => void;
}

export const SchematicMinimap: React.FC<SchematicMinimapProps> = ({
  palette,
  canvasWidth,
  canvasHeight,
  pins,
  components,
  wires,
  routes,
  visibleLayers,
  faults,
  multimeter,
  pinCoordsMap,
  viewportRect,
  onNavigateToPoint,
}) => {
  const miniW = 196;
  const miniH = Math.round((canvasHeight / canvasWidth) * miniW);

  const handlePointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.buttons !== 1 && e.type === 'pointermove') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fracX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const fracY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onNavigateToPoint(fracX * canvasWidth, fracY * canvasHeight);
  };

  const redCoord = multimeter.redProbe.attachedToPinId
    ? pinCoordsMap[multimeter.redProbe.attachedToPinId]
    : null;
  const blackCoord = multimeter.blackProbe.attachedToPinId
    ? pinCoordsMap[multimeter.blackProbe.attachedToPinId]
    : null;

  return (
    <div
      data-testid="schematic-minimap"
      style={{
        backgroundColor: palette.minimapBg,
        borderColor: palette.panelBorderStrong,
      }}
      className="absolute bottom-3 right-3 z-20 border rounded-[3px] p-1.5 shadow-lg select-none"
    >
      <div
        className="flex items-center justify-between text-[8.5px] font-mono uppercase tracking-wider mb-1 px-0.5"
        style={{ color: palette.textMuted }}
      >
        <span>Viewport Map</span>
        <span>Click / Drag</span>
      </div>
      <svg
        width={miniW}
        height={miniH}
        viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
        onPointerDown={handlePointer}
        onPointerMove={handlePointer}
        className="block cursor-crosshair rounded-[1px]"
        style={{
          backgroundColor: palette.sheetBg,
          border: `1px solid ${palette.wellBorder}`,
        }}
      >
        {/* ECU block */}
        <rect
          x={SCHEMATIC_LAYOUT.ECU_BOX_X}
          y={SCHEMATIC_LAYOUT.ECU_BOX_Y}
          width={SCHEMATIC_LAYOUT.ECU_BOX_WIDTH}
          height={
            SCHEMATIC_LAYOUT.ECU_FIRST_ROW_OFFSET +
            pins.length * SCHEMATIC_LAYOUT.ECU_ROW_PITCH +
            8
          }
          fill={palette.panelHeaderBg}
          stroke={palette.panelBorderStrong}
          strokeWidth="6"
        />
        {/* Components */}
        {components.map((comp) => (
          <rect
            key={comp.id}
            x={comp.x}
            y={comp.y}
            width={SCHEMATIC_LAYOUT.COMP_WIDTH}
            height={estimateComponentCardHeight(comp)}
            fill={palette.panelHeaderBg}
            stroke={palette.panelBorder}
            strokeWidth="5"
          />
        ))}
        {/* Wires */}
        {wires.map((w) => {
          const r = routes[w.id];
          if (!r || !visibleLayers[r.spec.layerKey]) return null;
          return (
            <path
              key={w.id}
              d={r.orthogonalPathD}
              fill="none"
              stroke={w.isCut ? palette.accentCrimson : r.spec.primaryColorHex}
              strokeWidth="6"
              opacity={w.isCut ? 0.5 : 0.85}
            />
          );
        })}
        {/* Fault hotspots */}
        {faults
          .filter((f) => f.faultType !== 'NONE')
          .map((f) => {
            const pt = pinCoordsMap[f.pinId];
            if (!pt) return null;
            return (
              <circle
                key={`mf-${f.pinId}`}
                cx={pt.x}
                cy={pt.y}
                r="16"
                fill={palette.accentCrimson}
                opacity="0.9"
              />
            );
          })}
        {/* Probe markers */}
        {redCoord && (
          <circle cx={redCoord.x} cy={redCoord.y} r="13" fill="#ef4444" stroke="#ffffff" strokeWidth="4" />
        )}
        {blackCoord && (
          <circle cx={blackCoord.x} cy={blackCoord.y} r="13" fill="#334155" stroke="#ffffff" strokeWidth="4" />
        )}
        {/* Active viewport lens */}
        <rect
          x={viewportRect.x}
          y={viewportRect.y}
          width={viewportRect.w}
          height={viewportRect.h}
          fill={palette.minimapViewportFill}
          stroke={palette.minimapViewportStroke}
          strokeWidth="8"
        />
      </svg>
    </div>
  );
};

export interface SchematicInspectorRailProps {
  palette: SchematicThemePalette;
  pins: EcuPin[];
  components: BenchComponent[];
  wires: WireConnection[];
  routes: Record<string, RoutedWireGeometry>;
  nodeVoltages: Record<string, number>;
  wireCurrentsMa: Record<string, number>;
  faults: InjectedFault[];
  activeDTCs: DiagnosticTroubleCode[];
  selectedPinId: string | null;
  selectedWireId: string | null;
  multimeter: MultimeterState;
  isPowerOn: boolean;
  onSelectPin: (pinId: string) => void;
  onSelectWire: (wireId: string | null) => void;
  onAttachProbe: (color: 'red' | 'black', pinId: string, label: string) => void;
  onToggleCutWire: (wireId: string) => void;
  onStartWireFromPin: (pin: { id: string; label: string }) => void;
  onAddFault?: (pinId: string, faultType: FaultType, description: string) => void;
  onRemoveFault?: (pinId: string) => void;
  onOpenEcuPinouts?: () => void;
  presentation?: StudioPanelPresentation;
  onClose?: () => void;
}

export const SchematicInspectorRail: React.FC<SchematicInspectorRailProps> = ({
  palette,
  pins,
  components,
  wires,
  routes,
  nodeVoltages,
  wireCurrentsMa,
  faults,
  activeDTCs,
  selectedPinId,
  selectedWireId,
  multimeter,
  isPowerOn,
  onSelectPin,
  onSelectWire,
  onAttachProbe,
  onToggleCutWire,
  onStartWireFromPin,
  onAddFault,
  onRemoveFault,
  onOpenEcuPinouts,
  presentation = 'docked',
  onClose,
}) => {
  const inspectedWire = useMemo(
    () => (selectedWireId ? wires.find((w) => w.id === selectedWireId) ?? null : null),
    [selectedWireId, wires]
  );

  const inspectedEcuPin = useMemo(
    () => (selectedPinId ? pins.find((p) => p.id === selectedPinId) ?? null : null),
    [selectedPinId, pins]
  );

  const inspectedCompPin = useMemo(() => {
    if (!selectedPinId || inspectedEcuPin) return null;
    for (const c of components) {
      const cp = c.pins.find((p) => p.id === selectedPinId);
      if (cp) return { comp: c, pin: cp };
    }
    return null;
  }, [selectedPinId, inspectedEcuPin, components]);

  const pinTag = useMemo(
    () => (selectedPinId ? formatStandardConnectionTag(selectedPinId, pins) : null),
    [selectedPinId, pins]
  );

  const connectedWires = useMemo(() => {
    if (!selectedPinId) return [];
    return wires.filter(
      (w) => w.sourcePinId === selectedPinId || w.targetPinId === selectedPinId
    );
  }, [selectedPinId, wires]);

  const activePinFault = useMemo(
    () =>
      selectedPinId
        ? faults.find((f) => f.pinId === selectedPinId && f.faultType !== 'NONE') ?? null
        : null,
    [selectedPinId, faults]
  );

  const relatedDtcs = useMemo(() => {
    if (!selectedPinId) return [];
    return activeDTCs.filter((d) => d.associatedPinIds.includes(selectedPinId));
  }, [selectedPinId, activeDTCs]);

  const redV = multimeter.redProbe.attachedToPinId
    ? nodeVoltages[multimeter.redProbe.attachedToPinId] ?? 0
    : 0;
  const blackV = multimeter.blackProbe.attachedToPinId
    ? nodeVoltages[multimeter.blackProbe.attachedToPinId] ?? 0
    : 0;
  const dmmDeltaV = redV - blackV;

  const isOverlay = presentation !== 'docked';
  const inspectorContainerClass =
    presentation === 'sheet'
      ? 'absolute inset-x-0 bottom-0 z-40 max-h-[75%] rounded-t-xl border-t shadow-2xl flex flex-col min-h-0 overflow-hidden font-mono text-[10.5px]'
      : presentation === 'drawer'
      ? 'absolute inset-y-0 right-0 z-40 w-[292px] max-w-[88%] border-l shadow-2xl flex flex-col min-h-0 overflow-hidden font-mono text-[10.5px]'
      : 'w-[272px] shrink-0 border-l flex flex-col min-h-0 overflow-hidden font-mono text-[10.5px]';

  const inspectorBody = (
    <aside
      data-testid="schematic-inspector-rail"
      data-presentation={presentation}
      aria-label="Electrical CAD Inspector"
      style={{
        backgroundColor: palette.panelBg,
        borderColor: palette.panelBorderStrong,
        color: palette.textPrimary,
      }}
      className={inspectorContainerClass}
    >
      {presentation === 'sheet' && (
        <div className="pt-2 pb-0.5 flex justify-center shrink-0">
          <span
            className="w-10 h-1 rounded-full"
            style={{ backgroundColor: palette.panelBorderStrong }}
          />
        </div>
      )}
      {/* Rail Header */}
      <div
        style={{
          backgroundColor: palette.panelHeaderBg,
          borderColor: palette.panelBorder,
        }}
        className="px-2.5 py-2 border-b flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Sliders className="w-3.5 h-3.5 shrink-0" style={{ color: palette.accentAmber }} />
          <span className="font-bold uppercase tracking-wider text-[10px] truncate">
            Electrical Inspector
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide electrical inspector"
            style={{ color: palette.textMuted }}
            className="min-w-[32px] min-h-[32px] sm:min-w-[24px] sm:min-h-[24px] flex items-center justify-center rounded-[2px] hover:opacity-80 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col gap-2.5">
        {/* Live Bench DMM Summary Strip */}
        <div
          style={{
            backgroundColor: palette.wellBg,
            borderColor: palette.wellBorder,
          }}
          className="border rounded-[2px] p-2 flex flex-col gap-1"
        >
          <div className="flex items-center justify-between text-[9px] uppercase tracking-wider">
            <span style={{ color: palette.textMuted }}>Live DMM Delta (V+ / COM)</span>
            <span
              className="font-bold"
              style={{ color: isPowerOn ? palette.accentEmerald : palette.textMuted }}
            >
              {isPowerOn ? 'BUS LIVE' : 'STANDBY'}
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <span
              className="text-lg font-bold tabular-nums"
              style={{ color: palette.accentAmber }}
            >
              {dmmDeltaV.toFixed(2)}
              <span className="text-[10px] ml-1" style={{ color: palette.textMuted }}>
                VDC
              </span>
            </span>
            <span className="text-[9px] tabular-nums" style={{ color: palette.textSecondary }}>
              R:{redV.toFixed(1)}V · B:{blackV.toFixed(1)}V
            </span>
          </div>
        </div>

        {/* Wire Inspector Mode (when a wire is explicitly selected) */}
        {inspectedWire && routes[inspectedWire.id] && (() => {
          const route = routes[inspectedWire.id];
          const srcV = nodeVoltages[inspectedWire.sourcePinId] ?? 0;
          const tgtV = nodeVoltages[inspectedWire.targetPinId] ?? 0;
          const deltaV = Math.abs(srcV - tgtV);
          const currentMa = Math.abs(wireCurrentsMa[inspectedWire.id] ?? 0);
          const powerMw = deltaV * currentMa;

          return (
            <div
              style={{
                backgroundColor: palette.wellBg,
                borderColor: inspectedWire.isCut ? palette.accentCrimson : palette.accentCyan,
              }}
              className="border rounded-[2px] p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-1.5 border-b pb-1.5" style={{ borderColor: palette.wellBorder }}>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-3 h-3 rounded-[1px] shrink-0 border"
                    style={{
                      backgroundColor: inspectedWire.isCut
                        ? palette.wireCutStroke
                        : route.spec.primaryColorHex,
                      borderColor: palette.wireCasingStroke,
                    }}
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-[11px] truncate">
                      {route.spec.circuitCode} · {inspectedWire.label}
                    </div>
                    <div className="text-[9px]" style={{ color: palette.textMuted }}>
                      {route.spec.specCompact} · {route.spec.corridor.replace(/_/g, ' ')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectWire(null)}
                  style={{ color: palette.textMuted }}
                  className="p-0.5 cursor-pointer"
                  aria-label="Close wire inspection"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[9.5px]">
                <div className="p-1.5 rounded-[2px] border" style={{ borderColor: palette.wellBorder }}>
                  <div style={{ color: palette.textMuted }}>CURRENT</div>
                  <div className="font-bold tabular-nums text-[11px]" style={{ color: palette.accentEmerald }}>
                    {currentMa.toFixed(1)} mA
                  </div>
                </div>
                <div className="p-1.5 rounded-[2px] border" style={{ borderColor: palette.wellBorder }}>
                  <div style={{ color: palette.textMuted }}>VOLTAGE DROP</div>
                  <div className="font-bold tabular-nums text-[11px]" style={{ color: palette.accentAmber }}>
                    {deltaV.toFixed(3)} V
                  </div>
                </div>
                <div className="p-1.5 rounded-[2px] border" style={{ borderColor: palette.wellBorder }}>
                  <div style={{ color: palette.textMuted }}>CONDUCTOR R</div>
                  <div className="font-bold tabular-nums">
                    {inspectedWire.isCut ? 'OL (∞ Ω)' : `${inspectedWire.resistance.toFixed(2)} Ω`}
                  </div>
                </div>
                <div className="p-1.5 rounded-[2px] border" style={{ borderColor: palette.wellBorder }}>
                  <div style={{ color: palette.textMuted }}>DISSIPATION</div>
                  <div className="font-bold tabular-nums">{powerMw.toFixed(1)} mW</div>
                </div>
              </div>

              <div className="text-[9px] leading-snug" style={{ color: palette.textMuted }}>
                EMI Rule: {route.spec.emiRule}
              </div>

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleCutWire(inspectedWire.id)}
                  style={{
                    borderColor: inspectedWire.isCut ? palette.accentEmerald : palette.accentCrimson,
                    color: inspectedWire.isCut ? palette.accentEmerald : palette.accentCrimson,
                  }}
                  className="flex-1 py-1 px-2 border rounded-[2px] text-[9.5px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {inspectedWire.isCut ? (
                    <>
                      <Wrench className="w-3 h-3" />
                      <span>Repair Wire</span>
                    </>
                  ) : (
                    <>
                      <Scissors className="w-3 h-3" />
                      <span>Cut Open</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectPin(inspectedWire.sourcePinId)}
                  style={{
                    borderColor: palette.panelBorderStrong,
                    color: palette.textPrimary,
                  }}
                  className="py-1 px-2 border rounded-[2px] text-[9.5px] font-bold cursor-pointer whitespace-nowrap"
                >
                  Source Pin
                </button>
              </div>
            </div>
          );
        })()}

        {/* Pin / Terminal Inspector */}
        {selectedPinId && (inspectedEcuPin || inspectedCompPin) ? (
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: activePinFault ? palette.accentCrimson : palette.wellBorder,
            }}
            className="border rounded-[2px] p-2.5 flex flex-col gap-2"
          >
            <div
              className="flex items-start justify-between gap-2 border-b pb-1.5"
              style={{ borderColor: palette.wellBorder }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 shrink-0" style={{ color: palette.accentCyan }} />
                  <span className="font-bold text-[11px] truncate">
                    {inspectedEcuPin
                      ? `Pin #${inspectedEcuPin.pinNumber} · ${inspectedEcuPin.label}`
                      : `${inspectedCompPin!.comp.name} · ${inspectedCompPin!.pin.label}`}
                  </span>
                </div>
                <div className="text-[9px] mt-0.5 truncate" style={{ color: palette.textMuted }}>
                  {inspectedEcuPin ? inspectedEcuPin.name : inspectedCompPin!.pin.type.toUpperCase()}
                </div>
              </div>
              {onOpenEcuPinouts && inspectedEcuPin && (
                <button
                  type="button"
                  onClick={onOpenEcuPinouts}
                  style={{
                    borderColor: palette.panelBorderStrong,
                    color: palette.accentCyan,
                  }}
                  className="px-1.5 py-0.5 border rounded-[2px] text-[8.5px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  OEM Plug
                </button>
              )}
            </div>

            {pinTag && (
              <div
                style={{
                  backgroundColor: palette.panelHeaderBg,
                  borderColor: palette.wellBorder,
                  color: palette.accentCyan,
                }}
                className="px-2 py-1 border rounded-[2px] text-[9.5px] font-bold truncate"
                title={pinTag.formattedTag}
              >
                {pinTag.formattedTag}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 text-[9.5px]">
              <div className="p-1.5 rounded-[2px] border" style={{ borderColor: palette.wellBorder }}>
                <div style={{ color: palette.textMuted }}>LIVE VOLTAGE</div>
                <div
                  className="text-sm font-bold tabular-nums"
                  style={{ color: activePinFault ? palette.accentCrimson : palette.accentAmber }}
                >
                  {(nodeVoltages[selectedPinId] ?? inspectedEcuPin?.nominalVoltage ?? 0).toFixed(2)} V
                </div>
              </div>
              <div className="p-1.5 rounded-[2px] border" style={{ borderColor: palette.wellBorder }}>
                <div style={{ color: palette.textMuted }}>NOMINAL / Z</div>
                <div className="text-[10.5px] font-bold tabular-nums">
                  {inspectedEcuPin
                    ? `${inspectedEcuPin.nominalVoltage.toFixed(1)}V · ${
                        inspectedEcuPin.internalResistance >= 1000
                          ? `${(inspectedEcuPin.internalResistance / 1000).toFixed(1)}kΩ`
                          : `${inspectedEcuPin.internalResistance}Ω`
                      }`
                    : `${(inspectedCompPin?.pin.nominalVoltage ?? 0).toFixed(1)}V`}
                </div>
              </div>
            </div>

            {activePinFault && (
              <div
                style={{
                  borderColor: palette.accentCrimson,
                  color: palette.accentCrimson,
                }}
                className="border rounded-[2px] p-2 text-[9.5px] flex flex-col gap-1"
              >
                <div className="flex items-center justify-between font-bold">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    <span>{activePinFault.faultType.replace(/_/g, ' ')}</span>
                  </span>
                  {onRemoveFault && (
                    <button
                      type="button"
                      onClick={() => onRemoveFault(selectedPinId)}
                      style={{
                        borderColor: palette.accentEmerald,
                        color: palette.accentEmerald,
                      }}
                      className="px-1.5 py-0.5 border rounded-[2px] text-[8.5px] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div style={{ color: palette.textSecondary }}>{activePinFault.description}</div>
              </div>
            )}

            {relatedDtcs.length > 0 && (
              <div className="flex flex-col gap-1">
                {relatedDtcs.map((dtc) => (
                  <div
                    key={dtc.code}
                    style={{ borderColor: palette.accentAmber, color: palette.accentAmber }}
                    className="border rounded-[2px] px-2 py-1 text-[9px] flex items-center justify-between gap-1"
                  >
                    <span className="font-bold">{dtc.code}</span>
                    <span className="truncate" style={{ color: palette.textSecondary }}>
                      {dtc.description}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Instrument Actions */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onAttachProbe(
                    'red',
                    selectedPinId,
                    inspectedEcuPin
                      ? `${inspectedEcuPin.label} (${inspectedEcuPin.name})`
                      : `${inspectedCompPin!.comp.name}: ${inspectedCompPin!.pin.label}`
                  )
                }
                style={{ borderColor: '#ef4444', color: '#ef4444' }}
                className="py-1 px-1.5 border rounded-[2px] text-[9.5px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Disc className="w-3 h-3 shrink-0" />
                <span>Red Probe</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onAttachProbe(
                    'black',
                    selectedPinId,
                    inspectedEcuPin
                      ? `${inspectedEcuPin.label} (${inspectedEcuPin.name})`
                      : `${inspectedCompPin!.comp.name}: ${inspectedCompPin!.pin.label}`
                  )
                }
                style={{ borderColor: palette.panelBorderStrong, color: palette.textPrimary }}
                className="py-1 px-1.5 border rounded-[2px] text-[9.5px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Disc className="w-3 h-3 shrink-0" />
                <span>COM Probe</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                onStartWireFromPin({
                  id: selectedPinId,
                  label: inspectedEcuPin
                    ? inspectedEcuPin.label
                    : `${inspectedCompPin!.comp.name}: ${inspectedCompPin!.pin.label}`,
                })
              }
              style={{
                borderColor: palette.accentAmber,
                color: palette.accentAmber,
              }}
              className="py-1 px-2 border rounded-[2px] text-[9.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-3 h-3 shrink-0" />
              <span>Route Wire From Terminal</span>
            </button>

            {inspectedEcuPin && onAddFault && !activePinFault && (
              <div className="flex items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onAddFault(
                      selectedPinId,
                      'OPEN_CIRCUIT',
                      'High impedance / disconnected terminal'
                    )
                  }
                  style={{ borderColor: palette.wellBorder, color: palette.accentAmber }}
                  className="flex-1 py-1 px-1 border rounded-[2px] text-[8.5px] font-bold cursor-pointer whitespace-nowrap"
                >
                  +Open
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAddFault(
                      selectedPinId,
                      'SHORT_TO_GND',
                      '0V hard short to chassis ground'
                    )
                  }
                  style={{ borderColor: palette.wellBorder, color: palette.accentCrimson }}
                  className="flex-1 py-1 px-1 border rounded-[2px] text-[8.5px] font-bold cursor-pointer whitespace-nowrap"
                >
                  +Gnd Short
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAddFault(
                      selectedPinId,
                      'HIGH_RESISTANCE_50R',
                      'Voltage drop across corroded connector pin'
                    )
                  }
                  style={{ borderColor: palette.wellBorder, color: palette.accentAmber }}
                  className="flex-1 py-1 px-1 border rounded-[2px] text-[8.5px] font-bold cursor-pointer whitespace-nowrap"
                >
                  +50Ω
                </button>
              </div>
            )}

            {/* Connected Harness Conductors */}
            <div className="pt-1 border-t" style={{ borderColor: palette.wellBorder }}>
              <div
                className="text-[9px] font-bold uppercase tracking-wider mb-1 flex items-center justify-between"
                style={{ color: palette.textMuted }}
              >
                <span>Connected Conductors</span>
                <span className="tabular-nums">{connectedWires.length}</span>
              </div>
              {connectedWires.length === 0 ? (
                <div className="text-[9.5px] italic" style={{ color: palette.textMuted }}>
                  No wires attached to this terminal.
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  {connectedWires.map((w) => {
                    const r = routes[w.id];
                    const ma = Math.abs(wireCurrentsMa[w.id] ?? 0);
                    return (
                      <div
                        key={w.id}
                        onClick={() => onSelectWire(w.id)}
                        style={{
                          borderColor:
                            selectedWireId === w.id ? palette.accentCyan : palette.wellBorder,
                        }}
                        className="border rounded-[2px] px-1.5 py-1 flex items-center justify-between gap-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-[1px] shrink-0"
                            style={{
                              backgroundColor: w.isCut
                                ? palette.wireCutStroke
                                : r?.spec.primaryColorHex || w.color,
                            }}
                          />
                          <span className="truncate text-[9.5px] font-semibold">
                            {r?.spec.circuitCode} {r?.spec.specCompact}
                          </span>
                        </div>
                        <span
                          className="text-[9px] tabular-nums shrink-0 font-bold"
                          style={{
                            color: w.isCut ? palette.accentCrimson : palette.accentEmerald,
                          }}
                        >
                          {w.isCut ? 'OPEN' : `${ma.toFixed(0)}mA`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.wellBorder,
              color: palette.textMuted,
            }}
            className="border rounded-[2px] p-4 text-center flex flex-col items-center gap-1.5"
          >
            <Cable className="w-5 h-5 opacity-60" />
            <span className="text-[10px] font-bold" style={{ color: palette.textSecondary }}>
              Select any Pin or Wire
            </span>
            <span className="text-[9px] leading-relaxed">
              Click any ECU pin, sensor terminal, or orthogonal bus wire to inspect live MNA voltage, current draw, SAE/DIN gauge specs, and fault controls.
            </span>
          </div>
        )}

        {/* Active Fault Quick Summary */}
        {faults.filter((f) => f.faultType !== 'NONE').length > 0 && (
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.accentCrimson,
            }}
            className="border rounded-[2px] p-2 flex flex-col gap-1"
          >
            <div
              className="text-[9px] font-bold uppercase tracking-wider flex items-center gap-1"
              style={{ color: palette.accentCrimson }}
            >
              <ZapOff className="w-3 h-3" />
              <span>Active Harness Faults ({faults.filter((f) => f.faultType !== 'NONE').length})</span>
            </div>
            {faults
              .filter((f) => f.faultType !== 'NONE')
              .map((f) => {
                const pin = pins.find((p) => p.id === f.pinId);
                return (
                  <div
                    key={f.pinId}
                    className="flex items-center justify-between gap-1 text-[9.5px]"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPin(f.pinId)}
                      className="truncate text-left hover:underline cursor-pointer"
                    >
                      {pin ? `#${pin.pinNumber} ${pin.label}` : f.pinId}: {f.faultType.replace(/_/g, ' ')}
                    </button>
                    {onRemoveFault && (
                      <button
                        type="button"
                        onClick={() => onRemoveFault(f.pinId)}
                        style={{ color: palette.accentEmerald }}
                        className="p-0.5 cursor-pointer shrink-0"
                        title="Clear fault"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </aside>
  );

  if (!isOverlay) return inspectorBody;
  return (
    <>
      <div
        className="absolute inset-0 z-30 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      {inspectorBody}
    </>
  );
};
