import type { CharacterBehavior } from '../engine/behavior';
import { parseMoves, validateReferences, validateVariants, type CharacterJson } from '../engine/moves';
import type { CharacterData } from '../engine/types';
import { applyMovePoses } from '../engine/movePoses';
import { addMotionRows, standardAnimations } from './common';
import movesJson from './meridian.moves.json';
import fxJson from './meridian.fx.json';
import { validateFx, type CharacterFx } from '../engine/fxTypes';

const fx = fxJson as unknown as CharacterFx;
validateFx('meridian', fx);

const json = movesJson as unknown as CharacterJson;
const moves = parseMoves(json as never, 'meridian');
validateReferences(moves, json.projectiles, json.deployables, 'meridian');

/**
 * EDGE: Meridian's blade sharpens with precision. A blow landed with the blade's tip (a hitbox tagged `fx: 'pierce'`) adds a
 * notch, a counter whose answer lands fills it outright. Each notch strengthens Sunlance (the neutral special: a longer,
 * harder lance per notch, piercing at a full edge), and at EDGE_MAX the side special becomes Zenith Rend, which spends it all.
 * Set EDGE_ENABLED to false to switch the mechanic off (Sunlance stays at its first form, the side special Sundering Step).
 */
export const EDGE_ENABLED = true;
export const EDGE_MAX = 3;
/** Hit element that marks the blade's tip (the sweet spot): a stab ('pierce'); the rest of the blade cuts ('slash'). */
export const TIPPER_FX = 'pierce';

/** Sunlance grows with every notch of EDGE; at a full edge the side special is Zenith Rend. */
const variants = {
  neutralB: { key: 'edge', ids: ['neutralB_0', 'neutralB_1', 'neutralB_2', 'neutralB_3'] },
  sideB: { key: 'keen', ids: ['sideB_0', 'sideB_1'] },
};
validateVariants(variants, moves, 'meridian');

const behavior: CharacterBehavior = {
  onTick(f) {
    f.res.keen = EDGE_ENABLED && (f.res.edge ?? 0) >= EDGE_MAX ? 1 : 0;
  },
  onHitDealt(f, victim, hb, _damage, world) {
    // only the blade's own tip counts (a Sunlance landing meanwhile does not), and Zenith Rend never refills what it spent
    if (!EDGE_ENABLED || hb.fx !== TIPPER_FX || !f.move?.hitboxes.includes(hb) || f.move.id === 'sideB_1') return;
    // a counter whose answer lands hones the edge fully (a counter that only caught a distant shot earns nothing)
    f.res.edge = f.move.id === 'riposte' ? EDGE_MAX : Math.min(EDGE_MAX, (f.res.edge ?? 0) + 1);
    world.emit('fx', f, victim.x, victim.y, f.facing, 0, f.res.edge >= EDGE_MAX ? 'edgeFull' : 'tipGlint');
  },
  onSpawn(f) {
    f.res.edge = 0;
    f.res.keen = 0;
  },
};

/** Rows Meridian uses: the standard set (every attack gets its own pose row from applyMovePoses). */
function meridianAnimations(): CharacterData['sprite']['animations'] {
  return standardAnimations(['castF', 'castD', 'dashS']);
}

/**
 * Meridian: a sun-glass duelist. A long glass-bright sword whose tip is the sweet spot on nearly every swing, quick precise
 * aerials, Sunlance (neutral: a lance of light thrown from the free hand, stronger per EDGE notch), Sundering Step (side: a
 * gliding cut that also recovers sideways), Solar Arc (up: she rides a burst of sunlight up and over, then is helpless) and
 * Turning Hour (down: a counter). EDGE: tip hits and landed counters hone the blade; a full edge makes Zenith Rend.
 */
export const meridian: CharacterData = {
  id: 'meridian',
  fx,
  variants,
  name: 'Meridian',
  tagline: 'Sun-glass duelist. Strike with the tip, answer every blow.',
  difficulty: 4,
  persona: {
    intro: 'Meridian keeps true noon at the Dial. Someone stole its sun-glass, and the trail leads into the arena.',
    bio: 'The last Warden of the Dial, an orbital observatory that measures true noon for a thousand worlds. Meridian fights with the Noonglass, a sword of hardened light, and answers every blow on the stroke of the hour.',
    taunt: 'Strike first. I will answer.',
    taunts: [
      'Strike first. I will answer.',
      'Every swing has a tip. Find it, or feel it.',
      'The hour is mine to keep.',
      'Patience is a blade, too.',
    ],
    epilogue: 'The sun-glass is home and true noon shines again. Meridian marks the hour, then sits down to watch it pass.',
    victory: 'Right on the hour.',
    victories: [
      'Right on the hour.',
      'You struck. I answered.',
      'The tip never lies.',
    ],
    rival: {
      taunt: 'Vex. The Dial\'s sun-glass, if you please. I will only ask the once.',
      victory: 'The glass comes home, Vex. Steal the time to run while you still have it.',
    },
  },
  stats: {
    weight: 94,
    runSpeed: 2.9,
    airSpeed: 2.3,
    groundAccel: 0.38,
    groundFriction: 0.4,
    airAccel: 0.2,
    airFriction: 0.06,
    gravity: 0.5,
    fallSpeed: 6.2,
    fastFallSpeed: 9.6,
    jumpHeight: 66,
    shortHopHeight: 28,
    doubleJumpHeight: 56,
    doubleJumps: 1,
    jumpsquatFrames: 3,
  },
  body: { width: 15, height: 27, footHalfWidth: 5 },
  sprite: {
    frameSize: 160,
    frameWidth: 208, // room for the blade
    pixelScale: 0.29,
    animations: meridianAnimations(),
    placeholder: {
      art: 'hi',
      skin: '#e6c2a0',
      armor: '#e9e4f2',
      armorDark: '#3b3f74',
      accent: '#ffc86a',
      outline: '#10122a',
      build: { shoulderW: 10.5, torsoH: 9.5, legH: 13, headSize: 5.6, armLen: 9, helmet: 'crest' },
      weapon: 'blades',
      extras: ['cloak'],
    },
  },
  moves,
  projectiles: json.projectiles,
  resources: { edge: 0, keen: 0 },
  ultimate: { cost: 100, gainDealt: 0.32, gainTaken: 0.42 },
  hud: { resource: 'edge', max: EDGE_MAX, color: 0xffc86a, hotAt: EDGE_MAX, marks: [1, 2] },
  behavior,
};

applyMovePoses(meridian);
addMotionRows(meridian); // full-motion rows (after the prune in applyMovePoses)
