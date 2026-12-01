/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { verifyAnyAccessBearerToken } from './firebaseAuthMiddleware';
import { classifyGeminiError } from './geminiErrorClassifier';
import {
  getEmergencyCloudShutoffReason,
  isEmergencyCloudShutoffActive,
  isProhibitedPaidModel,
} from './geminiFreeTierGateway';
import { scrubSensitiveDataForCloud } from '../../services/ai/privacyFilter';
import {
  getGeminiClientForApiKey,
  hasConfiguredGeminiKeys,
  recordRouteAttemptStart,
  recordRouteFailure,
  recordRouteSuccess,
  selectFreeTierRoutes,
} from './geminiFreeTierRouter';

const LIVE_VOICE_WS_PATH = '/api/autoelectric/live-voice-ws';
const DEFAULT_LIVE_VOICE_MODEL = 'gemini-3.8-live';
const MAX_WS_PAYLOAD_BYTES = 128 * 1024;
const MAX_CONCURRENT_WS_GLOBAL = 24;
const MAX_CONCURRENT_WS_PER_IP = 4;
const LIVE_WS_IDLE_TIMEOUT_MS = 120_000;
const LIVE_WS_MAX_SESSION_TTL_MS = 15 * 60_000;
const LIVE_WS_MAX_FRAMES_PER_SEC = 60;
const ALLOWED_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);

function resolveLiveVoiceModel(): string {
  const raw = process.env.GEMINI_LIVE_VOICE_MODEL?.trim();
  if (raw && !isProhibitedPaidModel(raw)) {
    return raw;
  }
  return DEFAULT_LIVE_VOICE_MODEL;
}

function normalizeHostValue(raw: string | undefined): string {
  if (!raw) return '';
  const first = raw.split(',')[0]?.trim().toLowerCase() ?? '';
  return first.replace(/\.$/, '');
}

function stripDefaultPort(hostWithOptionalPort: string, protocol: 'http:' | 'https:'): string {
  if (protocol === 'https:' && hostWithOptionalPort.endsWith(':443')) {
    return hostWithOptionalPort.slice(0, -4);
  }
  if (protocol === 'http:' && hostWithOptionalPort.endsWith(':80')) {
    return hostWithOptionalPort.slice(0, -3);
  }
  return hostWithOptionalPort;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/**
 * Validates browser WebSocket Origin headers against the incoming request Host / X-Forwarded-Host
 * to prevent cross-site WebSocket hijacking while remaining compatible with reverse proxies and
 * local development loopback aliases.
 */
export function isAllowedLiveVoiceOrigin(
  originHeader: string | string[] | undefined,
  hostHeader: string | string[] | undefined,
  forwardedHostHeader?: string | string[] | undefined
): boolean {
  const rawOrigin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  // Non-browser clients (CLI, server probes) omit Origin and still require Bearer/PIN handshake.
  if (!rawOrigin || !rawOrigin.trim()) {
    return true;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(rawOrigin.trim());
  } catch {
    return false;
  }

  if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') {
    return false;
  }

  const originHost = stripDefaultPort(parsedOrigin.host.toLowerCase(), parsedOrigin.protocol);
  const originHostname = parsedOrigin.hostname.toLowerCase();

  const candidateHosts = [
    normalizeHostValue(Array.isArray(forwardedHostHeader) ? forwardedHostHeader[0] : forwardedHostHeader),
    normalizeHostValue(Array.isArray(hostHeader) ? hostHeader[0] : hostHeader),
  ].filter(Boolean);

  if (candidateHosts.length === 0) {
    return false;
  }

  for (const candidate of candidateHosts) {
    const normalizedCandidate = stripDefaultPort(candidate, parsedOrigin.protocol);
    if (originHost === normalizedCandidate) {
      return true;
    }
    const candidateHostname = normalizedCandidate.replace(/:\d+$/, '');
    if (isLoopbackHost(originHostname) && isLoopbackHost(candidateHostname)) {
      return true;
    }
  }

  return false;
}

function isTrustedProxyPeer(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  const clean = remoteAddress.replace(/^::ffff:/i, '').trim().toLowerCase();
  return (
    clean === '127.0.0.1' ||
    clean === '::1' ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)
  );
}

export function getUpgradeClientIp(request: http.IncomingMessage): string {
  const remoteAddr = (request.socket?.remoteAddress || 'unknown').trim();
  const xff = request.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[xff.length - 1] : xff;
  if (raw && raw.trim() && isTrustedProxyPeer(remoteAddr)) {
    const entries = raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (entries.length > 0) {
      // Match Express `trust proxy = 1`: trust only the rightmost hop added by the reverse proxy,
      // ignoring any client-spoofed leftmost entries.
      return entries[entries.length - 1].slice(0, 64);
    }
  }
  return remoteAddr.slice(0, 64);
}

function rejectUpgrade(socket: Duplex, statusCode: number, statusText: string, body: string): void {
  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
        'Connection: close\r\n' +
        'Content-Type: text/plain; charset=utf-8\r\n' +
        `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
        body
    );
  } catch {
    // Ignore write failure on already-closed socket
  } finally {
    socket.destroy();
  }
}

interface LiveClientInitMessage {
  type: 'init';
  token?: string;
  deviceId?: string;
  voiceName?: string;
  benchContext?: string;
}

interface LiveClientAudioMessage {
  type: 'audio';
  data?: string;
}

interface LiveClientTextMessage {
  type: 'text';
  text?: string;
}

interface LiveClientStopMessage {
  type: 'stop';
}

type LiveClientMessage =
  | LiveClientInitMessage
  | LiveClientAudioMessage
  | LiveClientTextMessage
  | LiveClientStopMessage;

function safeSendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failure on closing socket
    }
  }
}

export interface AttachedLiveVoiceServer {
  closeAll: () => void;
}

/**
 * Attaches the bidirectional real-time Gemini 3.8 Live audio WebSocket bridge
 * on /api/autoelectric/live-voice-ws without interfering with any other upgrade handlers.
 */
export function attachGeminiLiveVoiceWebSocket(httpServer: http.Server): AttachedLiveVoiceServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  let activeTotal = 0;
  const activeByIp = new Map<string, number>();

  const releaseConnectionSlot = (clientIp: string) => {
    activeTotal = Math.max(0, activeTotal - 1);
    const current = activeByIp.get(clientIp) || 0;
    if (current <= 1) {
      activeByIp.delete(clientIp);
    } else {
      activeByIp.set(clientIp, current - 1);
    }
  };

  const handleUpgrade = (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try {
      const parsed = new URL(request.url || '/', 'http://localhost');
      pathname = parsed.pathname;
    } catch {
      return;
    }

    if (pathname !== LIVE_VOICE_WS_PATH) {
      return;
    }

    const trustedForwardedHost = isTrustedProxyPeer(request.socket?.remoteAddress)
      ? request.headers['x-forwarded-host']
      : undefined;

    if (
      !isAllowedLiveVoiceOrigin(
        request.headers.origin,
        request.headers.host,
        trustedForwardedHost
      )
    ) {
      rejectUpgrade(socket, 403, 'Forbidden', 'Cross-origin WebSocket upgrade rejected.');
      return;
    }

    if (activeTotal >= MAX_CONCURRENT_WS_GLOBAL) {
      rejectUpgrade(
        socket,
        503,
        'Service Unavailable',
        'Live voice capacity reached. Please retry shortly.'
      );
      return;
    }

    const clientIp = getUpgradeClientIp(request);
    const currentForIp = activeByIp.get(clientIp) || 0;
    if (currentForIp >= MAX_CONCURRENT_WS_PER_IP) {
      rejectUpgrade(
        socket,
        429,
        'Too Many Requests',
        'Too many concurrent live voice connections from this network.'
      );
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      const latestForIp = activeByIp.get(clientIp) || 0;
      if (activeTotal >= MAX_CONCURRENT_WS_GLOBAL || latestForIp >= MAX_CONCURRENT_WS_PER_IP) {
        try {
          ws.close(1013, 'Live voice capacity reached.');
        } catch {
          // Ignore close error
        }
        return;
      }
      activeTotal += 1;
      activeByIp.set(clientIp, latestForIp + 1);
      wss.emit('connection', ws, request, clientIp);
    });
  };

  httpServer.on('upgrade', handleUpgrade);

  wss.on('connection', (ws: WebSocket, _request: http.IncomingMessage, clientIp = 'unknown') => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let initialized = false;
    let initializing = false;
    let closed = false;
    let idleTimeout: ReturnType<typeof setTimeout> | null = null;
    let maxTtlTimeout: ReturnType<typeof setTimeout> | null = null;
    let frameWindowStartMs = Date.now();
    let framesInWindow = 0;

    const cleanupSession = (reason?: string) => {
      if (closed) return;
      closed = true;
      if (idleTimeout !== null) {
        clearTimeout(idleTimeout);
        idleTimeout = null;
      }
      if (maxTtlTimeout !== null) {
        clearTimeout(maxTtlTimeout);
        maxTtlTimeout = null;
      }
      releaseConnectionSlot(clientIp);
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
      if (reason) {
        safeSendJson(ws, { type: 'closed', reason });
      }
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    };

    const touchIdleTimer = () => {
      if (closed) return;
      if (idleTimeout !== null) clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => {
        if (!closed) {
          cleanupSession('Live voice session closed due to inactivity.');
        }
      }, LIVE_WS_IDLE_TIMEOUT_MS);
    };

    maxTtlTimeout = setTimeout(() => {
      if (!closed) {
        cleanupSession('Maximum live voice session duration (15 min) reached.');
      }
    }, LIVE_WS_MAX_SESSION_TTL_MS);

    // Require init handshake within 15 seconds
    const initTimeout = setTimeout(() => {
      if (!initialized && !closed) {
        safeSendJson(ws, {
          type: 'error',
          code: 'INIT_TIMEOUT',
          message: 'Live voice session timed out waiting for authentication handshake.',
        });
        cleanupSession();
      }
    }, 15_000);

    ws.on('message', async (rawData: RawData) => {
      if (closed) return;

      const nowMs = Date.now();
      if (nowMs - frameWindowStartMs >= 1_000) {
        frameWindowStartMs = nowMs;
        framesInWindow = 1;
      } else {
        framesInWindow += 1;
        if (framesInWindow > LIVE_WS_MAX_FRAMES_PER_SEC) {
          safeSendJson(ws, {
            type: 'error',
            code: 'FRAME_RATE_LIMIT',
            message: 'Inbound live voice frame rate exceeded. Slowing stream.',
          });
          return;
        }
      }
      touchIdleTimer();

      try {
        let msg: LiveClientMessage;
        try {
          const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
          msg = JSON.parse(text) as LiveClientMessage;
        } catch {
          safeSendJson(ws, {
            type: 'error',
            code: 'INVALID_JSON',
            message: 'Malformed WebSocket message payload.',
          });
          return;
        }

        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
          return;
        }

        if (msg.type === 'stop') {
          clearTimeout(initTimeout);
          cleanupSession('Session stopped by technician.');
          return;
        }

        if (msg.type === 'init') {
          if (initialized || initializing) return;
          initializing = true;
          clearTimeout(initTimeout);

          if (isEmergencyCloudShutoffActive()) {
            safeSendJson(ws, {
              type: 'error',
              code: 'CLOUD_SHUTOFF_ACTIVE',
              message:
                getEmergencyCloudShutoffReason() ||
                'Cloud AI shutoff is active. Local offline voice remains available.',
            });
            cleanupSession();
            return;
          }

          const token = typeof msg.token === 'string' ? msg.token.trim() : '';
          const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId.trim() : '';

          const authResult = await verifyAnyAccessBearerToken(token, deviceId);
          if (closed) return;
          if (!authResult.valid || !authResult.authUser) {
            safeSendJson(ws, {
              type: 'error',
              code: authResult.code || 'AUTH_REQUIRED',
              message:
                authResult.error ||
                'Authentication required. Sign in with Google or enter an active Trial PIN.',
            });
            cleanupSession();
            return;
          }

          if (!hasConfiguredGeminiKeys()) {
            safeSendJson(ws, {
              type: 'error',
              code: 'MISSING_API_KEY',
              message: 'Gemini API Key is not configured on the server.',
            });
            cleanupSession();
            return;
          }

          const liveVoiceModel = resolveLiveVoiceModel();
          const routePlan = selectFreeTierRoutes(liveVoiceModel, []);
          const selectedRoute = routePlan.selected;
          if (routePlan.allInCooldown || !selectedRoute || !selectedRoute.apiKey) {
            safeSendJson(ws, {
              type: 'error',
              code: 'RATE_LIMITED',
              message: `Live voice quota is cooling down. Retry in ~${routePlan.earliestRetryAfterSec || 30}s.`,
            });
            cleanupSession();
            return;
          }

          const requestedVoice = typeof msg.voiceName === 'string' ? msg.voiceName.trim() : 'Zephyr';
          const safeVoice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Zephyr';
          const rawBenchContext =
            typeof msg.benchContext === 'string' ? msg.benchContext.trim().slice(0, 3500) : '';
          const cleanBenchContext = rawBenchContext
            ? scrubSensitiveDataForCloud(rawBenchContext).sanitizedText
            : '';

          const systemInstruction = `You are the Real-Time Hands-Free Automotive Electronics & ECU Bench Voice Assistant for AutoElectric Lab Pro.
Speak clearly, concisely, and naturally while the technician holds multimeter or oscilloscope probes.
Rules:
1. Never invent OEM ECU pin numbers, wire colors, resistance specs, or manufacturer torque/repair procedures. If a specific ECU hardware part number is unknown, state that explicitly and advise cross-checking the factory service manual.
2. Distinguish simulated bench readings from real physical measurements.
3. Keep spoken responses practical, structured, and direct (2–4 sentences unless the technician asks for deeper root-cause theory).
${cleanBenchContext ? `\nLive Bench Telemetry Context:\n${cleanBenchContext}` : ''}`;

          try {
            recordRouteAttemptStart(selectedRoute);
            const ai = getGeminiClientForApiKey(selectedRoute.apiKey);

            const session = await ai.live.connect({
              model: liveVoiceModel,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: safeVoice },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction,
              },
              callbacks: {
                onopen: () => {
                  if (closed) return;
                  initialized = true;
                  initializing = false;
                  touchIdleTimer();
                  safeSendJson(ws, {
                    type: 'ready',
                    model: liveVoiceModel,
                    voiceName: safeVoice,
                  });
                },
                onmessage: (serverMsg: LiveServerMessage) => {
                  if (closed) return;
                  touchIdleTimer();

                  if (serverMsg.serverContent?.interrupted) {
                    safeSendJson(ws, { type: 'interrupted' });
                  }

                  const inputText = serverMsg.serverContent?.inputTranscription?.text;
                  if (inputText) {
                    safeSendJson(ws, { type: 'input_transcript', text: inputText });
                  }

                  const outputText = serverMsg.serverContent?.outputTranscription?.text;
                  if (outputText) {
                    safeSendJson(ws, { type: 'output_transcript', text: outputText });
                  }

                  const parts = serverMsg.serverContent?.modelTurn?.parts;
                  if (Array.isArray(parts)) {
                    for (const part of parts) {
                      const inlineData = part?.inlineData;
                      if (inlineData?.data) {
                        safeSendJson(ws, {
                          type: 'audio',
                          data: inlineData.data,
                          mimeType: inlineData.mimeType || 'audio/pcm;rate=24000',
                        });
                      }
                    }
                  }

                  if (serverMsg.serverContent?.turnComplete) {
                    safeSendJson(ws, { type: 'turn_complete' });
                  }
                },
                onerror: (errEvent: unknown) => {
                  if (closed) return;
                  const classified = classifyGeminiError(errEvent);
                  safeSendJson(ws, {
                    type: 'error',
                    code: classified.category,
                    message: classified.userMessage,
                  });
                },
                onclose: () => {
                  if (!closed) {
                    cleanupSession('Gemini Live voice stream closed.');
                  }
                },
              },
            });

            if (closed) {
              try {
                session.close();
              } catch {
                // Ignore
              }
              return;
            }

            recordRouteSuccess(selectedRoute);
            liveSession = session;
            // Ensure ready event is sent even if onopen fired synchronously before assignment
            if (!initialized) {
              initialized = true;
              initializing = false;
              touchIdleTimer();
              safeSendJson(ws, {
                type: 'ready',
                model: liveVoiceModel,
                voiceName: safeVoice,
              });
            }
          } catch (err: unknown) {
            const classified = classifyGeminiError(err);
            recordRouteFailure(selectedRoute, classified);
            safeSendJson(ws, {
              type: 'error',
              code: classified.category,
              message: classified.userMessage,
            });
            cleanupSession();
          }
          return;
        }

        if (!initialized || !liveSession) {
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
          try {
            liveSession.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch (err: unknown) {
            const classified = classifyGeminiError(err);
            safeSendJson(ws, {
              type: 'error',
              code: classified.category,
              message: classified.userMessage,
            });
          }
          return;
        }

        if (msg.type === 'text' && typeof msg.text === 'string') {
          const cleanText = scrubSensitiveDataForCloud(msg.text.trim().slice(0, 2000)).sanitizedText;
          if (!cleanText) return;
          try {
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: cleanText }] }],
              turnComplete: true,
            });
          } catch (err: unknown) {
            const classified = classifyGeminiError(err);
            safeSendJson(ws, {
              type: 'error',
              code: classified.category,
              message: classified.userMessage,
            });
          }
        }
      } catch (err: unknown) {
        const classified = classifyGeminiError(err);
        safeSendJson(ws, {
          type: 'error',
          code: classified.category || 'WS_INTERNAL_ERROR',
          message: classified.userMessage || 'Unexpected live voice bridge error.',
        });
        cleanupSession();
      }
    });

    ws.on('close', () => {
      clearTimeout(initTimeout);
      cleanupSession();
    });

    ws.on('error', () => {
      clearTimeout(initTimeout);
      cleanupSession();
    });
  });

  return {
    closeAll: () => {
      httpServer.off('upgrade', handleUpgrade);
      for (const client of wss.clients) {
        try {
          client.close();
        } catch {
          // Ignore
        }
      }
      try {
        wss.close();
      } catch {
        // Ignore
      }
    },
  };
}
