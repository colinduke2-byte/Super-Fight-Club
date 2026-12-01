import { describe, expect, it } from 'vitest';
import { agni } from '../src/characters/agni';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput, type FighterInput } from '../src/engine/buttons';
import { FOOTSTOOL_ENABLED, FOOTSTOOL_GROUND_STUN, FOOTSTOOL_REGUARD, Fighter, TEETER_ENABLED } from '../src/engine/fighter';
import type { CharacterData } from '../src/engine/types';
import { BOSSES } from '../src/characters';
import { World } from '../src/engine/world';
import { classicStage } from '../src/stages/classic';
import { poseFor } from '../src/art/poses';

// v70 M1: footstool + teeter, beyond the acceptance check (tests/accept/M1.test.ts).

const inp = (o: Partial<FighterInput> = {}): FighterInput => ({ ...makeInput(), ...o });
const JUMP = inp({ pressed: Button.Jump, held: Button.Jump });
const idle3 = [inp(), inp(), inp()];

function setup(victim: CharacterData = agni): { world: World; a: Fighter; b: Fighter; c: Fighter; events: { type: string; id: number; extra: number }[] } {
  const world = new World(classicStage);
  const a = new Fighter(0, agni);
  const b = new Fighter(1, victim);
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

  it('teammates: skipped while team attack is off (no cancelling an ally), allowed with team attack on', () => {
    for (const teamAttack of [false, true]) {
      const t = setup();
      t.world.config.teamAttack = teamAttack;
      t.a.team = t.b.team = 0;
      expect(t.world.allied(0, 1)).toBe(true);
      onHead(t.a, t.b);
      t.world.step([JUMP, inp(), inp()]);
      expect(t.b.stooled, `teamAttack ${teamAttack}`).toBe(teamAttack);
      expect(t.b.damage).toBe(0);
      // an ally's footstool never takes kill credit
      expect(t.b.lastHitBy).toBe(-1);
    }
  });

  it('no loop: the victim is guarded through its stun and FOOTSTOOL_REGUARD frames after', () => {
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
    expect(t.b.stoolGuard).toBe(FOOTSTOOL_REGUARD);
    onHead(t.c, t.b);
    t.world.step([inp(), inp(), JUMP]);
    expect(t.events.filter((e) => e.type === 'footstool').length).toBe(1);
    // the guard holds while in hitstun, then runs down
    for (let i = 0; i < 60 && t.b.state === 'hitstun'; i++) {
      t.world.step(idle3);
      if (t.b.state === 'hitstun') expect(t.b.stoolGuard).toBe(FOOTSTOOL_REGUARD);
    }
    expect(t.b.state).toBe('air');
    for (let i = 0; i < FOOTSTOOL_REGUARD; i++) t.world.step(idle3);
    expect(t.b.stoolGuard).toBe(0);
  });

  it('2v1 on a grounded victim: it always gets FOOTSTOOL_REGUARD free frames and escapes by shielding', () => {
    const t = setup();
    // a and c re-mount b's head and press Jump every frame they can (teleported: worst case, faster than any real jump)
    let stools = 0;
    let free = 0;
    let minFree = Infinity;
    let wasStunned = false;
    for (let i = 0; i < 300; i++) {
      for (const j of [t.a, t.c]) if (j.state !== 'hitstun' && !j.isAirborne) j.footstoolUsed = false;
      for (const j of [t.a, t.c]) {
        if (!j.footstoolUsed) onHead(j, t.b);
      }
      // the victim, once free, waits a few frames then raises its shield
      const stunned = t.b.state === 'hitstun';
      const vin = !stunned && free >= 5 ? inp({ held: Button.Shield, pressed: free === 5 ? Button.Shield : 0 }) : inp();
      const before = t.events.length;
      t.world.step([JUMP, vin, JUMP]);
      const n = t.events.slice(before).filter((e) => e.type === 'footstool').length;
      if (n > 0) {
        stools += n;
        if (wasStunned && free > 0) minFree = Math.min(minFree, free);
        free = 0;
      }
      if (t.b.state === 'hitstun') wasStunned = true;
      else free++;
    }
    expect(stools).toBe(1); // footstooled once, then it shields up inside its free window and is never footstooled again
    expect(t.b.state).toBe('shield');
    expect(free).toBeGreaterThan(200);
    expect(minFree).toBe(Infinity);
    expect(t.b.damage).toBe(0);
  });

  it('a standing-still victim of two attackers is out of hitstun for at least FOOTSTOOL_REGUARD frames between footstools', () => {
    const t = setup();
    let stools = 0;
    let free = 0;
    let minFree = Infinity;
    for (let i = 0; i < 300; i++) {
      for (const j of [t.a, t.c]) if (!j.isAirborne) j.footstoolUsed = false;
      for (const j of [t.a, t.c]) if (!j.footstoolUsed) onHead(j, t.b);
      const before = t.events.length;
      t.world.step([JUMP, inp(), JUMP]);
      if (t.events.slice(before).some((e) => e.type === 'footstool')) {
        if (stools > 0) minFree = Math.min(minFree, free);
        stools++;
        free = 0;
      } else if (t.b.state !== 'hitstun') free++;
    }
    expect(stools).toBeGreaterThan(1);
    expect(minFree).toBeGreaterThanOrEqual(FOOTSTOOL_REGUARD);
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
    expect(t.b.damage).toBe(0);
  });

  it('no damage even when the drive slams an airborne victim into the floor', () => {
    for (const above of [20, 60, 120]) {
      const t = setup();
      t.b.x = t.b.prevX = -90;
      t.b.y = t.b.prevY = -above;
      t.b.vy = 0;
      t.b.grounded = false;
      t.b.groundPlat = null;
      t.b.setState('air');
      onHead(t.a, t.b);
      t.world.step([JUMP, inp(), inp()]);
      expect(t.b.stooled, `${above}`).toBe(true);
      for (let i = 0; i < 90; i++) t.world.step(idle3);
      expect(t.b.damage, `${above} above the floor`).toBe(0);
      expect(t.events.some((e) => e.type === 'splat' || e.type === 'hit')).toBe(false);
    }
  });

  it('no footstool on a shield', () => {
    const t = setup();
    for (let i = 0; i < 4; i++) t.world.step([inp(), inp({ held: Button.Shield, pressed: i === 0 ? Button.Shield : 0 }), inp()]);
    expect(t.b.state).toBe('shield');
    onHead(t.a, t.b);
    t.world.step([JUMP, inp({ held: Button.Shield }), inp()]);
    expect(t.events.some((e) => e.type === 'footstool')).toBe(false);
    expect(t.b.state).toBe('shield');
  });

  it('armour and heavy bodies hold: Gizmo in Mech mode, the Overseer boss', () => {
    const g = setup(CHARACTERS.gizmo);
    g.b.res.mech = 200;
    g.world.step(idle3);
    expect(g.b.superArmor).toBe(true);
    onHead(g.a, g.b);
    g.world.step([JUMP, inp(), inp()]);
    expect(g.b.stooled).toBe(false);
    expect(g.events.some((e) => e.type === 'footstool')).toBe(false);

    const o = setup(BOSSES.overseer);
    expect(o.b.stats.weight).toBeGreaterThanOrEqual(200);
    onHead(o.a, o.b);
    o.world.step([JUMP, inp(), inp()]);
    expect(o.b.stooled).toBe(false);
    expect(o.events.some((e) => e.type === 'footstool')).toBe(false);
  });

  it('never interrupts an ultimate (Overseer-versus) or a live counter window (Rime)', () => {
    const u = setup(CHARACTERS['overseer-versus']);
    u.b.meter = 100;
    expect(u.b.startMove('ultimate', null, u.world)).toBe(true);
    for (let i = 0; i < 20; i++) u.world.step(idle3);
    expect(u.b.state).toBe('attack');
    onHead(u.a, u.b);
    u.world.step([JUMP, inp(), inp()]);
    expect(u.b.stooled).toBe(false);
    expect(u.b.state).toBe('attack');
    expect(u.b.move?.kind).toBe('ultimate');

    const r = setup(CHARACTERS.rime);
    expect(r.b.startMove('downB', null, r.world)).toBe(true);
    for (let i = 0; i < 6; i++) r.world.step(idle3);
    const c = r.b.move!.counter!;
    expect(r.b.moveFrame).toBeGreaterThanOrEqual(c.from);
    expect(r.b.moveFrame).toBeLessThan(c.to);
    onHead(r.a, r.b);
    r.world.step([JUMP, inp(), inp()]);
    expect(r.b.stooled).toBe(false);
    expect(r.events.some((e) => e.type === 'footstool')).toBe(false);
  });

  it('kill credit: a footstool edge-guard KO is credited to the jumper', () => {
    const t = setup();
    // b off-stage below the main platform's edge, falling: a drives it down into the bottom blast zone
    t.b.x = t.b.prevX = 260;
    t.b.y = t.b.prevY = 80;
    t.b.grounded = false;
    t.b.groundPlat = null;
    t.b.setState('air');
    onHead(t.a, t.b);
    t.world.step([JUMP, inp(), inp()]);
    expect(t.b.stooled).toBe(true);
    expect(t.b.lastHitBy).toBe(0);
    let ko: { id: number; extra: number } | undefined;
    for (let i = 0; i < 400 && !ko; i++) {
      t.world.step(idle3);
      ko = t.events.find((e) => e.type === 'ko' && e.id === 1);
    }
    expect(ko).toBeDefined();
    expect(ko!.extra).toBe(0);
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
