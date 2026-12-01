import { describe, expect, it } from 'vitest';
import { agni } from '../../src/characters/agni';
import { Button, makeInput, type FighterInput } from '../../src/engine/buttons';
import { Fighter } from '../../src/engine/fighter';
import type { StageData } from '../../src/engine/types';
import { World } from '../../src/engine/world';
import { classicStage } from '../../src/stages/classic';

// M1 "Movement" acceptance: teeter at open ledges, footstool jumps off a rival's head.
// Teeter is presentation-only: Fighter.anim returns 'teeter' while the state stays 'idle' (no new FighterState).
// Footstool emits a world event named 'footstool' on the tick it happens.

const inp = (o: Partial<FighterInput> = {}): FighterInput => ({ ...makeInput(), ...o });
const isTeeter = (f: Fighter): boolean => f.anim === 'teeter';
/** The rival was footstooled: a brief non-damaging tumble ('hitstun' with frames left, or a dedicated 'footstooled' state). */
const isStooled = (f: Fighter): boolean => (f.state === 'hitstun' && f.hitstun > 0) || (f.state as string) === 'footstooled';
const JUMP = inp({ pressed: Button.Jump, held: Button.Jump });
const HOLD_JUMP = inp({ held: Button.Jump });

function stepAll(world: World, inputs: FighterInput[], n = 1): void {
  for (let k = 0; k < n; k++) world.step(inputs);
}

// ---------------------------------------------------------------- teeter

function standAt(stage: StageData, x: number): { world: World; f: Fighter } {
  const world = new World(stage);
  const f = new Fighter(0, agni);
  world.addFighter(f);
  f.spawn(x, -2);
  stepAll(world, [inp()], 40);
  f.invuln = 0;
  return { world, f };
}

/** Idle (no input) for `n` frames; true if the fighter teetered on any of them. */
function idleTeeters(world: World, f: Fighter, n = 30): boolean {
  let seen = false;
  for (let i = 0; i < n; i++) {
    world.step([inp()]);
    if (isTeeter(f)) seen = true;
  }
  return seen;
}

const MAIN = classicStage.platforms[0]; // x -170..170, top y 0, open air on both sides

/** A floor whose right end runs into a tall solid wall, and a floor continued flush by another floor (no open air). */
const wallStage: StageData = {
  ...classicStage,
  id: 'm1-wall',
  platforms: [
    { x: -100, y: 0, w: 200, h: 70, kind: 'solid' },
    { x: 100, y: -90, w: 40, h: 160, kind: 'solid' },
  ],
  spawns: [{ x: 0, y: -4 }],
  hazards: undefined,
};
const flushStage: StageData = {
  ...classicStage,
  id: 'm1-flush',
  platforms: [
    { x: -100, y: 0, w: 200, h: 70, kind: 'solid' },
    { x: 100, y: 0, w: 200, h: 70, kind: 'solid' },
  ],
  spawns: [{ x: 0, y: -4 }],
  hazards: undefined,
};

describe('M1 teeter', () => {
  it('setup sanity: the fighter stands idle where it was put', () => {
    const { f } = standAt(classicStage, MAIN.x + MAIN.w - 1);
    expect(f.grounded).toBe(true);
    expect(f.state).toBe('idle');
    expect(Math.abs(f.x - (MAIN.x + MAIN.w - 1))).toBeLessThan(1);
  });

  it('an idle fighter at the right edge of the main platform teeters', () => {
    const { world, f } = standAt(classicStage, MAIN.x + MAIN.w - 1);
    expect(idleTeeters(world, f)).toBe(true);
    expect(f.grounded).toBe(true);
    expect(isTeeter(f)).toBe(true); // keeps teetering while idle there
    expect(f.state).toBe('idle'); // presentation only: no new state
  });

  it('an idle fighter at the left edge teeters too (regardless of facing)', () => {
    const { world, f } = standAt(classicStage, MAIN.x + 1);
    expect(idleTeeters(world, f)).toBe(true);
    expect(f.state).toBe('idle');
  });

  it('no teeter in the middle of the platform', () => {
    const { world, f } = standAt(classicStage, 0);
    expect(idleTeeters(world, f, 60)).toBe(false);
  });

  it('no teeter against a wall, nor where the floor carries on flush', () => {
    const w = standAt(wallStage, 99); // pushed back against the wall
    expect(w.f.grounded).toBe(true);
    expect(Math.abs(w.f.x - 100)).toBeLessThan(12);
    expect(idleTeeters(w.world, w.f, 60)).toBe(false);

    const fl = standAt(flushStage, 99);
    expect(fl.f.grounded).toBe(true);
    expect(idleTeeters(fl.world, fl.f, 60)).toBe(false);
  });

  it('no teeter while moving (walking along the edge)', () => {
    const { world, f } = standAt(classicStage, MAIN.x + MAIN.w - 1);
    world.step([inp()]);
    let seen = false;
    for (let i = 0; i < 8; i++) {
      world.step([inp({ stickX: -0.3 })]);
      if (i >= 1 && isTeeter(f)) seen = true;
    }
    expect(f.grounded).toBe(true);
    expect(f.vx).toBeLessThan(0);
    expect(seen).toBe(false);
  });
});

// ---------------------------------------------------------------- footstool

interface Trio {
  world: World;
  a: Fighter;
  b: Fighter;
  c: Fighter;
}

/** a = jumper, b and c = rivals standing on the main platform at x -90 and 90. */
function trio(): Trio & { events: { step: number; type: string; id: number }[]; stepNo: { n: number } } {
  const world = new World(classicStage);
  const a = new Fighter(0, agni);
  const b = new Fighter(1, agni);
  const c = new Fighter(2, agni);
  world.addFighter(a);
  world.addFighter(b);
  world.addFighter(c);
  a.spawn(0, -2, 1);
  b.spawn(-90, -2, 1);
  c.spawn(90, -2, -1);
  stepAll(world, [inp(), inp(), inp()], 40);
  a.invuln = b.invuln = c.invuln = 0;
  // world events are exposed through World.listener; tag each with the test's own step counter
  const events: { step: number; type: string; id: number }[] = [];
  const stepNo = { n: 0 };
  world.listener = (type, f) => events.push({ step: stepNo.n, type: type as string, id: f.id });
  return { world, a, b, c, events, stepNo };
}

function putAirborne(f: Fighter, x: number, y: number, vy = 1): void {
  f.x = f.prevX = x;
  f.y = f.prevY = y;
  f.vx = 0;
  f.vy = vy;
  f.grounded = false;
  f.groundPlat = null;
  f.setState('air');
}

/** Puts the jumper's feet a few units inside the top of the rival's hurtbox. */
function onHead(a: Fighter, r: Fighter): void {
  putAirborne(a, r.x, r.y - r.hurtH + 3);
}

/** a presses Jump (others idle); watches a few frames. Returns whether `rival` got footstooled and a's vy on that frame. */
function pressJump(
  t: ReturnType<typeof trio>,
  rival: Fighter,
  frames = 4,
): { stooled: boolean; jumperVy: number; eventOnTick: boolean; anyEvent: boolean } {
  let stooled = false;
  let jumperVy = Number.NaN;
  let eventOnTick = false;
  const before = t.events.length;
  for (let i = 0; i < frames; i++) {
    t.stepNo.n++;
    t.world.step([i === 0 ? JUMP : HOLD_JUMP, inp(), inp()]);
    if (!stooled && isStooled(rival)) {
      stooled = true;
      jumperVy = t.a.vy;
      eventOnTick = t.events.some((e) => e.step === t.stepNo.n && e.type === 'footstool');
    }
  }
  const anyEvent = t.events.slice(before).some((e) => e.type === 'footstool');
  return { stooled, jumperVy, eventOnTick, anyEvent };
}

describe('M1 footstool', () => {
  it('setup sanity: rivals stand idle and the jumper is airborne on top of b', () => {
    const t = trio();
    expect(t.b.grounded && t.c.grounded).toBe(true);
    expect(t.b.state).toBe('idle');
    onHead(t.a, t.b);
    expect(t.a.isAirborne).toBe(true);
    expect(t.a.y).toBeGreaterThan(t.b.y - t.b.hurtH);
    expect(t.a.y).toBeLessThan(t.b.y - t.b.hurtH * 0.5);
  });

  it('Jump while standing on a grounded rival bounces up, tumbles the rival, deals no damage and keeps the double jump', () => {
    const t = trio();
    onHead(t.a, t.b);
    const jumps = t.a.jumpsLeft;
    const r = pressJump(t, t.b);
    expect(r.stooled).toBe(true);
    expect(r.eventOnTick).toBe(true); // a 'footstool' world event on the tick it happened
    expect(r.jumperVy).toBeLessThan(0); // up is negative y
    expect(t.a.jumpsLeft).toBe(jumps);
    expect(t.b.damage).toBe(0);
    expect(t.a.damage).toBe(0);
    // brief: the rival recovers on its own within two seconds
    let recovered = false;
    for (let i = 0; i < 120 && !recovered; i++) {
      t.world.step([inp(), inp(), inp()]);
      if (!isStooled(t.b)) recovered = true;
    }
    expect(recovered).toBe(true);
    expect(t.b.damage).toBe(0);
  });

  it('an airborne rival is driven downward', () => {
    const run = (press: boolean): { vy: number; stooled: boolean; jumperVy: number; jumps: number; jumpsAfter: number } => {
      const t = trio();
      putAirborne(t.b, -90, -200, -3);
      onHead(t.a, t.b);
      const jumps = t.a.jumpsLeft;
      if (!press) {
        stepAll(t.world, [inp(), inp(), inp()], 4);
        return { vy: t.b.vy, stooled: isStooled(t.b), jumperVy: t.a.vy, jumps, jumpsAfter: t.a.jumpsLeft };
      }
      const r = pressJump(t, t.b);
      return { vy: t.b.vy, stooled: r.stooled, jumperVy: r.jumperVy, jumps, jumpsAfter: t.a.jumpsLeft };
    };
    const control = run(false);
    const stool = run(true);
    expect(control.stooled).toBe(false);
    expect(stool.stooled).toBe(true);
    expect(stool.jumperVy).toBeLessThan(0);
    expect(stool.jumpsAfter).toBe(stool.jumps);
    expect(stool.vy).toBeGreaterThan(0);
    expect(stool.vy).toBeGreaterThan(control.vy + 1);
  });

  it('only once per airtime; landing restores it', () => {
    const t = trio();
    onHead(t.a, t.b);
    expect(pressJump(t, t.b).stooled).toBe(true);
    // still airborne: a second rival's head does not work
    onHead(t.a, t.c);
    expect(t.a.isAirborne).toBe(true);
    const second = pressJump(t, t.c);
    expect(second.stooled).toBe(false);
    expect(second.anyEvent).toBe(false);
    expect(t.c.damage).toBe(0);
    // land, then it works again
    putAirborne(t.a, 0, -20, 2);
    for (let i = 0; i < 60 && !t.a.grounded; i++) t.world.step([inp(), inp(), inp()]);
    expect(t.a.grounded).toBe(true);
    stepAll(t.world, [inp(), inp(), inp()], 10);
    onHead(t.a, t.c);
    expect(pressJump(t, t.c).stooled).toBe(true);
  });

  it('no footstool from beside the rival', () => {
    const t = trio();
    putAirborne(t.a, t.b.x + t.b.hw + t.a.hw + 6, t.b.y - t.b.hurtH + 3);
    const r = pressJump(t, t.b);
    expect(r.stooled).toBe(false);
    expect(r.anyEvent).toBe(false);
    expect(t.b.state).not.toBe('footstooled');
  });

  it('no footstool from below the rival', () => {
    const t = trio();
    putAirborne(t.b, -90, -150, 0);
    // a's head just overlapping b's feet
    putAirborne(t.a, -90, t.b.y + t.a.hurtH - 3, 0);
    const r = pressJump(t, t.b);
    expect(r.stooled).toBe(false);
    expect(r.anyEvent).toBe(false);
  });

  it('a footstool scenario is deterministic (same world hash on two runs)', () => {
    const run = (): number => {
      const t = trio();
      onHead(t.a, t.b);
      pressJump(t, t.b);
      stepAll(t.world, [inp({ stickX: 0.5 }), inp(), inp()], 60);
      return t.world.hash();
    };
    expect(run()).toBe(run());
  });
});
