Autoelectric Lab Pro
Automotive Electrical Engineering Workstation · ECU Bench Simulation · MNA Circuit Analysis · OEM Knowledge · AI-Assisted Diagnostics
Autoelectric Lab Pro is a full-stack automotive electrical engineering and diagnostic workstation. The repository combines a React/TypeScript laboratory interface, a deterministic electrical simulation engine, automotive reference-data retrieval, ECU and PCB diagnostic tools, oscilloscope analysis, voice-assisted workflows, cloud AI services, browser-based local AI, Firebase authentication and persistence, and offline-capable application features.
The platform is intended for automotive electrical technicians, ECU/electronics specialists, students, instructors, and technical training environments.
Engineering principle: calculations must come from the simulation engine; reference specifications must come from applicable source data; measurements must come from actual samples or user-provided readings; AI may interpret evidence but must not invent it.
Contents
Project at a glance
Capabilities
Architecture
Automotive knowledge and data
AI intelligence and grounding
Circuit simulation and bench safety
ECU, PCB, oscilloscope and voice tools
Authentication, licensing and persistence
Technology stack
Repository layout
Requirements
Installation and local development
Environment configuration
Commands
Testing and release checks
Deployment notes
Security
Engineering limitations and safety notice
Project status
License
Project at a glance
Area
Repository implementation
Frontend
React 19, TypeScript, Vite
Styling and interaction
Tailwind CSS 4, Motion, Lucide React
3D / visualization
Three.js, D3.js, Recharts
Backend
Node.js 22, Express 5
AI SDK
Google GenAI SDK (@google/genai)
Cloud AI
Gemini through backend services
Local AI
MLC Web-LLM in the browser
Authentication
Firebase Authentication
Server identity and database access
Firebase Admin SDK
Database
Cloud Firestore
Offline data
Browser storage and offline mutation queue
Real-time voice
WebSocket service
Testing
TypeScript test suites executed with tsx
PWA
Vite PWA plugin and service worker
Capabilities
1. Virtual automotive electrical laboratory
The workstation provides a virtual bench environment for working with electrical components, wiring, power supplies, grounds, relays, fuses, circuit connections, and fault scenarios.
Repository areas include:
src/components/
src/types/ecu.ts
src/simulation/
src/services/benchStorageService.ts
The UI includes bench controls, component libraries, wiring canvas, diagnostic panels, vehicle-emulator and telemetry views, and 3D bench components.
2. Electrical circuit simulation
The simulation layer includes Modified Nodal Analysis (MNA) and circuit-network logic.
Important modules:
src/simulation/engine/MatrixSolver.ts
src/simulation/electrical/CircuitNetwork.ts
src/simulation/ecu/BenchCircuitSolver.ts
src/simulation/faults/FaultManager.ts
The implementation is designed to calculate circuit quantities such as node voltages and branch currents and to expose solver status and warnings. Fault and topology handling are part of the simulation workflow.
AI explanations must not replace the solver's numerical results.
3. Wiring and harness diagnostics
The repository includes wiring/CAD and harness-oriented modules, including:
src/components/WiringCanvas.tsx
src/components/harness/
src/simulation/telemetry/harnessDiagnostics.ts
src/simulation/telemetry/efiHarnessStandard.ts
src/simulation/telemetry/emsDigitalTwinSync.ts
4. ECU diagnostic workflows
ECU-oriented UI and knowledge modules include:
src/components/ECUDiagnosticView.tsx
src/components/EcuConnectorPinouts.tsx
src/components/EcuRepairKnowledgeBase.tsx
src/services/diagnosticEvidenceSystem.ts
src/services/automotiveKnowledgeService.ts
The system supports vehicle- and symptom-oriented diagnostic workflows where relevant reference data is available.
5. PCB inspection and component knowledge
PCB-related modules include:
src/components/SchematicPcbScanner.tsx
src/components/pcb/
src/services/pcbImageAnalysisService.ts
src/services/ecuPcbComponentKnowledgeService.ts
src/simulation/pcb/PcbDiagnosticEngine.ts
Visual observations must remain distinct from confirmed electrical faults. Image analysis alone does not prove that a component is electrically defective.
6. Oscilloscope and waveform analysis
Oscilloscope components and services include:
src/components/Oscilloscope.tsx
src/components/D3OscilloscopeView.tsx
src/components/PinWaveformOscilloscope.tsx
src/services/oscilloscopeWaveformKnowledgeService.ts
src/simulation/signals/
Waveform analysis may include frequency, amplitude, period, duty cycle, signal stability, noise, distortion, and pulse behavior when the underlying samples or validated measurements are available.
7. Voice and hands-free interaction
Voice-related modules include:
src/components/FloatingLabNavigator.tsx
src/components/VoiceMacroLibrary.tsx
src/components/ai/HandsFreeVoiceCoach.tsx
src/services/offlineVoiceService.ts
src/services/geminiLiveVoiceClient.ts
src/server/services/geminiLiveVoiceServer.ts
src/services/ai/localVoiceBrain.ts
The repository includes English/Taglish-oriented voice intent and session-memory workflows. Browser speech-recognition availability depends on the browser and operating system. Local text-command paths and cloud voice paths have different runtime requirements.
Architecture
At a high level, the application is organized into the following layers:
React / TypeScript Workstation
          |
          +-- Virtual Bench and Wiring UI
          +-- ECU / PCB / Oscilloscope UI
          +-- Voice and Diagnostic Assistant
          +-- Local AI Runtime (browser)
          |
          v
Application Services
          |
          +-- Automotive Knowledge Retrieval
          +-- Bench Session Storage / Offline Queue
          +-- Diagnostic Evidence and Reports
          +-- AI Orchestration and Context
          |
          v
Express Backend
          |
          +-- Authentication Middleware
          +-- Gemini Gateway / Router
          +-- Quota and Request Policy
          +-- Licensing / Trial Services
          +-- Gemini Live Voice WebSocket
          +-- Image Analysis Providers
          |
          +-------------------+
          |                   |
          v                   v
   Firebase / Firestore   Google Gemini
This is a conceptual map, not a guarantee that every operation follows a single synchronous request path. Consult the implementation files for the exact flow of a particular feature.
Frontend and backend entry points
src/main.tsx — frontend bootstrap.
src/App.tsx — application root.
server.ts — Express/Vite development and server entry point.
src/server/createApiApp.ts — API application construction.
src/server/vercelHandler.ts — serverless handler bundled to api/_bundle.mjs.
api/index.mjs and api/_bundle.mjs — API deployment artifacts/configuration.
AI service organization
The repository currently contains related but distinct gateway/orchestration modules. In particular:
src/server/services/geminiFreeTierGateway.ts
src/server/services/geminiFreeTierRouter.ts
src/server/services/quotaManager.ts
src/services/ai/unifiedAiOrchestrator.ts
src/services/ai/aiRouter.ts
src/server/services/aiContextBridge.ts
Do not assume these files are interchangeable. The gateway, model router, quota manager, and client-side orchestrator have different responsibilities. Review their imports and callers before changing or consolidating them.
Automotive knowledge and data
The repository includes multiple structured automotive datasets and services.
Core compiled OEM knowledge
src/data/unifiedOemCompiledKnowledge.json
src/services/automotiveKnowledgeService.ts
The automotive knowledge service builds and searches a catalog that combines seed records and supported imported/compiled references.
StartMyCar dataset
src/data/startmycar/startmycarCatalog.json
src/data/startmycar/
src/services/startMyCarKnowledgeService.ts
scripts/ingestion/ (ingestion scripts, where present)
The repository includes vehicle records for Toyota, Ford, Nissan, Honda, Isuzu, and Suzuki. The ingestion report in STARTMYCAR_INGESTION_REPORT.md describes 14 profiles and 1,790 mapped cavities. Those are report figures and should be re-counted from the current dataset before being used as a live inventory guarantee.
Fuse-Box.info dataset
src/data/fuseboxinfo/fuseboxinfoCatalog.json
src/data/fuseboxinfo/
src/services/fuseBoxInfoKnowledgeService.ts
FUSEBOXINFO_INGESTION_REPORT.md
The ingestion report describes 17 vehicle profiles, 60 power-distribution compartments, and 2,464 mapped cavities. It also describes cross-checking against StartMyCar data. These are report figures, not a substitute for checking each vehicle record's source, year, variant, and verification metadata.
Philippine troubleshooting scenarios
src/data/phTroubleScenarios520.json
src/data/phTroubleScenarios520.ts
src/data/phTroubleScenariosBatch2_520.json
src/data/phTroubleScenariosBatch3_520.json
src/data/phTroubleScenariosBatch4_520.json
The repository includes Philippine-oriented troubleshooting scenario content. Verify individual entries and their source metadata before treating a scenario as an OEM specification.
ECU PCB component catalog
src/data/pcb/ecuPcbComponentsCatalog.json
src/services/ecuPcbComponentKnowledgeService.ts
Additional knowledge sources
The repository also includes:
src/data/archiveorg/toyota/
src/services/archiveOrgToyotaKnowledgeService.ts
src/data/oscilloscope/oemOscilloscopeWaveformsCatalog.json
src/data/obdb/
src/data/obdb/ATTRIBUTION.md
src/services/phOemBracketKnowledgeService.ts
src/services/nhtsaClientService.ts
Knowledge integrity rules
For vehicle-specific data, check:
Manufacturer and model.
Model year and generation.
Engine/trim applicability.
ECU or module identity.
Connector and pin identity.
Source URL or source record.
Verification status.
Whether the value is an OEM reference, community record, simulation value, or hypothesis.
Never infer that a pinout or fuse assignment for one vehicle variant applies to another without evidence. When a source is missing or applicability is unclear, disclose the limitation.
AI intelligence and grounding
Cloud Gemini gateway
Backend AI modules include:
src/server/services/geminiFreeTierGateway.ts
src/server/services/geminiFreeTierRouter.ts
src/server/services/quotaManager.ts
src/server/services/geminiErrorClassifier.ts
src/server/services/secretsPolicy.ts
src/services/ai/privacyFilter.ts
The gateway source documents a free-tier policy, model allowlisting, privacy scrubbing, quota handling, and a single-primary-key policy. Actual model eligibility and quota availability can change and must be checked against current provider terms. Do not configure key rotation or multiple projects to evade provider quotas or billing rules.
AI context bridge
src/server/services/aiContextBridge.ts
The context bridge defines provenance-aware diagnostic context. Its provenance categories include:
Category
Meaning
CALCULATED
Value produced by an engineering calculation/solver
SIMULATED
State or observation produced by the virtual laboratory
USER_MEASURED
Reading explicitly entered by the user or obtained from a measurement source
OEM_REFERENCE
Retrieved automotive reference information
AI_HYPOTHESIS
AI-proposed interpretation or possible cause
UNKNOWN
Missing, unsupported, or unavailable information
A provenance label is useful only when the value is actually connected to the stated source. Verify the runtime caller and data flow, not just the type definitions.
Local Web-LLM
src/services/ai/localWebLlmService.ts
Dependency: @mlc-ai/web-llm
The local AI service is browser-based and has device/model capability handling. Model downloads may be large and require user consent, browser storage, supported WebGPU capabilities, and sufficient device memory. If local inference cannot initialize, the implementation describes fallback states including explanatory/database-only behavior. Local AI is not equivalent to cloud Gemini and may have reduced reasoning or retrieval capabilities.
AI response integrity
Diagnostic output should clearly distinguish:
Calculated solver values.
Simulated states.
User measurements.
OEM references.
AI hypotheses.
Unknown information.
AI should recommend a next measurement when evidence is insufficient rather than inventing a pin assignment, expected voltage, waveform, or fault confirmation.
Circuit simulation and bench safety
Important simulation and safety modules include:
src/simulation/engine/MatrixSolver.ts
src/simulation/ecu/BenchCircuitSolver.ts
src/simulation/electrical/CircuitNetwork.ts
src/simulation/faults/FaultManager.ts
src/services/benchHardwareAbstractionLayer.ts
src/services/benchActionAuthorizationSystem.ts
src/services/automotiveSafetyGuard.ts (if present in the checked-out revision)
The project includes safety-oriented interlocks described in its implementation and diagnostic documentation. Examples include restrictions around applying excessive voltage to 5V reference circuits, selecting resistance/continuity/diode modes while a simulated supply is energized, and requiring confirmation for state-changing voice actions.
Do not treat a software interlock as a certified physical protection circuit. Any physical ECU or vehicle connection requires separately engineered hardware protection, isolation, current limiting, correct test equipment, and verified wiring.
Authentication, licensing and persistence
Firebase configuration
Repository configuration files include:
firebase.json
.firebaserc
firebase-applet-config.example.json
firestore.rules
firestore.indexes.json
src/lib/firebase.ts
src/lib/firebase-admin.ts
The checked-in .firebaserc selects project ID gen-lang-client-0822907731.
The checked-in firebase.json configures Firestore database ID:
ai-studio-autoelectriclabp-25d98605-c678-411c-adce-09263788ae82
Configuration warning: deployment_guide.md in this archive references a different Firestore database ID (ai-studio-virtualeculaboem-a394a24c-3180-4bd9-8d2e-ad856ade7828). Do not deploy based on the stale/conflicting identifier. Confirm the intended Firebase project and database with the project owner, then align firebase.json, applet configuration, environment variables, deployment scripts, and documentation before deploying rules or data.
Authentication and server authorization
src/server/services/firebaseAuthMiddleware.ts
src/server/services/adminMasterPinService.ts
src/lib/firebase-admin.ts
Sensitive operations must be authorized on the backend. Firestore Admin SDK calls bypass Firestore client security rules, so backend route authorization remains essential.
Trial and licensing
src/server/services/trialPinService.ts
src/server/services/licenseService.ts
src/server/services/offlineLicenseCrypto.ts
src/server/services/trialPinCrypto.ts
src/services/billing/
src/services/trialFirestoreSyncService.ts
The repository includes trial PIN and offline-license cryptographic workflows. Review production persistence configuration and deployment storage semantics before relying on local filesystem state for licensing, revocation, or quota authority in a horizontally scaled environment.
Bench session and offline sync
src/services/benchStorageService.ts
src/services/offlineSyncQueue.ts
src/services/connectionHealthClient.ts
src/server/services/connectionHealthService.ts
The client storage layer includes offline mutation records, retry state, synchronization status, and local cached documents. Offline operation is feature-dependent: cloud authentication, Gemini calls, and Firestore synchronization require network access.
Technology stack
The checked-in package.json declares the following main dependencies:
Technology
Purpose
React 19 / React DOM
User interface
TypeScript
Application language and type checking
Vite
Development server and frontend build
Tailwind CSS 4
Styling
@tailwindcss/vite
Tailwind/Vite integration
Express 5
Backend HTTP API
@google/genai
Google GenAI SDK
@mlc-ai/web-llm
Browser-based local inference
firebase
Firebase client SDK
firebase-admin
Server-side Firebase administration
Three.js
3D visualization
D3.js
Data and waveform visualization
Recharts
Charts
Motion
UI animation
Lucide React
Icons
MiniSearch
Local search indexing
ws
WebSocket server support
jsPDF
PDF generation
tsx
TypeScript execution for scripts/tests
esbuild
API bundle generation
Vite PWA plugin
Progressive Web App integration
See package.json and package-lock.json for the exact versions.
Repository layout
Autoelectric-Lab-Pro/
├── api/
│   ├── index.mjs
│   └── _bundle.mjs
├── public/
│   ├── assets/
│   ├── manifest.json
│   ├── manifest.webmanifest
│   ├── offline.html
│   └── PWA icons
├── scripts/
│   ├── deploy/
│   ├── ingestion/
│   ├── preflight-release-check.mjs
│   ├── standardize-firebase-config.mjs
│   └── verify-firestore-rules.mjs
├── src/
│   ├── components/
│   │   ├── academy/
│   │   ├── admin/
│   │   ├── ai/
│   │   ├── billing/
│   │   ├── gauges/
│   │   ├── harness/
│   │   ├── help/
│   │   ├── pcb/
│   │   └── three/
│   ├── constants/
│   ├── context/
│   ├── data/
│   │   ├── archiveorg/
│   │   ├── fuseboxinfo/
│   │   ├── obdb/
│   │   ├── oscilloscope/
│   │   ├── pcb/
│   │   ├── startmycar/
│   │   ├── unifiedOemCompiledKnowledge.json
│   │   └── phTroubleScenarios*.json
│   ├── db/
│   ├── hooks/
│   ├── lib/
│   ├── middleware/
│   ├── server/
│   │   └── services/
│   ├── services/
│   │   ├── ai/
│   │   ├── billing/
│   │   └── pcb/
│   ├── simulation/
│   │   ├── components/
│   │   ├── diagnostics/
│   │   ├── ecu/
│   │   ├── electrical/
│   │   ├── engine/
│   │   ├── faults/
│   │   ├── pcb/
│   │   ├── signals/
│   │   ├── telemetry/
│   │   └── tests/
│   ├── types/
│   ├── utils/
│   └── workers/
├── docs/
├── .env.example
├── .firebaserc
├── firebase.json
├── firestore.indexes.json
├── firestore.rules
├── package.json
├── package-lock.json
├── server.ts
├── tsconfig.json
└── vite.config.ts
This is a functional overview, not an exhaustive file listing.
Requirements
Node.js 22.x (declared in package.json).
npm compatible with the lockfile.
Git for source control.
A modern browser for the React application.
Firebase project and configured Firestore database for cloud authentication/persistence.
Server-side Gemini API key for cloud AI features.
WebGPU-capable browser/device and sufficient memory for supported local Web-LLM profiles.
Google Cloud/Firebase/Vercel CLI tools only when using the corresponding deployment workflow.
Installation and local development
1. Clone the repository
git clone https://github.com/dropproject0001-hash/Autoelectric-Lab-Pro-.git
cd Autoelectric-Lab-Pro-
2. Install dependencies
npm ci
Use npm ci for a reproducible install from the committed lockfile. If the lockfile and package.json are inconsistent, resolve that mismatch deliberately rather than deleting the lockfile as a workaround.
3. Create local environment configuration
cp .env.example .env
On Windows PowerShell:
Copy-Item .env.example .env
Fill only the values required for the features being tested. Never commit .env or production secrets.
4. Configure Firebase
Confirm the intended Firebase project ID.
Confirm the intended named Firestore database ID.
Configure Firebase Authentication providers.
Configure Firestore rules and indexes.
Provide the client Firebase configuration using the supported applet configuration or VITE_FIREBASE_* environment variables.
Configure server-side Firebase Admin credentials using the deployment environment's supported Google credentials mechanism.
Confirm that client and server resolve to the same intended project/database.
Do not copy the conflicting database ID from deployment_guide.md without first reconciling it with firebase.json and the project owner.
5. Configure Gemini
Set GEMINI_API_KEY as a server-side secret. Do not prefix it with VITE_, embed it in client code, or commit it.
6. Start the development server
npm run dev
The dev script runs tsx server.ts. The server's actual port is controlled by PORT and the server implementation; the .env.example does not currently define a default PORT value.
Environment configuration
.env.example is the source of truth for the variables currently documented in the repository. Some values are optional and feature-specific.
Variable
Purpose / notes
APP_URL
Public application origin used by server features
AI_VISION_TIMEOUT_MS
Image-analysis timeout configuration
GEMINI_API_KEY
Server-side Gemini credential; keep secret
GEMINI_MODEL
Configured Gemini model; example defaults to gemini-3.5-flash-lite
GEMINI_SEARCH_MODEL
Optional search model configuration
IMAGE_ANALYSIS_PROVIDER
Image-analysis provider selector; example is manual
NHTSA_CACHE_TTL_MS
NHTSA response cache duration
NHTSA_REQUEST_TIMEOUT_MS
NHTSA request timeout
VECL_ADMIN_MASTER_PIN
Server-side master administrator PIN
VECL_ADMIN_UIDS
Comma-separated authorized Firebase administrator UIDs
VECL_ALLOW_FIRST_RUN_ADMIN_SETUP
Controls first-run admin setup; example is false
VECL_ALLOW_STATELESS_TRIAL_PIN_REHYDRATION
Controls stateless trial PIN rehydration; example is false
VECL_DATA_DIR
Server data directory for supported persistent local state
VECL_LICENSE_HMAC_SECRET
HMAC secret; strict production requires a strong secret
AELP_LICENSE_SIGNING_PRIVATE_KEY_JWK
ECDSA P-256 license-signing private JWK
VECL_STRICT_PRODUCTION_SECRETS
Enables strict production secret checks; example is true
VITE_FIREBASE_API_KEY
Firebase client API key
VITE_FIREBASE_APP_ID
Firebase client app ID
VITE_FIREBASE_AUTH_DOMAIN
Firebase auth domain
VITE_FIREBASE_DATABASE_ID
Named Firestore database ID
VITE_FIREBASE_MESSAGING_SENDER_ID
Firebase messaging sender ID
VITE_FIREBASE_PROJECT_ID
Firebase project ID
VITE_FIREBASE_STORAGE_BUCKET
Firebase storage bucket
SQL_DB_NAME, SQL_HOST, SQL_PASSWORD, SQL_PORT, SQL_SSL, SQL_USER
Optional SQL-related configuration; configure only if the relevant feature is enabled
The checked-in .env.example intentionally contains blank credentials. Do not paste real secrets into issue trackers, AI prompts, screenshots, or source control.
Commands
The following commands are defined in the checked-in package.json.
Command
Purpose
npm run dev
Start the development server with tsx server.ts
npm run build
Build the Vite frontend, then bundle the serverless API
npm run build:api
Bundle src/server/vercelHandler.ts to api/_bundle.mjs
npm run preview
Preview the Vite production build
npm start
Run tsx server.ts
npm run lint
Run tsc --noEmit
npm test
Run the explicitly listed TypeScript test files sequentially
npm run rules:lint
Lint Firestore rules
npm run rules:verify
Run the Firestore rules/blueprint verification script
npm run rules:deploy
Verify and deploy Firestore rules to the database configured in the command
npm run release:check
Run full release preflight
npm run release:check:quick
Run quick release preflight
npm run firebase:standardize
Standardize Firebase config files
npm run firebase:standardize:check
Check Firebase config standardization
npm run deploy:cli
Run deployment CLI helper
npm run deploy:doctor
Run deployment diagnostics
npm run deploy:fix
Run deployment repair helper
npm run vercel:deploy
Run configured Vercel deployment workflow
npm run firebase:deploy:rules
Run configured Firebase rules deployment workflow
npm run ingest:archiveorg:toyota
Run Toyota Archive.org ingestion script
npm run ingest:oscilloscope:waveforms
Run oscilloscope waveform ingestion script
npm run ingest:pcb:components
Run ECU PCB component ingestion script
Examples:
npm run lint
npm test
npm run build
npm run release:check:quick
Note: npm start currently runs tsx server.ts; it does not run a separately compiled dist/server.js artifact.
Testing and release checks
The test script in package.json explicitly chains the test files under src/simulation/tests/. It does not automatically discover every file matching *.test.ts; a new test file must be added to the script to run under npm test.
The current archive's package.json includes the Phase 3 integration test:
src/simulation/tests/phase3AiIntelligenceIntegration.test.ts
Other test areas represented in the script include:
Circuit engine and solver.
PCB diagnostics and scanner accuracy.
Security and offline behavior.
Automotive integration and knowledge retrieval.
Gauge telemetry and harness/twin behavior.
Connection health and offline synchronization.
Diagnostic PDF/report services.
Voice coach and bilingual workflows.
Calibration and OEM electrical self-checks.
StartMyCar and Fuse-Box.info ingestion.
Oscilloscope waveform ingestion and analysis.
Local AI and Gemini gateway.
Unified AI orchestration and simulation intelligence.
Licensing, trial policy, and admin controls.
Wiring CAD and UI effects.
Phase 3 AI context integration.
Run:
npm test
npm run lint
npm run build
The earlier Phase 3 acceptance report supplied by the project owner reported 55 test files passing, a successful build, and zero TypeScript errors. That report is historical evidence, not a fresh test execution of every later repository revision. Re-run the commands on the exact commit intended for release.
Deployment notes
The repository contains Firebase, Vercel/serverless, and deployment helper configuration.
Relevant files:
firebase.json
.firebaserc
firestore.rules
firestore.indexes.json
vercel.json (if included in the checked-out revision)
deployment_guide.md
scripts/deploy/
scripts/preflight-release-check.mjs
Before deployment
Confirm the target Firebase project and named Firestore database.
Resolve the database ID conflict between firebase.json and deployment_guide.md.
Confirm Firebase Authentication providers and authorized domains.
Review Firestore rules and indexes.
Configure Firebase Admin credentials securely.
Configure Gemini credentials as server-side secrets.
Configure strict production secrets and administrator identities.
Configure durable storage for any state that must survive restarts and scale-out.
Run npm run rules:verify.
Run npm test, npm run lint, and npm run build.
Run npm run release:check.
Verify authentication, licensing, quotas, AI, and data persistence in the deployed environment.
WebSocket voice deployment
The Gemini Live Voice service uses WebSocket-related backend code. Confirm that the chosen hosting platform supports the application's connection lifecycle, authentication, timeout, reconnect, scaling, and session-state requirements. Do not assume that a short-lived serverless request can provide an indefinitely persistent WebSocket session.
Persistence warning
A local directory such as VECL_DATA_DIR is durable only if the hosting platform mounts storage with the required persistence and sharing semantics. Ephemeral instance filesystems are not a shared database and may be lost on redeploy or instance replacement. For multi-instance authoritative state, use an appropriately configured shared durable store and test concurrent operations.
Security
Read SECURITY.md for the repository's security policy.
Key principles:
Verify authentication tokens on the server for sensitive routes.
Enforce administrator authorization on the backend.
Keep API keys and signing secrets out of frontend bundles.
Use Firestore rules for client access control.
Independently authorize Admin SDK-backed server operations.
Apply request validation and rate limits.
Protect trial PIN and license operations.
Restrict and audit administrator operations.
Treat device/browser fingerprinting as a risk signal, not an unforgeable identity.
Do not use multiple API keys/projects to evade provider quota or billing restrictions.
Do not expose private signing keys in source control.
Report suspected vulnerabilities using the process in SECURITY.md.
Engineering limitations and safety notice
Autoelectric Lab Pro is a software-based diagnostic and simulation workstation. It is not a substitute for manufacturer service information, calibrated instruments, physical inspection, or qualified engineering judgment.
Vehicle data must match the exact make, model, year, engine, ECU, and connector variant.
A fuse-box reference is not automatically an ECU pinout.
A visual PCB observation is not proof of an electrical failure.
A simulated voltage/current is not a physical vehicle measurement.
An AI hypothesis is not a confirmed diagnosis.
Physical ECU energizing requires independent electrical protection and validated hardware procedures.
High-voltage circuits and charged capacitors require appropriate training and safety procedures.
Never connect a software simulation directly to a physical vehicle or ECU without a separately engineered and validated hardware interface.
Project status
The repository contains implementation areas for the virtual bench, MNA solver, automotive knowledge, ECU workflows, PCB scanner, oscilloscope, AI services, voice, Firebase, licensing, offline synchronization, and reporting.
The project owner's Phase 3 acceptance report stated that:
55 test files passed.
The Phase 3 AI context integration test was included.
npm run build completed successfully.
npm run lint completed with zero TypeScript errors.
Those results should be revalidated on the current deployment commit. The source archive alone does not prove live Firebase persistence, production Gemini quota behavior, successful local model inference on every device, or production WebSocket reliability.
License
This project is distributed under the MIT License. See LICENSE for the complete terms.
Copyright (c) 2026 RMATi — Ruben Modern Auto-motive-electrical Technology Innovations.
Project identity
Project: Autoelectric Lab Pro
Development identity: RMATi — Ruben Modern Auto-motive-electrical Technology Innovations
Repository: https://github.com/dropproject0001-hash/Autoelectric-Lab-Pro-
Domain: Automotive electrical engineering, ECU bench simulation, and AI-assisted diagnostics
Autoelectric Lab Pro — Where Automotive Electrical Engineering Meets Intelligent Diagnostics.
