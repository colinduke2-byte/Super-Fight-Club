import { describe, expect, it } from 'vitest';
import { attackDecel, chargeHold, slidePath, travel } from '../src/ai/moveInfo';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput } from '../src/engine/buttons';
import { Fighter } from '../src/engine/fighter';
import { World } from '../src/engine/world';
import { STAGES } from '../src/stages';
import type { StageData } from '../src/engine/types';

/** Classic with its main floor made of ice (or left plain). */
function floor(ice: boolean): StageData {
  const st = STAGES.classic;
  return { ...st, platforms: st.platforms.map((p, i) => (i === 0 && ice ? { ...p, surface: 'ice' as const } : p)) };
}

/**
 * Starts `move` (a special on `slot`) with the fighter sliding at `v0` toward its facing, holding Special for `hold` ticks from
 * the press, and returns how far it really travelled until the move ended (and slid to a stop).
 */
function engineSlide(char: string, v0: number, hold: number, ice: boolean): number {
  const world = new World(floor(ice));
  const f = new Fighter(0, CHARACTERS[char]);
  world.addFighter(f);
  const pl = world.platforms[0];
  f.spawn(pl.x + 30, pl.top - 1, 1); // from the far end: room for the longest slide
  const inp = makeInput();
  for (let t = 0; t < 30; t++) world.step([inp]);
  const x0 = f.x;
  f.vx = v0;
  for (let t = 0; t < 240; t++) {
    const held = t < Math.max(2, hold) ? Button.Special : 0;
    inp.pressed = t === 0 ? Button.Special : 0;
    inp.released = t === Math.max(2, hold) ? Button.Special : 0;
    inp.held = held;
    world.step([inp]);
    if (t > 10 && f.state !== 'attack' && Math.abs(f.vx) < 0.01) break;
  }
  return f.x - x0;
}

describe('CPU lunge prediction (slidePath)', () => {
  const brick = CHARACTERS.brick;
  const shoulder = brick.moves.neutralB;
  const decel = attackDecel(brick);

  it('from a standstill it is the plain travel', () => {
    const [fwd, back] = slidePath(shoulder, decel, 0);
    expect(back).toBe(0);
    expect(Math.abs(fwd - travel(shoulder, decel))).toBeLessThan(5);
  });

  it('counts a held charge only up to what the button hold gives', () => {
    expect(chargeHold(shoulder, 0)).toBe(0);
    expect(chargeHold(shoulder, shoulder.charge!.frame)).toBe(0);
    expect(chargeHold(shoulder, 26)).toBe(26 - shoulder.charge!.frame);
    expect(chargeHold(brick.moves.fsmash, 500)).toBe(brick.moves.fsmash.charge!.max); // a plain charge releases at its max
    expect(chargeHold(brick.moves.jab, 26)).toBe(0);
  });

  // the Reactor case: a sprint into a held Charge Shoulder on an ice patch went twice as far as `travel` said
  for (const [v0, hold, ice] of [
    [0, 0, false],
    [2.4, 0, false],
    [2.4, 26, false],
    [0, 26, true],
    [2.4, 26, true],
  ] as const) {
    it(`matches the engine: Charge Shoulder at ${v0} px/f, held ${hold}, ${ice ? 'ice' : 'plain floor'}`, () => {
      const real = engineSlide('brick', v0, hold, ice);
      const [fwd] = slidePath(shoulder, decel * (ice ? 0.15 : 1), v0, chargeHold(shoulder, hold));
      // a prediction that falls short is the dangerous side: never more than a few px under the real slide
      expect(fwd, `real ${real.toFixed(1)}`).toBeGreaterThan(real - 4);
      expect(fwd, `real ${real.toFixed(1)}`).toBeLessThan(real + 12);
    });
  }

  // the charge bank (CPU plan 'bank': Special held 66 frames, Shield at 62 stores the charge): the move never gets past its
  // charge frame, so the whole slide is at attack friction (slidePath with no move)
  for (const [v0, ice] of [
    [2.4, false],
    [2.4, true],
  ] as const) {
    it(`matches the engine: a banked charge entered at ${v0} px/f, ${ice ? 'ice' : 'plain floor'}`, () => {
      const world = new World(floor(ice));
      const f = new Fighter(0, brick);
      world.addFighter(f);
      const pl = world.platforms[0];
      f.spawn(pl.x + 30, pl.top - 1, 1);
      const inp = makeInput();
      for (let t = 0; t < 30; t++) world.step([inp]);
      const x0 = f.x;
      f.vx = v0;
      for (let t = 0; t < 240; t++) {
        inp.held = t < 66 ? Button.Special : 0;
        inp.pressed = t === 0 ? Button.Special : t === 62 ? Button.Shield : 0;
        if (t === 62) inp.held |= Button.Shield;
        world.step([inp]);
        if (t > 70 && f.state !== 'attack' && Math.abs(f.vx) < 0.01) break;
      }
      expect(f.res.punch, 'the charge was banked').toBeGreaterThan(0);
      const real = f.x - x0;
      const [fwd] = slidePath(undefined, decel * (ice ? 0.15 : 1), v0);
      expect(fwd, `real ${real.toFixed(1)}`).toBeGreaterThan(real - 4);
      expect(fwd, `real ${real.toFixed(1)}`).toBeLessThan(real + 12);
    });
  }

  // a dash that hops off the floor (Meridian's side special: a small lift-off, then air friction until it lands)
  for (const [edge, v0] of [
    [0, 0],
    [0, 2.4],
    [999, 0],
    [999, 2.4],
  ] as const) {
    it(`matches the engine: Meridian's ${edge ? 'keen ' : ''}side special at ${v0} px/f (airborne part included)`, () => {
      const md = CHARACTERS.meridian;
      const world = new World(floor(false));
      const f = new Fighter(0, md);
      world.addFighter(f);
      const pl = world.platforms[0];
      f.spawn(pl.x + 30, pl.top - 1, 1);
      const inp = makeInput();
      for (let t = 0; t < 30; t++) world.step([inp]);
      f.res.edge = edge; // a full edge meter makes the keen (longer) dash
      const x0 = f.x;
      f.vx = v0;
      let id = '';
      for (let t = 0; t < 200; t++) {
        inp.held = t < 2 ? Button.Special : 0;
        inp.pressed = t === 0 ? Button.Special : 0;
        inp.stickX = t < 2 ? 1 : 0;
        world.step([inp]);
        if (f.move) id = f.move.id;
        if (t > 10 && f.state !== 'attack' && f.grounded && Math.abs(f.vx) < 0.01) break;
      }
      expect(id).toMatch(/^sideB/);
      const real = f.x - x0;
      const s = md.stats;
      const [fwd] = slidePath(md.moves[id], attackDecel(md), v0, 0, 0, { gravity: s.gravity, friction: s.airFriction, fall: s.fallSpeed });
      expect(fwd, `real ${real.toFixed(1)}`).toBeGreaterThan(real - 4);
      expect(fwd, `real ${real.toFixed(1)}`).toBeLessThan(real + 12);
    });
  }

  // a teleport (Vex's Blink Strike, aimed straight at the rival as the CPU does: stick forward through the teleport frame)
  it("matches the engine: Vex's Blink Strike aimed forward (the teleport's distance included)", () => {
    const vx = CHARACTERS.vex;
    const world = new World(floor(false));
    const f = new Fighter(0, vx);
    world.addFighter(f);
    const pl = world.platforms[0];
    f.spawn(pl.x + 30, pl.top - 1, 1);
    const inp = makeInput();
    for (let t = 0; t < 30; t++) world.step([inp]);
    const x0 = f.x;
    let id = '';
    for (let t = 0; t < 200; t++) {
      inp.held = t < 2 ? Button.Special : 0;
      inp.pressed = t === 0 ? Button.Special : 0;
      inp.stickX = t > 0 && t < 10 ? 1 : 0; // neutral on the press (neutral special), forward by the teleport frame
      world.step([inp]);
      if (f.move) id = f.move.id;
      if (t > 10 && f.state !== 'attack' && f.grounded && Math.abs(f.vx) < 0.01) break;
    }
    expect(id).toBe('neutralB');
    const real = f.x - x0;
    expect(real).toBeGreaterThan(40); // it did blink forward
    const s = vx.stats;
    const [fwd] = slidePath(vx.moves.neutralB, attackDecel(vx), 0, 0, 0, { gravity: s.gravity, friction: s.airFriction, fall: s.fallSpeed });
    expect(fwd, `real ${real.toFixed(1)}`).toBeGreaterThan(real - 4);
    expect(fwd, `real ${real.toFixed(1)}`).toBeLessThan(real + 12);
  });

  it('the standstill travel badly under-reads a sprint into a held shoulder on ice (the bug it replaces)', () => {
    const real = engineSlide('brick', 2.4, 26, true);
    expect(travel(shoulder, decel)).toBeLessThan(real / 2);
  });
});
