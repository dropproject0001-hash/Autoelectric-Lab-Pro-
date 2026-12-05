/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useMemo, useRef, useState } from 'react';
import { Download, Moon, Printer, RotateCcw, Search, Sun, X, ZoomIn, ZoomOut } from 'lucide-react';
import { BenchPinoutInfo, EcuBrandProfile } from './ecuPinoutData';
import { MultimeterState } from '../types/ecu';
import {
  printSvgViaHiddenFrame,
  triggerSvgDownload,
  useSchematicTheme,
} from './harness/schematicCadEngine';

interface OemConnectorDiagramProps {
  brand: EcuBrandProfile;
  activePinDetail: BenchPinoutInfo;
  selectedPlugFilter: string;
  showOverlayMarkers: boolean;
  multimeter: MultimeterState;
  nodeVoltages: Record<string, number>;
  onSelectPin: (pin: BenchPinoutInfo) => void;
}

interface CavityRect {
  key: string; // e.g. "PLUG_A-1" or "ALL-88"
  plugId: string;
  pinNumber: number;
  pinCode?: string;
  displayText: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isPowerBlade?: boolean;
}

interface ShroudRect {
  plugId: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  notchTop?: boolean;
  notchBottom?: boolean;
}

interface ConnectorLayout {
  width: number;
  height: number;
  shrouds: ShroudRect[];
  cavities: CavityRect[];
  orientationBadgeX: number;
  orientationBadgeY: number;
}

function makeGridCavities(
  plugId: string,
  startX: number,
  startY: number,
  rows: number[][],
  cellW: number,
  cellH: number,
  gapX: number,
  gapY: number,
  codePrefix = ''
): CavityRect[] {
  const out: CavityRect[] = [];
  rows.forEach((rowPins, rIdx) => {
    rowPins.forEach((pinNum, cIdx) => {
      const displayText = codePrefix ? `${codePrefix}${pinNum}` : `${pinNum}`;
      out.push({
        key: `${plugId}-${pinNum}`,
        plugId,
        pinNumber: pinNum,
        pinCode: codePrefix ? `${codePrefix}${pinNum}` : undefined,
        displayText,
        x: startX + cIdx * (cellW + gapX),
        y: startY + rIdx * (cellH + gapY),
        w: cellW,
        h: cellH,
      });
    });
  });
  return out;
}

function rangeAsc(from: number, to: number): number[] {
  const arr: number[] = [];
  for (let i = from; i <= to; i++) arr.push(i);
  return arr;
}

function rangeDesc(from: number, to: number): number[] {
  const arr: number[] = [];
  for (let i = from; i >= to; i--) arr.push(i);
  return arr;
}

/**
 * Generates exact OEM-geometry connector blocks and numbered cavities for each ECU architecture.
 */
function buildConnectorLayout(brandId: string): ConnectorLayout {
  // 1. Standard Bosch / Hitachi / Transtron 121-Pin Dual-Chamber (81P + 40P)
  // Exact match to OEM Nissan QG16DE / Bosch ME7.5 / Isuzu Transtron housing
  if (
    brandId === 'nissan-hitachi-mec11' ||
    brandId === 'bosch-me75' ||
    brandId === 'isuzu-transtron-4jj1'
  ) {
    const plugA =
      brandId === 'bosch-me75'
        ? 'PLUG_A_81PIN'
        : brandId === 'isuzu-transtron-4jj1'
        ? 'BLOCK_81P'
        : 'PLUG_A_81P';
    const plugB =
      brandId === 'bosch-me75'
        ? 'PLUG_B_40PIN'
        : brandId === 'isuzu-transtron-4jj1'
        ? 'BLOCK_40P'
        : 'PLUG_B_40P';

    const cavities: CavityRect[] = [];
    const shAx = 60;
    const shAy = 174;
    // Left 5 power blades in 81P chamber: [4,5] / [3] / [1,2]
    const bW = 24;
    const bH = 22;
    const bx = shAx + 14;
    const by = shAy + 16;
    cavities.push(
      { key: `${plugA}-4`, plugId: plugA, pinNumber: 4, displayText: '4', x: bx, y: by, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugA}-5`, plugId: plugA, pinNumber: 5, displayText: '5', x: bx + bW + 8, y: by, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugA}-3`, plugId: plugA, pinNumber: 3, displayText: '3', x: bx + (bW + 8) * 0.5, y: by + bH + 10, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugA}-1`, plugId: plugA, pinNumber: 1, displayText: '1', x: bx, y: by + (bH + 10) * 2, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugA}-2`, plugId: plugA, pinNumber: 2, displayText: '2', x: bx + bW + 8, y: by + (bH + 10) * 2, w: bW, h: bH, isPowerBlade: true }
    );

    // Right 4x19 micro-grid (6..81, right-to-left per row!)
    const gxA = bx + bW * 2 + 22;
    const gyA = shAy + 15;
    const mW = 19;
    const mH = 19;
    const gap = 2;
    // Slight divider between row pair 2 & 3 just like Image #2
    const rows81Top = [rangeDesc(24, 6), rangeDesc(43, 25)];
    const rows81Bot = [rangeDesc(62, 44), rangeDesc(81, 63)];
    cavities.push(...makeGridCavities(plugA, gxA, gyA, rows81Top, mW, mH, gap, gap));
    cavities.push(...makeGridCavities(plugA, gxA, gyA + (mH + gap) * 2 + 6, rows81Bot, mW, mH, gap, gap));

    const shAw = gxA + 19 * (mW + gap) + 12 - shAx;
    const shAh = 118;

    // 40-Pin Chamber (82..121)
    const shBx = shAx + shAw + 24;
    const shBy = shAy;
    const gxB = shBx + 14;
    const rows40Top = [rangeAsc(106, 113), rangeAsc(98, 105)];
    const rows40Bot = [rangeAsc(90, 97), rangeAsc(82, 89)];
    cavities.push(...makeGridCavities(plugB, gxB, gyA, rows40Top, mW, mH, gap, gap));
    cavities.push(...makeGridCavities(plugB, gxB, gyA + (mH + gap) * 2 + 6, rows40Bot, mW, mH, gap, gap));

    // Right 8 power blades in 40P chamber: [119,120,121] / [117,118] / [114,115,116]
    const rxB = gxB + 8 * (mW + gap) + 12;
    cavities.push(
      { key: `${plugB}-119`, plugId: plugB, pinNumber: 119, displayText: '119', x: rxB, y: by, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-120`, plugId: plugB, pinNumber: 120, displayText: '120', x: rxB + bW + 5, y: by, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-121`, plugId: plugB, pinNumber: 121, displayText: '121', x: rxB + (bW + 5) * 2, y: by, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-117`, plugId: plugB, pinNumber: 117, displayText: '117', x: rxB + (bW + 5) * 0.5, y: by + bH + 10, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-118`, plugId: plugB, pinNumber: 118, displayText: '118', x: rxB + (bW + 5) * 1.5, y: by + bH + 10, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-114`, plugId: plugB, pinNumber: 114, displayText: '114', x: rxB, y: by + (bH + 10) * 2, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-115`, plugId: plugB, pinNumber: 115, displayText: '115', x: rxB + bW + 5, y: by + (bH + 10) * 2, w: bW, h: bH, isPowerBlade: true },
      { key: `${plugB}-116`, plugId: plugB, pinNumber: 116, displayText: '116', x: rxB + (bW + 5) * 2, y: by + (bH + 10) * 2, w: bW, h: bH, isPowerBlade: true }
    );

    const shBw = rxB + bW * 3 + 22 - shBx;

    return {
      width: shBx + shBw + 95,
      height: 470,
      shrouds: [
        { plugId: plugA, title: 'CHAMBER A (81-PIN · PINS 1–81)', x: shAx, y: shAy, w: shAw, h: shAh, notchTop: true, notchBottom: true },
        { plugId: plugB, title: 'CHAMBER B (40-PIN · PINS 82–121)', x: shBx, y: shBy, w: shBw, h: shAh, notchTop: true, notchBottom: true },
      ],
      cavities,
      orientationBadgeX: shBx + shBw + 24,
      orientationBadgeY: shAy + 32,
    };
  }

  // 2. Toyota Denso Quad-Plug E4(A 34P) + E5(B 35P) + E6(C 35P) + E7(D 24P)
  if (brandId === 'toyota-denso-175822') {
    const shY = 174;
    const shH = 114;
    const cW = 20;
    const cH = 24;
    const g = 2.5;
    const cavities: CavityRect[] = [];

    // Plug A: 34P (11 + 12 + 11)
    const ax = 36;
    const aRows = [rangeAsc(1, 11), rangeAsc(12, 23), rangeAsc(24, 34)];
    cavities.push(...makeGridCavities('PLUG_A', ax + 12, shY + 18, aRows, cW, cH, g, 5));
    const aw = 12 * (cW + g) + 22;

    // Plug B: 35P (12 + 12 + 11)
    const bx = ax + aw + 18;
    const bRows = [rangeAsc(1, 12), rangeAsc(13, 24), rangeAsc(25, 35)];
    cavities.push(...makeGridCavities('PLUG_B', bx + 12, shY + 18, bRows, cW, cH, g, 5));
    const bw = 12 * (cW + g) + 22;

    // Plug C: 35P (12 + 12 + 11)
    const cx = bx + bw + 18;
    const cRows = [rangeAsc(1, 12), rangeAsc(13, 24), rangeAsc(25, 35)];
    cavities.push(...makeGridCavities('PLUG_C', cx + 12, shY + 18, cRows, cW, cH, g, 5));
    const cw = 12 * (cW + g) + 22;

    // Plug D: 24P (8 + 8 + 8)
    const dx = cx + cw + 18;
    const dRows = [rangeAsc(1, 8), rangeAsc(9, 16), rangeAsc(17, 24)];
    cavities.push(...makeGridCavities('PLUG_D', dx + 12, shY + 18, dRows, cW, cH, g, 5));
    const dw = 8 * (cW + g) + 22;

    return {
      width: dx + dw + 76,
      height: 470,
      shrouds: [
        { plugId: 'PLUG_A', title: 'E4 / PLUG A (34P)', x: ax, y: shY, w: aw, h: shH, notchTop: true },
        { plugId: 'PLUG_B', title: 'E5 / PLUG B (35P)', x: bx, y: shY, w: bw, h: shH, notchTop: true },
        { plugId: 'PLUG_C', title: 'E6 / PLUG C (35P)', x: cx, y: shY, w: cw, h: shH, notchTop: true },
        { plugId: 'PLUG_D', title: 'E7 / PLUG D (24P)', x: dx, y: shY, w: dw, h: shH, notchTop: true },
      ],
      cavities,
      orientationBadgeX: dx + dw + 14,
      orientationBadgeY: shY + 32,
    };
  }

  // 3. Hyundai & Kia Bosch EDC16C39 (154-Pin: Conn K 94P + Conn A 60P)
  if (brandId === 'hyundai-kia-edc16c39') {
    const shY = 174;
    const shH = 118;
    const cavities: CavityRect[] = [];

    // Conn K (94P): 6 heavy power blades (K01..K06) + 4x22 micro-grid (K07..K94)
    const kx = 42;
    const bW = 24;
    const bH = 26;
    cavities.push(
      { key: 'CONN_K_94P-5', plugId: 'CONN_K_94P', pinNumber: 5, pinCode: 'K05', displayText: 'K5', x: kx + 12, y: shY + 15, w: bW, h: bH, isPowerBlade: true },
      { key: 'CONN_K_94P-6', plugId: 'CONN_K_94P', pinNumber: 6, pinCode: 'K06', displayText: 'K6', x: kx + 12 + bW + 4, y: shY + 15, w: bW, h: bH, isPowerBlade: true },
      { key: 'CONN_K_94P-3', plugId: 'CONN_K_94P', pinNumber: 3, pinCode: 'K03', displayText: 'K3', x: kx + 12, y: shY + 46, w: bW, h: bH, isPowerBlade: true },
      { key: 'CONN_K_94P-4', plugId: 'CONN_K_94P', pinNumber: 4, pinCode: 'K04', displayText: 'K4', x: kx + 12 + bW + 4, y: shY + 46, w: bW, h: bH, isPowerBlade: true },
      { key: 'CONN_K_94P-1', plugId: 'CONN_K_94P', pinNumber: 1, pinCode: 'K01', displayText: 'K1', x: kx + 12, y: shY + 77, w: bW, h: bH, isPowerBlade: true },
      { key: 'CONN_K_94P-2', plugId: 'CONN_K_94P', pinNumber: 2, pinCode: 'K02', displayText: 'K2', x: kx + 12 + bW + 4, y: shY + 77, w: bW, h: bH, isPowerBlade: true }
    );

    const mW = 19;
    const mH = 20;
    const g = 2;
    const kRows = [
      rangeAsc(7, 28),
      rangeAsc(29, 50),
      rangeAsc(51, 72),
      rangeAsc(73, 94),
    ];
    const kgx = kx + 12 + bW * 2 + 14;
    cavities.push(...makeGridCavities('CONN_K_94P', kgx, shY + 16, kRows, mW, mH, g, 3));
    const kw = kgx + 22 * (mW + g) + 12 - kx;

    // Conn A (60P): 4x15 micro-grid (A01..A60)
    const ax = kx + kw + 22;
    const aRows = [
      rangeAsc(1, 15),
      rangeAsc(16, 30),
      rangeAsc(31, 45),
      rangeAsc(46, 60),
    ];
    cavities.push(...makeGridCavities('CONN_A_60P', ax + 12, shY + 16, aRows, mW, mH, g, 3));
    const aw = 15 * (mW + g) + 22;

    return {
      width: ax + aw + 80,
      height: 470,
      shrouds: [
        { plugId: 'CONN_K_94P', title: 'CONNECTOR K (94-PIN VEHICLE)', x: kx, y: shY, w: kw, h: shH, notchTop: true, notchBottom: true },
        { plugId: 'CONN_A_60P', title: 'CONNECTOR A (60-PIN ENGINE)', x: ax, y: shY, w: aw, h: shH, notchTop: true, notchBottom: true },
      ],
      cavities,
      orientationBadgeX: ax + aw + 16,
      orientationBadgeY: shY + 32,
    };
  }

  // 4. Magneti Marelli IAW 5NF (128-Pin Dual Chamber: Conn A 64P + Conn B 64P)
  if (brandId === 'magneti-marelli-iaw-5nf') {
    const shY = 174;
    const shH = 114;
    const mW = 21;
    const mH = 20;
    const g = 2.5;
    const cavities: CavityRect[] = [];

    const ax = 48;
    const rows = [
      rangeAsc(1, 16),
      rangeAsc(17, 32),
      rangeAsc(33, 48),
      rangeAsc(49, 64),
    ];
    cavities.push(...makeGridCavities('CONN_A_64P', ax + 14, shY + 15, rows, mW, mH, g, 3));
    const aw = 16 * (mW + g) + 26;

    const bx = ax + aw + 28;
    cavities.push(...makeGridCavities('CONN_B_64P', bx + 14, shY + 15, rows, mW, mH, g, 3));
    const bw = aw;

    return {
      width: bx + bw + 84,
      height: 470,
      shrouds: [
        { plugId: 'CONN_A_64P', title: 'CONNECTOR A (64-PIN VEHICLE)', x: ax, y: shY, w: aw, h: shH, notchTop: true, notchBottom: true },
        { plugId: 'CONN_B_64P', title: 'CONNECTOR B (64-PIN ENGINE)', x: bx, y: shY, w: bw, h: shH, notchTop: true, notchBottom: true },
      ],
      cavities,
      orientationBadgeX: bx + bw + 18,
      orientationBadgeY: shY + 32,
    };
  }

  // 5. Ford FoMoCo SID208 / SID209 (154-Pin Triple Chamber: 50P + 54P + 50P)
  if (brandId === 'ford-fomoco-sid208') {
    const shY = 174;
    const shH = 114;
    const mW = 20;
    const mH = 20;
    const g = 2;
    const cavities: CavityRect[] = [];

    const ax = 36;
    const aRows = [rangeAsc(1, 13), rangeAsc(14, 26), rangeAsc(27, 38), rangeAsc(39, 50)];
    cavities.push(...makeGridCavities('PLUG_A_50P', ax + 12, shY + 15, aRows, mW, mH, g, 3));
    const aw = 13 * (mW + g) + 22;

    const bx = ax + aw + 20;
    const bRows = [rangeAsc(1, 14), rangeAsc(15, 28), rangeAsc(29, 41), rangeAsc(42, 54)];
    cavities.push(...makeGridCavities('PLUG_B_54P', bx + 12, shY + 15, bRows, mW, mH, g, 3));
    const bw = 14 * (mW + g) + 22;

    const cx = bx + bw + 20;
    cavities.push(...makeGridCavities('PLUG_C_50P', cx + 12, shY + 15, aRows, mW, mH, g, 3));
    const cw = aw;

    return {
      width: cx + cw + 78,
      height: 470,
      shrouds: [
        { plugId: 'PLUG_A_50P', title: 'PLUG A (50-PIN POWER)', x: ax, y: shY, w: aw, h: shH, notchTop: true },
        { plugId: 'PLUG_B_54P', title: 'PLUG B (54-PIN CAN/FEPS)', x: bx, y: shY, w: bw, h: shH, notchTop: true },
        { plugId: 'PLUG_C_50P', title: 'PLUG C (50-PIN INJECTORS)', x: cx, y: shY, w: cw, h: shH, notchTop: true },
      ],
      cavities,
      orientationBadgeX: cx + cw + 14,
      orientationBadgeY: shY + 32,
    };
  }

  // 6. Honda Keihin PGM-FI (3-Plug: A 31P + B 24P + C 22P)
  if (brandId === 'honda-keihin-pgmfi') {
    const shY = 174;
    const shH = 110;
    const cW = 24;
    const cH = 24;
    const g = 3;
    const cavities: CavityRect[] = [];

    const ax = 68;
    const aRows = [rangeAsc(1, 11), rangeAsc(12, 21), rangeAsc(22, 31)];
    cavities.push(...makeGridCavities('PLUG_A', ax + 14, shY + 16, aRows, cW, cH, g, 5));
    const aw = 11 * (cW + g) + 26;

    const bx = ax + aw + 26;
    const bRows = [rangeAsc(1, 8), rangeAsc(9, 16), rangeAsc(17, 24)];
    cavities.push(...makeGridCavities('PLUG_B', bx + 14, shY + 16, bRows, cW, cH, g, 5));
    const bw = 8 * (cW + g) + 26;

    const cx = bx + bw + 26;
    const cRows = [rangeAsc(1, 8), rangeAsc(9, 15), rangeAsc(16, 22)];
    cavities.push(...makeGridCavities('PLUG_C', cx + 14, shY + 16, cRows, cW, cH, g, 5));
    const cw = 8 * (cW + g) + 26;

    return {
      width: cx + cw + 88,
      height: 470,
      shrouds: [
        { plugId: 'PLUG_A', title: 'PLUG A (31-PIN)', x: ax, y: shY, w: aw, h: shH, notchTop: true },
        { plugId: 'PLUG_B', title: 'PLUG B (24-PIN)', x: bx, y: shY, w: bw, h: shH, notchTop: true },
        { plugId: 'PLUG_C', title: 'PLUG C (22-PIN)', x: cx, y: shY, w: cw, h: shH, notchTop: true },
      ],
      cavities,
      orientationBadgeX: cx + cw + 20,
      orientationBadgeY: shY + 32,
    };
  }

  // 7. Mitsubishi Melco E6T (128-Pin 4-Plug Sequential: 1–35, 36–66, 67–94, 95–128)
  if (brandId === 'mitsubishi-melco-e6t') {
    const shY = 174;
    const shH = 110;
    const cW = 20;
    const cH = 24;
    const g = 2.5;
    const cavities: CavityRect[] = [];

    const b1x = 38;
    cavities.push(
      ...makeGridCavities('ALL', b1x + 12, shY + 16, [rangeAsc(1, 12), rangeAsc(13, 24), rangeAsc(25, 35)], cW, cH, g, 5)
    );
    const b1w = 12 * (cW + g) + 22;

    const b2x = b1x + b1w + 18;
    cavities.push(
      ...makeGridCavities('ALL', b2x + 12, shY + 16, [rangeAsc(36, 46), rangeAsc(47, 56), rangeAsc(57, 66)], cW, cH, g, 5)
    );
    const b2w = 11 * (cW + g) + 22;

    const b3x = b2x + b2w + 18;
    cavities.push(
      ...makeGridCavities('ALL', b3x + 12, shY + 16, [rangeAsc(67, 76), rangeAsc(77, 85), rangeAsc(86, 94)], cW, cH, g, 5)
    );
    const b3w = 10 * (cW + g) + 22;

    const b4x = b3x + b3w + 18;
    cavities.push(
      ...makeGridCavities('ALL', b4x + 12, shY + 16, [rangeAsc(95, 106), rangeAsc(107, 117), rangeAsc(118, 128)], cW, cH, g, 5)
    );
    const b4w = 12 * (cW + g) + 22;

    return {
      width: b4x + b4w + 76,
      height: 470,
      shrouds: [
        { plugId: 'ALL', title: 'BAY 1 (1–35)', x: b1x, y: shY, w: b1w, h: shH, notchTop: true },
        { plugId: 'ALL', title: 'BAY 2 (36–66)', x: b2x, y: shY, w: b2w, h: shH, notchTop: true },
        { plugId: 'ALL', title: 'BAY 3 (67–94)', x: b3x, y: shY, w: b3w, h: shH, notchTop: true },
        { plugId: 'ALL', title: 'BAY 4 (95–128)', x: b4x, y: shY, w: b4w, h: shH, notchTop: true },
      ],
      cavities,
      orientationBadgeX: b4x + b4w + 14,
      orientationBadgeY: shY + 32,
    };
  }

  // 8. Mitsubishi Denso Diesel (2-Plug 35P + 35P)
  if (brandId === 'mitsubishi-denso-diesel') {
    const shY = 174;
    const shH = 110;
    const cW = 26;
    const cH = 24;
    const g = 3;
    const cavities: CavityRect[] = [];

    const ax = 80;
    const rows = [rangeAsc(1, 12), rangeAsc(13, 24), rangeAsc(25, 35)];
    cavities.push(...makeGridCavities('PLUG_A', ax + 16, shY + 16, rows, cW, cH, g, 5));
    const aw = 12 * (cW + g) + 30;

    const bx = ax + aw + 36;
    cavities.push(...makeGridCavities('PLUG_B', bx + 16, shY + 16, rows, cW, cH, g, 5));
    const bw = aw;

    return {
      width: bx + bw + 95,
      height: 470,
      shrouds: [
        { plugId: 'PLUG_A', title: 'PLUG A (POWER & CAN · 35P)', x: ax, y: shY, w: aw, h: shH, notchTop: true },
        { plugId: 'PLUG_B', title: 'PLUG B (SENSORS · 35P)', x: bx, y: shY, w: bw, h: shH, notchTop: true },
      ],
      cavities,
      orientationBadgeX: bx + bw + 22,
      orientationBadgeY: shY + 32,
    };
  }

  // 9. Delphi MT20U / MT22U / MT80 (80-Pin Dual Chamber: Plug A 40P + Plug B 40P)
  const shY = 174;
  const shH = 114;
  const cW = 28;
  const cH = 20;
  const g = 3;
  const cavities: CavityRect[] = [];

  const ax = 84;
  const aRows = [rangeAsc(1, 10), rangeAsc(11, 20), rangeAsc(21, 30), rangeAsc(31, 40)];
  cavities.push(...makeGridCavities('PLUG_A_40P', ax + 16, shY + 15, aRows, cW, cH, g, 3));
  const aw = 10 * (cW + g) + 30;

  const bx = ax + aw + 38;
  const bRows = [rangeAsc(41, 50), rangeAsc(51, 60), rangeAsc(61, 70), rangeAsc(71, 80)];
  cavities.push(...makeGridCavities('PLUG_B_40P', bx + 16, shY + 15, bRows, cW, cH, g, 3));
  const bw = aw;

  return {
    width: bx + bw + 95,
    height: 470,
    shrouds: [
      { plugId: 'PLUG_A_40P', title: 'PLUG A (40-PIN POWER / CAN)', x: ax, y: shY, w: aw, h: shH, notchTop: true },
      { plugId: 'PLUG_B_40P', title: 'PLUG B (40-PIN SENSORS / INJ)', x: bx, y: shY, w: bw, h: shH, notchTop: true },
    ],
    cavities,
    orientationBadgeX: bx + bw + 22,
    orientationBadgeY: shY + 32,
  };
}

function abbreviateWireColor(wireColor: string): string {
  const match = wireColor.match(/\(([^)]+)\)/);
  if (match && match[1].length <= 6) return match[1];
  return wireColor
    .split('/')[0]
    .trim()
    .slice(0, 4)
    .toUpperCase();
}

function formatCalloutLabel(pin: BenchPinoutInfo): string {
  const shortLabel = pin.label.replace(/_[AB]\d+$/, '');
  return `${pin.pinCode || pin.pinNumber} ${shortLabel} (${abbreviateWireColor(pin.wireColor)})`;
}

const LIGHT_CATEGORY_FILL: Record<BenchPinoutInfo['category'], string> = {
  power: '#fee2e2',
  ground: '#e2e8f0',
  communication: '#d1fae5',
  sensor_in: '#dcfce7',
  actuator_out: '#dbeafe',
  boot: '#ede9fe',
};

const DARK_CATEGORY_FILL: Record<BenchPinoutInfo['category'], string> = {
  power: '#3a141c',
  ground: '#1b2434',
  communication: '#0b2d29',
  sensor_in: '#0c2920',
  actuator_out: '#0e2240',
  boot: '#251742',
};

const CATEGORY_STROKE: Record<BenchPinoutInfo['category'], string> = {
  power: '#ef4444',
  ground: '#64748b',
  communication: '#10b981',
  sensor_in: '#22c55e',
  actuator_out: '#3b82f6',
  boot: '#8b5cf6',
};

function inferSwatchHexFromWireColorText(wireColor: string): string {
  const c = wireColor.toLowerCase();
  if (c.includes('red')) return '#ef4444';
  if (c.includes('yellow')) return '#eab308';
  if (c.includes('orange')) return '#f97316';
  if (c.includes('green')) return '#22c55e';
  if (c.includes('blue')) return '#3b82f6';
  if (c.includes('violet') || c.includes('purple')) return '#a855f7';
  if (c.includes('brown')) return '#92400e';
  if (c.includes('black')) return '#1e293b';
  if (c.includes('white')) return '#f8fafc';
  return '#94a3b8';
}

export const OemConnectorDiagram: React.FC<OemConnectorDiagramProps> = ({
  brand,
  activePinDetail,
  selectedPlugFilter,
  showOverlayMarkers,
  multimeter,
  nodeVoltages,
  onSelectPin,
}) => {
  const { themeMode, palette, toggleThemeMode } = useSchematicTheme();
  const isLight = themeMode === 'LIGHT_PAPER';
  const categoryFill = isLight ? LIGHT_CATEGORY_FILL : DARK_CATEGORY_FILL;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const pinchStateRef = useRef<{ dist: number; zoom: number } | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [cavityQuery, setCavityQuery] = useState<string>('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState<boolean>(false);
  const [hoveredCavity, setHoveredCavity] = useState<{
    cavity: CavityRect;
    pin?: BenchPinoutInfo;
  } | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStateRef.current = { dist: Math.max(10, Math.hypot(dx, dy)), zoom };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const scale = Math.hypot(dx, dy) / pinchStateRef.current.dist;
      setZoom(Math.max(0.8, Math.min(2.5, Number((pinchStateRef.current.zoom * scale).toFixed(2)))));
    }
  };

  const handleTouchEnd = () => {
    pinchStateRef.current = null;
  };

  const normalizedQuery = cavityQuery.trim().toLowerCase();

  const serializeCurrentSvg = () => {
    if (!svgRef.current) return '';
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return new XMLSerializer().serializeToString(clone);
  };

  const handleDownloadConnectorSvg = () => {
    const markup = serializeCurrentSvg();
    if (!markup) return;
    triggerSvgDownload(markup, `${brand.id}-oem-connector-${themeMode.toLowerCase()}.svg`);
  };

  const handlePrintConnectorSvg = () => {
    const markup = serializeCurrentSvg();
    if (!markup) return;
    printSvgViaHiddenFrame(markup, `${brand.brandName} — ${brand.modelName} OEM Connector Pinout`);
  };

  const layout = useMemo(() => buildConnectorLayout(brand.id), [brand.id]);

  // Index brand.pinouts by cavity key ("plugId-pinNumber") for O(1) lookup
  const pinMap = useMemo(() => {
    const map = new Map<string, BenchPinoutInfo>();
    for (const p of brand.pinouts) {
      map.set(`${p.plug}-${p.pinNumber}`, p);
    }
    return map;
  }, [brand.pinouts]);

  // Build top & bottom OEM wire callout stems (matching Image #2 style)
  const callouts = useMemo(() => {
    const mappedCavities = layout.cavities
      .map((cav) => ({
        cav,
        pin: pinMap.get(cav.key),
      }))
      .filter((entry): entry is { cav: CavityRect; pin: BenchPinoutInfo } => Boolean(entry.pin));

    const midY = 231;
    const topItems = mappedCavities
      .filter((e) => e.cav.y + e.cav.h / 2 <= midY)
      .sort((a, b) => a.cav.x - b.cav.x);
    const botItems = mappedCavities
      .filter((e) => e.cav.y + e.cav.h / 2 > midY)
      .sort((a, b) => a.cav.x - b.cav.x);

    const spreadLabels = (items: typeof mappedCavities, minX: number, maxX: number) => {
      if (items.length === 0) return [];
      const usableW = Math.max(120, maxX - minX);
      const step = items.length > 1 ? usableW / (items.length - 1) : 0;
      return items.map((item, i) => ({
        ...item,
        labelX: items.length === 1 ? (minX + maxX) / 2 : minX + i * step,
      }));
    };

    return {
      top: spreadLabels(topItems, 58, layout.width - 90),
      bottom: spreadLabels(botItems, 58, layout.width - 90),
    };
  }, [layout, pinMap]);

  const hoveredVoltage = useMemo(() => {
    if (!hoveredCavity?.pin) return null;
    const p = hoveredCavity.pin;
    return p.associatedSimPinId && nodeVoltages[p.associatedSimPinId] !== undefined
      ? nodeVoltages[p.associatedSimPinId]
      : p.nominalVoltage;
  }, [hoveredCavity, nodeVoltages]);

  return (
    <div
      data-testid="oem-connector-cad-diagram"
      data-connector-theme={themeMode}
      style={{
        backgroundColor: palette.sheetBg,
        borderColor: palette.panelBorderStrong,
      }}
      className="relative min-h-[260px] sm:min-h-[310px] h-72 sm:h-80 lg:h-auto lg:flex-1 rounded-[3px] overflow-hidden border flex flex-col shrink-0"
    >
      {/* Top Toolbar strip */}
      <div
        style={{
          backgroundColor: palette.panelHeaderBg,
          borderColor: palette.panelBorder,
          color: palette.textPrimary,
        }}
        className="flex flex-wrap items-center justify-between px-2 sm:px-2.5 py-1 border-b text-[10px] font-mono shrink-0 gap-1.5"
      >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <span
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.accentAmber,
              color: palette.accentAmber,
            }}
            className="px-1.5 py-0.5 rounded-[2px] border font-bold whitespace-nowrap shrink-0 text-[9.5px] sm:text-[10px]"
          >
            OEM HARNESS CAD
          </span>
          <span className="truncate" style={{ color: palette.textSecondary }}>
            {hoveredCavity ? (
              hoveredCavity.pin ? (
                <>
                  <strong style={{ color: palette.accentAmber }}>
                    {hoveredCavity.pin.pinCode || `#${hoveredCavity.pin.pinNumber}`}{' '}
                    {hoveredCavity.pin.label}
                  </strong>{' '}
                  · {hoveredCavity.pin.signalName} ({hoveredCavity.pin.wireColor}) ·{' '}
                  <strong className="tabular-nums" style={{ color: palette.accentEmerald }}>
                    {hoveredVoltage !== null ? `${hoveredVoltage.toFixed(2)}V` : ''}
                  </strong>
                </>
              ) : (
                <span>
                  Cavity <strong>{hoveredCavity.cavity.displayText}</strong> ({hoveredCavity.cavity.plugId})
                </span>
              )
            ) : (
              'Click any numbered cavity or wire callout to inspect OEM terminal pinout'
            )}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Mobile Search Toggle */}
          <button
            type="button"
            onClick={() => setIsMobileSearchOpen((v) => !v)}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: isMobileSearchOpen || cavityQuery ? palette.accentAmber : palette.panelBorder,
              color: isMobileSearchOpen || cavityQuery ? palette.accentAmber : palette.textSecondary,
            }}
            className="sm:hidden p-1 border rounded-[2px] cursor-pointer"
            aria-label="Toggle cavity search"
            title="Search connector cavities"
          >
            <Search className="w-3 h-3" />
          </button>

          {/* Quick Cavity Search (Desktop/Tablet inline) */}
          <div
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
            }}
            className="hidden sm:flex items-center border rounded-[2px] px-1.5 py-0.5"
          >
            <Search className="w-2.5 h-2.5 mr-1 shrink-0" style={{ color: palette.textMuted }} />
            <input
              type="text"
              value={cavityQuery}
              onChange={(e) => setCavityQuery(e.target.value)}
              placeholder="Pin / signal..."
              aria-label="Filter connector cavities"
              style={{ color: palette.textPrimary }}
              className="w-20 bg-transparent text-[9.5px] font-mono focus:outline-none"
            />
            {cavityQuery && (
              <button
                type="button"
                onClick={() => setCavityQuery('')}
                style={{ color: palette.textMuted }}
                className="cursor-pointer"
                aria-label="Clear cavity search"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={toggleThemeMode}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
              color: palette.textPrimary,
            }}
            className="px-1.5 py-1 border rounded-[2px] text-[9.5px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Switch Dark OEM CAD / Light Manual Paper"
          >
            {isLight ? (
              <>
                <Moon className="w-3 h-3" style={{ color: palette.accentCyan }} />
                <span className="hidden md:inline">Dark</span>
              </>
            ) : (
              <>
                <Sun className="w-3 h-3" style={{ color: palette.accentAmber }} />
                <span className="hidden md:inline">Paper</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadConnectorSvg}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
              color: palette.textSecondary,
            }}
            className="p-1 border rounded-[2px] cursor-pointer"
            title="Download Connector CAD SVG"
            aria-label="Download Connector SVG"
          >
            <Download className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handlePrintConnectorSvg}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
              color: palette.textSecondary,
            }}
            className="p-1 border rounded-[2px] cursor-pointer"
            title="Print Connector Pinout Sheet"
            aria-label="Print Connector Pinout"
          >
            <Printer className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.25).toFixed(2))))}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
              color: palette.textPrimary,
            }}
            className="p-1 border rounded-[2px] cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <span
            className="px-1 font-bold tabular-nums text-[10px]"
            style={{ color: palette.accentEmerald }}
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
            style={{
              backgroundColor: palette.wellBg,
              borderColor: palette.panelBorder,
              color: palette.textPrimary,
            }}
            className="p-1 border rounded-[2px] cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              style={{
                backgroundColor: palette.wellBg,
                borderColor: palette.panelBorder,
                color: palette.textPrimary,
              }}
              className="p-1 border rounded-[2px] cursor-pointer"
              title="Reset Zoom"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Mobile Cavity Search Strip */}
      {isMobileSearchOpen && (
        <div
          style={{ backgroundColor: palette.wellBg, borderColor: palette.panelBorder }}
          className="sm:hidden flex items-center gap-2 px-2.5 py-1.5 border-b shrink-0"
        >
          <Search className="w-3.5 h-3.5 shrink-0" style={{ color: palette.textMuted }} />
          <input
            type="text"
            value={cavityQuery}
            onChange={(e) => setCavityQuery(e.target.value)}
            placeholder="Filter cavity pin #, label, or wire color..."
            aria-label="Filter connector cavities mobile"
            style={{ color: palette.textPrimary }}
            className="flex-1 min-w-0 bg-transparent text-[11px] font-mono focus:outline-none"
          />
          {cavityQuery && (
            <button
              type="button"
              onClick={() => setCavityQuery('')}
              style={{ color: palette.textMuted }}
              className="p-0.5 cursor-pointer"
              aria-label="Clear cavity search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Scrollable Centered Technical Diagram Canvas with Pinch-Zoom */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ backgroundColor: palette.stageBg }}
        className="flex-1 min-h-0 overflow-auto touch-pan-x touch-pan-y"
      >
        <div className="min-w-full min-h-full flex items-center justify-center p-1.5 sm:p-2">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="xMidYMid meet"
            style={{
              width: `${zoom * 100}%`,
              minWidth: zoom > 1 ? `${Math.round(540 * zoom)}px` : undefined,
              height: zoom === 1 ? '100%' : 'auto',
              maxHeight: zoom === 1 ? '100%' : undefined,
            }}
            className="select-none block"
          >
          <defs>
            <pattern
              id={`oemConnectorGrid-${themeMode}`}
              width="20"
              height="20"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 20 0 L 0 0 0 20"
                fill="none"
                stroke={palette.gridMinor}
                strokeWidth="0.6"
              />
            </pattern>
          </defs>

          {/* Technical Drawing Outer Plate */}
          <rect
            x="4"
            y="4"
            width={layout.width - 8}
            height={layout.height - 8}
            rx="3"
            fill={palette.sheetBg}
            stroke={palette.sheetBorder}
            strokeWidth="1.5"
          />
          <rect
            x="6"
            y="6"
            width={layout.width - 12}
            height={layout.height - 12}
            fill={`url(#oemConnectorGrid-${themeMode})`}
          />

          {/* Top Callout Wire Leaders with Color Swatches */}
          {callouts.top.map(({ cav, pin, labelX }) => {
            const isSelected =
              activePinDetail.pinNumber === pin.pinNumber && activePinDetail.plug === pin.plug;
            const cx = cav.x + cav.w / 2;
            const cy = cav.y;
            const stemColor = isSelected ? palette.accentAmber : palette.textMuted;
            const swatch = inferSwatchHexFromWireColorText(pin.wireColor);

            return (
              <g
                key={`top-call-${cav.key}`}
                onClick={() => onSelectPin(pin)}
                onMouseEnter={() => setHoveredCavity({ cavity: cav, pin })}
                onMouseLeave={() => setHoveredCavity(null)}
                className="cursor-pointer"
              >
                <polyline
                  points={`${cx},${cy} ${cx},${cy - 14} ${labelX},148 ${labelX},132`}
                  fill="none"
                  stroke={stemColor}
                  strokeWidth={isSelected ? 1.8 : 0.9}
                />
                <circle
                  cx={labelX}
                  cy={132}
                  r={3.2}
                  fill={swatch}
                  stroke={palette.wireCasingStroke}
                  strokeWidth="0.8"
                />
                <circle cx={cx} cy={cy} r={2} fill={stemColor} />
                <text
                  x={labelX}
                  y={124}
                  transform={`rotate(-90 ${labelX} 124)`}
                  fontSize="8.3"
                  fontFamily="monospace"
                  fontWeight="bold"
                  fill={isSelected ? palette.accentAmber : palette.textPrimary}
                  textAnchor="start"
                >
                  {formatCalloutLabel(pin)}
                </text>
              </g>
            );
          })}

          {/* Bottom Callout Wire Leaders with Color Swatches */}
          {callouts.bottom.map(({ cav, pin, labelX }) => {
            const isSelected =
              activePinDetail.pinNumber === pin.pinNumber && activePinDetail.plug === pin.plug;
            const cx = cav.x + cav.w / 2;
            const cy = cav.y + cav.h;
            const stemColor = isSelected ? palette.accentAmber : palette.textMuted;
            const swatch = inferSwatchHexFromWireColorText(pin.wireColor);

            return (
              <g
                key={`bot-call-${cav.key}`}
                onClick={() => onSelectPin(pin)}
                onMouseEnter={() => setHoveredCavity({ cavity: cav, pin })}
                onMouseLeave={() => setHoveredCavity(null)}
                className="cursor-pointer"
              >
                <polyline
                  points={`${cx},${cy} ${cx},${cy + 14} ${labelX},324 ${labelX},340`}
                  fill="none"
                  stroke={stemColor}
                  strokeWidth={isSelected ? 1.8 : 0.9}
                />
                <circle
                  cx={labelX}
                  cy={340}
                  r={3.2}
                  fill={swatch}
                  stroke={palette.wireCasingStroke}
                  strokeWidth="0.8"
                />
                <circle cx={cx} cy={cy} r={2} fill={stemColor} />
                <text
                  x={labelX}
                  y={348}
                  transform={`rotate(-90 ${labelX} 348)`}
                  fontSize="8.3"
                  fontFamily="monospace"
                  fontWeight="bold"
                  fill={isSelected ? palette.accentAmber : palette.textPrimary}
                  textAnchor="end"
                >
                  {formatCalloutLabel(pin)}
                </text>
              </g>
            );
          })}

          {/* Connector Double-Walled Housings & Polarization Key Lugs */}
          {layout.shrouds.map((sh, idx) => {
            const dimmed = selectedPlugFilter !== 'ALL' && selectedPlugFilter !== sh.plugId;
            return (
              <g key={`${sh.plugId}-${idx}`} opacity={dimmed ? 0.35 : 1}>
                {sh.notchTop && (
                  <>
                    <rect
                      x={sh.x + sh.w * 0.25 - 12}
                      y={sh.y - 7}
                      width="24"
                      height="8"
                      rx="1.5"
                      fill={palette.panelHeaderBg}
                      stroke={palette.panelBorderStrong}
                      strokeWidth="1.5"
                    />
                    <rect
                      x={sh.x + sh.w * 0.75 - 12}
                      y={sh.y - 7}
                      width="24"
                      height="8"
                      rx="1.5"
                      fill={palette.panelHeaderBg}
                      stroke={palette.panelBorderStrong}
                      strokeWidth="1.5"
                    />
                  </>
                )}
                {sh.notchBottom && (
                  <>
                    <rect
                      x={sh.x + sh.w * 0.25 - 12}
                      y={sh.y + sh.h - 1}
                      width="24"
                      height="8"
                      rx="1.5"
                      fill={palette.panelHeaderBg}
                      stroke={palette.panelBorderStrong}
                      strokeWidth="1.5"
                    />
                    <rect
                      x={sh.x + sh.w * 0.75 - 12}
                      y={sh.y + sh.h - 1}
                      width="24"
                      height="8"
                      rx="1.5"
                      fill={palette.panelHeaderBg}
                      stroke={palette.panelBorderStrong}
                      strokeWidth="1.5"
                    />
                  </>
                )}
                {/* Outer molded shroud */}
                <rect
                  x={sh.x}
                  y={sh.y}
                  width={sh.w}
                  height={sh.h}
                  rx="7"
                  fill={palette.panelBg}
                  stroke={palette.panelBorderStrong}
                  strokeWidth="2"
                />
                {/* Inner recessed cavity wall */}
                <rect
                  x={sh.x + 5}
                  y={sh.y + 5}
                  width={sh.w - 10}
                  height={sh.h - 10}
                  rx="4"
                  fill={palette.wellBg}
                  stroke={palette.panelBorder}
                  strokeWidth="1.1"
                />
                {/* Chamber designation label */}
                <text
                  x={sh.x + sh.w / 2}
                  y={sh.y + sh.h + 18}
                  fontSize="7.8"
                  fontFamily="monospace"
                  fontWeight="bold"
                  fill={palette.textSecondary}
                  textAnchor="middle"
                >
                  {sh.title}
                </text>
              </g>
            );
          })}

          {/* Individual Pin Cavities with Terminal Contact Slot Geometry */}
          {layout.cavities.map((cav) => {
            const pin = pinMap.get(cav.key);
            const isMapped = Boolean(pin);
            const matchesSearch =
              !normalizedQuery ||
              cav.displayText.toLowerCase().includes(normalizedQuery) ||
              Boolean(
                pin &&
                  `${pin.pinCode ?? ''} ${pin.pinNumber} ${pin.label} ${pin.signalName} ${pin.wireColor}`
                    .toLowerCase()
                    .includes(normalizedQuery)
              );

            const dimmed =
              (selectedPlugFilter !== 'ALL' && selectedPlugFilter !== cav.plugId) ||
              (normalizedQuery.length > 0 && !matchesSearch);

            const isSelected =
              Boolean(pin) &&
              activePinDetail.pinNumber === pin!.pinNumber &&
              activePinDetail.plug === pin!.plug;

            const isRedProbe =
              Boolean(pin?.associatedSimPinId) &&
              multimeter.redProbe.attachedToPinId === pin!.associatedSimPinId;
            const isBlackProbe =
              Boolean(pin?.associatedSimPinId) &&
              multimeter.blackProbe.attachedToPinId === pin!.associatedSimPinId;

            const liveVolt =
              pin?.associatedSimPinId && nodeVoltages[pin.associatedSimPinId] !== undefined
                ? nodeVoltages[pin.associatedSimPinId]
                : null;

            let fill = palette.panelBg;
            let stroke = palette.panelBorder;
            let strokeWidth = 0.9;
            let textColor = palette.textMuted;

            if (isMapped && pin && showOverlayMarkers) {
              fill = categoryFill[pin.category];
              stroke = CATEGORY_STROKE[pin.category];
              strokeWidth = 1.3;
              textColor = palette.textPrimary;
            }
            if (normalizedQuery.length > 0 && matchesSearch) {
              stroke = palette.accentCyan;
              strokeWidth = 1.8;
            }
            if (isSelected) {
              fill = '#f59e0b';
              stroke = isLight ? '#0f172a' : '#ffffff';
              strokeWidth = 2;
              textColor = '#0f172a';
            }

            return (
              <g
                key={cav.key}
                opacity={dimmed ? 0.28 : 1}
                onClick={() => {
                  if (pin) onSelectPin(pin);
                }}
                onMouseEnter={() => setHoveredCavity({ cavity: cav, pin })}
                onMouseLeave={() => setHoveredCavity(null)}
                className={isMapped ? 'cursor-pointer oem-cavity-interactive' : 'cursor-default'}
              >
                <rect
                  x={cav.x}
                  y={cav.y}
                  width={cav.w}
                  height={cav.h}
                  rx="1.5"
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
                {/* Recessed Terminal Blade Contact Line for High-Current Power Blades */}
                {cav.isPowerBlade && (
                  <line
                    x1={cav.x + 3}
                    y1={cav.y + cav.h - 3.5}
                    x2={cav.x + cav.w - 3}
                    y2={cav.y + cav.h - 3.5}
                    stroke={isSelected ? '#0f172a' : stroke}
                    strokeWidth="1.3"
                    opacity="0.7"
                  />
                )}
                <text
                  x={cav.x + cav.w / 2}
                  y={cav.y + cav.h / 2 + (cav.isPowerBlade ? 1.4 : 2.6)}
                  fontSize={cav.isPowerBlade ? '7.8' : cav.displayText.length >= 3 ? '6.5' : '7.3'}
                  fontFamily="monospace"
                  fontWeight={isMapped || isSelected ? 'bold' : 'normal'}
                  fill={textColor}
                  textAnchor="middle"
                >
                  {cav.displayText}
                </text>

                {/* Live Energized Corner Micro-Dot on Mapped Active Pins */}
                {liveVolt !== null && liveVolt > 0.4 && !isSelected && (
                  <circle
                    cx={cav.x + cav.w - 2.5}
                    cy={cav.y + cav.h - 2.5}
                    r="1.7"
                    fill={liveVolt > 10 ? '#f59e0b' : '#22c55e'}
                  />
                )}

                {/* Probe Attachment Markers directly on the Cavity */}
                {isRedProbe && (
                  <circle
                    cx={cav.x + cav.w - 2.5}
                    cy={cav.y + 2.5}
                    r="3.2"
                    fill="#e11d48"
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                )}
                {isBlackProbe && (
                  <circle
                    cx={cav.x + 2.5}
                    cy={cav.y + 2.5}
                    r="3.2"
                    fill="#0f172a"
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                )}
              </g>
            );
          })}

          {/* H.S. (Harness Side) OEM Symbol Box */}
          <g transform={`translate(${layout.orientationBadgeX}, ${layout.orientationBadgeY})`}>
            <rect
              x="0"
              y="0"
              width="48"
              height="48"
              fill={palette.panelBg}
              stroke={palette.panelBorderStrong}
              strokeWidth="1.5"
            />
            <polygon points="0,48 48,0 48,48" fill={palette.panelBorderStrong} />
            <rect
              x="6"
              y="6"
              width="20"
              height="12"
              fill="none"
              stroke={palette.textPrimary}
              strokeWidth="1.2"
            />
            <line x1="10" y1="18" x2="10" y2="23" stroke={palette.textPrimary} strokeWidth="1.2" />
            <line x1="16" y1="18" x2="16" y2="23" stroke={palette.textPrimary} strokeWidth="1.2" />
            <line x1="22" y1="18" x2="22" y2="23" stroke={palette.textPrimary} strokeWidth="1.2" />
            <text
              x="33"
              y="39"
              fontSize="11"
              fontFamily="monospace"
              fontWeight="bold"
              fill="#ffffff"
              textAnchor="middle"
            >
              H.S.
            </text>
          </g>
          </svg>
        </div>
      </div>

      {/* Bottom Color Key Legend */}
      <div
        style={{
          backgroundColor: palette.panelHeaderBg,
          borderColor: palette.panelBorder,
          color: palette.textSecondary,
        }}
        className="px-2.5 py-1 border-t flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-mono shrink-0"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-[1px] border inline-block"
              style={{ backgroundColor: categoryFill.power, borderColor: CATEGORY_STROKE.power }}
            />
            Power
          </span>
          <span className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-[1px] border inline-block"
              style={{ backgroundColor: categoryFill.ground, borderColor: CATEGORY_STROKE.ground }}
            />
            Ground
          </span>
          <span className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-[1px] border inline-block"
              style={{
                backgroundColor: categoryFill.communication,
                borderColor: CATEGORY_STROKE.communication,
              }}
            />
            CAN / K-Line
          </span>
          <span className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-[1px] border inline-block"
              style={{
                backgroundColor: categoryFill.sensor_in,
                borderColor: CATEGORY_STROKE.sensor_in,
              }}
            />
            Sensor
          </span>
          <span className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-[1px] border inline-block"
              style={{
                backgroundColor: categoryFill.actuator_out,
                borderColor: CATEGORY_STROKE.actuator_out,
              }}
            />
            Actuator
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-[1px] bg-[#f59e0b] border border-slate-900 inline-block" />
            Selected
          </span>
        </div>
        <span style={{ color: palette.textMuted }}>H.S. = Harness Side (Terminal View)</span>
      </div>
    </div>
  );
};
