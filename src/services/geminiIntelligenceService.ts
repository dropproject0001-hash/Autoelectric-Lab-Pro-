/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import {
  buildUnifiedApiHeaders,
  inspectAndHandleTrialErrorPayload,
} from './trialPinClientService';

export type GeminiChatRole =
  | 'VOICE_INTERACTIVE'
  | 'DEEP_REASONING'
  | 'COMPLEX_INTERACTIVE'
  | 'GENERAL'
  | 'FAST';

export interface ChatMessageEntry {
  role: 'user' | 'model';
  text: string;
  timestamp?: number;
}

export interface FreeTierModelPoolStatusEntry {
  model: string;
  requestsInLast60s: number;
  softRpmLimit: number;
  remainingSoftBudget: number;
  inCooldown: boolean;
  cooldownRemainingSec: number;
}

export interface ChatResponsePayload {
  status: 'SUCCESS';
  reply: string;
  model: string;
  activeKeyId?: string;
  switchedKeyFrom?: string;
  attemptedModels?: string[];
  reroutedFrom?: string;
  preQuotaRerouted?: boolean;
  rotationApplied?: boolean;
  rerouteReason?: string;
  privacyRedactions?: number;
  freeTierPoolStatus?: FreeTierModelPoolStatusEntry[];
  timestamp: string;
}

export interface TranscribeAudioPayload {
  status: 'SUCCESS';
  transcription: string;
  model: string;
  timestamp: string;
}

export interface MapsGroundingPayload {
  status: 'SUCCESS';
  answer: string;
  model: string;
  timestamp: string;
}

export interface VideoAnimationPayload {
  status: 'SUCCESS';
  videoUrl: string;
  aspectRatio: '16:9' | '9:16';
  model: string;
  timestamp: string;
}

export interface ImageGenerationPayload {
  status: 'SUCCESS';
  imageUrl: string;
  model: string;
  timestamp: string;
}

export type StructuredAiHttpError = Error & {
  status?: number;
  code?: string;
  retryAfterSec?: number;
  attemptedModels?: string[];
  allFreeTiersExhausted?: boolean;
};

function buildStructuredAiHttpError(
  fallbackMessage: string,
  res: Response,
  data: Record<string, unknown> | null | undefined
): StructuredAiHttpError {
  const errMsg =
    typeof data?.error === 'string' && data.error.trim().length > 0
      ? data.error.trim()
      : fallbackMessage;
  const err = new Error(errMsg) as StructuredAiHttpError;
  err.status = res.status;
  if (typeof data?.code === 'string') err.code = data.code;

  const headerRetry = Number(res.headers.get('Retry-After'));
  const bodyRetry = Number(data?.retryAfterSec);
  const retrySec = Number.isFinite(bodyRetry) && bodyRetry > 0
    ? bodyRetry
    : Number.isFinite(headerRetry) && headerRetry > 0
      ? headerRetry
      : undefined;
  if (retrySec !== undefined) {
    err.retryAfterSec = retrySec;
  }

  if (Array.isArray(data?.attemptedModels)) {
    err.attemptedModels = data.attemptedModels.filter(
      (m): m is string => typeof m === 'string'
    );
  }
  if (typeof data?.allFreeTiersExhausted === 'boolean') {
    err.allFreeTiersExhausted = data.allFreeTiersExhausted;
  }
  return err;
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  return buildUnifiedApiHeaders({ 'Content-Type': 'application/json' });
}

export async function sendGeminiChat(params: {
  messages: ChatMessageEntry[];
  role?: GeminiChatRole;
  benchContext?: string;
  groundedKnowledge?: string;
  lang?: 'EN' | 'TL';
  activeTab?: string;
  signal?: AbortSignal;
}): Promise<ChatResponsePayload> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/autoelectric/gemini-chat', {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      messages: params.messages,
      role: params.role || 'GENERAL',
      benchContext: params.benchContext,
      groundedKnowledge: params.groundedKnowledge,
      lang: params.lang,
      activeTab: params.activeTab,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    inspectAndHandleTrialErrorPayload(res.status, data);
    throw buildStructuredAiHttpError(`Gemini Chat failed (${res.status})`, res, data);
  }
  return data as ChatResponsePayload;
}

/**
 * Sends a voice-interactive turn directly to the server-side Gemini API Key SDK-first route
 * (`role: 'VOICE_INTERACTIVE'`) with the full spoon-fed grounded automotive knowledge dossier
 * and live SIMULATED bench telemetry, bounded by a responsive voice timeout and external abort signal.
 */
export async function sendGeminiVoiceInteractive(params: {
  messages: ChatMessageEntry[];
  benchContext?: string;
  groundedKnowledge?: string;
  lang: 'EN' | 'TL';
  activeTab?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ChatResponsePayload> {
  const timeoutMs = Math.max(2_500, Math.min(20_000, params.timeoutMs ?? 8_500));
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      controller.abort();
    } else {
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await sendGeminiChat({
      messages: params.messages,
      role: 'VOICE_INTERACTIVE',
      benchContext: params.benchContext,
      groundedKnowledge: params.groundedKnowledge,
      lang: params.lang,
      activeTab: params.activeTab,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(
        `Gemini SDK voice interactive timed out after ${timeoutMs}ms`
      ) as StructuredAiHttpError;
      timeoutErr.status = 504;
      timeoutErr.code = 'TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function transcribeAudioBlob(
  blob: Blob
): Promise<TranscribeAudioPayload> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const chunks: string[] = [];
  const CHUNK_SIZE = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE)));
  }
  const base64 = btoa(chunks.join(''));

  const headers = await buildAuthHeaders();
  const res = await fetch('/api/autoelectric/transcribe-audio', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      audioBase64: base64,
      mimeType: blob.type || 'audio/webm',
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    inspectAndHandleTrialErrorPayload(res.status, data);
    throw buildStructuredAiHttpError(`Audio transcription failed (${res.status})`, res, data);
  }
  return data as TranscribeAudioPayload;
}

export async function searchMapsGrounding(params: {
  query: string;
  location?: string;
}): Promise<MapsGroundingPayload> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/autoelectric/grounded-maps', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    inspectAndHandleTrialErrorPayload(res.status, data);
    throw buildStructuredAiHttpError(`Maps grounding search failed (${res.status})`, res, data);
  }
  return data as MapsGroundingPayload;
}

export async function animateImageToVideo(params: {
  imageBase64: string;
  mimeType?: string;
  prompt?: string;
  aspectRatio?: '16:9' | '9:16';
}): Promise<VideoAnimationPayload> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/autoelectric/animate-video', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    inspectAndHandleTrialErrorPayload(res.status, data);
    throw buildStructuredAiHttpError(`Video animation failed (${res.status})`, res, data);
  }
  return data as VideoAnimationPayload;
}

export async function generateOrEditCircuitImage(params: {
  prompt: string;
  baseImageBase64?: string;
  mimeType?: string;
  aspectRatio?: '1:1' | '16:9' | '4:3';
}): Promise<ImageGenerationPayload> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/autoelectric/generate-image', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    inspectAndHandleTrialErrorPayload(res.status, data);
    throw buildStructuredAiHttpError(`Image generation failed (${res.status})`, res, data);
  }
  return data as ImageGenerationPayload;
}

export async function sendLiveVoiceTurn(params: {
  speechText: string;
  benchContext?: string;
  groundedKnowledge?: string;
  lang?: 'EN' | 'TL';
}): Promise<{
  status: 'SUCCESS';
  reply: string;
  model: string;
  activeKeyId?: string;
  switchedKeyFrom?: string;
  reroutedFrom?: string;
  preQuotaRerouted?: boolean;
  rotationApplied?: boolean;
  rerouteReason?: string;
}> {
  const headers = await buildAuthHeaders();
  const res = await fetch('/api/autoelectric/live-voice', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    inspectAndHandleTrialErrorPayload(res.status, data);
    throw buildStructuredAiHttpError(`Live voice failed (${res.status})`, res, data);
  }
  return data;
}
