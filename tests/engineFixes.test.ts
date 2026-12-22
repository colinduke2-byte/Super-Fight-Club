import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput, type FighterInput } from '../src/engine/buttons';
import { deliverHit } from '../src/engine/combat';
import { Fighter } from '../src/engine/fighter';
import type { StageData } from '../src/engine/types';
import { World } from '../src/engine/world';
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
