/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export type SubscriptionPlanTierId = 'SHOP_30D' | 'PRO_90D' | 'PRO_180D' | 'VIP_365D';

export interface SubscriptionPlanTier {
  id: SubscriptionPlanTierId;
  name: string;
  durationDays: 30 | 90 | 180 | 365;
  amountPhp: number;
  effectiveMonthlyPhp: number;
  priceLabel: string;
  perMonthNote: string;
  badge?: string;
  featuresTaglish: string[];
  featuresEnglish: string[];
}

export const SUBSCRIPTION_PLAN_TIERS: readonly SubscriptionPlanTier[] = [
  {
    id: 'SHOP_30D',
    name: '1-Month Shop Pass',
    durationDays: 30,
    amountPhp: 2000,
    effectiveMonthlyPhp: 2000,
    priceLabel: 'PHP 2,000 / Month',
    perMonthNote: 'Starts at ₱2,000 / 30 Days',
    featuresTaglish: [
      'Full 100% Offline Bench MNA & 118 OEM Waveforms',
      '3D EMS Digital Twin & PCB/SMD Component Scanner',
      'University Lab Mode, Exam PDF & Unified AI Coach',
    ],
    featuresEnglish: [
      'Full 100% Offline Bench MNA & 118 OEM Waveforms',
      '3D EMS Digital Twin & PCB/SMD Component Scanner',
      'University Lab Mode, Exam PDF & Unified AI Coach',
    ],
  },
  {
    id: 'PRO_90D',
    name: '3-Month Quarter Pro',
    durationDays: 90,
    amountPhp: 5400,
    effectiveMonthlyPhp: 1800,
    priceLabel: 'PHP 5,400 / 3 Months',
    perMonthNote: '₱1,800 / mo · Save 10%',
    featuresTaglish: [
      'Lahat ng 1-Month Shop Pass features (90 araw)',
      'ECDSA P-256 offline-signed single-device lock',
      'Priority OEM ECU pinout & waveform catalog updates',
    ],
    featuresEnglish: [
      'All 1-Month Shop Pass features (90 days)',
      'ECDSA P-256 offline-signed single-device lock',
      'Priority OEM ECU pinout & waveform catalog updates',
    ],
  },
  {
    id: 'PRO_180D',
    name: '6-Month Pro Pass',
    durationDays: 180,
    amountPhp: 9900,
    effectiveMonthlyPhp: 1650,
    priceLabel: 'PHP 9,900 / 6 Months',
    perMonthNote: '₱1,650 / mo · Save 18%',
    badge: 'MOST POPULAR',
    featuresTaglish: [
      'Lahat ng Pro Pass features + priority updates',
      'ECDSA P-256 offline-signed workstation lock',
      'Unlimited PCB Schematic, SMD & DTC diagnostic logs',
    ],
    featuresEnglish: [
      'All Pro Pass features + priority updates',
      'ECDSA P-256 offline-signed workstation lock',
      'Unlimited PCB Schematic, SMD & DTC diagnostic logs',
    ],
  },
  {
    id: 'VIP_365D',
    name: '1-Year VIP Pass',
    durationDays: 365,
    amountPhp: 18000,
    effectiveMonthlyPhp: 1500,
    priceLabel: 'PHP 18,000 / Year',
    perMonthNote: '₱1,500 / mo · Save 25%',
    badge: 'BEST VALUE',
    featuresTaglish: [
      'Buong 1-taon na shop & academy bench license',
      'Zero internet required kapag na-activate',
      'Direct owner support & fleet deployment ready',
    ],
    featuresEnglish: [
      'Full 1-year shop & academy bench license',
      'Zero internet required once activated',
      'Direct owner support & fleet deployment ready',
    ],
  },
] as const;
