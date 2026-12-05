/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Cpu, GitBranch, ShieldCheck } from 'lucide-react';
import type {
  DetailedPcbComponent,
  ExtendedImageAnalysisNet,
} from './pcbScannerTypes';

interface PcbSchematicDiagramViewProps {
  boardTitle: string;
  isUploadedPhotoBoard: boolean;
  components: DetailedPcbComponent[];
  nets: ExtendedImageAnalysisNet[];
  selectedCompRef: string | null;
  effectiveNetId: string | null;
  getNetColor: (netName: string) => string;
  onSelectComponent: (refDes: string) => void;
  onSelectNet: (netName: string) => void;
  onOpenInspector?: (refDes: string) => void;
}

type SchematicColumnId = 'INPUT_PWR' | 'PROTECT_REG' | 'LOGIC_BUS' | 'DRIVERS' | 'PASSIVES';

interface SchematicColumnDef {
  id: SchematicColumnId;
  title: string;
}

const COLUMNS: readonly SchematicColumnDef[] = [
  { id: 'INPUT_PWR', title: 'Input & Power' },
  { id: 'PROTECT_REG', title: 'Protection & Reg' },
  { id: 'LOGIC_BUS', title: 'MCU & Bus ICs' },
  { id: 'DRIVERS', title: 'Power Drivers' },
  { id: 'PASSIVES', title: 'Passives & Shunts' },
];

type SymbolKind =
  | 'RESISTOR'
  | 'CAPACITOR'
  | 'INDUCTOR'
  | 'DIODE'
  | 'MOSFET'
  | 'FUSE'
  | 'CONNECTOR'
  | 'IC';

function classifyColumn(comp: DetailedPcbComponent): SchematicColumnId {
  const cat = (comp.category || '').toUpperCase();
  const ref = (comp.refDes || '').toUpperCase();
  const fn = `${comp.circuitFunction || ''} ${comp.marking || ''}`.toUpperCase();

  if (cat.includes('CONNECTOR') || ref.startsWith('J') || ref.startsWith('P') || cat.includes('FUSE') || ref.startsWith('F')) {
    return 'INPUT_PWR';
  }
  if (
    cat.includes('TVS') ||
    cat.includes('DIODE') ||
    cat.includes('ZENER') ||
    cat.includes('REGULATOR') ||
    fn.includes('LDO') ||
    fn.includes('POLARITY') ||
    ref.startsWith('D') ||
    ref.startsWith('ZD')
  ) {
    return 'PROTECT_REG';
  }
  if (
    cat.includes('MICROCONTROLLER') ||
    cat.includes('MCU') ||
    cat.includes('CPU') ||
    cat.includes('CAN') ||
    cat.includes('LIN') ||
    cat.includes('EEPROM') ||
    cat.includes('FLASH') ||
    cat.includes('TRANSCEIVER')
  ) {
    return 'LOGIC_BUS';
  }
  if (
    cat.includes('MOSFET') ||
    cat.includes('IGBT') ||
    cat.includes('DRIVER') ||
    cat.includes('TRANSISTOR') ||
    ref.startsWith('Q')
  ) {
    return 'DRIVERS';
  }
  if (
    cat.includes('RES') ||
    cat.includes('SHUNT') ||
    cat.includes('CAP') ||
    cat.includes('IND') ||
    cat.includes('CHOKE') ||
    cat.includes('TEST') ||
    ref.startsWith('R') ||
    ref.startsWith('C') ||
    ref.startsWith('L') ||
    ref.startsWith('TP')
  ) {
    return 'PASSIVES';
  }
  return 'LOGIC_BUS';
}

function classifySymbol(comp: DetailedPcbComponent): SymbolKind {
  const cat = (comp.category || '').toUpperCase();
  const ref = (comp.refDes || '').toUpperCase();
  if (cat.includes('FUSE') || ref.startsWith('F')) return 'FUSE';
  if (cat.includes('CONNECTOR') || ref.startsWith('J')) return 'CONNECTOR';
  if (cat.includes('IND') || cat.includes('CHOKE') || ref.startsWith('L') || ref.startsWith('FB')) {
    return 'INDUCTOR';
  }
  if (cat.includes('CAP') || cat.includes('TANTALUM') || ref.startsWith('C')) return 'CAPACITOR';
  if (cat.includes('RES') || cat.includes('SHUNT') || ref.startsWith('R')) return 'RESISTOR';
  if (cat.includes('DIODE') || cat.includes('TVS') || cat.includes('ZENER') || ref.startsWith('D')) {
    return 'DIODE';
  }
  if (cat.includes('MOSFET') || cat.includes('IGBT') || cat.includes('TRANSISTOR') || ref.startsWith('Q')) {
    return 'MOSFET';
  }
  return 'IC';
}

function renderSymbolGlyph(kind: SymbolKind, x: number, y: number, stroke: string) {
  switch (kind) {
    case 'RESISTOR':
      return (
        <g stroke={stroke} strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={x} y1={y + 12} x2={x + 10} y2={y + 12} />
          <polyline points={`${x + 10},${y + 12} ${x + 14},${y + 5} ${x + 20},${y + 19} ${x + 26},${y + 5} ${x + 32},${y + 19} ${x + 36},${y + 12}`} />
          <line x1={x + 36} y1={y + 12} x2={x + 46} y2={y + 12} />
        </g>
      );
    case 'CAPACITOR':
      return (
        <g stroke={stroke} strokeWidth="1.8" fill="none" strokeLinecap="round">
          <line x1={x} y1={y + 12} x2={x + 19} y2={y + 12} />
          <line x1={x + 19} y1={y + 3} x2={x + 19} y2={y + 21} />
          <line x1={x + 27} y1={y + 3} x2={x + 27} y2={y + 21} />
          <line x1={x + 27} y1={y + 12} x2={x + 46} y2={y + 12} />
        </g>
      );
    case 'INDUCTOR':
      return (
        <g stroke={stroke} strokeWidth="1.7" fill="none" strokeLinecap="round">
          <line x1={x} y1={y + 14} x2={x + 8} y2={y + 14} />
          <path d={`M ${x + 8} ${y + 14} A 5 5 0 0 1 ${x + 18} ${y + 14} A 5 5 0 0 1 ${x + 28} ${y + 14} A 5 5 0 0 1 ${x + 38} ${y + 14}`} />
          <line x1={x + 38} y1={y + 14} x2={x + 46} y2={y + 14} />
        </g>
      );
    case 'DIODE':
      return (
        <g stroke={stroke} strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={x} y1={y + 12} x2={x + 15} y2={y + 12} />
          <polygon points={`${x + 15},${y + 5} ${x + 15},${y + 19} ${x + 29},${y + 12}`} fill={stroke} fillOpacity="0.22" />
          <line x1={x + 29} y1={y + 5} x2={x + 29} y2={y + 19} />
          <line x1={x + 29} y1={y + 12} x2={x + 46} y2={y + 12} />
        </g>
      );
    case 'MOSFET':
      return (
        <g stroke={stroke} strokeWidth="1.6" fill="none" strokeLinecap="round">
          <line x1={x + 4} y1={y + 12} x2={x + 16} y2={y + 12} />
          <line x1={x + 16} y1={y + 4} x2={x + 16} y2={y + 20} />
          <line x1={x + 21} y1={y + 4} x2={x + 21} y2={y + 20} strokeDasharray="3,2" />
          <line x1={x + 21} y1={y + 6} x2={x + 36} y2={y + 6} />
          <line x1={x + 21} y1={y + 18} x2={x + 36} y2={y + 18} />
          <line x1={x + 36} y1={y + 2} x2={x + 36} y2={y + 6} />
          <line x1={x + 36} y1={y + 18} x2={x + 36} y2={y + 23} />
        </g>
      );
    case 'FUSE':
      return (
        <g stroke={stroke} strokeWidth="1.6" fill="none" strokeLinecap="round">
          <line x1={x} y1={y + 12} x2={x + 11} y2={y + 12} />
          <rect x={x + 11} y={y + 6} width="24" height="12" rx="1.5" />
          <path d={`M ${x + 11} ${y + 12} Q ${x + 17} ${y + 7} ${x + 23} ${y + 12} T ${x + 35} ${y + 12}`} />
          <line x1={x + 35} y1={y + 12} x2={x + 46} y2={y + 12} />
        </g>
      );
    case 'CONNECTOR':
      return (
        <g stroke={stroke} strokeWidth="1.6" fill="none">
          <rect x={x + 8} y={y + 3} width="28" height="18" rx="2" />
          <circle cx={x + 16} cy={y + 9} r="2" fill={stroke} />
          <circle cx={x + 16} cy={y + 15} r="2" fill={stroke} />
          <circle cx={x + 28} cy={y + 9} r="2" fill={stroke} />
          <circle cx={x + 28} cy={y + 15} r="2" fill={stroke} />
        </g>
      );
    case 'IC':
    default:
      return (
        <g stroke={stroke} strokeWidth="1.6" fill="none">
          <rect x={x + 10} y={y + 3} width="26" height="18" rx="2" fill={stroke} fillOpacity="0.1" />
          <circle cx={x + 15} cy={y + 7.5} r="1.5" fill={stroke} />
          <line x1={x + 4} y1={y + 8} x2={x + 10} y2={y + 8} />
          <line x1={x + 4} y1={y + 16} x2={x + 10} y2={y + 16} />
          <line x1={x + 36} y1={y + 8} x2={x + 42} y2={y + 8} />
          <line x1={x + 36} y1={y + 16} x2={x + 42} y2={y + 16} />
        </g>
      );
  }
}

interface PlacedNode {
  comp: DetailedPcbComponent;
  colIdx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  symbol: SymbolKind;
  assignedNetCount: number;
  unassignedPinCount: number;
}

/**
 * Topology-driven Schematic Diagram View for PCB Scanner.
 * Renders IEC/SAE symbols grouped into functional columns and draws orthogonal
 * schematic wires strictly for real shared nets — explicitly distinguishing verified
 * traces (solid) from unverified optical links (dashed) and floating pins.
 */
export const PcbSchematicDiagramView: React.FC<PcbSchematicDiagramViewProps> = ({
  boardTitle,
  isUploadedPhotoBoard,
  components,
  nets,
  selectedCompRef,
  effectiveNetId,
  getNetColor,
  onSelectComponent,
  onSelectNet,
  onOpenInspector,
}) => {
  const [schematicZoom, setSchematicZoom] = useState<0.75 | 1 | 1.25>(1);

  const selectedNode = useMemo(
    () => components.find((c) => c.refDes === selectedCompRef) || null,
    [components, selectedCompRef]
  );

  const layout = useMemo(() => {
    const grouped = new Map<SchematicColumnId, DetailedPcbComponent[]>();
    for (const col of COLUMNS) grouped.set(col.id, []);
    for (const comp of components) {
      const col = classifyColumn(comp);
      grouped.get(col)!.push(comp);
    }

    const activeCols = COLUMNS.filter((c) => (grouped.get(c.id)?.length || 0) > 0);
    const colWidth = 236;
    const cardW = 192;
    const cardH = 88;
    const rowGap = 28;
    const topPad = 56;
    const leftPad = 32;

    const nodes: PlacedNode[] = [];
    const nodeByRef = new Map<string, PlacedNode>();
    let maxRows = 1;

    activeCols.forEach((col, colIdx) => {
      const list = (grouped.get(col.id) || []).sort((a, b) => a.bbox.ymin - b.bbox.ymin);
      maxRows = Math.max(maxRows, list.length);
      list.forEach((comp, rowIdx) => {
        const pins = comp.pinSpecs || [];
        const assignedNetSet = new Set(
          pins
            .map((p) => p.connectedNetId)
            .filter((n) => n && n !== 'NET_UNASSIGNED')
        );
        for (const net of nets) {
          if (net.connectedComponentRefs?.includes(comp.refDes)) {
            assignedNetSet.add(net.name);
          }
        }
        const unassignedPinCount = pins.filter(
          (p) => !p.connectedNetId || p.connectedNetId === 'NET_UNASSIGNED'
        ).length;

        const placed: PlacedNode = {
          comp,
          colIdx,
          x: leftPad + colIdx * colWidth,
          y: topPad + rowIdx * (cardH + rowGap),
          w: cardW,
          h: cardH,
          symbol: classifySymbol(comp),
          assignedNetCount: assignedNetSet.size,
          unassignedPinCount,
        };
        nodes.push(placed);
        nodeByRef.set(comp.refDes, placed);
      });
    });

    // Build genuine shared-net edges from explicit nets and assigned component pins
    const edges: Array<{
      id: string;
      netName: string;
      from: PlacedNode;
      to: PlacedNode;
      isVerified: boolean;
      laneOffset: number;
    }> = [];

    const seenPair = new Set<string>();
    nets.forEach((net, netIdx) => {
      const memberRefs = new Set<string>(net.connectedComponentRefs || []);
      for (const comp of components) {
        if (comp.pinSpecs?.some((p) => p.connectedNetId === net.name)) {
          memberRefs.add(comp.refDes);
        }
      }
      const placedMembers = Array.from(memberRefs)
        .map((r) => nodeByRef.get(r))
        .filter((n): n is PlacedNode => Boolean(n))
        .sort((a, b) => a.colIdx - b.colIdx || a.y - b.y);

      const isVerified =
        net.verificationStatus === 'VERIFIED' ||
        (Boolean(net.isComplete) && net.verificationStatus !== 'UNKNOWN');

      for (let i = 0; i < placedMembers.length - 1; i++) {
        const a = placedMembers[i];
        const b = placedMembers[i + 1];
        const key = `${net.name}::${a.comp.refDes}::${b.comp.refDes}`;
        if (seenPair.has(key)) continue;
        seenPair.add(key);
        edges.push({
          id: key,
          netName: net.name,
          from: a,
          to: b,
          isVerified,
          laneOffset: ((netIdx % 5) - 2) * 7,
        });
      }
    });

    const svgWidth = Math.max(760, leftPad * 2 + Math.max(1, activeCols.length) * colWidth);
    const svgHeight = Math.max(440, topPad + maxRows * (cardH + rowGap) + 44);
    const unverifiedEdgeCount = edges.filter((e) => !e.isVerified).length;
    const floatingCompCount = nodes.filter((n) => n.assignedNetCount === 0).length;

    const colCounts = new Map<SchematicColumnId, number>();
    for (const col of activeCols) {
      colCounts.set(col.id, grouped.get(col.id)?.length || 0);
    }

    return {
      activeCols,
      colCounts,
      colWidth,
      leftPad,
      nodes,
      edges,
      svgWidth,
      svgHeight,
      unverifiedEdgeCount,
      floatingCompCount,
    };
  }, [components, nets]);

  if (components.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center font-mono text-slate-400">
        <Cpu className="w-8 h-8 text-slate-500 mb-2" />
        <div className="text-xs font-bold text-slate-200">
          No Extracted Components Yet for Schematic Synthesis
        </div>
        <div className="mt-1 max-w-md text-[11px] text-slate-400">
          Upload a clear ECU PCB photograph or load a reference board preset to generate the
          topology-driven schematic diagram.
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#070b12] font-mono text-[#e2e8f0]">
      {/* Provenance & Topology Summary Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#1e2d40] bg-[#0a101b] px-3 py-1.5 text-[10px]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <GitBranch className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
          <span className="font-bold text-[#eef2f6] truncate">{boardTitle}</span>
          <span aria-hidden="true" className="text-[#334155]">·</span>
          <span className="tabular-nums text-[#94a3b8]">
            {layout.nodes.length} parts · {layout.edges.length} schematic links
          </span>
          {layout.floatingCompCount > 0 && (
            <>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span className="tabular-nums text-amber-300">
                {layout.floatingCompCount} unconnected (check DMM continuity)
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[9.5px] whitespace-nowrap">
          <div className="inline-flex items-center rounded-[3px] border border-[#1e2d40] bg-[#060a10] p-0.5">
            {([0.75, 1, 1.25] as const).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setSchematicZoom(z)}
                className={`px-1.5 py-0.5 rounded-[2px] text-[9px] font-bold tabular-nums cursor-pointer transition ${
                  schematicZoom === z
                    ? 'bg-[#12263f] text-[#7dd3fc]'
                    : 'text-[#8496ad] hover:text-white'
                }`}
              >
                {Math.round(z * 100)}%
              </button>
            ))}
          </div>
          {isUploadedPhotoBoard ? (
            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              Uploaded Photo · Top-Layer Optical Netlist Only (Verify Inner Layers via DMM)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
              <ShieldCheck className="w-3 h-3 shrink-0" />
              Reference Stage Schematic Netlist
            </span>
          )}
        </div>
      </div>

      {/* Scrollable CAD Schematic Viewport */}
      <div className="flex-1 overflow-auto p-3">
        <svg
          width={Math.round(layout.svgWidth * schematicZoom)}
          height={Math.round(layout.svgHeight * schematicZoom)}
          viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
          className="block rounded-[4px] border border-[#1e2d40] bg-[#060a10]"
          role="img"
          aria-label={`Auto-generated schematic diagram for ${boardTitle}`}
        >
          <defs>
            <pattern id="schemCadGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#111b2a" strokeWidth="0.8" />
            </pattern>
          </defs>
          <rect width={layout.svgWidth} height={layout.svgHeight} fill="url(#schemCadGrid)" />

          {/* Column Headers */}
          {layout.activeCols.map((col, idx) => {
            const cx = layout.leftPad + idx * layout.colWidth;
            return (
              <g key={col.id}>
                <line
                  x1={cx - 14}
                  y1={14}
                  x2={cx - 14}
                  y2={layout.svgHeight - 16}
                  stroke="#132033"
                  strokeWidth="1"
                  strokeDasharray="4,4"
                />
                <text
                  x={cx}
                  y={32}
                  fill="#7ea0c4"
                  fontSize="10.5"
                  fontWeight="bold"
                  letterSpacing="0.8"
                >
                  {`${col.title.toUpperCase()} (${layout.colCounts.get(col.id) || 0})`}
                </text>
              </g>
            );
          })}

          {/* Orthogonal Netlist Wires */}
          {layout.edges.map((edge) => {
            const isNetSelected = effectiveNetId === edge.netName;
            const color = isNetSelected ? '#f59e0b' : getNetColor(edge.netName);

            const startX = edge.from.x + edge.from.w;
            const startY = edge.from.y + edge.from.h / 2 + edge.laneOffset;
            const endX = edge.to.x;
            const endY = edge.to.y + edge.to.h / 2 + edge.laneOffset;

            let points: string;
            if (edge.from.colIdx === edge.to.colIdx) {
              // Vertical jumper along right rail of same column
              const railX = edge.from.x + edge.from.w + 18 + Math.abs(edge.laneOffset);
              points = `${startX},${startY} ${railX},${startY} ${railX},${endY} ${edge.to.x + edge.to.w},${endY}`;
            } else {
              const midX = Math.round((startX + endX) / 2) + edge.laneOffset;
              points = `${startX},${startY} ${midX},${startY} ${midX},${endY} ${endX},${endY}`;
            }

            const labelX =
              edge.from.colIdx === edge.to.colIdx
                ? edge.from.x + edge.from.w + 22
                : Math.round((startX + endX) / 2);
            const labelY = Math.round((startY + endY) / 2) - 4;

            return (
              <g
                key={edge.id}
                onClick={() => onSelectNet(edge.netName)}
                className="cursor-pointer"
              >
                <polyline
                  points={points}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="14"
                />
                <polyline
                  points={points}
                  fill="none"
                  stroke={color}
                  strokeWidth={isNetSelected ? 2.6 : 1.7}
                  strokeDasharray={edge.isVerified ? undefined : '6,4'}
                  opacity={isNetSelected ? 1 : 0.78}
                />
                <circle cx={startX} cy={startY} r="3" fill={color} />
                <circle
                  cx={edge.from.colIdx === edge.to.colIdx ? edge.to.x + edge.to.w : endX}
                  cy={endY}
                  r="3"
                  fill={color}
                />
                <text
                  x={labelX}
                  y={labelY}
                  textAnchor="middle"
                  fill={edge.isVerified ? color : '#fbbf24'}
                  fontSize="8.5"
                  fontWeight="bold"
                >
                  {edge.netName}
                  {!edge.isVerified ? ' (?)' : ''}
                </text>
                <title>
                  {`${edge.netName} (${edge.from.comp.refDes} ↔ ${edge.to.comp.refDes}) — ${
                    edge.isVerified
                      ? 'Verified / observed trace'
                      : 'Unverified optical link — confirm continuity with DMM'
                  }`}
                </title>
              </g>
            );
          })}

          {/* Component Schematic Symbol Blocks */}
          {layout.nodes.map((node) => {
            const { comp, x, y, w, h, symbol, assignedNetCount, unassignedPinCount } = node;
            const isSelected = selectedCompRef === comp.refDes;
            const isVerified = comp.verificationStatus === 'VERIFIED';
            const isCrossRef = comp.verificationStatus === 'CROSS_REFERENCED';
            const borderColor = isSelected
              ? '#38bdf8'
              : isVerified
              ? '#22c55e'
              : isCrossRef
              ? '#06b6d4'
              : '#334155';
            const symbolStroke = isSelected
              ? '#7dd3fc'
              : isVerified
              ? '#4ade80'
              : isCrossRef
              ? '#22d3ee'
              : '#cbd5e1';

            const subLabel =
              comp.decodedValue && comp.decodedValue !== comp.marking
                ? comp.decodedValue
                : comp.marking || 'UNREADABLE';
            const truncatedSub =
              subLabel.length > 24 ? `${subLabel.slice(0, 23)}…` : subLabel;
            const statusText = isVerified
              ? 'VERIFIED'
              : isCrossRef
              ? comp.enrichmentSource === 'OEM_CATALOG'
                ? 'OEM REF'
                : 'SMD DECODED'
              : comp.verificationStatus === 'UNKNOWN'
              ? 'UNREADABLE'
              : 'UNVERIFIED';

            return (
              <g
                key={comp.refDes}
                onClick={() => onSelectComponent(comp.refDes)}
                className="cursor-pointer"
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx="4"
                  fill={isSelected ? '#0e1d30' : '#0b121e'}
                  stroke={borderColor}
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                {/* RefDes + Status Header */}
                <text x={x + 10} y={y + 17} fill="#fbbf24" fontSize="11.5" fontWeight="bold">
                  {comp.refDes}
                </text>
                <text
                  x={x + w - 10}
                  y={y + 16}
                  textAnchor="end"
                  fill={isVerified ? '#4ade80' : isCrossRef ? '#38bdf8' : '#94a3b8'}
                  fontSize="8.5"
                  fontWeight="bold"
                >
                  {statusText}
                </text>

                {/* Authentic IEC/SAE Symbol Glyph */}
                {renderSymbolGlyph(symbol, x + 10, y + 23, symbolStroke)}

                {/* Marking & Decoded Value */}
                <text x={x + 64} y={y + 34} fill="#eef2f6" fontSize="10" fontWeight="bold">
                  {(comp.marking || 'UNREADABLE').slice(0, 16)}
                </text>
                <text x={x + 64} y={y + 47} fill="#94a3b8" fontSize="8.8">
                  {truncatedSub}
                </text>

                {/* Bottom Divider + Pin / Connectivity Metadata */}
                <line x1={x + 8} y1={y + 62} x2={x + w - 8} y2={y + 62} stroke="#1a2638" strokeWidth="1" />
                <text x={x + 10} y={y + 76} fill="#7ea0c4" fontSize="8.5">
                  {`${comp.pinSpecs?.length || 0} pin · ${comp.rotationDeg ?? 0}°`}
                </text>
                <text
                  x={x + w - 10}
                  y={y + 76}
                  textAnchor="end"
                  fill={assignedNetCount === 0 ? '#fbbf24' : '#64748b'}
                  fontSize="8.5"
                >
                  {assignedNetCount === 0
                    ? 'NO NET LINK'
                    : unassignedPinCount > 0
                    ? `${unassignedPinCount} floating pin`
                    : `${assignedNetCount} net(s)`}
                </text>
                <title>
                  {`${comp.refDes} (${comp.marking || 'UNREADABLE'}) — ${comp.circuitFunction}`}
                </title>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Component Schematic Detail Dock */}
      {selectedNode && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-[#1e2d40] bg-[#0c1422] px-3 py-2 text-[10px]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <span className="font-bold text-amber-300">{selectedNode.refDes}</span>
            <span className="text-slate-100 font-semibold">
              {selectedNode.marking || 'UNREADABLE'}
            </span>
            {selectedNode.decodedValue && selectedNode.decodedValue !== selectedNode.marking && (
              <span className="text-emerald-300 truncate max-w-[220px]">
                {selectedNode.decodedValue}
              </span>
            )}
            <span className="text-slate-400">
              {selectedNode.packageType} · {selectedNode.operatingVoltageRange || 'UNKNOWN'}
            </span>
          </div>
          {onOpenInspector && (
            <button
              type="button"
              onClick={() => onOpenInspector(selectedNode.refDes)}
              className="hw-btn-blue px-2.5 py-1 rounded-[3px] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <span>Inspect &amp; DMM Checks</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Bottom Legend Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-[#1e2d40] bg-[#0a101b] px-3 py-1.5 text-[9.5px] text-[#94a3b8]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 h-[2px] bg-[#38bdf8]" />
            Verified / Observed Trace
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <span className="inline-block w-4 h-0 border-t-2 border-dashed border-amber-400" />
            Unverified Optical Link (?) — Confirm DMM Continuity
          </span>
        </div>
        <span>Click any symbol or net wire to inspect or edit pin assignments</span>
      </div>
    </div>
  );
};
