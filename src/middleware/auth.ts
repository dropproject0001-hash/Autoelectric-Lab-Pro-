/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getAdminAuth } from '../lib/firebase-admin.ts';
import { verifyFirebaseIdToken } from '../server/services/firebaseAuthMiddleware';

export interface AuthRequest extends Request {
  user?: Partial<DecodedIdToken> & { uid: string; email?: string };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  try {
    try {
      const adminAuth = await getAdminAuth();
      const decodedToken = await adminAuth.verifyIdToken(token);
      if (decodedToken.email && decodedToken.email_verified !== true) {
        return res.status(403).json({ error: 'Forbidden: Verified email address required' });
      }
      req.user = decodedToken;
      return next();
    } catch (adminErr) {
      const code =
        adminErr && typeof adminErr === 'object' && 'code' in adminErr ? String(adminErr.code) : '';
      // Only treat explicit token invalidity from Firebase Admin as terminal;
      // any SDK initialization / ADC / ESM failure falls back to public JWKS verification.
      const isTerminalTokenRejection =
        code === 'auth/id-token-expired' ||
        code === 'auth/id-token-revoked' ||
        code === 'auth/argument-error' ||
        code === 'auth/user-disabled';
      if (isTerminalTokenRejection) {
        throw adminErr;
      }
      const verified = await verifyFirebaseIdToken(token);
      if (verified.email && verified.emailVerified !== true) {
        return res.status(403).json({ error: 'Forbidden: Verified email address required' });
      }
      req.user = {
        uid: verified.uid,
        email: verified.email ?? undefined,
        email_verified: verified.emailVerified,
      };
      return next();
    }
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};
