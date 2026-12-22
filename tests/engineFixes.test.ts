import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput, type FighterInput } from '../src/engine/buttons';
import { deliverHit } from '../src/engine/combat';
import { detonateDeployable } from '../src/engine/entityCombat';
import { Fighter } from '../src/engine/fighter';
import { applyItem, type Item } from '../src/engine/items';
import { moveTotal } from '../src/engine/moves';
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
