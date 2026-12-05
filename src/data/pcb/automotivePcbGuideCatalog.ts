/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

/**
 * Curated, authoritative Automotive PCB Engineering & Reliability Knowledge Corpus
 * distilled from PCBAndAssembly's Automotive PCB Guide:
 *   https://pcbandassembly.com/blog/automotive-pcb-guide/
 *
 * Strictly factual automotive PCB engineering specifications (standards, thermal zones,
 * substrates, heavy copper, HV EV CTI/creepage, ENIG/conformal coating, failure modes,
 * and inspection/reliability testing) used by:
 *   - PCB Scanner Reliability & Health Audit Engine
 *   - Hybrid PCB Scanner AI Voice Coach
 *   - Unified Offline Automotive Knowledge Catalog (MiniSearch)
 *   - Local Knowledge Adoption Engine (Offline AI + WebGPU LLM + Voice)
 *   - Deduplicated Cloud Firestore Knowledge Sync
 */

export type AutomotivePcbGuideCategory =
  | 'STANDARDS_COMPLIANCE'
  | 'THERMAL_SUBSTRATES'
  | 'ARCHITECTURES_HEAVY_COPPER'
  | 'EV_HV_ISOLATION_CTI'
  | 'SURFACE_FINISH_COATING'
  | 'FAILURE_MECHANISMS'
  | 'INSPECTION_RELIABILITY_TEST'
  | 'ECU_APPLICATIONS_BENCHMARKS';

export interface AutomotivePcbGuideRecord {
  id: string;
  sectionSlug: string;
  title: string;
  category: AutomotivePcbGuideCategory;
  sourceUrl: string;
  sourceName: string;
  ingestedAtIso: string;
  applicableStandards: string[];
  operatingTemperatureRange: string;
  summary: string;
  keySpecs: string[];
  diagnosticCheckpoints: string[];
  failureSignatures: string[];
  repairAndBenchGuidance: string[];
  tags: string[];
  voiceSummary: string;
}

export const AUTOMOTIVE_PCB_GUIDE_SOURCE_URL =
  'https://pcbandassembly.com/blog/automotive-pcb-guide/';

export const AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME =
  'PCBAndAssembly — Complete Automotive PCB Engineering Guide';

export const AUTOMOTIVE_PCB_GUIDE_RECORDS: readonly AutomotivePcbGuideRecord[] = [
  {
    id: 'auto-pcb-guide-standards-compliance',
    sectionSlug: 'automotive-pcb-standards-and-compliance',
    title: 'Automotive PCB Standards, IPC-6012FA Class 3/A & Quality Compliance Matrix',
    category: 'STANDARDS_COMPLIANCE',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: [
      'IATF 16949',
      'IPC-6012FA (Class 3 / 3A)',
      'IPC-A-610 Class 3',
      'AEC-Q100 / AEC-Q101 / AEC-Q200',
      'ISO 16750',
      'CISPR 25',
      'ISO 26262 (ASIL A-D)',
      'PPAP',
    ],
    operatingTemperatureRange: '-40°C to +150°C (mission-profile dependent)',
    summary:
      'Automotive ECUs mandate zero-defect manufacturing governed by IATF 16949, IPC-6012FA automotive addendum, IPC-A-610 Class 3 workmanship, AEC-Q component qualification, ISO 16750 environmental stress, CISPR 25 EMC limits, and ISO 26262 functional safety.',
    keySpecs: [
      'IPC-6012 Class 3 / IPC-6012FA requires >= 25 µm (1 mil) average plated through-hole (PTH) copper barrel thickness to survive thermal cycling without barrel cracks.',
      'IATF 16949 & PPAP enforce full lot traceability, SPC process control, and defect prevention across automotive PCB fabrication and assembly.',
      'AEC-Q100 (ICs), AEC-Q101 (discrete semiconductors), and AEC-Q200 (passives) qualify components for extended temperature, humidity, and vibration stress.',
      'ISO 16750 defines electrical load-dump transients, reverse polarity, cranking voltage dips, and thermal/mechanical environmental endurance.',
      'CISPR 25 sets strict radiated and conducted EMI limits to protect in-vehicle RF receivers and ADAS radar from switching-regulator noise.',
      'ISO 26262 mandates ASIL-rated hardware redundancy and fault coverage for safety-critical steering, braking, airbag, and powertrain ECUs.',
    ],
    diagnosticCheckpoints: [
      'Verify replacement ICs, MOSFETs, and passive SMD parts carry AEC-Q100/Q101/Q200 automotive grade ratings before bench rework.',
      'Inspect plated through-holes and power vias for copper barrel integrity (Class 3 minimum >= 25 µm plating; avoid overheating pads during rework).',
      'Check EMI choke, ferrite bead, and TVS protection integrity after load-dump or jump-start events per ISO 16750.',
    ],
    failureSignatures: [
      'Premature field failure when consumer-grade non-AEC-Q capacitors or regulators are installed during ECU repair.',
      'Intermittent open vias or reset faults on power/ground barrels after thermal cycling.',
      'CAN bus bit errors or RF noise complaints when CISPR 25 common-mode chokes are bypassed or damaged.',
    ],
    repairAndBenchGuidance: [
      'Never substitute commercial 85°C electrolytic or MLCC parts into an under-hood ECU rated for 125°C–150°C.',
      'Preserve ground-plane stitching vias and shield cans during hot-air rework to maintain CISPR 25 EMC compliance.',
      'Document board part number, hardware revision, and AEC-Q replacement part numbers in the diagnostic report.',
    ],
    tags: [
      'iatf 16949',
      'ipc-6012',
      'ipc-6012fa',
      'ipc-a-610',
      'class 3',
      'aec-q100',
      'aec-q101',
      'aec-q200',
      'iso 16750',
      'cispr 25',
      'iso 26262',
      'ppap',
      'pth plating',
      'automotive pcb standards',
    ],
    voiceSummary:
      'Automotive ECUs follow IPC-6012FA Class 3 and IATF 16949 standards, requiring at least 25 microns of plated through-hole copper and AEC-Q qualified components so boards survive load dumps, EMI, and 10 to 20 years of thermal cycling.',
  },
  {
    id: 'auto-pcb-guide-thermal-zones-substrates',
    sectionSlug: 'thermal-zones-and-substrate-materials',
    title: 'Automotive Thermal Zones & Substrate Materials (High-Tg FR-4, IMS & Rogers)',
    category: 'THERMAL_SUBSTRATES',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IPC-4101', 'IPC-6012FA', 'ISO 16750-4', 'UL 94 V-0'],
    operatingTemperatureRange: 'Cabin -40°C..+85°C | Under-Hood -40°C..+125°C / +150°C',
    summary:
      'Substrate choice is governed by vehicle thermal zone: cabin modules operate up to +85°C using mid-Tg FR-4, whereas under-hood engine/transmission ECUs face +125°C to +150°C and require High-Tg (Tg >= 170°C, Td >= 340°C) low-CTE laminates, Insulated Metal Substrates (IMS), or ceramic/PTFE (Rogers) for 77 GHz ADAS radar.',
    keySpecs: [
      'Cabin / Interior Zone (-40°C to +85°C): Standard or Mid-Tg FR-4 (Tg 140°C–150°C) used for infotainment, HVAC, instrument clusters, and BCMs.',
      'Under-Hood / Engine Bay Zone (-40°C to +125°C continuous, +150°C peak): Requires High-Tg FR-4 with Tg >= 170°C, decomposition temperature Td >= 340°C, and low Z-axis CTE to protect via barrels.',
      'Insulated Metal Substrate (IMS / Aluminum or Copper Core): Used for high-power LED headlamps, DC-DC converters, and powertrain drivers requiring rapid lateral/vertical heat extraction.',
      'RF / Ceramic / PTFE Laminates (e.g., Rogers RO4350B / RO3003): Low dielectric loss (Df) and stable Dk mandatory for 24 GHz and 77 GHz ADAS millimeter-wave radar PCBs.',
    ],
    diagnosticCheckpoints: [
      'Identify whether the scanned ECU mounts in the passenger cabin (-40°C..+85°C) or engine bay (-40°C..+150°C) before assessing thermal margins.',
      'Inspect around power MOSFETs, LDO regulators, and ignition IGBTs for darkened laminate resin, measling, or heat-sink pad delamination.',
      'On IMS aluminum-core LED/power boards, verify high dielectric breakdown isolation between power traces and the metal core backing.',
    ],
    failureSignatures: [
      'Browned or blistered FR-4 laminate under high-dissipation power drivers indicating localized thermal runaway above Tg.',
      'Intermittent cold-soak or hot-soak no-start caused by Z-axis CTE expansion cracking inner-layer vias.',
      'Degraded radar detection range on ADAS modules caused by moisture ingress shifting substrate dielectric constant.',
    ],
    repairAndBenchGuidance: [
      'Always preheat High-Tg multilayer and IMS boards (120°C–150°C bottom preheat) before hot-air desoldering to prevent pad lifting and delamination.',
      'Restore thermal interface pads or automotive thermal paste between power stages and aluminum ECU housings after bench repair.',
      'Use thermal IR overlay or a real thermal camera under current-limited bench power to catch abnormal heat spots early.',
    ],
    tags: [
      'high-tg',
      'tg 170',
      'td 340',
      'fr-4',
      'ims',
      'aluminum pcb',
      'rogers',
      'ptfe',
      '77 ghz',
      'adas radar',
      'under-hood',
      'cabin thermal zone',
      'cte',
      'delamination',
    ],
    voiceSummary:
      'Cabin modules run from minus 40 to plus 85 degrees Celsius on mid-Tg FR-4, while under-hood ECUs see up to 150 degrees and need High-Tg 170 degree laminates, IMS metal-core boards for high heat, or Rogers substrates for 77 gigahertz ADAS radar.',
  },
  {
    id: 'auto-pcb-guide-architectures-heavy-copper',
    sectionSlug: 'pcb-architectures-rigid-flex-hdi-heavy-copper',
    title: 'Automotive PCB Architectures: Heavy Copper (>= 3 oz), Rigid-Flex & HDI Microvias',
    category: 'ARCHITECTURES_HEAVY_COPPER',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IPC-2152', 'IPC-6012FA', 'IPC-6013 (Rigid-Flex)', 'IPC-2226 (HDI)'],
    operatingTemperatureRange: '-40°C to +150°C (vibration-hardened)',
    summary:
      'Modern vehicles combine Heavy Copper PCBs (3 oz/ft² and above) for high-current power distribution and thermal planes, Rigid-Flex polyimide assemblies to eliminate failure-prone wiring harnesses under vibration, and HDI microvia boards for high-pin-count ADAS and domain-controller BGAs.',
    keySpecs: [
      'Heavy Copper PCBs (>= 3 oz/ft², >= 105 µm copper thickness): Carry high traction, EPS, starter/alternator, and BMS currents while acting as integrated thermal spreaders.',
      'Rigid-Flex PCBs (Polyimide flex zones bonded to rigid FR-4): Eliminate bulky board-to-board connectors and solder-joint vibration failures in tight transmissions, steering columns, and mirror/camera modules.',
      'HDI (High-Density Interconnect): Uses laser-drilled microvias, blind/buried vias, and via-in-pad plated over (VIPPO) to fan out fine-pitch BGA MCUs and ADAS SoCs.',
      'Heavy copper etching requires wider trace/space clearances and controlled sidewall profiles to prevent bridging or undercut.',
    ],
    diagnosticCheckpoints: [
      'On Heavy Copper power rails and current-sense shunts, perform Kelvin 4-wire or voltage-drop millivolt checks under load rather than simple continuity beeps.',
      'Inspect Rigid-Flex transition stiffeners and bend radii for hairline copper cracks when diagnosing intermittent transmission or steering-angle faults.',
      'Verify thermal-relief spoke connections on ground pads; heavy copper planes act as massive heat sinks that can cause cold solder joints during rework.',
    ],
    failureSignatures: [
      'Cold or grainy solder joints on heavy-copper power MOSFET drains and shunt resistors due to insufficient preheating during rework.',
      'Open-circuit flex traces at rigid-to-flex transition edges after repeated mechanical shock or improper handling.',
      'Microvia open faults beneath fine-pitch BGAs manifesting as temperature-sensitive MCU resets or CAN dropouts.',
    ],
    repairAndBenchGuidance: [
      'Use high-thermal-capacity soldering stations plus bottom board preheating when servicing 3 oz+ heavy copper power ECUs.',
      'Never sharply crease or pull polyimide rigid-flex sections when opening sealed transmission or ADAS housings.',
      'Verify shunt resistor values (e.g., R010 = 10 mΩ, R050 = 50 mΩ) using precision milliohm or known-current voltage drop measurements.',
    ],
    tags: [
      'heavy copper',
      '3 oz copper',
      'rigid-flex',
      'polyimide',
      'hdi',
      'microvia',
      'blind via',
      'buried via',
      'vippo',
      'ipc-2152',
      'ipc-6013',
      'shunt',
      'power distribution',
    ],
    voiceSummary:
      'Powertrain and EV modules rely on 3 ounce or heavier copper planes for high current and heat spreading, rigid-flex polyimide circuits to survive vibration without extra connectors, and HDI microvias to route fine-pitch BGA processors.',
  },
  {
    id: 'auto-pcb-guide-ev-hv-cti-creepage',
    sectionSlug: 'high-voltage-ev-cti-creepage-and-clearance',
    title: 'High-Voltage EV Isolation: 400V/800V Creepage, Clearance & CTI >= 600V',
    category: 'EV_HV_ISOLATION_CTI',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IEC 60664-1', 'IPC-2221B', 'UL 746A (CTI)', 'ISO 6469', 'ISO 26262'],
    operatingTemperatureRange: '-40°C to +125°C (400V / 800V DC Traction Systems)',
    summary:
      '400V and 800V EV battery management systems (BMS), onboard chargers (OBC), and traction inverters require Material Group I laminates with Comparative Tracking Index (CTI) >= 600V, wide creepage/clearance isolation slots, and reinforced galvanic barriers to prevent high-voltage surface tracking and arcing.',
    keySpecs: [
      'Comparative Tracking Index (CTI): High-voltage EV PCBs require PLC 0 / Material Group I laminates with CTI >= 600V, compared to standard FR-4 (Group IIIa, CTI 175V–250V).',
      'Creepage (shortest surface path across insulator) and Clearance (shortest path through air) scale sharply for 400V and 800V DC rails under Pollution Degree 2 environments.',
      'Milled isolation slots / cutouts between HV DC bus and LV 12V/5V logic domains extend creepage distance and break surface contamination paths.',
      'Digital isolators, isolated gate drivers, and optocouplers bridge the HV/LV barrier and must maintain clean, flux-free keep-out zones underneath.',
    ],
    diagnosticCheckpoints: [
      'CRITICAL SAFETY: Verify HV DC-link bus capacitors are fully discharged (< 60V DC) with a CAT III/IV meter before touching any EV BMS, OBC, or inverter PCB.',
      'Inspect HV/LV isolation barriers, milled slots, and areas beneath isolated gate drivers for carbon tracking, flux residue, moisture, or metallic debris.',
      'Confirm insulation resistance between HV bus and LV chassis ground meets OEM megaohm thresholds before re-energizing.',
    ],
    failureSignatures: [
      'Isolation fault DTCs (e.g., P0AA6 / HV isolation loss) triggered by conductive flux residue, coolant mist, or dendritic tracking across HV creepage zones.',
      'Charred carbonized tracks bridging HV shunt or BMS cell-tap pins on under-rated CTI laminates.',
      'Blown isolated gate driver or punctured isolation barrier causing secondary 12V/5V logic rail destruction.',
    ],
    repairAndBenchGuidance: [
      'Thoroughly clean all flux residue around HV isolation boundaries using electronics-grade solvent; ionic flux lowers effective CTI and causes HV arcing.',
      'Never route jumper wires across HV/LV isolation slots or under isolated gate drivers/optocouplers.',
      'Maintain strict separation between virtual bench simulation mode and physical HV automotive hardware.',
    ],
    tags: [
      'ev',
      '400v',
      '800v',
      'bms',
      'inverter',
      'obc',
      'cti',
      'cti 600v',
      'creepage',
      'clearance',
      'iec 60664',
      'ipc-2221',
      'isolation',
      'arc tracking',
      'p0aa6',
    ],
    voiceSummary:
      'For 400-volt and 800-volt EV battery management and inverter boards, look for high-CTI 600-volt laminates, milled isolation slots, and clean creepage barriers. Always confirm HV capacitors are discharged below 60 volts and remove all flux residue around isolation boundaries.',
  },
  {
    id: 'auto-pcb-guide-surface-finish-conformal-coating',
    sectionSlug: 'surface-finishes-enig-and-conformal-coating',
    title: 'Surface Finishes (ENIG / Hard Gold) & Conformal Coating Standards (IPC-A-610)',
    category: 'SURFACE_FINISH_COATING',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IPC-4552 (ENIG)', 'IPC-A-610 Sec 10.8', 'IPC-CC-830'],
    operatingTemperatureRange: '-40°C to +150°C (humidity, salt spray, fuel/oil exposure)',
    summary:
      'ENIG (Electroless Nickel Immersion Gold) is the dominant automotive PCB surface finish for flat coplanarity on fine-pitch BGAs/QFPs and oxidation resistance, paired with Hard Gold on edge fingers and IPC-A-610 Section 10.8 conformal coatings (25–250 µm) to seal assemblies against moisture, salt fog, and chemical splash.',
    keySpecs: [
      'ENIG (Electroless Nickel Immersion Gold): Delivers ultra-flat solderable pads for fine-pitch QFP/BGA/QFN ICs, strong oxidation resistance, and aluminum wire-bond compatibility.',
      'Hard Gold: Specified on high-wear edge connectors and contact pads; HASL is avoided on fine-pitch automotive BGAs due to uneven pad height.',
      'Conformal Coating Thickness (IPC-A-610 Section 10.8): Typically 25–75 µm for acrylic/polyurethane/epoxy and 50–210 µm (up to 250 µm) for silicone, verified under UV inspection.',
      'Coating Chemistries: Silicone (highest thermal endurance up to 200°C for under-hood ECUs), Polyurethane (strong chemical/fuel resistance), Acrylic (easiest field rework), Parylene (pinhole-free vapor deposition).',
      'Strict Keep-Out Zones: Connector pins, test points, optical lenses, MEMS pressure ports, and heatsink thermal contact pads must remain uncoated.',
    ],
    diagnosticCheckpoints: [
      'Check for clear conformal coating before probing with DMM needles; thin coating film causes false open-circuit or high-resistance readings.',
      'Inspect coating under UV or oblique light for peeling, bubbles, cracks, or missing coverage over high-voltage or damp-zone IC legs.',
      'Check ENIG BGA/QFP pads during rework for black-pad nickel corrosion (brittle dark gray pad surface causing poor solder wetting).',
    ],
    failureSignatures: [
      'False open-circuit DMM probe readings because technician probed on top of intact acrylic/silicone conformal coating.',
      'Green/white salt-spray corrosion bridging IC pins where conformal coating cracked or was not re-applied after previous repair.',
      'Solder joint fracture at ENIG pad interface caused by hyper-corrosion ("black pad") on defective fabrication lots.',
    ],
    repairAndBenchGuidance: [
      'Gently pierce or locally strip conformal coating only at the targeted rework area using an appropriate solvent or micro-abrasive tool—never scrape forcefully across fine traces.',
      'Clean reworked areas with isopropyl alcohol and re-seal with automotive-grade silicone or acrylic conformal coating (25–250 µm) after bench verification.',
      'Mask ECU header pins, barometric pressure sensor vents, and thermal pads before re-coating.',
    ],
    tags: [
      'enig',
      'hard gold',
      'surface finish',
      'black pad',
      'conformal coating',
      'ipc-a-610',
      'ipc-cc-830',
      'silicone coating',
      'acrylic coating',
      'polyurethane',
      'uv inspection',
      'corrosion',
      'salt spray',
    ],
    voiceSummary:
      'Automotive PCBs typically use flat ENIG surface finish for fine-pitch ICs and 25 to 250 micron conformal coating per IPC-A-610 Section 10.8. Remember that intact conformal coating insulates meter probes, and always re-seal reworked joints while masking connector pins and pressure vents.',
  },
  {
    id: 'auto-pcb-guide-failure-mechanisms',
    sectionSlug: 'automotive-pcb-failure-mechanisms-and-root-causes',
    title: 'Critical Automotive PCB Failure Mechanisms: Solder Fatigue, ECM Dendrites & Tin Whiskers',
    category: 'FAILURE_MECHANISMS',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IPC-9701', 'IPC-A-610 Class 3', 'JEDEC JESD201 (Tin Whiskers)', 'AEC-Q200'],
    operatingTemperatureRange: 'Cyclic thermal shock -40°C <-> +150°C + 10–2000 Hz vibration',
    summary:
      'Automotive PCBs fail primarily from thermo-mechanical solder-joint fatigue driven by CTE mismatch, Electrochemical Migration (ECM) metallic dendrites under bias and moisture, spontaneous tin whiskers, PCB delamination, BGA voiding/head-in-pillow, and flex-cracked MLCC capacitors.',
    keySpecs: [
      'Solder Joint Thermal Fatigue: Repeated -40°C to +150°C cycles create shear stress between ceramic/silicon packages and FR-4 laminate, initiating micro-cracks at QFP heels, BGA corner balls, and heavy power leads.',
      'Electrochemical Migration (ECM) & Dendrite Growth: Moisture + ionic contaminants + DC bias voltage dissolve copper/tin/silver ions that grow conductive metallic dendrites across adjacent pins, causing intermittent leakage or dead shorts.',
      'Tin Whiskers: Compressive stress in pure matte-tin finishes grows conductive hair-like crystals capable of bridging fine-pitch IC leads; mitigated via reflow, nickel underplate, or matte-tin annealing.',
      'MLCC Flex Cracking: Board bending during ECU cover prying or mounting torque fractures brittle ceramic capacitors, frequently causing delayed dead shorts on VBAT or 5V rails.',
      'PTH Barrel Cracking & Laminate Delamination: Excess Z-axis CTE expansion tears plated via barrels or separates internal resin layers under thermal shock.',
    ],
    diagnosticCheckpoints: [
      'Inspect high-mass components (electrolytic caps, inductors, TO-263/D2PAK MOSFETs, ECU header pins) under magnification for circumferential ring cracks in solder fillets.',
      'Check between VBAT and GND pins near water-ingress edges or connector headers for white/green ionic residue or dendritic shorts (ECM).',
      'When a 5V or VBAT rail measures < 5 Ω to ground with power OFF, suspect a flex-cracked MLCC decoupling capacitor near board mounting screws or pry points.',
    ],
    failureSignatures: [
      'Fault disappears when tapping the ECU housing or warming/cooling the board with freeze spray (classic cracked solder joint or PTH barrel crack).',
      'Parasitic current draw or fluctuating sensor offset voltages that worsen in humid weather (ECM dendrite leakage).',
      'Sudden dead short on VBAT/5V rail immediately after prying open a glued ECU cover (flex-cracked SMD MLCC near board edge).',
    ],
    repairAndBenchGuidance: [
      'Perform power-OFF diode-mode and low-ohms checks on VBAT, 5V, and 3.3V rails before energizing any suspect ECU.',
      'Reflow cracked header/MOSFET joints with fresh leaded or automotive SAC305/SnAgCu-Bi alloy and flux, then clean thoroughly to prevent future ECM.',
      'Replace flex-cracked MLCCs with AEC-Q200 soft-termination (flex-term) ceramic capacitors oriented parallel to board flex axes.',
    ],
    tags: [
      'solder fatigue',
      'cracked solder',
      'cte mismatch',
      'ecm',
      'electrochemical migration',
      'dendrite',
      'tin whisker',
      'delamination',
      'bga void',
      'head in pillow',
      'mlcc flex crack',
      'barrel crack',
      'short circuit',
      'intermittent fault',
    ],
    voiceSummary:
      'Top automotive PCB failures are thermal solder-joint cracks from CTE mismatch, moisture-driven electrochemical dendrites causing leakage shorts, tin whiskers bridging fine leads, and flex-cracked ceramic capacitors near ECU mounting screws or pry edges.',
  },
  {
    id: 'auto-pcb-guide-inspection-reliability-testing',
    sectionSlug: 'automotive-pcb-inspection-and-reliability-testing',
    title: 'Multi-Tier Inspection & Reliability Validation (AOI, 3D AXI, ICT, FCT & Thermal Shock)',
    category: 'INSPECTION_RELIABILITY_TEST',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IPC-A-610 Class 3', 'ISO 16750-3 (Vibration)', 'ISO 16750-4 (Thermal)', 'AEC-Q'],
    operatingTemperatureRange: '1,000+ cycles (-40°C to +150°C) | 10–2000 Hz vibration',
    summary:
      'Automotive PCBs pass multi-layered screening: Automated Optical Inspection (AOI) and Conformal Coating Inspection (CCI) for surface parts, 3D Automated X-Ray Inspection (AXI) for hidden BGA/QFN voids and PTH fill, In-Circuit Testing (ICT) for passive values/shorts, Functional Testing (FCT) over CAN/LIN, plus thermal shock and vibration qualification.',
    keySpecs: [
      'AOI (Automated Optical Inspection) & CCI: Detects tombstoning, skewed parts, wrong polarity/Pin-1 orientation, solder bridges, and conformal coating voids.',
      'AXI (3D Automated X-Ray Inspection): Required for BGA, QFN, and bottom-terminated power pads to inspect hidden solder voids (target < 25% void area) and Class 3 >= 75% vertical THT barrel fill.',
      'ICT (In-Circuit Testing): Bed-of-nails power-OFF testing verifying discrete resistor/capacitor values, diode orientations, and open/short net continuity.',
      'FCT (Functional Circuit Testing): Powered bench testing exercising ECU communication buses (CAN, LIN, FlexRay), sensor inputs, and actuator load drivers.',
      'Reliability Stress Testing: 1,000+ thermal shock cycles (-40°C to +150°C), 85°C / 85% RH damp-heat bias testing, and 10–2000 Hz multi-axis road vibration testing.',
    ],
    diagnosticCheckpoints: [
      'Replicate the factory test pyramid on the repair bench: 1) Optical/Macro inspection (Pin-1, markings, damage), 2) Power-OFF ICT-style diode/ohms checks, 3) Current-limited powered FCT bench checks.',
      'When diagnosing unreadable SMD markings in a whole-board photo, run Macro Crop zoom (3x–5x) to mimic AOI optical clarity before assuming part identity.',
      'After repairing an intermittent thermal fault, validate ECU stability across gentle heat-gun warming and freeze-spray cooling cycles on the bench.',
    ],
    failureSignatures: [
      'QFN or D2PAK power driver overheating despite intact perimeter fillets due to excessive hidden voiding (> 25%) under the central thermal pad.',
      'Board passes power-OFF ohms checks (ICT) yet drops CAN frames or resets under actuator load during powered FCT.',
      'Misoriented Pin-1 IC or reversed diode/tantalum capacitor installed during prior shop rework.',
    ],
    repairAndBenchGuidance: [
      'Always confirm Pin-1 dot/chamfer alignment before soldering multi-pin ICs and match rotation on the PCB Scanner overlay.',
      'Perform power-OFF checks first; never use resistance or continuity mode on an energized ECU board.',
      'When energizing for FCT, start with a current-limited bench power supply (typically 0.5A–1.0A for logic wake-up) and monitor standby current draw.',
    ],
    tags: [
      'aoi',
      'axi',
      'x-ray',
      'ict',
      'fct',
      'cci',
      'thermal shock',
      'vibration',
      '85/85',
      'bga voids',
      'pin-1',
      'barrel fill',
      'testing',
      'inspection',
    ],
    voiceSummary:
      'Mirror the automotive factory test pyramid on your bench: start with optical macro inspection for markings and Pin-1 orientation, run power-off resistance and diode checks like ICT, then energize under a current-limited bench supply for functional CAN and driver testing.',
  },
  {
    id: 'auto-pcb-guide-ecu-applications-benchmarks',
    sectionSlug: 'automotive-ecu-applications-and-lifespan-benchmarks',
    title: 'Automotive ECU Application Profiles & 10–20 Year Reliability Benchmarks',
    category: 'ECU_APPLICATIONS_BENCHMARKS',
    sourceUrl: AUTOMOTIVE_PCB_GUIDE_SOURCE_URL,
    sourceName: AUTOMOTIVE_PCB_GUIDE_SOURCE_NAME,
    ingestedAtIso: '2026-12-05T00:00:00.000Z',
    applicableStandards: ['IATF 16949', 'ISO 26262', 'IPC-6012FA', 'CISPR 25'],
    operatingTemperatureRange: '10–20 year service life / 150,000+ miles',
    summary:
      'Automotive PCBs are engineered for 10 to 20 years of continuous reliability across five primary vehicle domains—Powertrain/Engine ECUs, EV BMS & Traction Inverters, ADAS Radar/Vision Modules, Exterior LED Lighting, and Cabin Infotainment/BCM—each with distinct electrical, thermal, and diagnostic footprints.',
    keySpecs: [
      'Powertrain / Engine & Transmission ECUs: High-Tg FR-4 or Heavy Copper, high-energy ignition IGBTs, injector MOSFETs, 5V/3.3V SBC regulators, CAN/K-Line transceivers, operating up to +150°C.',
      'EV BMS, OBC & Traction Inverters: Heavy copper (>= 3 oz), CTI >= 600V laminates, precision current-sense shunts, galvanic isolators, and 400V/800V creepage barriers.',
      'ADAS Radar, LiDAR & Camera ECUs: Hybrid FR-4 + Rogers PTFE/ceramic RF layers, HDI microvias, tight impedance control, and ASIL-B/D redundant power rails.',
      'Exterior LED Headlamps & Taillights: Aluminum/Copper IMS metal-core boards for high lumen heat dissipation and thermal-foldback constant-current LED drivers.',
      'Cabin BCM, Instrument Cluster & Infotainment: Mid-Tg FR-4, high-speed DDR/LVDS/Ethernet routing, LIN/CAN gateways, protected against electrostatic discharge (ESD).',
    ],
    diagnosticCheckpoints: [
      'Classify the scanned board into its ECU domain first to anticipate expected power rails (5V/3.3V logic, 12V VBAT, or 400V/800V HV isolation).',
      'Cross-verify board part number and OEM ECU identity before comparing expected pinout voltages—never extrapolate a universal trainer pinout to a factory OEM ECU.',
      'Check subsystem stage balance on the PCB Scanner: Power Supply, MCU/Memory, Comm Transceivers, Power Drivers, and Passive Protection.',
    ],
    failureSignatures: [
      'Powertrain ECU: Shorted ignition IGBT or injector MOSFET pulling down VBAT or blowing main ECU fuse.',
      'EV BMS: Blown cell-balancing resistor, open sensing fuse, or degraded HV isolation resistance.',
      'Cabin BCM / LED Driver: Open-circuit thermal-fatigued MOSFET or shorted ESD/TVS clamp on exterior lamp output.',
    ],
    repairAndBenchGuidance: [
      'Match repair parts and testing thresholds to the exact vehicle domain and operating temperature profile.',
      'Export the structured PCB diagnostic report with component stage breakdown, reliability checks, and DMM verification results for workshop traceability.',
    ],
    tags: [
      'powertrain ecu',
      'engine ecu',
      'ev bms',
      'traction inverter',
      'adas',
      'led lighting',
      'bcm',
      'infotainment',
      'lifespan',
      'zero defect',
      'automotive domains',
    ],
    voiceSummary:
      'Automotive boards are engineered for 10 to 20 years of service across powertrain ECUs, EV BMS inverters, ADAS radar modules, LED metal-core drivers, and cabin BCMs. Always classify the ECU domain first so you know which voltage rails, thermal limits, and safety barriers apply.',
  },
];
