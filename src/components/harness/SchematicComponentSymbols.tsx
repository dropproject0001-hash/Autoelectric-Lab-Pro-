/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';
import type { BenchComponent } from '../../types/ecu';
import type { SchematicThemePalette } from './schematicCadEngine';

interface SchematicComponentSymbolProps {
  component: BenchComponent;
  palette: SchematicThemePalette;
  isPowerOn: boolean;
  isEnergized?: boolean;
  hasFault?: boolean;
}

/**
 * Renders authentic IEC 60617 / SAE J1930 inline electrical schematic glyphs
 * reflecting real-time mechanical/electrical component state.
 */
export const SchematicComponentSymbol: React.FC<SchematicComponentSymbolProps> = ({
  component,
  palette,
  isPowerOn,
  isEnergized = false,
  hasFault = false,
}) => {
  const stroke = hasFault ? palette.accentCrimson : palette.symbolStroke;
  const activeStroke = isPowerOn && isEnergized ? palette.accentAmber : stroke;
  const fill = palette.symbolFill;

  // TPS / Potentiometer — Variable resistor with live wiper position
  if (component.id === 'comp-tps' || component.type === 'potentiometer') {
    const pct =
      component.id === 'comp-tps'
        ? Number(component.state?.throttleAnglePercent ?? 20)
        : Number(component.state?.wiperPercent ?? 50);
    const wiperX = 11 + (Math.max(0, Math.min(100, pct)) / 100) * 18;
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="9" y2="12" stroke={stroke} strokeWidth="1.4" />
        <rect x="9" y="8" width="22" height="8" fill={fill} stroke={stroke} strokeWidth="1.4" />
        <line x1="31" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.4" />
        <line x1={wiperX} y1="2" x2={wiperX} y2="7.5" stroke={activeStroke} strokeWidth="1.5" />
        <polygon
          points={`${wiperX},8 ${wiperX - 2.6},4.5 ${wiperX + 2.6},4.5`}
          fill={activeStroke}
        />
      </svg>
    );
  }

  // MAP Sensor — Piezo Wheatstone pressure bridge + manifold chevron
  if (component.id === 'comp-map') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <polygon
          points="20,3 31,12 20,21 9,12"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.4"
        />
        <line x1="2" y1="12" x2="9" y2="12" stroke={stroke} strokeWidth="1.3" />
        <line x1="31" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.3" />
        <path d="M16 12 L20 9 L24 12" fill="none" stroke={activeStroke} strokeWidth="1.3" />
        <circle cx="20" cy="14.5" r="1.4" fill={activeStroke} />
      </svg>
    );
  }

  // ECT NTC Thermistor — IEC resistor with -t° slash
  if (component.id === 'comp-ect') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="10" y2="12" stroke={stroke} strokeWidth="1.4" />
        <rect x="10" y="8" width="20" height="8" fill={fill} stroke={stroke} strokeWidth="1.4" />
        <line x1="30" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.4" />
        <path d="M12 20 L27 4 L32 4" fill="none" stroke={activeStroke} strokeWidth="1.3" />
        <text
          x="33"
          y="21"
          fill={activeStroke}
          fontSize="6.5"
          fontFamily="monospace"
          fontWeight="bold"
        >
          -t
        </text>
      </svg>
    );
  }

  // Fuel Injector — Solenoid inductor coils + nozzle spray
  if (component.id === 'comp-inj' || component.type === 'actuator') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="10" x2="8" y2="10" stroke={stroke} strokeWidth="1.4" />
        <path
          d="M8 10 A3.5 3.5 0 0 1 15 10 A3.5 3.5 0 0 1 22 10 A3.5 3.5 0 0 1 29 10"
          fill="none"
          stroke={activeStroke}
          strokeWidth="1.5"
        />
        <line x1="29" y1="10" x2="38" y2="10" stroke={stroke} strokeWidth="1.4" />
        <line x1="9" y1="14.5" x2="28" y2="14.5" stroke={stroke} strokeWidth="1.1" />
        <path
          d="M15 17 L12 22 M18.5 17 L18.5 22.5 M22 17 L25 22"
          stroke={isPowerOn && !hasFault ? palette.accentEmerald : stroke}
          strokeWidth="1.1"
          strokeDasharray="2,1.5"
        />
      </svg>
    );
  }

  // ISO Main Relay — Coil box + magnetic link + live contact blade (30 -> 87)
  if (component.id === 'comp-relay' || component.type === 'relay') {
    const isLatched = isPowerOn && Boolean(component.state?.isLatched ?? true);
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        {/* Coil */}
        <rect x="4" y="6" width="11" height="12" fill={fill} stroke={stroke} strokeWidth="1.3" />
        <line x1="4" y1="18" x2="15" y2="6" stroke={stroke} strokeWidth="1.1" />
        {/* Magnetic coupling */}
        <line
          x1="15"
          y1="12"
          x2="25"
          y2="12"
          stroke={stroke}
          strokeWidth="1.1"
          strokeDasharray="2,2"
        />
        {/* Contact 30 -> 87 */}
        <circle cx="27" cy="18" r="1.8" fill={stroke} />
        <circle cx="35" cy="7" r="1.8" fill={isLatched ? palette.accentEmerald : stroke} />
        <line
          x1="27"
          y1="18"
          x2={isLatched ? '34.5' : '29.5'}
          y2={isLatched ? '7.5' : '6'}
          stroke={isLatched ? palette.accentEmerald : palette.accentAmber}
          strokeWidth="1.6"
        />
      </svg>
    );
  }

  // CAN Bus 120-Ohm Terminator — Twisted pair + split termination resistor
  if (component.id === 'comp-can' || component.type === 'bus_node') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <path
          d="M2 7 C7 7, 9 17, 14 17 C19 17, 21 7, 26 7 L31 7"
          fill="none"
          stroke={palette.accentAmber}
          strokeWidth="1.4"
        />
        <path
          d="M2 17 C7 17, 9 7, 14 7 C19 7, 21 17, 26 17 L31 17"
          fill="none"
          stroke={palette.accentCyan}
          strokeWidth="1.4"
        />
        <rect x="29" y="8" width="6" height="8" fill={fill} stroke={stroke} strokeWidth="1.3" />
      </svg>
    );
  }

  // LED — Diode + emitter arrows
  if (component.type === 'led') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="13" x2="13" y2="13" stroke={stroke} strokeWidth="1.4" />
        <polygon points="13,7 13,19 24,13" fill={isEnergized ? palette.accentEmerald : fill} stroke={stroke} strokeWidth="1.4" />
        <line x1="24" y1="7" x2="24" y2="19" stroke={stroke} strokeWidth="1.6" />
        <line x1="24" y1="13" x2="38" y2="13" stroke={stroke} strokeWidth="1.4" />
        <path d="M21 5 L25 2 M26 7 L30 4" stroke={isEnergized ? palette.accentEmerald : stroke} strokeWidth="1.2" />
      </svg>
    );
  }

  // Diode
  if (component.type === 'diode') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="13" y2="12" stroke={stroke} strokeWidth="1.4" />
        <polygon points="13,6 13,18 25,12" fill={fill} stroke={stroke} strokeWidth="1.4" />
        <line x1="25" y1="6" x2="25" y2="18" stroke={stroke} strokeWidth="1.6" />
        <line x1="25" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.4" />
      </svg>
    );
  }

  // Switch / Fused Jumper
  if (component.type === 'switch') {
    const isOpen = Boolean(component.state?.isOpen);
    const isFused = component.libraryTemplateId === 'lib-jumper-fused-10a';
    if (isFused) {
      return (
        <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
          <line x1="2" y1="12" x2="38" y2="12" stroke={isOpen ? palette.accentCrimson : stroke} strokeWidth="1.3" strokeDasharray={isOpen ? '3,3' : undefined} />
          <rect x="11" y="7" width="18" height="10" fill="none" stroke={stroke} strokeWidth="1.4" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="14" x2="12" y2="14" stroke={stroke} strokeWidth="1.4" />
        <circle cx="13" cy="14" r="1.8" fill={stroke} />
        <circle cx="27" cy="14" r="1.8" fill={stroke} />
        <line
          x1="13"
          y1="14"
          x2={isOpen ? '25' : '27'}
          y2={isOpen ? '6' : '14'}
          stroke={isOpen ? palette.accentAmber : palette.accentEmerald}
          strokeWidth="1.6"
        />
        <line x1="28" y1="14" x2="38" y2="14" stroke={stroke} strokeWidth="1.4" />
      </svg>
    );
  }

  // Capacitor
  if (component.type === 'capacitor') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="17" y2="12" stroke={stroke} strokeWidth="1.4" />
        <line x1="17" y1="5" x2="17" y2="19" stroke={stroke} strokeWidth="1.8" />
        <line x1="23" y1="5" x2="23" y2="19" stroke={stroke} strokeWidth="1.8" />
        <line x1="23" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.4" />
      </svg>
    );
  }

  // Load / Lamp Filament
  if (component.type === 'load') {
    return (
      <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="12" y2="12" stroke={stroke} strokeWidth="1.4" />
        <circle cx="20" cy="12" r="7.5" fill={fill} stroke={activeStroke} strokeWidth="1.4" />
        <line x1="15" y1="7" x2="25" y2="17" stroke={activeStroke} strokeWidth="1.3" />
        <line x1="25" y1="7" x2="15" y2="17" stroke={activeStroke} strokeWidth="1.3" />
        <line x1="28" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.4" />
      </svg>
    );
  }

  // Resistor / Default IEC block
  return (
    <svg viewBox="0 0 40 24" className="w-8 h-5 shrink-0" aria-hidden="true">
      <line x1="2" y1="12" x2="10" y2="12" stroke={stroke} strokeWidth="1.4" />
      <rect x="10" y="8" width="20" height="8" fill={fill} stroke={stroke} strokeWidth="1.4" />
      <line x1="30" y1="12" x2="38" y2="12" stroke={stroke} strokeWidth="1.4" />
    </svg>
  );
};
