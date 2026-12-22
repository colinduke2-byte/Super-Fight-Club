import { describe, expect, it, vi } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput, type FighterInput } from '../src/engine/buttons';
import { deliverHit } from '../src/engine/combat';
import { detonateDeployable } from '../src/engine/entityCombat';
import { Fighter, KILL_CREDIT_FRAMES } from '../src/engine/fighter';
import { applyItem, type Item } from '../src/engine/items';
import { moveTotal } from '../src/engine/moves';
import { Platform } from '../src/engine/platform';
import type { StageData } from '../src/engine/types';
import { World } from '../src/engine/world';
import { modifierVariant } from '../src/game/modifiers';
import { classicStage } from '../src/stages/classic';

interface Rig {
  world: World;
  f: Fighter[];
  ins: FighterInput[];
  step: (n?: number) => void;
}
function rig(chars: string[], xs: number[], stage: StageData = classicStage): Rig {
  const world = new World(stage);
  const f = chars.map((c, i) => new Fighter(i, CHARACTERS[c]));
  f.forEach((x) => world.addFighter(x));
  f.forEach((x, i) => x.spawn(xs[i], -1, i === 0 ? 1 : -1));
  const ins = f.map(() => makeInput());
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) world.step(ins);
  };
  step(130);
  return { world, f, ins, step };
}

describe("Rime's counter in the air", () => {
  it('against a grounded attacker it lands behind them and the answer hits', () => {
    const r = rig(['rime', 'brick'], [-17, 17]);
    const [me, foe] = r.f;
    Object.assign(me, { y: -40, vy: 0, grounded: false, groundPlat: null });
    me.setState('air');
    me.startMove('downB', null, r.world);
    r.step(6);
    expect(me.grounded).toBe(false);
    expect(me.state).toBe('attack');
    deliverHit(r.world, { atk: foe, ownerId: 1, def: me, hb: CHARACTERS.brick.moves.ftilt.hitboxes[0], damage: 8, facing: -1, originX: foe.x, kbMult: 1 });
    expect(me.move?.id).toBe('counterStrike');
    r.step(20);
    expect(Math.abs(me.x - foe.x)).toBeLessThan(120);
    expect(foe.damage).toBeGreaterThan(8);
  });
});

describe('team attack', () => {
  /** Damage `hurt` deals to the attacker's teammate standing in the way, with team attack off and on. */
  const both = (chars: [string, string], xs: [number, number], hurt: (r: Rig) => void): number[] =>
    [false, true].map((on) => {
      const r = rig(chars, xs);
      r.world.config.teamAttack = on;
      r.f.forEach((f) => (f.team = 0));
      hurt(r);
      return r.f[1].damage;
    });
  const DEPLOYED: [string, string][] = Object.values(CHARACTERS).flatMap((c) => Object.entries(c.deployables ?? {}).filter(([, d]) => d.trigger).map(([id]): [string, string] => [c.id, id]));

  it('every projectile hits a teammate only when it is on', () => {
    const wrong: string[] = [];
    for (const c of Object.values(CHARACTERS))
      for (const [id, p] of Object.entries(c.projectiles ?? {})) {
        const [off, on] = both([c.id, 'brick'], [-60, 0], (r) => {
          r.world.spawnProjectile(0, id, -8, -p.h / 2 - 8, 1, 0);
          r.step(30);
        });
        if (off !== 0 || on <= 0) wrong.push(`${c.id}.${id} ${off} ${on}`);
      }
    expect(wrong).toEqual([]);
  });

  it('every mine and trap does too', () => {
    expect(DEPLOYED.length).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const [c, id] of DEPLOYED) {
      const [off, on] = both([c, 'brick'], [-140, 0], (r) => {
        const d = r.world.spawnDeployable(0, id, 0, 0)!;
        r.step(90);
        if (d.active) detonateDeployable(r.world, d, 40);
      });
      if (off !== 0 || on <= 0) wrong.push(`${c}.${id} ${off} ${on}`);
    }
    expect(wrong).toEqual([]);
  });

  it('and items: bombs, mines, bat and sword swings, knocked crates', () => {
    const item = (r: Rig, o: Partial<Item>): void => {
      Object.assign(r.world.items[0], { active: true, x: 0, y: -7, vx: 0, vy: 0, resting: false, thrown: false, age: 40, owner: 0, knockedBy: -1, knockGrace: 0, knockCd: 0, pickDelay: 0, hp: 10, volatile: false, primed: false, spent: false }, o);
    };
    const swing = (r: Rig): void => {
      r.ins[0].held = r.ins[0].pressed = Button.Attack;
      r.ins[0].stickX = 1;
      r.step();
      Object.assign(r.ins[0], makeInput());
      r.step(40);
    };
    const uses: Record<string, (r: Rig) => void> = {
      bomb: (r) => {
        item(r, { kind: 'bomb', thrown: true, x: -4, y: -30, vx: 1 });
        r.step(20);
      },
      mine: (r) => {
        item(r, { kind: 'mine', resting: true, age: 500, deployed: true, plat: 0 });
        r.step(20);
      },
      crate: (r) => {
        item(r, { kind: 'cell', x: -12, y: -14, vx: 7, knockedBy: 0 });
        r.step(10);
      },
      bat: (r) => {
        applyItem(r.world, 'bat', 0);
        swing(r);
      },
      sword: (r) => {
        applyItem(r.world, 'sword', 0);
        swing(r);
      },
    };
    const got = Object.fromEntries(Object.entries(uses).map(([k, use]) => [k, both(['nova', 'brick'], [-26, 0], use).map((d) => d > 0)]));
    for (const k of Object.keys(uses)) expect(got[k], k).toEqual([false, true]);
  });

  it("Havoc's C4 sticks to a teammate in front of him only when it is on", () => {
    const stuck = [false, true].map((on) => {
      const r = rig(['havoc', 'brick'], [-24, 0]);
      r.world.config.teamAttack = on;
      r.f.forEach((f) => (f.team = 0));
      r.f[0].startMove('downB', null, r.world);
      r.step(20);
      return r.world.deployables.find((d) => d.active && d.defId === 'c4')?.attached;
    });
    expect(stuck).toEqual([-1, 1]);
  });
});

describe('TURBO', () => {
  it("never cuts a move off before its last event: Havoc's Airstrike drops every bomb", () => {
    for (const c of Object.values(CHARACTERS))
      for (const [id, m] of Object.entries(modifierVariant(c, 'turbo').moves)) expect(moveTotal(m), `${c.id}.${id}`).toBeGreaterThanOrEqual(Math.max(0, ...(m.events ?? []).map((e) => e.frame)));
    const bombs = [CHARACTERS.havoc, modifierVariant(CHARACTERS.havoc, 'turbo')].map((data) => {
      const world = new World(classicStage);
      const f = new Fighter(0, data);
      world.addFighter(f);
      f.spawn(0, -1, 1);
      let n = 0;
      world.listener = (type, _f, _x, _y, _m, _e, tag) => {
        if (type === 'projectile' && tag === 'strike') n++;
      };
      const ins = [makeInput()];
      for (let i = 0; i < 100; i++) world.step(ins);
      f.startMove('ultimate', null, world);
      for (let i = 0; i < 120; i++) world.step(ins);
      return n;
    });
    expect(bombs[0]).toBeGreaterThanOrEqual(15);
    expect(bombs[1]).toBe(bombs[0]);
  });
});

/** A hit from a brick jab-like box (no shield, counter or armour of its own). */
const strike = (r: Rig, def: Fighter, damage: number): void => deliverHit(r.world, { atk: r.f[0], ownerId: 0, def, hb: CHARACTERS.brick.moves.jab1.hitboxes[0], damage, facing: 1, originX: r.f[0].x, kbMult: 1 });

describe('landing lag', () => {
  it('ends with the landing: a fighter grabbed or pushed off mid-landing lands normally next time', () => {
    const r = rig(['brick', 'vex'], [-20, 20]);
    const v = r.f[1];
    const heavyLanding = (): void => {
      v.lagFrames = 30;
      v.setState('landing');
      r.step(3);
      expect(v.lagFrames).toBe(30);
    };
    heavyLanding();
    v.beGrabbed(r.f[0]);
    expect(v.lagFrames).toBe(0);
    v.releaseGrab();
    heavyLanding();
    v.setState('air');
    expect(v.lagFrames).toBe(0);
  });
});

describe('damage that is not a clean hit', () => {
  it('armoured hits and pummels follow the damage ratio and count as dealt', () => {
    const r = rig(['brick', 'vex'], [-20, 20]);
    r.world.config.damageRatio = 2;
    const [a, v] = r.f;
    v.armorBonus = 50;
    vi.spyOn(v, 'armorThreshold').mockReturnValue(50);
    const shown: number[] = [];
    r.world.listener = (type, _f, _x, _y, _m, extra) => {
      if (type === 'armorHit' || type === 'pummel') shown.push(extra);
    };
    strike(r, v, 8);
    expect(v.state).not.toBe('hitstun');
    expect(v.damage).toBe(16);
    expect(r.world.damageDealt[0]).toBe(16);
    r.step(30);
    a.grabVictim(v);
    r.step(2);
    r.ins[0].pressed = r.ins[0].held = Button.Attack;
    r.step();
    expect(v.damage).toBe(19);
    expect(r.world.damageDealt[0]).toBe(19);
    expect(shown).toEqual([16, 3]);
  });

  it('an armoured hit restarts the kill credit like any other', () => {
    const r = rig(['brick', 'vex'], [-120, 120]);
    const v = r.f[1];
    strike(r, v, 5);
    r.step(KILL_CREDIT_FRAMES - 40);
    expect(v.lastHitBy).toBe(0);
    vi.spyOn(v, 'armorThreshold').mockReturnValue(50);
    strike(r, v, 5);
    r.step(100); // past the first hit's time
    expect(v.lastHitBy).toBe(0);
    r.step(KILL_CREDIT_FRAMES);
    expect(v.lastHitBy).toBe(-1);
  });
});

describe('ground that moves or goes away', () => {
  const lift: StageData = {
    ...classicStage,
    platforms: [...classicStage.platforms, { x: -200, y: -60, w: 120, h: 8, kind: 'pass', move: { axis: 'x', amplitude: 80, period: 240 } }],
  };

  it('a standing hold ends when the platform under it is gone', () => {
    const r = rig(['brick', 'vex'], [-20, 14]);
    const [a, v] = r.f;
    const y = -60;
    const slab = new Platform(99, { x: -60, y, w: 120, h: 8, kind: 'pass' });
    r.world.platforms.push(slab);
    for (const f of r.f) Object.assign(f, { y, groundPlat: slab, grounded: true });
    a.grabVictim(v);
    r.step(5);
    expect([a.state, v.state]).toEqual(['holding', 'grabbed']);
    r.world.platforms.pop();
    slab.x = 5000;
    r.step(2);
    expect(a.state).not.toBe('holding');
    expect(v.state).not.toBe('grabbed');
    r.step(60);
    expect([a.y, v.y]).toEqual([0, 0]);
  });

  it('fighters in hit-stop ride their platform', () => {
    const r = rig(['brick', 'vex'], [100, -140], lift);
    const v = r.f[1];
    const plat = r.world.platforms.at(-1)!;
    Object.assign(v, { x: plat.x + 60, y: plat.top, groundPlat: plat, grounded: true });
    r.step(2);
    expect(v.groundPlat).toBe(plat);
    const at = v.x - plat.x;
    v.hitlag = 20;
    r.step(20);
    expect(v.x - plat.x).toBeCloseTo(at);
  });
});
