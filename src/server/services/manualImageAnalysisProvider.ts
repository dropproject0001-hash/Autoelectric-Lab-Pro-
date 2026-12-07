/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import { ImageAnalysisProvider, ImageAnalysisResult } from './imageAnalysisTypes';

export function createManualImageAnalysisProvider(): ImageAnalysisProvider {
  return {
    async analyzeImage(input: {
      imageBase64: string;
      documentName: string;
      documentType: string;
      regionBox?: { ymin?: number; xmin?: number; ymax?: number; xmax?: number; } | null;
    }): Promise<ImageAnalysisResult> {
      return {
        documentType: input.documentType,
        confidenceScore: 0,
        detectionMethod: "MANUAL_ONLY",
        analysisSummary: "Manual review mode active (GEMINI_API_KEY not configured).",
        components: [],
        terminals: [],
        nets: [],
        hotspots: [],
        warnings: [
          "Gemini vision analysis unavailable: GEMINI_API_KEY is not configured in Settings > Secrets. Local CV / manual review required."
        ],
        model: "manual",
        provider: "manual"
      };
    }
  };
}
