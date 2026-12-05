/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';

interface PcbMicroscopeLoupeProps {
  visible: boolean;
  zoomFactor: 3 | 5;
  pointerPos: { xNorm: number; yNorm: number } | null;
  uploadedImageUrl: string | null;
  showPhotoTexture: boolean;
  boardWidthPx: number;
  boardHeightPx: number;
  spotTempC?: number | null;
}

const LOUPE_SIZE_PX = 168;

export const PcbMicroscopeLoupe: React.FC<PcbMicroscopeLoupeProps> = ({
  visible,
  zoomFactor,
  pointerPos,
  uploadedImageUrl,
  showPhotoTexture,
  boardWidthPx,
  boardHeightPx,
  spotTempC,
}) => {
  if (!visible || !pointerPos) return null;

  const cursorX = (pointerPos.xNorm / 1000) * boardWidthPx;
  const cursorY = (pointerPos.yNorm / 1000) * boardHeightPx;

  // Offset lens slightly away from cursor so technician can see target directly, flipping near borders
  const placeLeft = cursorX > boardWidthPx - LOUPE_SIZE_PX - 28;
  const placeAbove = cursorY > boardHeightPx - LOUPE_SIZE_PX - 28;

  const leftPx = Math.max(
    8,
    Math.min(
      boardWidthPx - LOUPE_SIZE_PX - 8,
      placeLeft ? cursorX - LOUPE_SIZE_PX - 18 : cursorX + 18
    )
  );
  const topPx = Math.max(
    8,
    Math.min(
      boardHeightPx - LOUPE_SIZE_PX - 8,
      placeAbove ? cursorY - LOUPE_SIZE_PX - 18 : cursorY + 18
    )
  );

  // Scaled background coordinates so exact cursor point sits at center of loupe
  const bgW = boardWidthPx * zoomFactor;
  const bgH = boardHeightPx * zoomFactor;
  const bgPosX = LOUPE_SIZE_PX / 2 - cursorX * zoomFactor;
  const bgPosY = LOUPE_SIZE_PX / 2 - cursorY * zoomFactor;

  return (
    <div
      style={{
        left: `${leftPx}px`,
        top: `${topPx}px`,
        width: `${LOUPE_SIZE_PX}px`,
        height: `${LOUPE_SIZE_PX}px`,
      }}
      className="pointer-events-none absolute z-50 rounded-full border-2 border-[#19C8F5] bg-[#071118] shadow-[0_14px_38px_rgba(0,0,0,0.85),0_0_0_2px_rgba(6,11,20,0.9)] overflow-hidden"
      aria-label={`Optical Microscope Loupe ${zoomFactor}x`}
    >
      {/* Magnified PCB Photo or Precision FR4 Pitch Grid */}
      {uploadedImageUrl && showPhotoTexture ? (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `url(${uploadedImageUrl})`,
            backgroundSize: `${bgW}px ${bgH}px`,
            backgroundPosition: `${bgPosX}px ${bgPosY}px`,
            backgroundRepeat: 'no-repeat',
          }}
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: '#091f1a',
            backgroundImage:
              'linear-gradient(to right, rgba(45,122,100,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(45,122,100,0.35) 1px, transparent 1px)',
            backgroundSize: `${12 * zoomFactor}px ${12 * zoomFactor}px`,
            backgroundPosition: `${bgPosX}px ${bgPosY}px`,
          }}
        />
      )}

      {/* Calibrated Optical SMD Pitch Reticle */}
      <svg
        viewBox="0 0 168 168"
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        <line x1="0" y1="84" x2="72" y2="84" stroke="#19C8F5" strokeWidth="1" opacity="0.7" />
        <line x1="96" y1="84" x2="168" y2="84" stroke="#19C8F5" strokeWidth="1" opacity="0.7" />
        <line x1="84" y1="0" x2="84" y2="72" stroke="#19C8F5" strokeWidth="1" opacity="0.7" />
        <line x1="84" y1="96" x2="84" y2="168" stroke="#19C8F5" strokeWidth="1" opacity="0.7" />
        <circle cx="84" cy="84" r="14" fill="none" stroke="#FFB020" strokeWidth="1.2" opacity="0.85" />
        <circle cx="84" cy="84" r="2" fill="#FFB020" />
        {/* Calibrated 0.5mm SMD pitch tick marks along horizontal reticle */}
        {[-48, -36, -24, -12, 12, 24, 36, 48].map((dx) => (
          <line
            key={`tx-${dx}`}
            x1={84 + dx}
            y1={dx % 24 === 0 ? 79 : 81}
            x2={84 + dx}
            y2={dx % 24 === 0 ? 89 : 87}
            stroke="#19C8F5"
            strokeWidth="1"
            opacity="0.75"
          />
        ))}
      </svg>

      {/* Top Magnification Badge */}
      <div className="absolute top-1.5 left-1/2 -translate-x-1/2 rounded-[3px] bg-[#060b14]/88 border border-[#19C8F5]/50 px-1.5 py-0.5 font-mono text-[8.5px] font-bold text-[#19C8F5] tabular-nums whitespace-nowrap">
        {zoomFactor}× OPTICS
      </div>

      {/* Bottom Coordinate + Optional Spot Temp HUD */}
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-[3px] bg-[#060b14]/92 border border-[#203653] px-2 py-0.5 font-mono text-[8.5px] text-slate-200 tabular-nums whitespace-nowrap flex items-center gap-1.5">
        <span>
          {Math.round(pointerPos.xNorm)},{Math.round(pointerPos.yNorm)}
        </span>
        {typeof spotTempC === 'number' && (
          <span className="text-amber-300 font-bold">{spotTempC.toFixed(1)}°C</span>
        )}
      </div>
    </div>
  );
};
