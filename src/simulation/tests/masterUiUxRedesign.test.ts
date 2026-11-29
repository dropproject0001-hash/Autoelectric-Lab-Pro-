/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP_RAMTI_CREST_SRC } from '../../constants/branding';
import { SUBSCRIPTION_PLAN_TIERS } from '../../constants/subscriptionPlans';
import { resolveDynamicVehicleEcuConfiguration } from '../../services/vehicleConfigEngine';
import { resolveAcademyPermissionsClientFallback } from '../../services/academyRbacService';
import { UNIVERSAL_BRAND_KEY } from '../../utils/vehicleEcuRegistry';

console.log('=== MASTER UI/UX REDESIGN & 4-EXPERIENCE VERIFICATION SUITE ===');

const root = process.cwd();

// 1. Official RAMTi Brushed-Metallic Carbon Crest Asset & Design System Tokens (Experience D)
const crestDiskPath = path.join(root, 'public', APP_RAMTI_CREST_SRC.replace(/^\//, ''));
assert.ok(fs.existsSync(crestDiskPath), `Expected RAMTi crest asset at ${crestDiskPath}`);

const cssSrc = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
assert.ok(cssSrc.includes('--aelp-bg-obsidian') && cssSrc.includes('.aelp-luxury-shell'), 'Missing Experience D design tokens');
assert.ok(cssSrc.includes('.aelp-instrument-panel') && cssSrc.includes('.aelp-enter-cta'), 'Missing Experience D instrument surface classes');
console.log('  PASS: 1. Experience D — Design system tokens, alloy surfaces, and RAMTi crest asset verified');

// 2. Experience A — Introduction / Welcome Stage before PIN Authentication
const landingSrc = fs.readFileSync(path.join(root, 'src/components/IntroductionPinLandingPage.tsx'), 'utf8');
assert.ok(
  landingSrc.includes("useState<'WELCOME_INTRO' | 'PIN_GATE'>") &&
    landingSrc.includes('data-testid="welcome-introduction-stage"') &&
    landingSrc.includes('data-testid="enter-laboratory-btn"'),
  'Landing page must render Welcome Introduction stage first with Enter Laboratory CTA transitioning to PIN gate'
);
assert.ok(
  landingSrc.includes('id="pin-verification-gate"') && !landingSrc.includes('localStorage') && !landingSrc.includes('sessionStorage'),
  'PIN authentication gate and zero browser-storage secret policy must remain intact'
);
console.log('  PASS: 2. Experience A — Welcome Introduction stage -> PIN authentication sequence verified');

// 3. Experience B — ECU Bench Lab Digital Dashboard (Dual Volts/Amps + Powertrain, Waveform, History, Idle vs Simulated)
const gaugeConsoleSrc = fs.readFileSync(path.join(root, 'src/components/gauges/LiveGaugeConsole.tsx'), 'utf8');
const dashStripSrc = fs.readFileSync(path.join(root, 'src/components/gauges/BenchDigitalDashboardStrip.tsx'), 'utf8');
const circularGaugeSrc = fs.readFileSync(path.join(root, 'src/components/gauges/CircularInstrumentGauge.tsx'), 'utf8');

assert.ok(
  gaugeConsoleSrc.includes('BENCH_ELECTRICAL') &&
    gaugeConsoleSrc.includes('Bench Supply Voltage Gauge') &&
    gaugeConsoleSrc.includes('Bench Load Current Gauge'),
  'LiveGaugeConsole must expose dual circular Bench Supply Voltage and Bench Load Current gauges'
);
assert.ok(circularGaugeSrc.includes('decimals'), 'CircularInstrumentGauge must support precision decimal formatting');
assert.ok(
  dashStripSrc.includes('SIMULATED') &&
    dashStripSrc.includes('IDLE') &&
    dashStripSrc.includes('Measurement History') &&
    dashStripSrc.includes('Signal Monitor'),
  'BenchDigitalDashboardStrip must render honest SIMULATED/IDLE states, Signal Monitor waveform, and Measurement History'
);
console.log('  PASS: 3. Experience B — ECU Bench Lab Digital Dashboard dual gauges, waveform & measurement history verified');

// 4. Experience C — Interactive 3D Bench Twin Guide (8-Point Component Inspection + Zoom/Focus/Orbit Controls)
const twinSrc = fs.readFileSync(path.join(root, 'src/components/ThreeBenchTwin.tsx'), 'utf8');
const twinGuideSrc = fs.readFileSync(path.join(root, 'src/components/three/ThreeBenchTwinGuidePanel.tsx'), 'utf8');
const sceneMgrSrc = fs.readFileSync(path.join(root, 'src/components/three/BenchSceneManager.ts'), 'utf8');

assert.ok(twinSrc.includes('ThreeBenchTwinGuidePanel'), 'ThreeBenchTwin must mount ThreeBenchTwinGuidePanel');
assert.ok(
  sceneMgrSrc.includes('public stepZoom(') && sceneMgrSrc.includes('public focusPinById('),
  'BenchSceneManager must expose stepZoom and focusPinById camera controls'
);
assert.ok(
  twinGuideSrc.includes('Function:') &&
    twinGuideSrc.includes('Technical &amp; Live State') &&
    twinGuideSrc.includes('Verified Pinout &amp; Harness Connections') &&
    twinGuideSrc.includes('Guided Test &amp; Expected Reference') &&
    twinGuideSrc.includes('Troubleshooting Guidance') &&
    twinGuideSrc.includes('Ask Unified AI'),
  'ThreeBenchTwinGuidePanel must render all 8 required component inspection sections and AI integration'
);
console.log('  PASS: 4. Experience C — Interactive 3D Bench Twin 8-section guide & zoom/focus controls verified');

// 5. Subscription Pricing Tiers (Starts at PHP 2,000 / Month)
assert.ok(SUBSCRIPTION_PLAN_TIERS.length >= 4, 'Expected 4 subscription plan tiers');
assert.equal(SUBSCRIPTION_PLAN_TIERS[0].id, 'SHOP_30D');
assert.equal(SUBSCRIPTION_PLAN_TIERS[0].amountPhp, 2000, 'Starting monthly subscription must be PHP 2,000');
assert.equal(SUBSCRIPTION_PLAN_TIERS[0].priceLabel, 'PHP 2,000 / Month');
for (let i = 1; i < SUBSCRIPTION_PLAN_TIERS.length; i++) {
  assert.ok(
    SUBSCRIPTION_PLAN_TIERS[i].effectiveMonthlyPhp <= SUBSCRIPTION_PLAN_TIERS[i - 1].effectiveMonthlyPhp,
    'Longer subscription commitments must have equal or lower effective monthly rate'
  );
}
const pricingModalSrc = fs.readFileSync(path.join(root, 'src/components/billing/SubscriptionPricingModal.tsx'), 'utf8');
assert.ok(!pricingModalSrc.includes('PHP 499'), 'Old PHP 499 price label must be removed');
console.log('  PASS: 5. Subscription pricing plans verified (starts at PHP 2,000 / Month across 4 tiers)');

// 6. Cinematic Splash Screen, Welcome Audio Fallback, Skip Intro & Voice-Assisted PIN Security
assert.ok(
  landingSrc.includes('data-testid="play-welcome-audio-btn"') &&
    landingSrc.includes('data-testid="skip-introduction-btn"') &&
    landingSrc.includes('data-testid="toggle-show-technician-pin-btn"') &&
    landingSrc.includes('speakSafeLandingPrompt') &&
    landingSrc.includes('pinCooldownRemainingSec'),
  'Splash screen must include Welcome Audio fallback, Skip Intro, Show/Hide PIN, safe voice prompts, and failed-attempt cooldown'
);
console.log('  PASS: 6. Splash welcome audio fallback, Skip Intro, Show/Hide PIN & voice-assisted cooldown verified');

// 7. Dynamic 10-Field Vehicle & ECU Configuration Engine (Zero Fabrication)
const uniSpec = resolveDynamicVehicleEcuConfiguration(UNIVERSAL_BRAND_KEY, 'Generic 16-Pin Bench', null);
assert.equal(uniSpec.verificationBadge, 'UNIVERSAL_SIMULATION_STD');
assert.equal(uniSpec.totalMappedPinouts, 16);

const toyotaSpec = resolveDynamicVehicleEcuConfiguration('toyota', 'Hilux / Fortuner (1GD-FTV 2.8L)', 'toyota-denso-175822');
assert.ok(toyotaSpec.manufacturer.toLowerCase().includes('toyota'));
assert.ok(toyotaSpec.ecuManufacturer.toLowerCase().includes('denso'));
assert.equal(toyotaSpec.engineDisplacement, '2.8L');
assert.ok(toyotaSpec.totalMappedPinouts > 0);
console.log('  PASS: 7. Dynamic 10-field Vehicle & ECU Configuration Engine verified across Universal & OEM profiles');

// 8. Role-Based Access Control (Academy Bench Client + Server Enforcement)
const adminPerms = resolveAcademyPermissionsClientFallback({
  isMasterAdminOrOwner: true,
  isAdminUnlocked: true,
  isSignedInWithGoogle: false,
  accessMode: 'ADMIN',
});
assert.equal(adminPerms.role, 'ADMINISTRATOR');
assert.equal(adminPerms.canManageUsersAndPins, true);
assert.equal(adminPerms.canUseInstructorQrVerifier, true);

const instructorPerms = resolveAcademyPermissionsClientFallback({
  isMasterAdminOrOwner: false,
  isAdminUnlocked: false,
  isSignedInWithGoogle: true,
  accessMode: 'TRIAL_ACTIVE',
  trialDurationHours: 720,
});
assert.equal(instructorPerms.role, 'INSTRUCTOR');
assert.equal(instructorPerms.canUseInstructorQrVerifier, true);
assert.equal(instructorPerms.canManageUsersAndPins, false);

const techPerms = resolveAcademyPermissionsClientFallback({
  isMasterAdminOrOwner: false,
  isAdminUnlocked: false,
  isSignedInWithGoogle: false,
  accessMode: 'TRIAL_ACTIVE',
  trialDurationHours: 6,
});
assert.equal(techPerms.role, 'TECHNICIAN');
assert.equal(techPerms.canAccessProtectedRepairGuides, true);
assert.equal(techPerms.canUseInstructorQrVerifier, false);

const studentPerms = resolveAcademyPermissionsClientFallback({
  isMasterAdminOrOwner: false,
  isAdminUnlocked: false,
  isSignedInWithGoogle: false,
  accessMode: 'TRIAL_ACTIVE',
  trialDurationHours: 3,
});
assert.equal(studentPerms.role, 'STUDENT_TRAINEE');
assert.equal(studentPerms.canAccessProtectedRepairGuides, false);
assert.equal(studentPerms.canUseInstructorQrVerifier, false);

const serverApiSrc = fs.readFileSync(path.join(root, 'src/server/createApiApp.ts'), 'utf8');
assert.ok(
  serverApiSrc.includes("'/api/autoelectric/academy/access-profile'") &&
    serverApiSrc.includes('requireAuthOrTrialSession'),
  'Backend must enforce Academy RBAC profile via authenticated /api/autoelectric/academy/access-profile endpoint'
);
console.log('  PASS: 8. Academy Bench 4-tier RBAC (Admin/Instructor/Technician/Student) & backend route guard verified');

// 9. One-Connected-System Hub, 3D Simulation Transparency & Contextual Sliding AI Drawer
const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const aiDrawerSrc = fs.readFileSync(path.join(root, 'src/components/ai/UnifiedAiAssistantDrawer.tsx'), 'utf8');
assert.ok(appSrc.includes('<BenchLaboratoryStatusBar'), 'App.tsx must mount BenchLaboratoryStatusBar workstation hub');
assert.ok(
  twinGuideSrc.includes('data-testid="twin-simulation-transparency-strip"'),
  '3D Digital Twin guide must distinguish Simulated MNA, Verified Spec, and Virtual-Only Hardware'
);
assert.ok(
  aiDrawerSrc.includes('data-testid="ai-drawer-vehicle-ecu-context"'),
  'Sliding AI Assistant Drawer must display active Vehicle, ECU, and Lab Module context'
);
console.log('  PASS: 9. Connected Workstation Status Bar, 3-way simulation transparency & contextual AI drawer verified');
console.log('=== ALL MASTER UI/UX REDESIGN CHECKS PASSED ===\n');
