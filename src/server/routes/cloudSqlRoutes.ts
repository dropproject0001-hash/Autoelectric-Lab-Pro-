/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type express from 'express';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  getOrCreateUser,
  listDiagnosticSessionsByUid,
  upsertDiagnosticSessionForUid,
} from '../../db/users.ts';

export interface CloudSqlRouteDependencies {
  sqlRateGuard: express.RequestHandler;
  smallJsonParser: express.RequestHandler;
}

export function registerCloudSqlRoutes(
  app: express.Express,
  deps: CloudSqlRouteDependencies
): void {
  const { sqlRateGuard, smallJsonParser } = deps;

  app.get('/api/sql/me', requireAuth, sqlRateGuard, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
      }
      const user = await getOrCreateUser(
        uid,
        req.user?.email || '',
        typeof req.user?.name === 'string' ? req.user.name : null
      );
      return res.json({ status: 'SUCCESS', user });
    } catch (error: unknown) {
      console.error('[CloudSQL] Failed to sync user profile:', error);
      return res.status(500).json({
        error: 'Failed to sync user profile.',
        code: 'SQL_USER_SYNC_FAILED',
      });
    }
  });

  app.get('/api/sql/diagnostic-sessions', requireAuth, sqlRateGuard, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
      }
      const sessions = await listDiagnosticSessionsByUid(uid);
      return res.json({ status: 'SUCCESS', sessions });
    } catch (error: unknown) {
      console.error('[CloudSQL] Failed to list diagnostic sessions:', error);
      return res.status(500).json({
        error: 'Failed to load diagnostic sessions.',
        code: 'SQL_SESSIONS_LOAD_FAILED',
      });
    }
  });

  app.post(
    '/api/sql/diagnostic-sessions',
    requireAuth,
    sqlRateGuard,
    smallJsonParser,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user?.uid;
        if (!uid) {
          return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
        }
        const sessionKey = typeof req.body?.sessionKey === 'string' ? req.body.sessionKey.trim() : '';
        const vehicleMake =
          typeof req.body?.vehicleMake === 'string' ? req.body.vehicleMake.trim() : '';
        const vehicleModel =
          typeof req.body?.vehicleModel === 'string' ? req.body.vehicleModel.trim() : '';
        if (!sessionKey || !vehicleMake || !vehicleModel) {
          return res.status(400).json({
            error: 'sessionKey, vehicleMake, and vehicleModel are required.',
            code: 'INVALID_SESSION_PAYLOAD',
          });
        }
        const rawYear = req.body?.vehicleYear;
        const parsedYear =
          typeof rawYear === 'number' && Number.isInteger(rawYear) && rawYear >= 1950 && rawYear <= 2100
            ? rawYear
            : null;
        const record = await upsertDiagnosticSessionForUid(uid, req.user?.email || '', {
          sessionKey,
          vehicleMake,
          vehicleModel,
          vehicleYear: parsedYear,
          chassisCode: typeof req.body?.chassisCode === 'string' ? req.body.chassisCode : null,
          notes: typeof req.body?.notes === 'string' ? req.body.notes : null,
          activeDtcs: typeof req.body?.activeDtcs === 'string' ? req.body.activeDtcs : null,
        });
        return res.json({ status: 'SUCCESS', session: record });
      } catch (error: unknown) {
        console.error('[CloudSQL] Failed to save diagnostic session:', error);
        return res.status(500).json({
          error: 'Failed to save diagnostic session.',
          code: 'SQL_SESSION_SAVE_FAILED',
        });
      }
    }
  );
}
