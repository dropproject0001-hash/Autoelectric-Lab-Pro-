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
import {
  getAllAutomotivePcbGuideEntries,
  searchAutomotivePcbGuide,
} from './automotivePcbGuideKnowledgeService';
import {
  evaluatePcbBoardReliability,
  type PcbBoardReliabilityReport,
} from './pcbReliabilityEngine';
import { isUnreadableOrUnknownMarker } from '../../server/services/imageAnalysisNormalizer';
import { resolveComponentDiagnosticDossier } from './pcbVisionEnricher';

function isMarkingReadable(marking?: string | null): boolean {
  return !isUnreadableOrUnknownMarker(marking);
}

export type PcbVoiceCommandAction =
  | 'GUIDE_ME'
  | 'NEXT_STEP'
  | 'PREV_STEP'
  | 'REPEAT'
  | 'NEXT_UNREADABLE'
  | 'MACRO_CROP'
  | 'SHOW_SCHEMATIC'
  | 'SHOW_BOARD'
  | 'ROTATE_PIN1'
  | 'TOGGLE_THERMAL'
  | 'DECODE_MARKING'
  | 'EXPLAIN_PART'
  | 'CHECK_RELIABILITY'
  | 'EXPORT_REPORT'
  | 'SYNC_KNOWLEDGE'
  | 'STOP_TALKING'
  | 'ASK_KNOWLEDGE';

export interface ParsedPcbVoiceCommand {
  action: PcbVoiceCommandAction;
  rawTranscript: string;
  targetRefDes?: string;
  stepNumber?: 1 | 2 | 3 | 4 | 5;
  confidence: number;
}

export interface PcbVoiceCoachContext {
  boardTitle: string;
  boardType?: string;
  isUploadedPhotoBoard: boolean;
  components: ImageAnalysisComponent[];
  nets: ExtendedImageAnalysisNet[];
  hotspots: ImageAnalysisHotspot[];
  selectedComponent?: ImageAnalysisComponent;
  componentThermalMap?: Record<string, ComponentThermalProfile>;
  peakBoardTempC?: number;
  analysisSummary?: string;
  canvasViewMode: 'BOARD' | 'SCHEMATIC';
  activeWizardStep: 1 | 2 | 3 | 4 | 5;
  lastSpokenText?: string;
  lang?: 'EN' | 'TL';
  reliabilityReport?: PcbBoardReliabilityReport;
}

export interface PcbVoiceGuidanceResponse {
  action: PcbVoiceCommandAction;
  spokenText: string;
  displaySummary: string;
  targetRefDes?: string;
  nextWizardStep?: 1 | 2 | 3 | 4 | 5;
  sourceCitation: string;
  safetyNote?: string;
  shouldSpeak: boolean;
}

function extractRefDesFromTranscript(
  transcript: string,
  components: ImageAnalysisComponent[]
): string | undefined {
  const upper = transcript.toUpperCase();
  // Direct match against mapped board refDes first
  for (const comp of components) {
    const escaped = comp.refDes.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(upper)) {
      return comp.refDes;
    }
  }
  // Pattern fallback e.g. "U 4" -> "U4", "Q 1" -> "Q1"
  const spacedMatch = upper.match(/\b([UQDRCLFX]|IC|TVS|ZD)\s*[-]?\s*(\d{1,3})\b/);
  if (spacedMatch) {
    const candidate = `${spacedMatch[1]}${spacedMatch[2]}`;
    const found = components.find((c) => c.refDes.toUpperCase() === candidate);
    if (found) return found.refDes;
  }
  return undefined;
}

/**
 * Deterministic hands-free voice command parser for the PCB Scanner.
 * Recognizes English and Taglish workshop phrasing reliably offline.
 */
export function parsePcbVoiceCommand(
  rawTranscript: string,
  components: ImageAnalysisComponent[] = []
): ParsedPcbVoiceCommand {
  const cleaned = rawTranscript.trim();
  const lower = cleaned.toLowerCase();
  const targetRefDes = extractRefDesFromTranscript(cleaned, components);

  if (!cleaned) {
    return { action: 'GUIDE_ME', rawTranscript: cleaned, confidence: 0.5 };
  }

  // Stop / mute speech immediately
  if (/^(?:stop|mute|quiet|silence|shut up|tigil|tahimik|stop talking|stop speaking)\b/i.test(lower)) {
    return { action: 'STOP_TALKING', rawTranscript: cleaned, confidence: 0.99 };
  }

  // Repeat last spoken coaching prompt
  if (/\b(?:repeat|say again|say that again|pardon|ulitin|ulit)\b/i.test(lower)) {
    return { action: 'REPEAT', rawTranscript: cleaned, confidence: 0.96 };
  }

  // Explicit step jump: "step 1", "step 3", "go to step 5"
  const stepMatch = lower.match(/\b(?:step|hakbang)\s*([1-5])\b/);
  if (stepMatch) {
    const stepNum = Number(stepMatch[1]) as 1 | 2 | 3 | 4 | 5;
    return {
      action: 'GUIDE_ME',
      rawTranscript: cleaned,
      stepNumber: stepNum,
      confidence: 0.96,
    };
  }

  // Guide me / walkthrough / how to use scanner
  if (
    /\b(?:guide me|start guide|start wizard|walkthrough|walk me through|how (?:do i |to )?use (?:the |this )?(?:pcb )?scanner|paano gamitin|gabayan)\b/i.test(
      lower
    )
  ) {
    return { action: 'GUIDE_ME', rawTranscript: cleaned, confidence: 0.97 };
  }

  // Next / previous wizard step
  if (/\b(?:next step|proceed|continue|what(?:'s| is) next|ano(?:ng)? susunod|sunod)\b/i.test(lower)) {
    return { action: 'NEXT_STEP', rawTranscript: cleaned, confidence: 0.96 };
  }
  if (/\b(?:previous step|prev step|go back|last step|balik)\b/i.test(lower)) {
    return { action: 'PREV_STEP', rawTranscript: cleaned, confidence: 0.95 };
  }

  // Macro crop / zoom unreadable
  if (/\b(?:macro\s*crop|crop\s*(?:this|part|ic|marking)|zoom\s*(?:in|crop|marking))\b/i.test(lower)) {
    return { action: 'MACRO_CROP', rawTranscript: cleaned, targetRefDes, confidence: 0.97 };
  }
  if (/\b(?:next\s*unreadable|find\s*unreadable|unreadable\s*(?:part|ic|component)|blurry\s*part)\b/i.test(lower)) {
    return { action: 'NEXT_UNREADABLE', rawTranscript: cleaned, confidence: 0.96 };
  }

  // Schematic / board view switching
  if (/\b(?:show\s*schematic|open\s*schematic|schematic\s*(?:view|mode|diagram)|circuit\s*diagram)\b/i.test(lower)) {
    return { action: 'SHOW_SCHEMATIC', rawTranscript: cleaned, confidence: 0.97 };
  }
  if (/\b(?:show\s*board|board\s*(?:view|mode)|photo\s*view|back\s*to\s*photo)\b/i.test(lower)) {
    return { action: 'SHOW_BOARD', rawTranscript: cleaned, confidence: 0.96 };
  }

  // Pin-1 rotation
  if (/\b(?:rotate|turn\s*90|pin\s*1\s*rotate|flip\s*pin\s*1)\b/i.test(lower)) {
    return { action: 'ROTATE_PIN1', rawTranscript: cleaned, targetRefDes, confidence: 0.95 };
  }

  // Thermal IR overlay
  if (/\b(?:toggle\s*thermal|thermal\s*(?:overlay|ir|heatmap|view)|show\s*ir|heat\s*map)\b/i.test(lower)) {
    return { action: 'TOGGLE_THERMAL', rawTranscript: cleaned, confidence: 0.95 };
  }

  // Live SMD decode
  if (/\b(?:decode\s*(?:marking|code|smd|this)?|read\s*smd\s*code)\b/i.test(lower)) {
    return { action: 'DECODE_MARKING', rawTranscript: cleaned, targetRefDes, confidence: 0.95 };
  }

  // Reliability & Board Health Audit
  if (
    /\b(?:check\s*reliability|reliability\s*(?:audit|check|report)|board\s*health|health\s*score|run\s*audit|audit\s*board)\b/i.test(
      lower
    )
  ) {
    return { action: 'CHECK_RELIABILITY', rawTranscript: cleaned, confidence: 0.96 };
  }

  // Export diagnostic report
  if (/\b(?:export\s*report|download\s*report|save\s*report|generate\s*report)\b/i.test(lower)) {
    return { action: 'EXPORT_REPORT', rawTranscript: cleaned, confidence: 0.96 };
  }

  // Sync deduplicated knowledge to cloud
  if (/\b(?:sync\s*(?:knowledge|guide|database|cloud)|cloud\s*sync)\b/i.test(lower)) {
    return { action: 'SYNC_KNOWLEDGE', rawTranscript: cleaned, confidence: 0.95 };
  }

  // Explain selected or named component + DMM check guidance
  if (
    /\b(?:explain\s*(?:this|part|component|ic)?|what\s*is\s*(?:this|part)|dmm\s*check|how\s*to\s*test|test\s*this|bench\s*check|probe\s*this|ano\s*ito)\b/i.test(
      lower
    ) ||
    Boolean(targetRefDes && /\b(?:check|inspect|explain|tell me|what|test|select|focus)\b/i.test(lower))
  ) {
    return { action: 'EXPLAIN_PART', rawTranscript: cleaned, targetRefDes, confidence: 0.94 };
  }

  // General Automotive PCB engineering & diagnostic question
  return { action: 'ASK_KNOWLEDGE', rawTranscript: cleaned, targetRefDes, confidence: 0.85 };
}

/**
 * Generates an evidence-backed, workshop-ready spoken & display response for any
 * PCB Scanner voice command or technical automotive PCB question.
 * Strictly prohibits fabricating pinouts, part identities, or measurements.
 */
export function buildPcbVoiceGuidanceResponse(
  command: ParsedPcbVoiceCommand,
  ctx: PcbVoiceCoachContext
): PcbVoiceGuidanceResponse {
  const report =
    ctx.reliabilityReport ||
    evaluatePcbBoardReliability({
      boardTitle: ctx.boardTitle,
      boardType: ctx.boardType,
      isUploadedPhotoBoard: ctx.isUploadedPhotoBoard,
      components: ctx.components,
      nets: ctx.nets,
      hotspots: ctx.hotspots,
      componentThermalMap: ctx.componentThermalMap,
      peakBoardTempC: ctx.peakBoardTempC,
      analysisSummary: ctx.analysisSummary,
      canvasViewMode: ctx.canvasViewMode,
    });

  const isTL = ctx.lang === 'TL';
  const targetComp =
    (command.targetRefDes
      ? ctx.components.find((c) => c.refDes.toUpperCase() === command.targetRefDes?.toUpperCase())
      : undefined) || ctx.selectedComponent;

  const unreadableList = ctx.components.filter((c) => !isMarkingReadable(c.marking));

  switch (command.action) {
    case 'STOP_TALKING':
      return {
        action: 'STOP_TALKING',
        spokenText: '',
        displaySummary: isTL ? 'Voice Coach naka-pause.' : 'Voice Coach speech stopped.',
        sourceCitation: 'PCB Voice Coach Control',
        shouldSpeak: false,
      };

    case 'REPEAT':
      return {
        action: 'REPEAT',
        spokenText: ctx.lastSpokenText || report.nextRecommendedVoiceBrief,
        displaySummary: ctx.lastSpokenText || report.nextRecommendedVoiceBrief,
        sourceCitation: 'PCB Guided Scan Wizard',
        shouldSpeak: true,
      };

    case 'GUIDE_ME': {
      const targetStepNum = command.stepNumber || report.currentWizardStepNumber;
      const step = report.wizardSteps[targetStepNum - 1] || report.wizardSteps[0];
      const intro = isTL
        ? `Nasa Hakbang ${step.stepNumber} sa 5 tayo: ${step.title}. ${step.voicePrompt}`
        : `Step ${step.stepNumber} of 5: ${step.title}. ${step.voicePrompt}`;
      return {
        action: 'GUIDE_ME',
        spokenText: intro,
        displaySummary: `${step.title} — ${step.completionNote}`,
        nextWizardStep: step.stepNumber,
        sourceCitation: `Guided Scan Wizard · Step ${step.stepNumber}/5`,
        safetyNote: ctx.isUploadedPhotoBoard
          ? 'Optical photo estimate only — confirm continuity power-OFF with a DMM.'
          : undefined,
        shouldSpeak: true,
      };
    }

    case 'NEXT_STEP': {
      const nextNum = Math.min(5, ctx.activeWizardStep + 1) as 1 | 2 | 3 | 4 | 5;
      const step = report.wizardSteps[nextNum - 1];
      return {
        action: 'NEXT_STEP',
        spokenText: `Moving to Step ${step.stepNumber} of 5: ${step.title}. ${step.voicePrompt}`,
        displaySummary: `Step ${step.stepNumber}/5: ${step.title} — ${step.completionNote}`,
        nextWizardStep: nextNum,
        sourceCitation: `Guided Scan Wizard · Step ${step.stepNumber}/5`,
        shouldSpeak: true,
      };
    }

    case 'PREV_STEP': {
      const prevNum = Math.max(1, ctx.activeWizardStep - 1) as 1 | 2 | 3 | 4 | 5;
      const step = report.wizardSteps[prevNum - 1];
      return {
        action: 'PREV_STEP',
        spokenText: `Returning to Step ${step.stepNumber} of 5: ${step.title}. ${step.voicePrompt}`,
        displaySummary: `Step ${step.stepNumber}/5: ${step.title} — ${step.completionNote}`,
        nextWizardStep: prevNum,
        sourceCitation: `Guided Scan Wizard · Step ${step.stepNumber}/5`,
        shouldSpeak: true,
      };
    }

    case 'NEXT_UNREADABLE': {
      if (unreadableList.length === 0) {
        return {
          action: 'NEXT_UNREADABLE',
          spokenText:
            'All mapped components on this board have readable markings. Say "Show schematic" or "Check reliability" to continue.',
          displaySummary: '0 unreadable components remaining.',
          nextWizardStep: 4,
          sourceCitation: 'Optical Marking Triage',
          shouldSpeak: true,
        };
      }
      const nextPart = unreadableList[0];
      return {
        action: 'NEXT_UNREADABLE',
        spokenText: `Focused unreadable component ${nextPart.refDes}. There are ${unreadableList.length} unreadable parts remaining. Say "Macro crop" to run a high-resolution crop on ${nextPart.refDes}, and never guess its part number before reading the laser marking.`,
        displaySummary: `Focused ${nextPart.refDes} (${unreadableList.length} unreadable remaining). Ready for Macro Crop.`,
        targetRefDes: nextPart.refDes,
        nextWizardStep: 3,
        sourceCitation: 'Optical Marking Triage · Zero-Fabrication Gate',
        shouldSpeak: true,
      };
    }

    case 'MACRO_CROP': {
      const focusPart = targetComp || unreadableList[0];
      if (!focusPart) {
        return {
          action: 'MACRO_CROP',
          spokenText:
            'Macro Crop tool activated. Drag a tight box over any small IC or resistor marking on the board canvas to zoom in and decode it.',
          displaySummary: 'Macro Crop mode active — drag around an IC or SMD marking.',
          nextWizardStep: 3,
          sourceCitation: 'PCB Macro Crop Inspector',
          shouldSpeak: true,
        };
      }
      return {
        action: 'MACRO_CROP',
        spokenText: ctx.isUploadedPhotoBoard
          ? `Running Macro Crop on ${focusPart.refDes}. Hold steady while we inspect the zoomed marking and Pin-1 orientation.`
          : `Macro Crop selected for ${focusPart.refDes}. Upload a real ECU photo to run optical macro cropping, or inspect ${focusPart.refDes} directly in the Part Inspector.`,
        displaySummary: `Macro Crop triggered on ${focusPart.refDes}.`,
        targetRefDes: focusPart.refDes,
        nextWizardStep: 3,
        sourceCitation: 'PCB Macro Crop Inspector',
        shouldSpeak: true,
      };
    }

    case 'SHOW_SCHEMATIC':
      return {
        action: 'SHOW_SCHEMATIC',
        spokenText: `Switching to interactive Schematic View with ${report.stats.mappedNetCount} mapped copper nets. Tap any component block to inspect stage flow, power rails, and Pin-1 assignments.`,
        displaySummary: `Schematic View active (${report.stats.mappedNetCount} mapped nets).`,
        nextWizardStep: 4,
        sourceCitation: 'Interactive PCB Schematic Renderer',
        shouldSpeak: true,
      };

    case 'SHOW_BOARD':
      return {
        action: 'SHOW_BOARD',
        spokenText:
          'Switching back to Board Photo View. You can tap any footprint, toggle the IR thermal overlay, or run Macro Crop on unreadable parts.',
        displaySummary: 'Board Photo View active.',
        sourceCitation: 'PCB Visual Canvas',
        shouldSpeak: true,
      };

    case 'ROTATE_PIN1': {
      if (!targetComp) {
        return {
          action: 'ROTATE_PIN1',
          spokenText: 'Select a component first, then say "Rotate Pin 1" to align its Pin-1 corner by 90 degrees.',
          displaySummary: 'Select a component to rotate Pin-1 orientation.',
          sourceCitation: 'Pin-1 Orientation Control',
          shouldSpeak: true,
        };
      }
      const nextRot = ((targetComp.rotationDeg || 0) + 90) % 360;
      return {
        action: 'ROTATE_PIN1',
        spokenText: `Rotated ${targetComp.refDes} Pin-1 orientation to ${nextRot} degrees. Always verify the physical dot or chamfer on the IC package before soldering.`,
        displaySummary: `${targetComp.refDes} Pin-1 rotated to ${nextRot}°.`,
        targetRefDes: targetComp.refDes,
        sourceCitation: 'Pin-1 Orientation Control',
        shouldSpeak: true,
      };
    }

    case 'TOGGLE_THERMAL':
      return {
        action: 'TOGGLE_THERMAL',
        spokenText: `Toggling electro-thermal IR overlay. Peak modeled board temperature is ${(ctx.peakBoardTempC ?? 25).toFixed(1)} degrees Celsius. Remember: for uploaded photos, always confirm live heat spots with a real thermal camera under current-limited power.`,
        displaySummary: `Thermal IR overlay toggled (Peak ${(ctx.peakBoardTempC ?? 25).toFixed(1)}°C).`,
        sourceCitation: 'Electro-Thermal IR Simulator',
        shouldSpeak: true,
      };

    case 'DECODE_MARKING': {
      if (!targetComp) {
        return {
          action: 'DECODE_MARKING',
          spokenText: 'Select a component with a readable SMD code first, then say "Decode marking".',
          displaySummary: 'Select a component to decode SMD marking.',
          sourceCitation: 'SMD & OEM Marking Decoder',
          shouldSpeak: true,
        };
      }
      if (!isMarkingReadable(targetComp.marking)) {
        return {
          action: 'DECODE_MARKING',
          spokenText: `${targetComp.refDes} is currently marked UNREADABLE. I will not guess its value. Say "Macro crop" or type the magnified laser marking to decode it accurately.`,
          displaySummary: `${targetComp.refDes} is UNREADABLE — Macro Crop required before decoding.`,
          targetRefDes: targetComp.refDes,
          sourceCitation: 'Zero-Fabrication Marking Gate',
          shouldSpeak: true,
        };
      }
      const dossier = resolveComponentDiagnosticDossier(targetComp);
      const decodedHeadline = dossier.oemRecord
        ? `${dossier.oemRecord.partNumber} (${dossier.oemRecord.packageType}) — ${dossier.oemRecord.functionalSummary}`
        : dossier.smdMatch
          ? `${dossier.smdMatch.decodedValue} (${dossier.smdMatch.title})`
          : targetComp.decodedValue || targetComp.circuitFunction || targetComp.category;
      const coldCheck =
        dossier.oemRecord?.electricalBenchSpecs.diodeOrResistanceCheck ||
        dossier.dmmBenchChecklist[0] ||
        'Verify power-OFF resistance and diode drop with DMM.';
      const sourceLabel =
        dossier.matchType === 'OEM_CATALOG'
          ? `OEM ECU IC Catalog (${dossier.oemRecord?.manufacturer || 'OEM'})`
          : dossier.matchType === 'SMD_DECODER'
            ? 'Offline SMD Marking Decoder'
            : 'Optical Component Record';
      return {
        action: 'DECODE_MARKING',
        spokenText: `Decoded ${targetComp.refDes} marking ${targetComp.marking}: ${decodedHeadline}. ${coldCheck}`,
        displaySummary: `${targetComp.refDes} (${targetComp.marking}): ${decodedHeadline}`,
        targetRefDes: targetComp.refDes,
        sourceCitation: sourceLabel,
        shouldSpeak: true,
      };
    }

    case 'EXPLAIN_PART': {
      if (!targetComp) {
        return {
          action: 'EXPLAIN_PART',
          spokenText: `No component is selected yet. Tap any of the ${ctx.components.length} mapped parts on the board, or say a reference designator like "Explain U1" or "Next unreadable".`,
          displaySummary: 'Tap a component or name a RefDes to hear its bench dossier.',
          sourceCitation: 'PCB Component Bench Dossier',
          shouldSpeak: true,
        };
      }
      if (!isMarkingReadable(targetComp.marking)) {
        return {
          action: 'EXPLAIN_PART',
          spokenText: `${targetComp.refDes} currently has an UNREADABLE marking. Its visual footprint alone does not confirm the exact part number or pinout. Say "Macro crop" to inspect the laser marking closely, and verify continuity power-off with your multimeter.`,
          displaySummary: `${targetComp.refDes}: UNREADABLE marking — run Macro Crop & power-OFF DMM check.`,
          targetRefDes: targetComp.refDes,
          nextWizardStep: 3,
          sourceCitation: 'Zero-Fabrication Inspection Policy',
          safetyNote: 'Never assume pinout or voltage rating from an unreadable IC footprint.',
          shouldSpeak: true,
        };
      }
      const dossier = resolveComponentDiagnosticDossier(targetComp);
      const partHeadline = dossier.oemRecord
        ? `${dossier.oemRecord.partNumber} (${dossier.oemRecord.packageType}), ${dossier.oemRecord.functionalSummary}`
        : dossier.smdMatch
          ? `${dossier.smdMatch.decodedValue} (${dossier.smdMatch.title})`
          : targetComp.decodedValue || targetComp.circuitFunction || targetComp.category;
      const coldCheck =
        dossier.oemRecord?.electricalBenchSpecs.diodeOrResistanceCheck ||
        dossier.dmmBenchChecklist[0] ||
        'Confirm zero dead short to ground with power OFF.';
      const failureHint = dossier.oemRecord?.visualAndFaultSignatures.commonFailureModes?.[0]
        ? ` Common failure: ${dossier.oemRecord.visualAndFaultSignatures.commonFailureModes[0]}.`
        : '';
      const safetyWarning =
        'Always verify resistance and diode drop with power OFF before applying current-limited bench power.';
      const sourceLabel =
        dossier.matchType === 'OEM_CATALOG'
          ? `OEM ECU IC Catalog (${dossier.oemRecord?.manufacturer || 'OEM'})`
          : dossier.matchType === 'SMD_DECODER'
            ? 'Offline SMD Marking Decoder'
            : 'PCB Component Bench Dossier';
      return {
        action: 'EXPLAIN_PART',
        spokenText: `${targetComp.refDes}, marking ${targetComp.marking}: ${partHeadline}. Power-off DMM check: ${coldCheck}.${failureHint} ${safetyWarning}`,
        displaySummary: `${targetComp.refDes} (${targetComp.marking}) — ${partHeadline}`,
        targetRefDes: targetComp.refDes,
        sourceCitation: sourceLabel,
        safetyNote: safetyWarning,
        shouldSpeak: true,
      };
    }

    case 'CHECK_RELIABILITY': {
      const actionItems = report.checks.filter((c) => c.status === 'ACTION_REQUIRED');
      const topAction = actionItems[0] || report.checks[0];
      const basisPhrase =
        report.measurementBasis === 'OPTICAL_ESTIMATE'
          ? 'optical readiness estimate'
          : 'simulated bench score';
      return {
        action: 'CHECK_RELIABILITY',
        spokenText: `Board Health Score is ${report.boardHealthScore} out of 100, based on ${basisPhrase}. Thermal zone is classified as ${report.inferredThermalZone.label}, ${report.inferredThermalZone.tempRange}. There are ${actionItems.length} priority action items. Top priority: ${topAction.title}. ${topAction.benchAction}`,
        displaySummary: `Health Score: ${report.boardHealthScore}/100 (${report.healthGrade}) · ${actionItems.length} action item(s) · ${report.inferredThermalZone.label}`,
        nextWizardStep: 5,
        sourceCitation: 'Automotive PCB Reliability Audit · IPC-6012FA / pcbandassembly.com',
        safetyNote: report.measurementBasisDisclosure,
        shouldSpeak: true,
      };
    }

    case 'EXPORT_REPORT':
      return {
        action: 'EXPORT_REPORT',
        spokenText:
          'Exporting the complete PCB diagnostic and reliability Markdown report, including component stages, Board Health Score, and power-off DMM verification checkpoints.',
        displaySummary: 'Exported PCB Diagnostic & Reliability Report.',
        nextWizardStep: 5,
        sourceCitation: 'Workshop Report Exporter',
        shouldSpeak: true,
      };

    case 'SYNC_KNOWLEDGE':
      return {
        action: 'SYNC_KNOWLEDGE',
        spokenText:
          'Checking for duplicates before synchronizing the 8 Automotive PCB Engineering Guide records to Cloud Firestore.',
        displaySummary: 'Running deduplicated Cloud Firestore sync for Automotive PCB Guide.',
        sourceCitation: 'Automotive PCB Knowledge Sync',
        shouldSpeak: true,
      };

    case 'ASK_KNOWLEDGE':
    default: {
      const guideHits = searchAutomotivePcbGuide(command.rawTranscript, 2);
      if (guideHits.length > 0) {
        const top = guideHits[0].record;
        const checkpoint = top.diagnosticCheckpoints[0] || top.repairAndBenchGuidance[0] || '';
        return {
          action: 'ASK_KNOWLEDGE',
          spokenText: `${top.voiceSummary} Bench checkpoint: ${checkpoint}`,
          displaySummary: `${top.title} [${top.applicableStandards.slice(0, 3).join(', ')}]`,
          sourceCitation: `${top.sourceName} (${top.sourceUrl})`,
          shouldSpeak: true,
        };
      }
      return {
        action: 'ASK_KNOWLEDGE',
        spokenText: `I did not find a verified automotive PCB specification matching "${command.rawTranscript}" in the local database, so I will not guess. You can ask about IPC-6012 Class 3, High-Tg or IMS substrates, heavy copper, 400V/800V EV CTI creepage, ENIG conformal coating, solder fatigue, or say "Guide me".`,
        displaySummary: `No verified match for "${command.rawTranscript}" — try IPC-6012, CTI 600V, conformal coating, solder fatigue, or "Guide me".`,
        sourceCitation: 'Zero-Fabrication Knowledge Guard',
        shouldSpeak: true,
      };
    }
  }
}

/**
 * Builds a compact, strictly factual system context block for GeminiLiveVoiceSession
 * so online live AI voice shares the exact live PCB scan state and scraped Automotive PCB Guide.
 */
export function buildPcbLiveVoiceSystemContext(ctx: PcbVoiceCoachContext): string {
  const report =
    ctx.reliabilityReport ||
    evaluatePcbBoardReliability({
      boardTitle: ctx.boardTitle,
      boardType: ctx.boardType,
      isUploadedPhotoBoard: ctx.isUploadedPhotoBoard,
      components: ctx.components,
      nets: ctx.nets,
      hotspots: ctx.hotspots,
      componentThermalMap: ctx.componentThermalMap,
      peakBoardTempC: ctx.peakBoardTempC,
      analysisSummary: ctx.analysisSummary,
      canvasViewMode: ctx.canvasViewMode,
    });

  const guideIndex = getAllAutomotivePcbGuideEntries()
    .map((g) => `- ${g.title} [${g.applicableStandards.slice(0, 3).join(', ')}]: ${g.voiceSummary}`)
    .join('\n');

  const selectedLine = ctx.selectedComponent
    ? `Selected Part: ${ctx.selectedComponent.refDes} | Marking: ${ctx.selectedComponent.marking} | Category: ${ctx.selectedComponent.category} | Verified: ${ctx.selectedComponent.verificationStatus === 'VERIFIED' ? 'YES' : 'NO'}`
    : 'Selected Part: None';

  return [
    'ROLE: AutoElectric Lab Pro — Interactive PCB Scanner AI Voice Coach.',
    'STRICT RULES:',
    '1. Guide the technician step-by-step through the 5-Step PCB Scan Wizard (1. Capture, 2. Triage, 3. Macro Crop Unreadable, 4. Schematic & Pin-1, 5. IPC-6012 Reliability & Power-OFF DMM Audit).',
    '2. NEVER fabricate part numbers, ECU pinouts, or electrical measurements. If a component is UNREADABLE, instruct the user to run Macro Crop.',
    '3. ALWAYS disclose that uploaded photo scores are OPTICAL ESTIMATES ONLY and require power-OFF DMM diode/ohms checks before energizing.',
    '4. Keep spoken replies concise (2-4 crisp sentences), actionable, and workshop-safe.',
    '',
    `ACTIVE PCB BOARD: ${ctx.boardTitle} (${ctx.isUploadedPhotoBoard ? 'UPLOADED PHOTO — OPTICAL ESTIMATE ONLY' : 'SIMULATED BENCH STAGE'})`,
    `BOARD HEALTH SCORE: ${report.boardHealthScore}/100 (${report.healthGrade}) | Identified: ${report.stats.identifiedCount}/${report.stats.totalComponents} | Unreadable: ${report.stats.unreadableCount} | Critical Hotspots: ${report.stats.hotspotCriticalCount}`,
    `INFERRED THERMAL ZONE: ${report.inferredThermalZone.label} (${report.inferredThermalZone.tempRange})`,
    `CURRENT WIZARD STEP: Step ${ctx.activeWizardStep}/5 | Canvas Mode: ${ctx.canvasViewMode}`,
    selectedLine,
    '',
    'VERIFIED AUTOMOTIVE PCB ENGINEERING KNOWLEDGE (pcbandassembly.com):',
    guideIndex,
  ].join('\n');
}
