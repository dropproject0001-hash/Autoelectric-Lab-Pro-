/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  ImageAnalysisComponent,
  ImageAnalysisHotspot,
} from '../../server/services/imageAnalysisTypes';
import type {
  ComponentThermalProfile,
  ExtendedImageAnalysisNet,
} from '../../simulation/pcb/PcbDiagnosticEngine';
import { isUnreadableOrUnknownMarker } from '../../server/services/imageAnalysisNormalizer';
import { classifyPcbComponentStage } from './pcbVisionEnricher';

function isMarkingReadable(marking?: string | null): boolean {
  return !isUnreadableOrUnknownMarker(marking);
}

export type PcbBoardHealthGrade =
  | 'BENCH_READY'
  | 'NEEDS_MACRO_CROP'
  | 'ATTENTION_REQUIRED'
  | 'CRITICAL_INSPECTION';

export type PcbThermalZoneId =
  | 'UNDER_HOOD_150C'
  | 'EV_HIGH_VOLTAGE_125C'
  | 'ADAS_RF_RADAR'
  | 'CABIN_INTERIOR_85C';

export interface PcbThermalZoneAdvisory {
  zoneId: PcbThermalZoneId;
  label: string;
  tempRange: string;
  recommendedSubstrate: string;
  copperWeightGuidance: string;
}

export type PcbReliabilityCheckStatus = 'PASS' | 'ADVISORY' | 'ACTION_REQUIRED';

export interface PcbReliabilityCheckItem {
  id: string;
  standardRef: string;
  category:
    | 'IPC_6012_QUALITY'
    | 'THERMAL_SUBSTRATE'
    | 'HV_CTI_CREEPAGE'
    | 'COATING_ENIG'
    | 'SOLDER_ECM_FAILURE'
    | 'BENCH_SAFETY_DMM';
  title: string;
  status: PcbReliabilityCheckStatus;
  summary: string;
  benchAction: string;
  affectedRefDes: string[];
  guideRecordId: string;
}

export type PcbWizardStepId =
  | 'CAPTURE_UPLOAD'
  | 'BOARD_TRIAGE'
  | 'MACRO_CROP_UNREADABLE'
  | 'SCHEMATIC_NETS'
  | 'RELIABILITY_DMM_AUDIT';

export interface PcbGuidedWizardStep {
  stepNumber: 1 | 2 | 3 | 4 | 5;
  id: PcbWizardStepId;
  title: string;
  shortLabel: string;
  status: 'COMPLETED' | 'CURRENT' | 'PENDING';
  completionNote: string;
  voicePrompt: string;
  recommendedAction: string;
}

export interface PcbBoardReliabilityReport {
  boardHealthScore: number;
  healthGrade: PcbBoardHealthGrade;
  measurementBasis: 'OPTICAL_ESTIMATE' | 'SIMULATED_BENCH_STAGE';
  measurementBasisDisclosure: string;
  inferredThermalZone: PcbThermalZoneAdvisory;
  applicableStandards: string[];
  stats: {
    totalComponents: number;
    identifiedCount: number;
    unreadableCount: number;
    verifiedCount: number;
    hotspotCriticalCount: number;
    hotspotWarningCount: number;
    mappedNetCount: number;
    coveragePercent: number;
  };
  wizardSteps: PcbGuidedWizardStep[];
  currentWizardStepNumber: 1 | 2 | 3 | 4 | 5;
  checks: PcbReliabilityCheckItem[];
  nextRecommendedVoiceBrief: string;
}

export interface EvaluatePcbReliabilityInput {
  boardTitle: string;
  boardType?: string;
  isUploadedPhotoBoard: boolean;
  components: ImageAnalysisComponent[];
  nets: ExtendedImageAnalysisNet[];
  hotspots: ImageAnalysisHotspot[];
  componentThermalMap?: Record<string, ComponentThermalProfile>;
  peakBoardTempC?: number;
  analysisSummary?: string;
  canvasViewMode?: 'BOARD' | 'SCHEMATIC';
  hasOpenedReliabilityAudit?: boolean;
}

function inferThermalZone(input: EvaluatePcbReliabilityInput): PcbThermalZoneAdvisory {
  const hay = [
    input.boardTitle,
    input.boardType || '',
    input.analysisSummary || '',
    ...input.components.map(
      (c) => `${c.refDes} ${c.decodedValue} ${c.circuitFunction} ${c.marking} ${c.category} ${c.notes}`
    ),
  ]
    .join(' ')
    .toLowerCase();

  if (/\b(?:bms|inverter|400v|800v|obc|traction|high\s*voltage|hv\s*bus|battery\s*management)\b/i.test(hay)) {
    return {
      zoneId: 'EV_HIGH_VOLTAGE_125C',
      label: 'EV High-Voltage Powertrain / BMS Zone',
      tempRange: '-40°C to +125°C (400V / 800V DC isolation)',
      recommendedSubstrate: 'CTI >= 600V Material Group I High-Tg laminate + milled isolation slots',
      copperWeightGuidance: 'Heavy Copper >= 3 oz/ft² for high-current bus & shunt distribution',
    };
  }

  if (/\b(?:adas|radar|77\s*ghz|24\s*ghz|lidar|camera\s*ecu|millimeter)\b/i.test(hay)) {
    return {
      zoneId: 'ADAS_RF_RADAR',
      label: 'ADAS Sensor / High-Frequency RF Zone',
      tempRange: '-40°C to +125°C (tight impedance & dielectric stability)',
      recommendedSubstrate: 'Hybrid High-Tg FR-4 + Rogers PTFE/Ceramic (low Df/Dk)',
      copperWeightGuidance: 'HDI microvia / VIPPO fine-pitch fan-out with controlled impedance',
    };
  }

  const hasPowerStage = input.components.some((c) => {
    const stage = classifyPcbComponentStage(c);
    return stage === 'DRIVERS' || stage === 'PROTECT_REG';
  });

  if (
    hasPowerStage ||
    /\b(?:engine|ecu|ecm|pcm|powertrain|igbt|injector|ignition|coil|under[\s-]*hood|transmission|tcm|diesel|common\s*rail)\b/i.test(
      hay
    )
  ) {
    return {
      zoneId: 'UNDER_HOOD_150C',
      label: 'Under-Hood Engine / Powertrain ECU Zone',
      tempRange: '-40°C to +125°C continuous (+150°C peak)',
      recommendedSubstrate: 'High-Tg FR-4 (Tg >= 170°C, Td >= 340°C, low Z-axis CTE) or IMS metal core',
      copperWeightGuidance: '2–3 oz/ft² heavy copper power rails with >= 25 µm IPC-6012 Class 3 PTH barrels',
    };
  }

  return {
    zoneId: 'CABIN_INTERIOR_85C',
    label: 'Cabin / Interior BCM & Electronics Zone',
    tempRange: '-40°C to +85°C',
    recommendedSubstrate: 'Mid-Tg FR-4 (Tg 140°C–150°C) with ENIG finish for fine-pitch ICs',
    copperWeightGuidance: '1–2 oz/ft² copper with ESD/TVS input clamping and IPC-A-610 Class 3 joints',
  };
}

/**
 * Computes an evidence-bounded Automotive PCB Reliability Audit, Board Health Score (0-100),
 * and 5-Step Guided Scan Wizard state strictly aligned with pcbandassembly.com standards.
 */
export function evaluatePcbBoardReliability(
  input: EvaluatePcbReliabilityInput
): PcbBoardReliabilityReport {
  const {
    components,
    nets,
    hotspots,
    componentThermalMap = {},
    peakBoardTempC = 25,
    isUploadedPhotoBoard,
  } = input;

  const totalComponents = components.length;
  const readableComponents = components.filter((c) => isMarkingReadable(c.marking));
  const unreadableComponents = components.filter((c) => !isMarkingReadable(c.marking));
  const verifiedComponents = components.filter((c) => c.verificationStatus === 'VERIFIED');
  const identifiedCount = readableComponents.length;
  const unreadableCount = unreadableComponents.length;
  const verifiedCount = verifiedComponents.length;

  const hotspotCriticalCount = hotspots.filter((h) => h.severity === 'CRITICAL').length;
  const hotspotWarningCount = hotspots.filter((h) => h.severity === 'WARNING').length;
  const mappedNetCount = nets.filter((n) => n.name && !/unknown|unassigned/i.test(n.name)).length;

  const coveragePercent =
    totalComponents > 0 ? Math.round((identifiedCount / totalComponents) * 100) : 0;

  const inferredThermalZone = inferThermalZone(input);

  // Detect specific automotive hardware classes for targeted reliability checks
  const powerDrivers = components.filter(
    (c) =>
      classifyPcbComponentStage(c) === 'DRIVERS' ||
      /\b(?:mosfet|igbt|driver|shunt|h-bridge|regulator|ldo|sbc)\b/i.test(
        `${c.decodedValue} ${c.circuitFunction} ${c.category} ${c.notes}`
      )
  );
  const finePitchIcs = components.filter(
    (c) =>
      (c.pinSpecs?.length || 0) >= 8 ||
      /\b(?:mcu|cpu|qfp|qfn|bga|soic|ic|transceiver|eeprom)\b/i.test(
        `${c.decodedValue} ${c.circuitFunction} ${c.category} ${c.notes}`
      )
  );
  const passiveCaps = components.filter(
    (c) =>
      /^C\d+/i.test(c.refDes) ||
      /\b(?:capacitor|mlcc|electrolytic|cap)\b/i.test(`${c.decodedValue} ${c.category}`)
  );
  const overheatedRefs = Object.entries(componentThermalMap)
    .filter(([, prof]) => prof.tempC >= 95)
    .map(([refDes]) => refDes);
  const thermalHotspotRefs = hotspots
    .filter((h) => h.severity === 'CRITICAL' || h.severity === 'WARNING')
    .map((h) => h.label);

  // Compute deterministic Board Health & Readiness Score (0-100)
  let score = 100;
  if (totalComponents === 0) {
    score = 20;
  } else {
    const unreadableRatio = unreadableCount / totalComponents;
    score -= Math.round(unreadableRatio * 34);
    score -= Math.min(28, hotspotCriticalCount * 14);
    score -= Math.min(16, hotspotWarningCount * 5);
    if (!isUploadedPhotoBoard && overheatedRefs.length > 0) {
      score -= Math.min(18, overheatedRefs.length * 6);
    }
    if (mappedNetCount === 0 && totalComponents >= 3) {
      score -= 8;
    }
    if (verifiedCount > 0) {
      score += Math.min(8, Math.round((verifiedCount / totalComponents) * 10));
    }
  }
  const boardHealthScore = Math.max(0, Math.min(100, score));

  let healthGrade: PcbBoardHealthGrade = 'BENCH_READY';
  if (hotspotCriticalCount > 0 || overheatedRefs.length >= 2 || boardHealthScore < 45) {
    healthGrade = 'CRITICAL_INSPECTION';
  } else if (unreadableCount > 0 && coveragePercent < 65) {
    healthGrade = 'NEEDS_MACRO_CROP';
  } else if (hotspotWarningCount > 0 || unreadableCount > 0 || boardHealthScore < 80) {
    healthGrade = 'ATTENTION_REQUIRED';
  }

  const measurementBasis: 'OPTICAL_ESTIMATE' | 'SIMULATED_BENCH_STAGE' = isUploadedPhotoBoard
    ? 'OPTICAL_ESTIMATE'
    : 'SIMULATED_BENCH_STAGE';

  const measurementBasisDisclosure = isUploadedPhotoBoard
    ? 'OPTICAL ESTIMATE ONLY — Uploaded photo score reflects optical marking clarity, visual anomalies, and structural readiness. Physical continuity/resistance MUST be verified power-OFF with a DMM.'
    : 'SIMULATED BENCH STAGE — Reflects live virtual MNA bench telemetry and electro-thermal junction modeling; never treat as physical workshop proof.';

  const applicableStandards = Array.from(
    new Set([
      'IATF 16949',
      'IPC-6012FA Class 3',
      'IPC-A-610 Class 3',
      'AEC-Q100 / Q101 / Q200',
      'ISO 16750',
      'CISPR 25',
      ...(inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
        ? ['IEC 60664-1 (CTI >= 600V)', 'ISO 6469', 'ISO 26262']
        : ['ISO 26262']),
    ])
  );

  // Build categorized reliability checklist referencing pcbandassembly.com guide entries
  const checks: PcbReliabilityCheckItem[] = [
    {
      id: 'rel-check-optical-aoi',
      standardRef: 'IPC-A-610 Class 3 · AOI / Pin-1',
      category: 'IPC_6012_QUALITY',
      title: 'Optical Marking Clarity & Pin-1 Orientation (AOI Triage)',
      status:
        totalComponents === 0
          ? 'ACTION_REQUIRED'
          : unreadableCount === 0
            ? 'PASS'
            : unreadableCount >= Math.ceil(totalComponents * 0.4)
              ? 'ACTION_REQUIRED'
              : 'ADVISORY',
      summary:
        totalComponents === 0
          ? 'No components mapped yet. Upload a sharp ECU photo or load a reference ECU stage.'
          : unreadableCount === 0
            ? `All ${totalComponents} mapped components have readable markings (${coveragePercent}% optical clarity). Confirm Pin-1 dot alignment on multi-pin ICs.`
            : `${unreadableCount} of ${totalComponents} components have UNREADABLE markings (${coveragePercent}% identified). Run 3x–5x Macro Crop before ordering replacements.`,
      benchAction:
        unreadableCount > 0
          ? `Use Macro Crop on ${unreadableComponents
              .slice(0, 3)
              .map((c) => c.refDes)
              .join(', ')} under oblique lighting to decode laser markings and Pin-1 orientation.`
          : 'Confirm Pin-1 chamfer/dot matches schematic overlay before hot-air rework.',
      affectedRefDes: unreadableComponents.slice(0, 6).map((c) => c.refDes),
      guideRecordId: 'auto-pcb-guide-inspection-reliability-testing',
    },
    {
      id: 'rel-check-thermal-substrate',
      standardRef: 'IPC-6012FA · High-Tg >= 170°C / PTH >= 25 µm',
      category: 'THERMAL_SUBSTRATE',
      title: `Thermal Zone & Substrate Endurance (${inferredThermalZone.tempRange})`,
      status:
        overheatedRefs.length > 0 || peakBoardTempC >= 105
          ? 'ACTION_REQUIRED'
          : powerDrivers.length > 0
            ? 'ADVISORY'
            : 'PASS',
      summary:
        overheatedRefs.length > 0
          ? `Elevated thermal dissipation detected on ${overheatedRefs.join(', ')} (Peak ${peakBoardTempC.toFixed(1)}°C). Inspect for High-Tg resin browning, lifted pads, or PTH barrel stress.`
          : `Classified as ${inferredThermalZone.label}. Requires ${inferredThermalZone.recommendedSubstrate} and >= 25 µm Class 3 PTH copper plating.`,
      benchAction:
        'Preheat board to 120°C–150°C before hot-air rework on heavy-copper power drivers and restore thermal paste/pads to the ECU housing.',
      affectedRefDes:
        overheatedRefs.length > 0
          ? overheatedRefs
          : powerDrivers.slice(0, 5).map((c) => c.refDes),
      guideRecordId: 'auto-pcb-guide-thermal-zones-substrates',
    },
    {
      id: 'rel-check-solder-ecm',
      standardRef: 'IPC-9701 · Solder Fatigue, ECM & MLCC Flex',
      category: 'SOLDER_ECM_FAILURE',
      title: 'Solder-Joint Fatigue, ECM Dendrite & MLCC Flex-Crack Audit',
      status:
        hotspotCriticalCount > 0
          ? 'ACTION_REQUIRED'
          : hotspotWarningCount > 0 || powerDrivers.length > 0 || passiveCaps.length > 0
            ? 'ADVISORY'
            : 'PASS',
      summary:
        hotspotCriticalCount > 0
          ? `${hotspotCriticalCount} critical visual/fault hotspot(s) flagged (${thermalHotspotRefs.slice(0, 2).join('; ')}). Check for CTE-mismatch ring cracks, moisture-driven ECM dendrites, or shorted MLCCs.`
          : 'Inspect high-mass MOSFETs, ECU header pins, and edge-mounted MLCC capacitors for hairline thermal fatigue cracks or flex fractures caused during cover opening.',
      benchAction:
        'Perform magnification check around power leads and board pry edges; test VBAT and 5V MLCCs power-OFF for < 5 Ω dead shorts.',
      affectedRefDes: Array.from(
        new Set([...powerDrivers.slice(0, 3), ...passiveCaps.slice(0, 3)].map((c) => c.refDes))
      ),
      guideRecordId: 'auto-pcb-guide-failure-mechanisms',
    },
    {
      id: 'rel-check-coating-enig',
      standardRef: 'IPC-A-610 Sec 10.8 · ENIG & Conformal Coating',
      category: 'COATING_ENIG',
      title: 'ENIG Pad Integrity & Conformal Coating (25–250 µm) Check',
      status: finePitchIcs.length > 0 ? 'ADVISORY' : 'PASS',
      summary:
        'Automotive ECUs commonly seal fine-pitch ENIG pads under 25–250 µm acrylic or silicone conformal coating. Intact coating insulates DMM probes and causes false open-circuit readings.',
      benchAction:
        'Verify clean metallic probe contact on test pads, inspect coating for moisture lift/corrosion around IC legs, and re-coat reworked zones while masking headers/vents.',
      affectedRefDes: finePitchIcs.slice(0, 5).map((c) => c.refDes),
      guideRecordId: 'auto-pcb-guide-surface-finish-conformal-coating',
    },
    {
      id: 'rel-check-hv-cti',
      standardRef:
        inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
          ? 'IEC 60664-1 · EV 400V/800V CTI >= 600V'
          : 'ISO 16750 · Creepage & Load-Dump Protection',
      category: 'HV_CTI_CREEPAGE',
      title:
        inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
          ? 'EV 400V/800V CTI >= 600V & Creepage Isolation Barrier'
          : 'VBAT / Load-Dump TVS Protection & Clean Flux Isolation',
      status:
        inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
          ? 'ACTION_REQUIRED'
          : 'ADVISORY',
      summary:
        inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
          ? 'High-voltage EV domain detected: verify HV DC capacitors < 60V before touching, check Material Group I (CTI >= 600V) isolation slots for carbon tracking or conductive flux.'
          : 'Check VBAT input TVS diodes, reverse-polarity diodes, and connector clearance paths for ionic flux residue or arc tracking after jump-start/load-dump events.',
      benchAction:
        inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
          ? 'Confirm < 60V DC with CAT III/IV meter, clean all flux from HV/LV barriers, and never bridge milled creepage slots.'
          : 'Verify VBAT input TVS clamp is not shorted to GND in diode mode and wash all rework flux with IPA to prevent ECM.',
      affectedRefDes: powerDrivers.slice(0, 4).map((c) => c.refDes),
      guideRecordId:
        inferredThermalZone.zoneId === 'EV_HIGH_VOLTAGE_125C'
          ? 'auto-pcb-guide-ev-hv-cti-creepage'
          : 'auto-pcb-guide-standards-compliance',
    },
    {
      id: 'rel-check-dmm-safety',
      standardRef: 'ICT -> FCT Bench Safety Interlock',
      category: 'BENCH_SAFETY_DMM',
      title: 'Power-OFF DMM Continuity & Current-Limited Energization Gate',
      status: isUploadedPhotoBoard && verifiedCount === 0 ? 'ACTION_REQUIRED' : 'PASS',
      summary: isUploadedPhotoBoard
        ? 'Optical scan cannot measure electrical resistance. Complete power-OFF diode/ohms checks on VBAT, 5V, and 3.3V rails before applying current-limited bench power.'
        : 'Bench stage ready for virtual dual-probe verification. For physical ECUs, always confirm zero dead shorts power-OFF before applying 0.5A–1.0A current-limited supply.',
      benchAction:
        'Measure VBAT-to-GND and 5V-to-GND power-OFF with DMM first; never measure ohms or continuity on an energized ECU.',
      affectedRefDes: [],
      guideRecordId: 'auto-pcb-guide-inspection-reliability-testing',
    },
  ];

  // Build 5-Step Guided Scan Wizard progression
  const step1Done = totalComponents > 0;
  const step2Done = step1Done && (identifiedCount > 0 || verifiedCount > 0);
  const step3Done = step1Done && unreadableCount === 0;
  const step4Done =
    step1Done && (mappedNetCount > 0 || input.canvasViewMode === 'SCHEMATIC');
  const step5Done =
    step1Done &&
    (Boolean(input.hasOpenedReliabilityAudit) || (verifiedCount > 0 && unreadableCount === 0));

  let currentStep: 1 | 2 | 3 | 4 | 5 = 1;
  if (!step1Done) {
    currentStep = 1;
  } else if (!step2Done) {
    currentStep = 2;
  } else if (!step3Done) {
    currentStep = 3;
  } else if (!step4Done) {
    currentStep = 4;
  } else {
    currentStep = 5;
  }

  const wizardSteps: PcbGuidedWizardStep[] = [
    {
      stepNumber: 1,
      id: 'CAPTURE_UPLOAD',
      title: 'Capture or Load ECU PCB',
      shortLabel: '1. Capture',
      status: step1Done ? 'COMPLETED' : currentStep === 1 ? 'CURRENT' : 'PENDING',
      completionNote: step1Done
        ? `${totalComponents} component footprints mapped on "${input.boardTitle}".`
        : 'Upload a sharp, glare-free ECU PCB photo or pick a reference ECU board.',
      voicePrompt:
        'Step 1: Upload a clear, flat overhead photo of your ECU circuit board with even lighting, or select one of the built-in ECU training stages.',
      recommendedAction: 'Upload Photo / Select Stage',
    },
    {
      stepNumber: 2,
      id: 'BOARD_TRIAGE',
      title: 'Triage Board Stages & Parts',
      shortLabel: '2. Triage',
      status: step2Done ? 'COMPLETED' : currentStep === 2 ? 'CURRENT' : 'PENDING',
      completionNote: `${identifiedCount}/${totalComponents} markings read · ${hotspotCriticalCount} critical, ${hotspotWarningCount} warning flags.`,
      voicePrompt: `Step 2: Review the Board Intelligence summary. We currently have ${identifiedCount} of ${totalComponents} components identified and ${hotspotCriticalCount + hotspotWarningCount} hotspot flags.`,
      recommendedAction: 'Inspect Parts',
    },
    {
      stepNumber: 3,
      id: 'MACRO_CROP_UNREADABLE',
      title: 'Macro Crop Unreadable Markings',
      shortLabel: '3. Macro Crop',
      status: step3Done ? 'COMPLETED' : currentStep === 3 ? 'CURRENT' : 'PENDING',
      completionNote:
        unreadableCount === 0
          ? 'All component markings are readable.'
          : `${unreadableCount} unreadable part(s) remaining (${unreadableComponents
              .slice(0, 3)
              .map((c) => c.refDes)
              .join(', ')}).`,
      voicePrompt:
        unreadableCount > 0
          ? `Step 3: There are ${unreadableCount} unreadable components, starting with ${unreadableComponents[0]?.refDes}. Say "Macro crop" or tap Next Unreadable to zoom in and decode the laser marking.`
          : 'Step 3 complete: all mapped component markings on this board are readable.',
      recommendedAction: unreadableCount > 0 ? 'Next Unreadable / Macro Crop' : 'All Clear',
    },
    {
      stepNumber: 4,
      id: 'SCHEMATIC_NETS',
      title: 'Trace Schematic & Pin-1 Nets',
      shortLabel: '4. Schematic',
      status: step4Done ? 'COMPLETED' : currentStep === 4 ? 'CURRENT' : 'PENDING',
      completionNote: `${mappedNetCount} copper net(s) mapped. Verify Pin-1 orientation on multi-pin ICs.`,
      voicePrompt:
        'Step 4: Say "Show schematic" to view the interactive stage flow and copper nets, and verify Pin-1 orientation on every microcontroller, transceiver, and regulator.',
      recommendedAction: 'Show Schematic',
    },
    {
      stepNumber: 5,
      id: 'RELIABILITY_DMM_AUDIT',
      title: 'IPC-6012 Reliability & Power-OFF DMM',
      shortLabel: '5. Audit & DMM',
      status: step5Done ? 'COMPLETED' : currentStep === 5 ? 'CURRENT' : 'PENDING',
      completionNote: `Health Score ${boardHealthScore}/100 (${measurementBasis === 'OPTICAL_ESTIMATE' ? 'Optical' : 'Simulated'}) · Verify VBAT & 5V rails power-OFF with DMM.`,
      voicePrompt: `Step 5: Board health score is ${boardHealthScore} out of 100. Say "Check reliability" to review IPC-6012, thermal zone, conformal coating, and solder fatigue checkpoints, then confirm VBAT and 5V rails power-OFF with your multimeter before energizing.`,
      recommendedAction: 'Check Reliability & Export',
    },
  ];

  const currentStepObj = wizardSteps[currentStep - 1];
  const nextRecommendedVoiceBrief = `${currentStepObj.voicePrompt} ${
    isUploadedPhotoBoard
      ? 'Reminder: optical scores are visual estimates only—always verify resistance power-off with a multimeter.'
      : ''
  }`.trim();

  return {
    boardHealthScore,
    healthGrade,
    measurementBasis,
    measurementBasisDisclosure,
    inferredThermalZone,
    applicableStandards,
    stats: {
      totalComponents,
      identifiedCount,
      unreadableCount,
      verifiedCount,
      hotspotCriticalCount,
      hotspotWarningCount,
      mappedNetCount,
      coveragePercent,
    },
    wizardSteps,
    currentWizardStepNumber: currentStep,
    checks,
    nextRecommendedVoiceBrief,
  };
}
