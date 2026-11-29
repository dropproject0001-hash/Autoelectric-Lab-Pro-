/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { ECU_BRAND_PROFILES, type EcuBrandProfile } from '../components/ecuPinoutData';
import {
  getEcuProfileById,
  getSelectedVehicleContext,
  UNIVERSAL_BRAND_KEY,
  VEHICLE_CATALOG,
  type SelectedVehicleContext,
} from '../utils/vehicleEcuRegistry';

export type SpecVerificationBadge =
  | 'VERIFIED_RECORD'
  | 'OCR_CASE_VERIFY_REQUIRED'
  | 'UNIVERSAL_SIMULATION_STD'
  | 'UNAVAILABLE';

export interface ResolvedVehicleEcuConfiguration {
  brandKey: string;
  manufacturer: string;
  model: string;
  productionYears: string;
  engineType: string;
  engineDisplacement: string;
  ecuManufacturer: string;
  ecuModel: string;
  ecuPartNumberRef: string;
  hardwareId: string;
  ecuFamily: string;
  connectorSummary: string;
  canTerminationSpec: string;
  wakeupPinsSummary: string;
  benchSafetyNote: string;
  verificationBadge: SpecVerificationBadge;
  verificationLabel: string;
  totalMappedPinouts: number;
  rawVehicleContext: SelectedVehicleContext;
  rawEcuProfile: EcuBrandProfile | null;
}

interface VerifiedPlatformMetadata {
  years: string;
  engineType: string;
  displacement: string;
  ecuMaker: string;
  partNumberNote: string;
}

// Curated metadata mapped strictly to existing verified profiles in ECU_BRAND_PROFILES (never fabricated)
const VERIFIED_PROFILE_METADATA: Record<string, VerifiedPlatformMetadata> = {
  'toyota-denso-175822': {
    years: '2005–2024 (Euro 2 / Euro 4 PH Fleet)',
    engineType: '1GD/2GD-FTV CRDi · 1KD/2KD-FTV · 1TR/1NZ/1NR VVT-i',
    displacement: '1.0L – 2.8L (Model-Dependent)',
    ecuMaker: 'Denso / Fujitsu Ten / Aisin',
    partNumberNote: '89661-0Kxxx / 89661-0Dxxx (Verify Case Sticker)',
  },
  'mitsubishi-denso-diesel': {
    years: '2008–2024 (Gen 2 / Gen 3 Common Rail)',
    engineType: '4N15 MIVEC Clean Diesel · 4D56 DI-D · 4M41',
    displacement: '2.4L / 2.5L / 3.2L',
    ecuMaker: 'Denso / Melco (Mitsubishi Electric)',
    partNumberNote: '1860Bxxx / 1860Cxxx (Verify Case Label)',
  },
  'ford-continental-sid208': {
    years: '2012–2022 (T6 / PX1 / PX2)',
    engineType: 'P4AT / P5AT Duratorq TDCi Common Rail',
    displacement: '2.2L (4-Cyl) / 3.2L (5-Cyl)',
    ecuMaker: 'Continental / FoMoCo',
    partNumberNote: 'AB39-12A650-xx / SID208-SID209 (Verify Sticker)',
  },
  'nissan-bosch-edc16-17': {
    years: '2007–2024 (D40 / D23 NP300 / NV350)',
    engineType: 'YD25DDTi / YS23DDT Common Rail Turbo Diesel',
    displacement: '2.3L / 2.5L',
    ecuMaker: 'Bosch / Denso / Hitachi',
    partNumberNote: '23710-4KVxx / EDC16C41 / EDC17C84 (Verify Label)',
  },
  'isuzu-transtron-4jj1': {
    years: '2007–2024 (D-Max / mu-X / N-Series)',
    engineType: '4JJ1-TCX / 4JJ3-TCX / RZ4E-TC BluePower CRDi',
    displacement: '1.9L / 3.0L',
    ecuMaker: 'Transtron / Isuzu',
    partNumberNote: '8982xxxxx0 / Transtron SH7058-SH72544 (Verify Label)',
  },
  'honda-keihin-pgmfi': {
    years: '2008–2024 (PGM-FI i-VTEC / VTEC Turbo)',
    engineType: 'L15A / L15B7 / R18Z / K20 / K24 Petrol PGM-FI',
    displacement: '1.3L / 1.5L / 1.8L / 2.0L',
    ecuMaker: 'Keihin / Continental / Bosch',
    partNumberNote: '37820-Rxx-xxx (Verify Keihin Barcode)',
  },
  'hyundai-kia-kefico': {
    years: '2010–2024 (CRDi e-VGT / MPI)',
    engineType: 'D4CB 2.5L CRDi · D4HB 2.2L · G4FA/G4FC MPI',
    displacement: '1.4L / 1.6L / 2.2L / 2.5L',
    ecuMaker: 'Hyundai Kefico / Bosch (EDC17 / MEG17)',
    partNumberNote: '391xx-2Axxx / 391xx-4Axxx (Verify Case Label)',
  },
};

function extractEngineHintFromModel(modelName: string): { engine: string | null; disp: string | null } {
  const dispMatch = modelName.match(/\b(\d\.\dL)\b/i);
  const parenMatch = modelName.match(/\(([^)]+)\)/);
  return {
    engine: parenMatch ? parenMatch[1].trim() : null,
    disp: dispMatch ? dispMatch[1].toUpperCase() : null,
  };
}

/**
 * Resolves the complete 10-field Vehicle & ECU Configuration from existing verified
 * project catalogs (`VEHICLE_CATALOG`, `ECU_BRAND_PROFILES`, `OEM_BENCH_PINOUT_MAPS`).
 * Never fabricates unknown specifications; explicitly flags items requiring case verification.
 */
export function resolveDynamicVehicleEcuConfiguration(
  brandKey: string,
  modelName: string,
  selectedEcuProfileId: string | null
): ResolvedVehicleEcuConfiguration {
  const ctx = getSelectedVehicleContext(brandKey, modelName, selectedEcuProfileId);
  const makeEntry = VEHICLE_CATALOG.find((m) => m.brandKey === brandKey) || null;
  const profile =
    getEcuProfileById(selectedEcuProfileId) ||
    (makeEntry && makeEntry.profiles.length > 0 ? makeEntry.profiles[0] : null);

  if (brandKey === UNIVERSAL_BRAND_KEY || !profile) {
    return {
      brandKey: UNIVERSAL_BRAND_KEY,
      manufacturer: 'Universal Bench Trainer',
      model: 'Generic 16-Pin EFI / CAN Workstation',
      productionYears: 'All Training Cohorts (Standardized)',
      engineType: 'Simulated 4-Cylinder Port EFI / CAN Responder (7E8)',
      engineDisplacement: 'Simulated 2.0L Reference Plant',
      ecuManufacturer: 'RAMTi Simulation Standard',
      ecuModel: 'Universal 16-Pin Educational EMS',
      ecuPartNumberRef: 'SIM-ECU-16P-STD (Virtual Reference)',
      hardwareId: '16-Bit MNA Virtual Node Matrix · 500 kbps CAN',
      ecuFamily: 'Universal 16-Pin EFI Bench Standard',
      connectorSummary: '16-Terminal Standardized Bench Header (Pins 1–16)',
      canTerminationSpec: '60 Ω Dual-Terminated Bus (2 × 120 Ω)',
      wakeupPinsSummary: 'KL30: Pin 3 · KL15: Pin 4 · GND: Pins 1, 2 · VREF: Pin 5 · CAN: Pins 13, 14',
      benchSafetyNote: 'Virtual simulation standard active. Select a specific Vehicle Make & ECU Profile to load OEM cavity maps.',
      verificationBadge: 'UNIVERSAL_SIMULATION_STD',
      verificationLabel: 'SIMULATED BENCH STANDARD',
      totalMappedPinouts: 16,
      rawVehicleContext: ctx,
      rawEcuProfile: null,
    };
  }

  const curated = VERIFIED_PROFILE_METADATA[profile.id];
  const hw = ctx.benchHardwareProfile || profile.benchHardwareProfile;
  const modelHints = extractEngineHintFromModel(modelName);

  const wakeupParts: string[] = [];
  if (hw?.benchWakeupPins) {
    if (hw.benchWakeupPins.kl30?.length) wakeupParts.push(`KL30: ${hw.benchWakeupPins.kl30.join(', ')}`);
    if (hw.benchWakeupPins.kl15?.length) wakeupParts.push(`KL15: ${hw.benchWakeupPins.kl15.join(', ')}`);
    if (hw.benchWakeupPins.ground?.length) wakeupParts.push(`GND: ${hw.benchWakeupPins.ground.slice(0, 3).join(', ')}`);
    const canH = hw.benchWakeupPins.canHigh || hw.benchWakeupPins.canH;
    const canL = hw.benchWakeupPins.canLow || hw.benchWakeupPins.canL;
    if (canH?.length && canL?.length) wakeupParts.push(`CAN: ${canH[0]}/${canL[0]}`);
  }
  if (wakeupParts.length === 0 && profile.essentialChecklist.length > 0) {
    for (const item of profile.essentialChecklist.slice(0, 4)) {
      wakeupParts.push(`${item.pin} (${item.role.split(' ')[0]})`);
    }
  }

  const requiresOcr = Boolean(hw?.requiresOcrVerify || ctx.status !== 'VERIFIED');
  const verificationBadge: SpecVerificationBadge = requiresOcr
    ? 'OCR_CASE_VERIFY_REQUIRED'
    : 'VERIFIED_RECORD';

  return {
    brandKey,
    manufacturer: makeEntry?.brandLabel || profile.brandName,
    model: modelName || profile.popularVehiclesInPH.split(',')[0].trim(),
    productionYears: curated?.years || 'Verify VIN / Model Year Plate',
    engineType:
      modelHints.engine ||
      curated?.engineType ||
      ctx.oemBenchPinoutMap?.engineAndEcuTitle ||
      'Verify Engine Code on Timing Cover / VIN',
    engineDisplacement:
      modelHints.disp || curated?.displacement || 'Model-Specific (Verify VIN)',
    ecuManufacturer: curated?.ecuMaker || profile.brandName,
    ecuModel: profile.modelName,
    ecuPartNumberRef:
      curated?.partNumberNote || 'Verify Exact OEM Sticker Part # Before Energizing',
    hardwareId: hw?.mcuArchitecture
      ? `${hw.mcuArchitecture}${hw.hardwareVariant ? ` · ${hw.hardwareVariant}` : ''}`
      : `${profile.plugs.length}-Connector ECU Assembly`,
    ecuFamily: hw?.ecuFamily || profile.brandName,
    connectorSummary: profile.cavityInfo,
    canTerminationSpec:
      hw?.canTerminationOhms !== undefined
        ? `${hw.canTerminationOhms} Ω Internal ECU Termination (${ctx.dlcProtocol})`
        : ctx.dlcProtocol,
    wakeupPinsSummary: wakeupParts.join(' · ') || 'See ECU Pinouts Tab for Cavity Checklist',
    benchSafetyNote:
      hw?.benchTrapNote ||
      ctx.gateAlert ||
      profile.description,
    verificationBadge,
    verificationLabel: requiresOcr
      ? 'VERIFY ECU CASE PART # BEFORE ENERGIZING'
      : 'VERIFIED OEM BENCH PROFILE',
    totalMappedPinouts: profile.pinouts.length,
    rawVehicleContext: ctx,
    rawEcuProfile: profile,
  };
}

export function getAllSupportedEcuProfilesSummary(): Array<{
  id: string;
  brandName: string;
  modelName: string;
  pinCount: number;
}> {
  return ECU_BRAND_PROFILES.map((p) => ({
    id: p.id,
    brandName: p.brandName,
    modelName: p.modelName,
    pinCount: p.pinouts.length,
  }));
}
