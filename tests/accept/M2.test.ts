import { describe, expect, it } from 'vitest';
import { brick } from '../../src/characters/brick';
import { Button, makeInput, type FighterInput } from '../../src/engine/buttons';
import { deliverHit } from '../../src/engine/combat';
import { Fighter } from '../../src/engine/fighter';
import type { HitboxDef } from '../../src/engine/moves';
import type { CharacterData, CharacterStats } from '../../src/engine/types';
import { World } from '../../src/engine/world';
import { sandboxStage } from '../../src/stages/sandbox';

/**
 * M2 "Defence" acceptance:
 *  1. Jab reset: a 'downed' fighter hit by a weak hit (<= 7%) is forced up into a short non-actionable state (a 'jabReset'
 *     world event), at most twice per knockdown; strong hits (and the 3rd weak hit) launch as today.
 *  2. Per-fighter defensive stats: optional CharacterStats rollFrames, rollSpeed, spotdodgeFrames, airDodgeSpeed, shieldSize
 *     (absent = today's global constants, so existing scenarios hash the same).
 *  3. Determinism.
 */

const inp = (o: Partial<FighterInput> = {}): FighterInput => ({ ...makeInput(), ...o });
const press = (b: number, o: Partial<FighterInput> = {}): FighterInput => inp({ pressed: b, held: b, ...o });

/** Not-yet-existing stat fields go through a loose record so tsc stays clean. */
type DefStats = Partial<Record<'rollFrames' | 'rollSpeed' | 'spotdodgeFrames' | 'airDodgeSpeed' | 'shieldSize', number>>;
const withStats = (extra: DefStats): CharacterData => ({ ...brick, stats: { ...brick.stats, ...extra } as unknown as CharacterStats });

// ---------------------------------------------------------------------------------------------
// Jab reset
// ---------------------------------------------------------------------------------------------

interface Rig {
  world: World;
  a: Fighter;
  b: Fighter;
  events: string[];
  tick: (ia?: FighterInput, ib?: FighterInput) => void;
}

function rig(): Rig {
  const world = new World(sandboxStage);
  const a = new Fighter(0, brick);
  const b = new Fighter(1, brick);
  world.addFighter(a);
  world.addFighter(b);
  a.spawn(-20, -1, 1);
  b.spawn(20, -1, -1);
  const events: string[] = [];
  world.listener = (t) => events.push(t as string);
  const tick = (ia = inp(), ib = inp()): void => world.step([ia, ib]);
  for (let i = 0; i < 125; i++) tick();
  events.length = 0;
  return { world, a, b, events, tick };
}

/** b lying on the floor after a missed tech, a few frames in. */
function downedRig(): Rig {
  const r = rig();
  r.b.setState('downed');
  r.b.invuln = 0;
  for (let i = 0; i < 3; i++) r.tick();
  expect(r.b.state).toBe('downed');
  expect(r.b.grounded).toBe(true);
  r.events.length = 0;
  return r;
}

/** A real hitbox from Brick's move data, delivered through the shared hit resolution (as a melee hit from a). */
function hitWith(r: Rig, moveId: string): HitboxDef {
  const hb = brick.moves[moveId].hitboxes[0];
  deliverHit(r.world, { atk: r.a, ownerId: r.a.id, def: r.b, hb, damage: hb.damage, facing: 1, originX: r.a.x, kbMult: 1 });
  return hb;
}

const jabResets = (r: Rig): number => r.events.filter((e) => e === 'jabReset').length;

/** Victim mashing every option: any of these states means it got to act. */
const ACTED = new Set(['attack', 'jumpsquat', 'air', 'shield', 'roll', 'spotdodge', 'grab', 'holding', 'run', 'dash']);
const mash = [Button.Attack, Button.Jump, Button.Shield, Button.Special, Button.Grab];

/** Steps n frames with b mashing; returns the states b was in. */
function mashFrames(r: Rig, n: number): { states: string[]; airborne: boolean } {
  const states: string[] = [];
  let airborne = false;
  for (let i = 0; i < n; i++) {
    const btn = mash[i % mash.length];
    r.tick(inp(), press(btn, { stickX: i % 2 ? 1 : -1 }));
    states.push(r.b.state);
    if (!r.b.grounded) airborne = true;
  }
  return { states, airborne };
}

describe('M2 jab reset', () => {
  for (const moveId of ['jab1', 'dtilt', 'utilt']) {
    it(`a weak hit (${moveId}, ${brick.moves[moveId].hitboxes[0].damage}%) on a downed fighter forces it up, not launched, with no action for >= 10 frames`, () => {
      const r = downedRig();
      const hb = brick.moves[moveId].hitboxes[0];
      expect(hb.damage).toBeLessThanOrEqual(7);
      hitWith(r, moveId);
      expect(r.b.damage).toBeCloseTo(hb.damage, 5); // the hit still deals its damage
      expect(jabResets(r)).toBe(1);
      expect(r.b.state).not.toBe('downed');
      expect(r.b.state).not.toBe('hitstun'); // forced up, not tumbling
      const { states, airborne } = mashFrames(r, 10);
      expect(airborne).toBe(false);
      for (const s of states) {
        expect(ACTED.has(s), `acted in state ${s}`).toBe(false);
        expect(s).not.toBe('hitstun');
        expect(s).not.toBe('downed');
      }
      // short: it is back to a neutral, actionable stance within a second without input
      let back = false;
      for (let i = 0; i < 60 && !back; i++) {
        r.tick();
        back = r.b.state === 'idle';
      }
      expect(back).toBe(true);
    });
  }

  it('a strong hit (fsmash) on a downed fighter launches it as today (no jab reset)', () => {
    const r = downedRig();
    hitWith(r, 'fsmash');
    expect(jabResets(r)).toBe(0);
    expect(r.b.state).toBe('hitstun');
    let airborne = !r.b.grounded;
    for (let i = 0; i < 15; i++) {
      r.tick();
      if (!r.b.grounded) airborne = true;
    }
    expect(airborne).toBe(true);
  });

  it('a weak hit on a standing fighter is an ordinary hit (no jab reset)', () => {
    const r = rig();
    hitWith(r, 'jab1');
    expect(jabResets(r)).toBe(0);
    expect(r.b.state).toBe('hitstun');
  });

  it('at most 2 jab resets per knockdown: the 3rd weak hit launches normally', () => {
    const r = downedRig();
    const waitHitlag = (): void => {
      for (let i = 0; i < 30 && r.b.hitlag > 0; i++) r.tick();
    };
    hitWith(r, 'jab1');
    expect(jabResets(r)).toBe(1);
    waitHitlag();
    hitWith(r, 'jab1');
    expect(jabResets(r)).toBe(2);
    expect(r.b.state).not.toBe('hitstun');
    waitHitlag();
    hitWith(r, 'dtilt');
    expect(jabResets(r)).toBe(2); // no third reset
    expect(r.b.state).toBe('hitstun');
  });
});

// ---------------------------------------------------------------------------------------------
// Per-fighter defensive stats
// ---------------------------------------------------------------------------------------------

function solo(data: CharacterData, x = -60): { world: World; f: Fighter; tick: (i?: FighterInput) => void } {
  const world = new World(sandboxStage);
  const f = new Fighter(0, data);
  world.addFighter(f);
  f.spawn(x, -2, 1);
  const tick = (i = inp()): void => world.step([i]);
  for (let i = 0; i < 125; i++) tick();
  f.invuln = 0;
  return { world, f, tick };
}

function raiseShield(s: ReturnType<typeof solo>): void {
  s.tick(press(Button.Shield));
  for (let i = 0; i < 6; i++) s.tick(inp({ held: Button.Shield }));
  expect(s.f.state).toBe('shield');
}

/** Roll right out of shield; frames spent in 'roll', distance covered, peak speed. */
function measureRoll(data: CharacterData): { frames: number; dist: number; peak: number } {
  const s = solo(data);
  raiseShield(s);
  const x0 = s.f.x;
  s.tick(inp({ held: Button.Shield, stickX: 1 })); // flick
  let frames = 0;
  let peak = 0;
  for (let i = 0; i < 80; i++) {
    if (s.f.state === 'roll') {
      frames++;
      peak = Math.max(peak, Math.abs(s.f.vx));
    }
    s.tick();
  }
  expect(frames).toBeGreaterThan(0);
  return { frames, dist: s.f.x - x0, peak };
}

function measureSpot(data: CharacterData): number {
  const s = solo(data);
  raiseShield(s);
  s.tick(inp({ held: Button.Shield, stickY: 1 })); // down flick
  let frames = 0;
  for (let i = 0; i < 80; i++) {
    if (s.f.state === 'spotdodge') frames++;
    s.tick();
  }
  expect(frames).toBeGreaterThan(0);
  return frames;
}

/** Jump, then a sideways air dodge; peak horizontal speed during the dodge. */
function measureAirDodge(data: CharacterData): number {
  const s = solo(data);
  s.tick(press(Button.Jump));
  for (let i = 0; i < 12; i++) s.tick(inp({ held: Button.Jump }));
  expect(s.f.grounded).toBe(false);
  s.tick(press(Button.Shield, { stickX: 1 }));
  let peak = 0;
  for (let i = 0; i < 20; i++) {
    if (s.f.state === 'airdodge') peak = Math.max(peak, Math.abs(s.f.vx));
    s.tick();
  }
  expect(peak).toBeGreaterThan(0);
  return peak;
}

function shieldRadius(data: CharacterData): number {
  const s = solo(data);
  s.f.shieldHP = 50;
  return s.f.shieldRadius;
}

/** A scripted defence sequence (shield, roll, spot dodge, jump + air dodges) and the final world hash. */
function defenceScript(data: CharacterData): number {
  const s = solo(data);
  const script: FighterInput[] = [];
  const add = (i: FighterInput, n = 1): void => {
    for (let k = 0; k < n; k++) script.push(i);
  };
  add(press(Button.Shield));
  add(inp({ held: Button.Shield }), 20);
  add(inp({ held: Button.Shield, stickX: 1 }));
  add(inp(), 45);
  add(press(Button.Shield));
  add(inp({ held: Button.Shield }), 6);
  add(inp({ held: Button.Shield, stickY: 1 }));
  add(inp(), 40);
  add(press(Button.Jump));
  add(inp({ held: Button.Jump }), 10);
  add(press(Button.Shield, { stickX: -1 }));
  add(inp(), 60);
  add(press(Button.Jump));
  add(inp({ held: Button.Jump }), 10);
  add(press(Button.Shield));
  add(inp(), 60);
  for (const i of script) s.tick(i);
  return s.world.hash();
}

describe('M2 per-fighter defensive stats', () => {
  it('rollFrames sets how long the roll lasts', () => {
    const base = measureRoll(brick);
    const short = measureRoll(withStats({ rollFrames: 20 }));
    expect(short.frames).toBe(base.frames - 32 + 20);
  });

  it('rollSpeed sets the roll speed and so the distance covered', () => {
    const base = measureRoll(brick);
    const fast = measureRoll(withStats({ rollSpeed: 6.8 }));
    expect(fast.peak).toBeCloseTo(6.8, 1);
    expect(fast.dist / base.dist).toBeGreaterThan(1.6);
    expect(fast.dist / base.dist).toBeLessThan(2.4);
  });

  it('spotdodgeFrames sets how long the spot dodge lasts', () => {
    const base = measureSpot(brick);
    expect(measureSpot(withStats({ spotdodgeFrames: 12 }))).toBe(base - 24 + 12);
  });

  it('airDodgeSpeed scales the directional air dodge', () => {
    const base = measureAirDodge(brick);
    const fast = measureAirDodge(withStats({ airDodgeSpeed: 9.2 }));
    expect(fast / base).toBeGreaterThan(1.8);
    expect(fast / base).toBeLessThan(2.2);
  });

  it('shieldSize scales the shield bubble', () => {
    const base = shieldRadius(brick);
    expect(shieldRadius(withStats({ shieldSize: 1.5 })) / base).toBeCloseTo(1.5, 2);
    expect(shieldRadius(withStats({ shieldSize: 0.75 })) / base).toBeCloseTo(0.75, 2);
  });

  it('a fighter without the fields (or with them at the defaults) behaves exactly as today', () => {
    const h = defenceScript(brick);
    expect(defenceScript({ ...brick, stats: { ...brick.stats } })).toBe(h);
    expect(defenceScript(withStats({ rollFrames: 32, rollSpeed: 3.4, spotdodgeFrames: 24, airDodgeSpeed: 4.6, shieldSize: 1 }))).toBe(h);
    // and the fields are not ignored: a changed roll changes the run
    expect(defenceScript(withStats({ rollSpeed: 6.8 }))).not.toBe(h);
  });
});

// ---------------------------------------------------------------------------------------------
// Determinism
// ---------------------------------------------------------------------------------------------

describe('M2 determinism', () => {
  it('two identical runs (jab resets, a launch, custom defensive stats) end in the same world hash', () => {
    const run = (): number[] => {
      const r = downedRig();
      hitWith(r, 'jab1');
      for (let i = 0; i < 8; i++) r.tick();
      hitWith(r, 'dtilt');
      for (let i = 0; i < 8; i++) r.tick();
      hitWith(r, 'fsmash');
      for (let i = 0; i < 90; i++) r.tick();
      return [r.world.hash(), jabResets(r), defenceScript(withStats({ rollFrames: 20, rollSpeed: 5, spotdodgeFrames: 16, airDodgeSpeed: 6, shieldSize: 1.2 }))];
    };
    expect(run()).toEqual(run());
  });
});
