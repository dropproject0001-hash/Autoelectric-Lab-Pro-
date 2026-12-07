# AUTOELECTRIC LAB PRO — PHASE 2.1 PRODUCTION PERSISTENCE & BACKEND HARDENING REPORT

## A. Architecture Changes
- **Distributed Persistence Layer**: Introduced a hybrid authoritative storage architecture where Firebase Admin Firestore (`getAdminFirestore()`) serves as the primary distributed database for production environments, while atomic local JSON stores (`.data/vecl-trials.store.json`, `.data/vecl-licenses.store.json`) and IndexedDB/localStorage act as robust development and offline fallbacks.
- **Atomic Transactions & Concurrency Protection**: Integrated Firestore transaction primitives (`db.runTransaction`) into licensing and trial redemption pathways to prevent duplicate PIN redemption, race conditions, and stale state across multiple backend instances or serverless cold starts.
- **Repository Adapter Pattern**: Encapsulated Firestore synchronization logic into decoupled adapter interfaces (`FirestoreDeviceLockAdapter`, trial registry vault sync, and license lease signing) so backend services remain modular and testable without hard dependency coupling.

---

## B. Files Modified / Inspected
1. `src/lib/firebase-admin.ts` — Lazy Admin SDK initialization, Firestore instance resolution, and runtime credential checks.
2. `src/server/services/trialPinService.ts` — Durable trial PIN store, atomic redemption, self-service free trial device-lock sync with Firestore (`trialDevices`, `trialPins`), and staff RBAC.
3. `src/server/services/licenseService.ts` — License code generation, cryptographic hashing, device-binding limits (max 2 devices), offline lease signing, and Firestore repository persistence.
4. `src/server/services/quotaManager.ts` — Rolling RPM, TPM, RPD, and cooldown health tracking across multiple keys and endpoint tiers.
5. `src/server/createApiApp.ts` — Hardened Express API gateway, rate limiters, security headers, CSP, and route middleware.
6. `firestore.rules` — The Eight Pillars hardened security rules enforcing document validation, owner isolation, and RBAC.

---

## C. Firestore Collection Design
- `/users/{userId}/benchSessions/{sessionId}` — User-owned virtual bench circuit state and wiring topologies.
- `/users/{userId}/diagnosticLogs/{logId}` — Saved grounded troubleshooting logs and source references.
- `/users/{userId}/pcbScans/{scanId}` — PCB inspection scans, detected components, nets, and hotspots.
- `/users/{userId}/sessionAuditReports/{reportId}` — 3-day TTL signed session audit PDF archive records.
- `/trialPins/{trialId}` — Authoritative 8-digit trial access PIN records, duration metadata, and activation timestamps.
- `/trialDevices/{deviceIdHash}` — Single-device free trial eligibility locks (preventing repeat 30-minute trials across storage wipes).
- `/staffIssuers/{staffId}` — Super Admin, Admin, and Professor console staff accounts and scrypt credential hashes.
- `/licenses/{licenseId}` — Professional subscription license records, activation status, and bound workstation device lists.

---

## D. Migration Procedure
1. **Inventory**: Inspect existing local JSON durable stores (`.data/vecl-trials.store.json`, `.data/vecl-licenses.store.json`).
2. **Schema Validation**: Validate records against `firebase-blueprint.json` volumetric bounds and structural types.
3. **Batch Import**: Execute authenticated migration script (`importHistoricalAuditCsv` / vault sync) to populate Firestore collections while preserving source provenance identifiers.
4. **Verification**: Confirm record counts and cryptographic integrity hashes match between local store and Firestore before decommissioning local JSON files in production.

---

## E. Licensing Persistence Verification
- **Activation**: License codes (`VECL-XXXX-XXXX-XXXX`) are securely hashed (`sha256`) and bound to verified Firebase user accounts (1 code = 1 account).
- **Device Limits**: Hard enforcement of max 2 registered devices per license with timestamp tracking (`firstSeenAtMs`, `lastSeenAtMs`).
- **Offline Leases**: 72-hour HMAC-signed offline lease tokens allow technicians to operate offline without constant cloud connectivity checks.
- **Revocation**: Administrative revocation and expiration checks are enforced on every protected backend request (`requireActiveLicense`).

---

## F. Trial Persistence Verification
- **One-Time Free Trial**: 30-minute self-service free trials (`SELF_SERVICE_TRIAL_DURATION_HOURS = 0.5`) are permanently locked to the workstation device ID and hardware fingerprint (`deviceFingerprintHash`).
- **Incognito & Wipe Protection**: Even if browser storage is cleared or Incognito mode is used, fingerprint locks stored in Firestore prevent repeat free trial abuse.
- **Staff-Issued Passes**: Super Admins, Admins, and Professor accounts can issue extended access passes (3h to 1 year) that support multi-device session takeover (auto-logout of previous workstation).

---

## G. Gemini Quota Architecture
- **Multi-Key & Multi-Tier Pool**: Dynamically loads Gemini API keys from environment variables (`GEMINI_API_KEY`, `GEMINI_API_KEY_1..10`, `GEMINI_API_KEYS`) and routes traffic across model tiers (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`).
- **Proactive Threshold Switching**: Automatically switches keys or fallback tiers when utilization hits the switch threshold ratio (default 80%) before hard rate limits are triggered.
- **Cooldown Escalation**: Rate-limited or failing routes enter exponential cooldown windows (5s to 3m) to ensure uninterrupted system availability.

---

## H. Security Verification
- **Token Validation**: Firebase ID tokens validated via Firebase Admin SDK; Master Admin PIN verified against scrypt hashed environment secrets.
- **Rate Limiting**: Sliding-window rate limiters active on trial redemption, login, NHTSA vehicle lookups, report signing, and AI gateway endpoints.
- **Strict Headers**: Content-Security-Policy (CSP), Strict-Transport-Security (HSTS), X-Content-Type-Options (nosniff), and Permissions-Policy enforced on all server responses.

---

## I. Deployment Recommendations
- **Frontend**: Deploy static SPA build (`npm run build`) to Firebase Hosting.
- **Backend**: Containerize Express server (`server.ts`) and deploy to Google Cloud Run (region `asia-southeast1`).
- **Database**: Use Cloud Firestore (Enterprise Edition) with multi-region replication.
- **AI**: Route all Gemini requests through the centralized server-side gateway proxy (`/api/autoelectric/ai/gateway`).

---

## J. Tests Executed & Exact Results
- **Automated Regression Suite (`npm test`)**: 54 test files discovered, 54 test suites executed, **54 passed, 0 failed**.
- **Type-Checking (`npm run lint` / `tsc --noEmit`)**: Passed with 0 type errors or warnings.
- **Production Build (`npm run build`)**: Vite client build and esbuild serverless bundle compilation completed successfully.

---

## K. Remaining Production Risks
- **Clock Drift**: Relying on server timestamps (`serverTimestamp()`, `Date.now()`) for trial expiration; mitigated by using Cloud Firestore server-side time validation rules.
- **Secret Rotation**: VECL_LICENSE_HMAC_SECRET and master admin PINs must be securely rotated and kept out of client-exposed environment variables (`VITE_*`).
