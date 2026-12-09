// Built-in species catalog composed from rigs, patterns, and steering behaviors.
import { behaviors } from './behaviors.ts';
import { patterns } from './patterns.ts';
import { rigs } from './rigs/index.ts';
import { defineSpecies } from './types.ts';

const FISH_PROFILE = [0.2, 0.5, 0.8, 0.9, 0.7, 0.5, 0.3, 0.1];
const SALMON_PROFILE = [0.16, 0.34, 0.52, 0.68, 0.82, 0.94, 1, 0.97, 0.88, 0.72, 0.56, 0.42, 0.3];
const KOI_PROFILE = [0.3, 0.62, 0.8, 0.92, 0.98, 1, 0.97, 0.9, 0.78, 0.64, 0.5, 0.36, 0.26];
const SHARK_PROFILE = [0.3, 0.5, 0.7, 0.9, 0.93, 0.96, 1, 0.85, 0.8, 0.75, 0.64, 0.53, 0.5, 0.4, 0.22, 0.15, 0.18, 0.13, 0.1, 0.08];
// A broad, flat head, widest just behind it, a long taper to a narrow tail stalk (16), then the
// caudal fin's upper lobe seen edge-on from above (as the reef shark's).
const WHALE_SHARK_PROFILE = [0.82, 0.92, 0.98, 1.0, 1.0, 0.96, 0.9, 0.83, 0.76, 0.71, 0.66, 0.6, 0.52, 0.43, 0.34, 0.25, 0.17, 0.14, 0.12, 0.1, 0.07, 0.04];
// Striped marlin from above: a long thin bill (0-3), a stout head, a slender body tapering to a narrow
// tail stalk (19), then its tall crescent tail edge-on (as the sharks').
const STRIPED_MARLIN_PROFILE = [0.045, 0.055, 0.07, 0.09, 0.3, 0.55, 0.72, 0.82, 0.86, 0.85, 0.8, 0.73, 0.65, 0.56, 0.47, 0.38, 0.3, 0.22, 0.15, 0.11, 0.12, 0.1, 0.07, 0.04];
const LEOPARD_SHARK_PROFILE = [0.24, 0.52, 0.72, 0.86, 0.94, 0.98, 0.92, 0.82, 0.72, 0.62, 0.52, 0.42, 0.34, 0.26, 0.2, 0.14, 0.1];
const HUMPBACK_PROFILE = [0.46, 0.74, 0.92, 1.0, 0.98, 0.92, 0.82, 0.7, 0.56, 0.44, 0.34, 0.25, 0.19, 0.15];
const ORCA_PROFILE = [0.34, 0.62, 0.86, 0.98, 1.0, 0.94, 0.84, 0.72, 0.58, 0.45, 0.34, 0.25, 0.18];
const BLUE_TANG_PROFILE = [0.28, 0.68, 0.94, 1.0, 0.96, 0.82, 0.58, 0.34, 0.16];
const YELLOW_TANG_PROFILE = [0.16, 0.5, 0.84, 1.0, 0.96, 0.8, 0.56, 0.32, 0.14];
const ANTHIAS_PROFILE = [0.2, 0.52, 0.82, 0.92, 0.78, 0.56, 0.34, 0.16];
const PARROTFISH_PROFILE = [0.44, 0.84, 1.0, 1.0, 0.94, 0.82, 0.64, 0.44, 0.28];
const TRIGGERFISH_PROFILE = [0.14, 0.38, 0.68, 0.96, 1.0, 0.88, 0.64, 0.36, 0.16, 0.1];
const TREVALLY_PROFILE = [0.18, 0.38, 0.56, 0.68, 0.74, 0.72, 0.66, 0.58, 0.48, 0.38, 0.29, 0.21, 0.14, 0.1, 0.08];

export const reefFish = defineSpecies({
  id: 'reef-fish',
  tags: ['prey', 'schooling', 'fish'],
  size: [3.5, 5.0],
  speed: [1.2, 1.35],
  depthRange: [0.2, 0.35],
  agility: 0.45,
  eyesight: 100,
  momentum: 0.25,
  angMomentum: 0.09,
  maxAccel: 1,
  cruise: 0.38,
  glow: 2,
  rig: rigs.spine({ profile: FISH_PROFILE, sizeMult: 1, gait: 'headLead' }),
  pattern: patterns.solid({ r: [0, 100], g: [50, 220], b: [50, 220] }),
  behaviors: [
    behaviors.flock({ personalSpace: 15, flockDistance: 1000, matchVelFactor: 4, separationScale: 0.2 }),
    behaviors.reefCruise({ orbitScale: 1.55, hopInterval: [7, 14], strength: 0.025, cruiseFactor: 0.72 }),
    behaviors.flee({ threatTags: ['predator'], threatScale: 1, pointerScale: 20 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
    behaviors.baitBall({ threatTags: ['billfish'] }),
  ],
});

export const reefShark = defineSpecies({
  id: 'reef-shark',
  tags: ['predator', 'shark'],
  size: [7, 9],
  speed: [1.6, 1.6],
  tunedSpeed: 2,
  depthRange: [0.22, 0.4],
  turnRadius: 1,
  agility: 0.12,
  eyesight: 200,
  momentum: 0.25,
  angMomentum: 0.047,
  maxAccel: 1,
  cruise: 0.45,
  glow: 2,
  computePeriod: (size, _grown, pace) => (50 * size * 0.85 * pace) / 1.5,
  computeAmplitude: (size) => 2 * size,
  rig: rigs.spine({
    profile: SHARK_PROFILE,
    sizeMult: 1.5,
    gait: 'wave',
    neck: 3,
    headSwing: 1,
    fins: [
      { at: 4, width: 4, length: 0.75, paired: true },
      { at: 9, width: 1.5, length: 0.3, paired: true },
      { at: 16, width: 0.5, length: 0.5, paired: false, side: -1 },
      { at: 7, width: 1, length: 0.4, paired: false, side: 1, above: true },
    ],
  }),
  pattern: patterns.solid({ r: [130, 170], g: [160, 200], b: [200, 225], finOffset: -10 }),
  behaviors: [
    behaviors.flock({ personalSpace: 70, flockDistance: 2000, matchVelFactor: 2000, separationScale: 1 }),
    behaviors.predatorChase({ preyTags: ['prey'], scale: 1 }),
    behaviors.flee({ pointerScale: 20 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
  ],
});

export const salmon = defineSpecies({
  id: 'salmon',
  tags: ['salmon', 'schooling'],
  size: [6.5, 8.45],
  speed: [2.2, 2.2],
  depthRange: [0.25, 0.4],
  turnRadius: 1,
  agility: 0.2,
  eyesight: 160,
  momentum: 0.25,
  angMomentum: 0.06,
  maxAccel: 1,
  cruise: 0.45,
  glow: 2,
  computePeriod: (_size, grown, pace) => (50 * 6.5 * 0.7 * pace * (1 + 0.3 * grown) ** 1.5) / 1.2 / 1.5,
  computeAmplitude: (size) => 1.2 * size,
  rig: rigs.spine({
    profile: SALMON_PROFILE,
    sizeMult: 1.3,
    gait: 'wave',
    neck: 4,
    headEnd: 5,
    fins: [
      { at: 3, width: 1.7, length: 0.4, paired: true },
      { at: 7, width: 1.4, length: 0.5, paired: true },
    ],
    tail: { length: 2.55, width: 0.35, shape: 'forked' },
    dorsal: { from: 6, widths: [0, 0.16, 0.1, 0] },
  }),
  pattern: patterns.twoToneHead({ body: [192, 45, 40], head: [72, 112, 62], fin: [122, 35, 32] }),
  behaviors: [
    behaviors.flock({ personalSpace: 45, flockDistance: 2500, matchVelFactor: 10, separationScale: 0.6 }),
    behaviors.flee({ pointerScale: 20 }),
    behaviors.keepDepth(),
    behaviors.streamSwim(),
  ],
});

export const koi = defineSpecies({
  id: 'koi',
  tags: ['koi'],
  size: [3.5, 10.5],
  speed: [1.2, 1.2],
  depthRange: [0.18, 0.38],
  turnRadius: 0,
  agility: 0.15,
  eyesight: 200,
  momentum: 0.6,
  angMomentum: 0.035,
  maxAccel: 1,
  cruise: 0.45,
  glow: 2,
  computePeriod: (_size, grown, pace) => 50 * 7 * 0.6 * pace * (0.5 + grown) ** 1.5,
  computeAmplitude: (size) => 0.9 * size,
  rig: rigs.spine({
    profile: KOI_PROFILE,
    sizeMult: 1.3,
    gait: 'wave',
    neck: 3,
    fins: [
      { at: 3, width: 2.4, length: 0.55, paired: true },
      { at: 8, width: 1.2, length: 0.45, paired: true },
    ],
    tail: { length: 2.3, width: 0.42, shape: 'forked' },
    dorsal: { from: 6, widths: [0, 0.16, 0.1, 0] },
  }),
  pattern: patterns.koiVarieties(),
  behaviors: [
    behaviors.flock({ personalSpace: 60, flockDistance: 30000, matchVelFactor: 200, separationScale: 0.5 }),
    behaviors.flee({ pointerScale: 20 }),
    behaviors.koiCruise({ edgeMargin: 100 }),
  ],
});

export const damsel = defineSpecies({
  id: 'damsel',
  tags: ['resident', 'damsel'],
  size: [2.6, 3.4],
  speed: [1.1, 1.1],
  depthRange: [0.3, 0.45],
  agility: 0.5,
  eyesight: 45,
  momentum: 0.25,
  angMomentum: 0.1,
  maxAccel: 1,
  cruise: 0.25,
  glow: 0,
  rig: rigs.spine({ profile: FISH_PROFILE, sizeMult: 1, gait: 'headLead' }),
  pattern: patterns.solid({ r: [60, 80], g: [150, 215], b: [205, 255] }),
  behaviors: [
    behaviors.flock({ personalSpace: 7, flockDistance: 2500, matchVelFactor: 10, separationScale: 0.4 }),
    behaviors.homeToHabitat({ threatTags: ['predator'], threatReach: 120, pointerReach: 110 }),
  ],
});

// --- New Composable Showcase Species (Phase 2) ---

export const mantaRay = defineSpecies({
  id: 'manta-ray',
  tags: ['ray', 'giant'],
  size: [14, 19],
  speed: [1.05, 1.25],
  depthRange: [0.22, 0.65],
  turnRadius: 1.6,
  agility: 0.08,
  eyesight: 220,
  momentum: 0.5,
  angMomentum: 0.028,
  maxAccel: 0.6,
  cruise: 0.65,
  glow: 2,
  computePeriod: (size, _grown, pace) => 28 * size * pace,
  rig: rigs.winged({
    wingspan: 4.5,
    chord: 3.4,
    tailSegments: 9,
    tailStep: 0.62,
    cephalicLobes: true,
    flapDepth: 0.17,
    chordWave: 2.35,
  }),
  pattern: patterns.reefManta({ base: [38, 52, 68], fin: [32, 44, 58], pale: [210, 224, 232] }),
  behaviors: [
    behaviors.flock({ personalSpace: 130, flockDistance: 8000, matchVelFactor: 180, separationScale: 0.8 }),
    behaviors.wander({ amplitude: 0.0045, freq: 3800, cruiseFactor: 0.88 }),
    behaviors.diveCycle({ zMin: 0.2, zMax: 0.62, periodSec: 34 }),
    behaviors.flee({ pointerScale: 4 }),
    behaviors.keepDepth(),
  ],
});

// Reef manta (Mobula alfredi) seen from above, traced from a dorsal diagram: a broad square head, its
// mouth a deep U between two long paddle-shaped cephalic fins set at its corners, wings flaring from
// the head's sides to pointed tips swept back to mid-body, a gently concave trailing edge, and small
// pelvic fins at the tail's root (right half; see the winged rig's `outline`).
const MOBULA_OUTLINE = [
  [0.035, 0], // mouth
  [0.02, 0.088],
  [-0.01, 0.141],
  [-0.12, 0.158], // cephalic fin, inner edge
  [-0.2, 0.167],
  [-0.245, 0.193], // rounded paddle tip
  [-0.245, 0.246],
  [-0.2, 0.281],
  [-0.1, 0.29], // outer edge, down to the eye
  [-0.02, 0.272],
  [0.09, 0.264], // head's side
  [0.14, 0.38],
  [0.23, 0.59],
  [0.35, 0.79],
  [0.44, 0.92],
  [0.5, 0.98],
  [0.53, 1], // wingtip
  [0.55, 0.96],
  [0.58, 0.86],
  [0.64, 0.69], // trailing edge, gently concave
  [0.74, 0.5],
  [0.86, 0.32],
  [0.95, 0.19],
  [1.0, 0.16], // pelvic fin
  [1.02, 0.1],
  [0.99, 0],
] as const;

/** Reef manta rays (genus Mobula): a school that cruises together, wings beating in loose step. */
export const mobula = defineSpecies({
  id: 'mobula',
  tags: ['ray', 'schooling'],
  size: [15, 22.5], // the biggest half again the smallest; computePeriod slows their wingbeat to match
  speed: [0.84, 0.86], // near alike, so the school doesn't string out
  tunedSpeed: 1.04, // wings beat in step with the slower pace
  depthRange: [0.25, 0.6],
  turnRadius: 5, // wide, unhurried turns
  agility: 0.1,
  eyesight: 520,
  momentum: 0.45,
  angMomentum: 0.022,
  maxAccel: 0.02, // gentle steering, so the spacing nudges never swing their heading
  steerMemory: 0.5, // half of last frame's steering carries over: steady, but not stiff
  cruise: 0.7,
  glow: 1.5,
  computePeriod: (size, _grown, pace) => 18 * size * pace,
  rig: rigs.winged({
    wingspan: 3.3,
    chord: 3.4,
    tailSegments: 6,
    tailStep: 0.5,
    tailWidth: 0.09,
    flapDepth: 0.24, // a deep stroke
    chordWave: 1, // leading edge just ahead of the trailing: a flap, not a ripple
    outline: MOBULA_OUTLINE,
  }),
  pattern: patterns.reefManta({ base: [40, 44, 52], fin: [34, 38, 46], pale: [222, 228, 232] }),
  behaviors: [
    behaviors.flock({ personalSpace: 80, flockDistance: 1500, matchVelFactor: 2, separationScale: 0.025 }),
    behaviors.wander({ amplitude: 0.0008, freq: 5200, cruiseFactor: 0.9 }),
    behaviors.diveCycle({ zMin: 0.25, zMax: 0.62, periodSec: 46 }),
    behaviors.flee({ pointerScale: 5 }),
    behaviors.keepDepth(),
  ],
});

export const eagleRay = defineSpecies({
  id: 'eagle-ray',
  tags: ['ray'],
  size: [10, 13],
  speed: [1.25, 1.45],
  depthRange: [0.26, 0.6],
  turnRadius: 1.3,
  agility: 0.1,
  eyesight: 190,
  momentum: 0.45,
  angMomentum: 0.036,
  maxAccel: 0.8,
  cruise: 0.6,
  glow: 1.5,
  computePeriod: (size, _grown, pace) => 24 * size * pace,
  rig: rigs.winged({
    wingspan: 3.8,
    chord: 3.1,
    tailSegments: 10,
    tailStep: 0.68,
    cephalicLobes: false,
    flapDepth: 0.19,
    chordWave: 2.5,
  }),
  pattern: patterns.spots({
    base: [48, 66, 86],
    fin: [40, 56, 74],
    spotColor: [215, 232, 238],
    rows: 7,
    cols: 6,
    spotRadius: 0.11,
  }),
  behaviors: [
    behaviors.flock({ personalSpace: 95, flockDistance: 4500, matchVelFactor: 80, separationScale: 0.7 }),
    behaviors.wander({ amplitude: 0.005, freq: 3000, cruiseFactor: 0.9 }),
    behaviors.flee({ pointerScale: 6 }),
    behaviors.keepDepth(),
  ],
});

export const humpbackWhale = defineSpecies({
  id: 'humpback-whale',
  tags: ['whale', 'cetacean', 'giant'],
  size: [16, 21],
  speed: [0.75, 0.95],
  depthRange: [0.14, 0.78],
  turnRadius: 2.6,
  agility: 0.05,
  eyesight: 320,
  momentum: 0.7,
  angMomentum: 0.016,
  maxAccel: 0.4,
  cruise: 0.75,
  glow: 2,
  computePeriod: (size, _grown, pace) => 42 * size * pace,
  rig: rigs.fluke({
    profile: HUMPBACK_PROFILE,
    sizeMult: 1.55,
    flipper: { at: 3, span: 5.2, chord: 1.4, sweep: 2.1, scalloped: true },
    fluke: { span: 3.9, chord: 2.2 },
    dorsal: { from: 8, widths: [0, 0.22, 0.18, 0] },
  }),
  pattern: patterns.cetacean({
    base: [48, 68, 86],
    fin: [188, 206, 216], // iconic pale humpback pectoral flippers
    ridge: [94, 124, 146],
  }),
  behaviors: [
    behaviors.visitorCruise({ curve: 0.0007 }),
    behaviors.diveCycle({ zMin: 0.12, zMax: 0.78, periodSec: 38, surfaceRing: true }),
    behaviors.keepDepth(),
  ],
});

export const orca = defineSpecies({
  id: 'orca',
  tags: ['whale', 'cetacean', 'predator'],
  size: [13, 16],
  speed: [1.15, 1.35],
  depthRange: [0.14, 0.65],
  turnRadius: 2.0,
  agility: 0.08,
  eyesight: 280,
  momentum: 0.55,
  angMomentum: 0.025,
  maxAccel: 0.65,
  cruise: 0.75,
  glow: 1.5,
  computePeriod: (size, _grown, pace) => 30 * size * pace,
  rig: rigs.fluke({
    profile: ORCA_PROFILE,
    sizeMult: 1.45,
    flipper: { at: 3, span: 2.6, chord: 1.45, sweep: 1.1 },
    fluke: { span: 3.2, chord: 1.9 },
    dorsal: { from: 5, widths: [0, 0.24, 0.28, 0.12, 0] },
  }),
  pattern: patterns.cetacean({
    base: [26, 32, 38],
    fin: [22, 27, 33],
    orcaPatches: true,
  }),
  behaviors: [
    behaviors.flock({ personalSpace: 120, flockDistance: 4000, matchVelFactor: 45, separationScale: 0.7 }),
    behaviors.visitorCruise({ curve: 0.001 }),
    behaviors.diveCycle({ zMin: 0.12, zMax: 0.62, periodSec: 28, surfaceRing: true }),
    behaviors.keepDepth(),
  ],
});

export const whaleShark = defineSpecies({
  id: 'whale-shark',
  tags: ['shark', 'giant'],
  size: [22, 28],
  speed: [0.5, 0.6], // an unhurried cruise
  tunedSpeed: 0.7,
  depthRange: [0.22, 0.68],
  turnRadius: 2.2,
  agility: 0.06,
  eyesight: 260,
  momentum: 0.55,
  angMomentum: 0.022,
  maxAccel: 0.5,
  cruise: 0.7,
  glow: 2,
  computePeriod: (size, _grown, pace) => 26 * size * pace,
  computeAmplitude: (size) => 2 * size, // a deep, sweeping arc
  rig: rigs.spine({
    profile: WHALE_SHARK_PROFILE,
    sizeMult: 2.25,
    gait: 'wave',
    neck: 4,
    headSwing: 0.35,
    roundSnout: true, // on a head this wide, a broad, flat front
    fins: [
      { at: 5, width: 4.1, length: 0.66, paired: true, marked: true }, // spotted too
      { at: 13, width: 1.4, length: 0.36, paired: true },
      { at: 10, width: 0.6, length: 0.42, paired: false, side: 1, above: true }, // dorsal, leaning: a ridge from above
      { at: 16, width: 0.9, length: 0.5, paired: false, side: -1 }, // the caudal fin's lower lobe, off to one side
    ],
  }),
  pattern: patterns.whaleShark({ base: [66, 94, 114], fin: [54, 78, 96], spot: [216, 232, 238] }),
  behaviors: [
    behaviors.wander({ amplitude: 0.003, freq: 4600, cruiseFactor: 0.9 }),
    behaviors.diveCycle({ zMin: 0.2, zMax: 0.65, periodSec: 44 }),
    behaviors.flee({ pointerScale: 2 }),
    behaviors.keepDepth(),
  ],
});

/** Striped marlin: hunt in small groups, herding schooling fish into bait balls and slashing through them. */
export const stripedMarlin = defineSpecies({
  id: 'striped-marlin',
  tags: ['predator', 'billfish'],
  size: [7.5, 9],
  speed: [2.2, 2.5],
  tunedSpeed: 2.6,
  depthRange: [0.2, 0.45],
  turnRadius: 0.35,
  agility: 0.14,
  eyesight: 520,
  momentum: 0.3,
  angMomentum: 0.07,
  maxAccel: 0.9,
  steerMemory: 0.85,
  cruise: 0.3,
  glow: 1.5,
  computePeriod: (size, _grown, pace) => 15 * size * pace,
  computeAmplitude: (size) => 3.15 * size, // a stiff body, the tail doing the work
  rig: rigs.spine({
    profile: STRIPED_MARLIN_PROFILE,
    sizeMult: 1.35,
    gait: 'wave',
    neck: 7, // the bill and head held straight
    headSwing: 0.2,
    fins: [
      { at: 6, width: 5, length: 0.28, paired: true, fold: 1.15, shape: [0.25, 0.5, 0.72, 0.88, 0.97, 1] }, // long pectorals, splayed out slow, swept back near flush at speed
      { at: 20, width: 1.3, length: 0.5, paired: false, side: -1 }, // the tail's lower lobe, off to one side
    ],
    // The tall sail, laid over toward the inside of a turn, raised slow and folded flush at speed.
    dorsal: { from: 6, widths: [0.6, 3.2, 3.4, 3.0, 2.4, 1.8, 1.3, 0.9, 0.6, 0.4, 0.25], sail: 0.06 },
  }),
  pattern: patterns.stripes({
    base: [26, 32, 46],
    fin: [120, 190, 240],
    band: [175, 195, 255],
    dorsal: [58, 54, 130],
    bill: { color: [176, 198, 222], to: 0.17 },
    count: 15,
    span: [0.24, 0.8],
    tail: 0.84,
  }),
  behaviors: [
    behaviors.flee({ pointerScale: 4 }),
    behaviors.keepDepth(),
    behaviors.wander({ amplitude: 0.012, freq: 2600, cruiseFactor: 0.45 }), // a lazy meander between hunts
    behaviors.baitBallHunt({ preyTags: ['prey'], rest: 12 }),
  ],
});

export const leopardShark = defineSpecies({
  id: 'leopard-shark',
  tags: ['shark', 'predator'],
  size: [6.5, 8.2],
  speed: [0.95, 1.1],
  tunedSpeed: 1.6,
  depthRange: [0.6, 0.82],
  turnRadius: 1.1,
  agility: 0.14,
  eyesight: 180,
  momentum: 0.35,
  angMomentum: 0.045,
  maxAccel: 0.85,
  cruise: 0.55,
  glow: 1,
  computePeriod: (size, _grown, pace) => (48 * size * 0.8 * pace) / 1.4,
  computeAmplitude: (size) => 1.65 * size,
  rig: rigs.spine({
    profile: LEOPARD_SHARK_PROFILE,
    sizeMult: 1.35,
    gait: 'wave',
    neck: 3,
    headSwing: 1.1,
    roundSnout: true,
    fins: [
      { at: 4, width: 3.1, length: 0.65, paired: true },
      { at: 9, width: 1.3, length: 0.35, paired: true },
      { at: 6, width: 0.85, length: 0.38, paired: false, side: 1, above: true },
    ],
    tail: { length: 2.3, width: 0.34, shape: 'forked' },
  }),
  pattern: patterns.saddles({
    base: [164, 152, 124],
    fin: [142, 132, 108],
    marking: [62, 54, 42],
    count: 7,
  }),
  behaviors: [
    behaviors.flock({ personalSpace: 75, flockDistance: 4000, matchVelFactor: 600, separationScale: 0.9 }),
    behaviors.wander({ amplitude: 0.005, freq: 3000, cruiseFactor: 0.85 }),
    behaviors.flee({ pointerScale: 10 }),
    behaviors.keepDepth(),
  ],
});

export const garibaldi = defineSpecies({
  id: 'garibaldi',
  tags: ['resident', 'garibaldi'],
  size: [3.6, 4.6],
  speed: [1.15, 1.25],
  depthRange: [0.32, 0.52],
  agility: 0.42,
  eyesight: 65,
  momentum: 0.3,
  angMomentum: 0.09,
  maxAccel: 1,
  cruise: 0.25,
  glow: 1.5,
  rig: rigs.spine({
    profile: [0.35, 0.72, 0.96, 1.0, 0.9, 0.68, 0.42, 0.2],
    sizeMult: 1.15,
    gait: 'headLead',
    tail: { length: 1.6, width: 0.45, shape: 'forked' },
  }),
  pattern: patterns.solid({ r: [240, 255], g: [108, 138], b: [18, 42], finOffset: -18 }),
  behaviors: [
    behaviors.flock({ personalSpace: 14, flockDistance: 2800, matchVelFactor: 16, separationScale: 0.5 }),
    behaviors.homeToHabitat({ threatTags: ['predator', 'shark'], threatReach: 130, pointerReach: 110 }),
  ],
});

export const blueTang = defineSpecies({
  id: 'blue-tang',
  tags: ['prey', 'tang', 'fish'],
  size: [4.2, 5.4],
  speed: [1.05, 1.2],
  depthRange: [0.22, 0.42],
  agility: 0.36,
  eyesight: 120,
  momentum: 0.28,
  angMomentum: 0.075,
  maxAccel: 0.9,
  cruise: 0.35,
  glow: 1.8,
  rig: rigs.spine({
    profile: BLUE_TANG_PROFILE,
    sizeMult: 1.15,
    gait: 'headLead',
    roundSnout: true,
    fins: [{ at: 3, width: 1.65, length: 0.44, paired: true }],
    tail: { length: 1.9, width: 0.34, shape: 'forked' },
    dorsal: { from: 3, widths: [0, 0.12, 0.16, 0.12, 0] },
  }),
  pattern: patterns.blueTang(),
  behaviors: [
    behaviors.flock({ personalSpace: 26, flockDistance: 2400, matchVelFactor: 14, separationScale: 0.45 }),
    behaviors.reefCruise({ orbitScale: 1.25, hopInterval: [4, 9], strength: 0.05, cruiseFactor: 0.68 }),
    behaviors.wander({ amplitude: 0.006, freq: 2400, cruiseFactor: 0.65 }),
    behaviors.flee({ threatTags: ['predator'], threatScale: 1.1, pointerScale: 20 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
  ],
});

export const yellowTang = defineSpecies({
  id: 'yellow-tang',
  tags: ['prey', 'tang', 'fish'],
  size: [4.0, 5.2],
  speed: [1.05, 1.2],
  depthRange: [0.22, 0.44],
  agility: 0.38,
  eyesight: 120,
  momentum: 0.28,
  angMomentum: 0.08,
  maxAccel: 0.9,
  cruise: 0.35,
  glow: 1.8,
  rig: rigs.spine({
    profile: YELLOW_TANG_PROFILE,
    sizeMult: 1.12,
    gait: 'headLead',
    fins: [{ at: 3, width: 1.5, length: 0.4, paired: true }],
    tail: { length: 1.75, width: 0.32, shape: 'forked' },
    dorsal: { from: 3, widths: [0, 0.12, 0.15, 0.1, 0] },
  }),
  pattern: patterns.yellowTang(),
  behaviors: [
    behaviors.flock({ personalSpace: 24, flockDistance: 2400, matchVelFactor: 14, separationScale: 0.45 }),
    behaviors.reefCruise({ orbitScale: 1.25, hopInterval: [4, 9], strength: 0.05, cruiseFactor: 0.68 }),
    behaviors.wander({ amplitude: 0.007, freq: 2200, cruiseFactor: 0.65 }),
    behaviors.flee({ threatTags: ['predator'], threatScale: 1.1, pointerScale: 20 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
  ],
});

export const anthias = defineSpecies({
  id: 'anthias',
  tags: ['prey', 'schooling', 'anthias', 'fish'],
  size: [3.2, 4.4],
  speed: [1.15, 1.3],
  depthRange: [0.16, 0.34],
  agility: 0.44,
  eyesight: 110,
  momentum: 0.24,
  angMomentum: 0.095,
  maxAccel: 0.95,
  cruise: 0.36,
  glow: 2,
  rig: rigs.spine({
    profile: ANTHIAS_PROFILE,
    sizeMult: 1.05,
    gait: 'headLead',
    fins: [{ at: 2, width: 1.2, length: 0.32, paired: true }],
    tail: { length: 2.35, width: 0.34, shape: 'forked' },
  }),
  pattern: patterns.anthias(),
  behaviors: [
    behaviors.flock({ personalSpace: 16, flockDistance: 1400, matchVelFactor: 5, separationScale: 0.25 }),
    behaviors.reefCruise({ orbitScale: 1.45, hopInterval: [6, 12], strength: 0.032, cruiseFactor: 0.72 }),
    behaviors.flee({ threatTags: ['predator'], threatScale: 1.1, pointerScale: 20 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
  ],
});

export const parrotfish = defineSpecies({
  id: 'parrotfish',
  tags: ['parrotfish', 'fish'],
  size: [4.6, 5.8],
  speed: [0.95, 1.1],
  depthRange: [0.28, 0.52],
  turnRadius: 0.55,
  agility: 0.26,
  eyesight: 150,
  momentum: 0.42,
  angMomentum: 0.055,
  maxAccel: 0.8,
  cruise: 0.35,
  glow: 1.8,
  computePeriod: (_size, grown, pace) => 50 * 5.6 * 0.65 * pace * (0.75 + 0.4 * grown),
  computeAmplitude: (size) => 0.9 * size,
  rig: rigs.spine({
    profile: PARROTFISH_PROFILE,
    sizeMult: 1.18,
    gait: 'wave',
    neck: 2,
    roundSnout: true,
    fins: [{ at: 3, width: 1.35, length: 0.36, paired: true, shape: [0.3, 0.65, 0.92, 1.0, 0.84, 0.5] }],
    tail: { length: 1.75, width: 0.36, shape: 'forked' },
    dorsal: { from: 2, widths: [0, 0.14, 0.18, 0.18, 0.16, 0.12, 0] },
  }),
  pattern: patterns.parrotfish(),
  behaviors: [
    behaviors.flock({ personalSpace: 65, flockDistance: 4500, matchVelFactor: 120, separationScale: 0.65 }),
    behaviors.reefCruise({ orbitScale: 1.35, hopInterval: [6, 12], strength: 0.045, cruiseFactor: 0.7 }),
    behaviors.wander({ amplitude: 0.005, freq: 3400, cruiseFactor: 0.68 }),
    behaviors.flee({ threatTags: ['predator'], threatScale: 0.8, pointerScale: 18 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
  ],
});

export const triggerfish = defineSpecies({
  id: 'triggerfish',
  tags: ['triggerfish', 'fish'],
  size: [4.8, 6.2],
  speed: [0.85, 1.0],
  depthRange: [0.26, 0.48],
  turnRadius: 0.5,
  agility: 0.28,
  eyesight: 150,
  momentum: 0.38,
  angMomentum: 0.055,
  maxAccel: 0.8,
  cruise: 0.32,
  glow: 1.6,
  computePeriod: (_size, grown, pace) => 50 * 5.2 * 0.72 * pace * (0.8 + 0.35 * grown),
  computeAmplitude: (size) => 0.85 * size,
  rig: rigs.spine({
    profile: TRIGGERFISH_PROFILE,
    sizeMult: 1.22,
    gait: 'wave',
    neck: 3,
    fins: [{ at: 3, width: 1.55, length: 0.38, paired: true }],
    tail: { length: 1.9, width: 0.34, shape: 'forked' },
    dorsal: { from: 4, widths: [0, 0.16, 0.2, 0.16, 0.08, 0] },
  }),
  pattern: patterns.triggerfish(),
  behaviors: [
    behaviors.flock({ personalSpace: 85, flockDistance: 3000, matchVelFactor: 200, separationScale: 0.85 }),
    behaviors.reefCruise({ orbitScale: 1.4, hopInterval: [5, 11], strength: 0.048, cruiseFactor: 0.68 }),
    behaviors.wander({ amplitude: 0.005, freq: 2900, cruiseFactor: 0.65 }),
    behaviors.flee({ pointerScale: 16 }),
    behaviors.keepDepth(),
    behaviors.holdCurrent(),
  ],
});

export const bluefinTrevally = defineSpecies({
  id: 'bluefin-trevally',
  tags: ['predator', 'trevally', 'fish'],
  size: [8.4, 10.2],
  speed: [1.35, 1.55],
  tunedSpeed: 1.15,
  depthRange: [0.2, 0.42],
  turnRadius: 0.85,
  agility: 0.09,
  eyesight: 440,
  momentum: 0.55,
  angMomentum: 0.04,
  maxAccel: 0.6,
  steerMemory: 0.85,
  cruise: 0.72,
  glow: 1.8,
  computePeriod: (size, _grown, pace) => 16 * size * pace,
  computeAmplitude: (size) => 1.3 * size,
  rig: rigs.spine({
    profile: TREVALLY_PROFILE,
    sizeMult: 1.38,
    gait: 'wave',
    neck: 4,
    headSwing: 0.18,
    fins: [
      // Characteristic curved sickle/crescent pectoral fins: wide when cruising, swept back during a strike.
      { at: 4, width: 4.1, length: 0.62, paired: true, fold: 0.7, crescent: true },
    ],
    tail: { length: 2.6, width: 0.36, shape: 'forked' },
    dorsal: { from: 5, widths: [0, 0.16, 0.24, 0.22, 0.18, 0.14, 0.1, 0] },
  }),
  pattern: patterns.bluefinTrevally(),
  behaviors: [
    behaviors.flock({ personalSpace: 75, flockDistance: 900, matchVelFactor: 10, separationScale: 0.5 }),
    behaviors.wander({ amplitude: 0.004, freq: 3800, cruiseFactor: 0.76 }),
    behaviors.baitBallHunt({ preyTags: ['prey'], rest: 16, tire: 14, strikeEvery: [2.8, 4.8], strikes: [2, 3] }),
    behaviors.flee({ pointerScale: 5 }),
    behaviors.keepDepth(),
  ],
});

export const species = {
  reefFish,
  reefShark,
  salmon,
  koi,
  damsel,
  mantaRay,
  eagleRay,
  mobula,
  humpbackWhale,
  orca,
  whaleShark,
  stripedMarlin,
  leopardShark,
  garibaldi,
  blueTang,
  yellowTang,
  anthias,
  parrotfish,
  triggerfish,
  bluefinTrevally,
} as const;
