/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type express from 'express';
import type { AuthenticatedRequest } from '../services/firebaseAuthMiddleware';
import {
  buildNhtsaProvenance,
  decodeVinViaNhtsa,
  fetchNhtsaRecallsAndComplaints,
  fetchVehicleMakesAndWmiViaNhtsa,
  maskVin,
  NHTSA_STALE_CACHE_WARNING,
  NHTSA_US_COVERAGE_NOTE,
  NhtsaUpstreamError,
  type NhtsaVehicleLookupResponse,
} from '../services/nhtsaService';

export interface NhtsaRouteDependencies {
  requireAuthOrTrialSession: express.RequestHandler;
  nhtsaRateGuard: express.RequestHandler;
}

export function registerNhtsaVehicleRoutes(
  app: express.Express,
  deps: NhtsaRouteDependencies
): void {
  const { requireAuthOrTrialSession, nhtsaRateGuard } = deps;

  async function executeVinLookup(
    rawVin: string,
    modelYear: string | undefined,
    includeRecalls: boolean
  ): Promise<NhtsaVehicleLookupResponse> {
    const vinResult = await decodeVinViaNhtsa(rawVin, modelYear);
    const decoded = vinResult.decoded;

    let recalls: NhtsaVehicleLookupResponse['recalls'] = [];
    let complaints: NhtsaVehicleLookupResponse['complaints'] = [];
    let complaintCount = 0;
    let recallsCached = false;
    let recallsStale = false;

    if (includeRecalls && decoded.make && decoded.model && /^\d{4}$/.test(decoded.modelYear)) {
      try {
        const recallRes = await fetchNhtsaRecallsAndComplaints(
          decoded.make,
          decoded.model,
          decoded.modelYear
        );
        recalls = recallRes.recalls;
        complaints = recallRes.complaints;
        complaintCount = recallRes.complaintCount;
        recallsCached = recallRes.cached;
        recallsStale = recallRes.stale;
      } catch (recallErr) {
        console.warn(
          `[NHTSA] Non-fatal recalls/complaints lookup failed after VIN decode (${maskVin(decoded.vin)}):`,
          recallErr instanceof Error ? recallErr.message : 'Upstream failure'
        );
      }
    }

    const anyStale = vinResult.stale || recallsStale;
    return {
      status: 'SUCCESS',
      source: 'NHTSA_OFFICIAL_PUBLIC_API',
      verificationStatus: 'OFFICIAL_GOVERNMENT',
      provenance: buildNhtsaProvenance({
        sourceName: 'NHTSA Official vPIC & Safety Recalls API',
        sourceUrlOrRef: 'https://vpic.nhtsa.dot.gov/api/',
        manufacturer: decoded.manufacturer || decoded.make || 'NHTSA vPIC',
        applicableVehicle:
          [decoded.modelYear, decoded.make, decoded.model].filter(Boolean).join(' ') ||
          maskVin(decoded.vin),
        engineCode: [decoded.engineModel, decoded.displacementL ? `${decoded.displacementL}L` : '']
          .filter(Boolean)
          .join(' '),
        dateRetrieved: vinResult.fetchedAt,
      }),
      regionalNote: NHTSA_US_COVERAGE_NOTE,
      decodedVin: decoded,
      recalls,
      complaints,
      recallCount: recalls.length,
      complaintCount,
      cached: vinResult.cached || recallsCached,
      stale: anyStale,
      staleWarning: anyStale ? NHTSA_STALE_CACHE_WARNING : undefined,
      fetchedAt: vinResult.fetchedAt,
      expiresAt: vinResult.expiresAt,
      timestamp: new Date().toISOString(),
    };
  }

  app.get(
    '/api/autoelectric/vin/:vin',
    requireAuthOrTrialSession,
    nhtsaRateGuard,
    async (req: AuthenticatedRequest, res) => {
      try {
        const rawVin = typeof req.params.vin === 'string' ? req.params.vin : '';
        const modelYear = typeof req.query.year === 'string' ? req.query.year : undefined;
        const includeRecalls = req.query.includeRecalls !== '0';
        return res.json(await executeVinLookup(rawVin, modelYear, includeRecalls));
      } catch (err: unknown) {
        if (err instanceof NhtsaUpstreamError) {
          return res.status(err.statusCode).json({ error: err.message, code: 'NHTSA_ERROR' });
        }
        const msg = err instanceof Error ? err.message : 'NHTSA VIN lookup failed.';
        console.error('[NHTSA] VIN decode error:', msg);
        return res.status(502).json({
          error: 'Unable to reach the official NHTSA VIN service right now. Please try again shortly.',
          code: 'NHTSA_UPSTREAM_ERROR',
        });
      }
    }
  );

  app.get(
    '/api/autoelectric/vehicle/decode-vin',
    requireAuthOrTrialSession,
    nhtsaRateGuard,
    async (req: AuthenticatedRequest, res) => {
      try {
        const rawVin = typeof req.query.vin === 'string' ? req.query.vin : '';
        const modelYear = typeof req.query.year === 'string' ? req.query.year : undefined;
        const includeRecalls = req.query.includeRecalls !== '0';
        return res.json(await executeVinLookup(rawVin, modelYear, includeRecalls));
      } catch (err: unknown) {
        if (err instanceof NhtsaUpstreamError) {
          return res.status(err.statusCode).json({ error: err.message, code: 'NHTSA_ERROR' });
        }
        const msg = err instanceof Error ? err.message : 'NHTSA VIN lookup failed.';
        console.error('[NHTSA] VIN decode error:', msg);
        return res.status(502).json({
          error: 'Unable to reach the official NHTSA VIN service right now. Please try again shortly.',
          code: 'NHTSA_UPSTREAM_ERROR',
        });
      }
    }
  );

  const handleVehicleRecallsOrComplaints = async (
    req: AuthenticatedRequest,
    res: express.Response,
    mode: 'ALL' | 'RECALLS_ONLY' | 'COMPLAINTS_ONLY'
  ) => {
    try {
      const make = typeof req.query.make === 'string' ? req.query.make : '';
      const model = typeof req.query.model === 'string' ? req.query.model : '';
      const year = typeof req.query.year === 'string' ? req.query.year : '';

      const recallRes = await fetchNhtsaRecallsAndComplaints(make, model, year);
      const recalls = mode === 'COMPLAINTS_ONLY' ? [] : recallRes.recalls;
      const complaints = mode === 'RECALLS_ONLY' ? [] : recallRes.complaints;
      const payload: NhtsaVehicleLookupResponse = {
        status: 'SUCCESS',
        source: 'NHTSA_OFFICIAL_PUBLIC_API',
        verificationStatus: 'OFFICIAL_GOVERNMENT',
        provenance: buildNhtsaProvenance({
          sourceName: 'NHTSA Official Safety Recalls & ODI Complaints API',
          sourceUrlOrRef: 'https://api.nhtsa.gov/',
          manufacturer: make.trim(),
          applicableVehicle: `${year.trim()} ${make.trim()} ${model.trim()}`.trim(),
          dateRetrieved: recallRes.fetchedAt,
        }),
        regionalNote: NHTSA_US_COVERAGE_NOTE,
        recalls,
        complaints,
        recallCount: recalls.length,
        complaintCount: mode === 'RECALLS_ONLY' ? 0 : recallRes.complaintCount,
        cached: recallRes.cached,
        stale: recallRes.stale,
        staleWarning: recallRes.stale ? NHTSA_STALE_CACHE_WARNING : undefined,
        fetchedAt: recallRes.fetchedAt,
        expiresAt: recallRes.expiresAt,
        timestamp: new Date().toISOString(),
      };
      return res.json(payload);
    } catch (err: unknown) {
      if (err instanceof NhtsaUpstreamError) {
        return res.status(err.statusCode).json({ error: err.message, code: 'NHTSA_ERROR' });
      }
      const msg = err instanceof Error ? err.message : 'NHTSA vehicle safety lookup failed.';
      console.error('[NHTSA] Vehicle safety lookup error:', msg);
      return res.status(502).json({
        error: 'Unable to reach the official NHTSA safety lookup service right now. Please try again shortly.',
        code: 'NHTSA_UPSTREAM_ERROR',
      });
    }
  };

  app.get('/api/autoelectric/recalls', requireAuthOrTrialSession, nhtsaRateGuard, (req, res) =>
    handleVehicleRecallsOrComplaints(req, res, 'ALL')
  );

  app.get('/api/autoelectric/vehicle/recalls', requireAuthOrTrialSession, nhtsaRateGuard, (req, res) =>
    handleVehicleRecallsOrComplaints(req, res, 'RECALLS_ONLY')
  );

  app.get('/api/autoelectric/vehicle/complaints', requireAuthOrTrialSession, nhtsaRateGuard, (req, res) =>
    handleVehicleRecallsOrComplaints(req, res, 'COMPLAINTS_ONLY')
  );

  app.get(
    '/api/autoelectric/vehicle/makes',
    requireAuthOrTrialSession,
    nhtsaRateGuard,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await fetchVehicleMakesAndWmiViaNhtsa({
          wmi: typeof req.query.wmi === 'string' ? req.query.wmi : undefined,
          manufacturer:
            typeof req.query.manufacturer === 'string' ? req.query.manufacturer : undefined,
          make: typeof req.query.make === 'string' ? req.query.make : undefined,
          year: typeof req.query.year === 'string' ? req.query.year : undefined,
        });
        return res.json(result);
      } catch (err: unknown) {
        if (err instanceof NhtsaUpstreamError) {
          return res.status(err.statusCode).json({ error: err.message, code: 'NHTSA_ERROR' });
        }
        const msg = err instanceof Error ? err.message : 'NHTSA vehicle makes lookup failed.';
        console.error('[NHTSA] Vehicle makes lookup error:', msg);
        return res.status(502).json({
          error: 'Unable to reach the official NHTSA vehicle directory right now. Please try again shortly.',
          code: 'NHTSA_UPSTREAM_ERROR',
        });
      }
    }
  );
}
