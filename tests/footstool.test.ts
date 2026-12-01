import { describe, expect, it } from 'vitest';
import { agni } from '../src/characters/agni';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput, type FighterInput } from '../src/engine/buttons';
import { FOOTSTOOL_ENABLED, FOOTSTOOL_GROUND_STUN, Fighter, TEETER_ENABLED } from '../src/engine/fighter';
import { World } from '../src/engine/world';
import { classicStage } from '../src/stages/classic';
import { poseFor } from '../src/art/poses';

// v70 M1: footstool + teeter, beyond the acceptance check (tests/accept/M1.test.ts).

const inp = (o: Partial<FighterInput> = {}): FighterInput => ({ ...makeInput(), ...o });
const JUMP = inp({ pressed: Button.Jump, held: Button.Jump });
const idle3 = [inp(), inp(), inp()];

function setup(): { world: World; a: Fighter; b: Fighter; c: Fighter; events: { type: string; id: number; extra: number }[] } {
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
  for (let i = 0; i < 40; i++) world.step(idle3);
  a.invuln = b.invuln = c.invuln = 0;
  const events: { type: string; id: number; extra: number }[] = [];
  world.listener = (type, f, _x, _y, _m, extra) => events.push({ type, id: f.id, extra });
  return { world, a, b, c, events };
}

function onHead(a: Fighter, r: Fighter): void {
  a.x = a.prevX = r.x;
  a.y = a.prevY = r.y - r.hurtH + 3;
  a.vx = 0;
  a.vy = 1;
  a.grounded = false;
  a.groundPlat = null;
  a.setState('air');
}

describe('footstool', () => {
  it('ships switched on, and the event names the jumper and the victim', () => {
    expect(FOOTSTOOL_ENABLED).toBe(true);
    expect(TEETER_ENABLED).toBe(true);
    const t = setup();
    onHead(t.a, t.b);
    t.world.step([JUMP, inp(), inp()]);
    const e = t.events.filter((x) => x.type === 'footstool');
    expect(e).toEqual([{ type: 'footstool', id: 0, extra: 1 }]);
    expect(t.b.state).toBe('hitstun');
    expect(t.b.stooled).toBe(true);
    expect(t.b.anim).toBe(t.b.data.sprite.animations.footstooled ? 'footstooled' : 'hurtD');
  });

  it('works on a teammate (it deals no damage), with or without team attack', () => {
    for (const teamAttack of [false, true]) {
      const t = setup();
      t.world.config.teamAttack = teamAttack;
      t.a.team = t.b.team = 0;
      expect(t.world.allied(0, 1)).toBe(true);
      onHead(t.a, t.b);
      t.world.step([JUMP, inp(), inp()]);
      expect(t.b.stooled, `teamAttack ${teamAttack}`).toBe(true);
      expect(t.b.damage).toBe(0);
    }
  });

  it('no loop: a footstooled rival cannot be footstooled again until it acts or lands', () => {
    const t = setup();
    // b airborne high up, a footstools it, then a second jumper (c) tries straight away
    t.b.x = t.b.prevX = -90;
    t.b.y = t.b.prevY = -300;
    t.b.grounded = false;
    t.b.groundPlat = null;
    t.b.setState('air');
    onHead(t.a, t.b);
    t.world.step([JUMP, inp(), inp()]);
    expect(t.b.stooled).toBe(true);
    expect(t.b.stoolGuard).toBe(true);
    onHead(t.c, t.b);
    t.world.step([inp(), inp(), JUMP]);
    expect(t.events.filter((e) => e.type === 'footstool').length).toBe(1);
    // b comes out of the stun still airborne: still guarded until it does something
    for (let i = 0; i < 60 && t.b.state === 'hitstun'; i++) t.world.step(idle3);
    expect(t.b.state).toBe('air');
    expect(t.b.stoolGuard).toBe(true);
    // b double jumps (acts): footstoolable again
    t.world.step([inp(), JUMP, inp()]);
    expect(t.b.stoolGuard).toBe(false);
  });

  it('the grounded crumple lasts FOOTSTOOL_GROUND_STUN frames and the victim stands back up idle', () => {
    const t = setup();
    onHead(t.a, t.b);
    t.world.step([JUMP, inp(), inp()]);
    let n = 0;
    while (t.b.state === 'hitstun' && n < 200) {
      t.world.step(idle3);
      n++;
    }
    expect(Math.abs(n - FOOTSTOOL_GROUND_STUN)).toBeLessThanOrEqual(2);
    expect(t.b.state).toBe('idle');
    expect(t.b.stoolGuard).toBe(false);
    expect(t.b.damage).toBe(0);
  });

  it('no footstool on an invulnerable rival (respawn / dodge)', () => {
    const t = setup();
    t.b.invuln = 30;
    onHead(t.a, t.b);
    t.a.coyote = 0;
    const jumps = t.a.jumpsLeft;
    t.world.step([JUMP, inp(), inp()]);
    expect(t.b.stooled).toBe(false);
    expect(t.events.some((e) => e.type === 'footstool')).toBe(false);
    expect(t.a.jumpsLeft).toBe(jumps - 1); // the press was an ordinary double jump
  });

  it('a held Jump (no fresh press) does not footstool', () => {
    const t = setup();
    onHead(t.a, t.b);
    for (let i = 0; i < 4; i++) t.world.step([inp({ held: Button.Jump }), inp(), inp()]);
    expect(t.events.some((e) => e.type === 'footstool')).toBe(false);
  });
});

describe('teeter (presentation only)', () => {
  it('never feeds back into the simulation: scribbling over `teeter` every tick leaves the world hash unchanged', () => {
    const run = (scribble: boolean): { hash: number; seen: boolean } => {
      const world = new World(classicStage);
      const f = new Fighter(0, agni);
      world.addFighter(f);
      f.spawn(166, -2);
      let seen = false;
      for (let i = 0; i < 120; i++) {
        if (scribble) f.teeter = i % 3 - 1;
        // idle at the edge, then walk off it and fall
        world.step([inp({ stickX: i > 60 ? 0.4 : 0 })]);
        if (f.teeter !== 0) seen = true;
      }
      return { hash: world.hash(), seen };
    };
    const clean = run(false);
    expect(clean.seen).toBe(true);
    expect(run(true).hash).toBe(clean.hash);
  });

  it('every fighter teeters at the main platform edge and faces either way', () => {
    for (const id of Object.keys(CHARACTERS)) {
      const data = CHARACTERS[id];
      const world = new World(classicStage);
      const f = new Fighter(0, data);
      world.addFighter(f);
      const plat = world.platforms[0];
      f.spawn(plat.right - 1, -2, -1);
      for (let i = 0; i < 40; i++) world.step([inp()]);
      if (f.state !== 'idle' || !f.grounded) continue; // fighters with a special stance at rest are not checked here
      expect(f.teeter, id).toBe(1);
      if (data.sprite.animations.teeter) expect(f.anim, id).toBe('teeter');
    }
  });

  it('teeter and footstooled poses are distinct from idle and hurt', () => {
    const idle = JSON.stringify(poseFor('idle', 0, 4));
    expect(JSON.stringify(poseFor('teeter', 0, 4))).not.toBe(idle);
    expect(JSON.stringify(poseFor('teeter', 1, 4))).not.toBe(JSON.stringify(poseFor('teeter', 3, 4))); // the arms windmill
    expect(JSON.stringify(poseFor('footstooled', 0, 1))).not.toBe(JSON.stringify(poseFor('hurtD', 0, 1)));
  });
});
