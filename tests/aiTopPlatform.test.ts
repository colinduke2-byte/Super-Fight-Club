import { describe, expect, it } from 'vitest';
import { CpuController } from '../src/ai/cpu';
import { CORE_CHARACTER_LIST } from '../src/characters';
import { makeInput } from '../src/engine/buttons';
import { STAGES } from '../src/stages';
import { MatchRunner } from '../src/game/runner';

/** Damage a CPU deals in `ticks` to a rival that stands still on Skyline Classic's top platform. */
function damageToTop(character: string, skill: number, ticks: number, seed = 5): number {
  const r = new MatchRunner({ stage: STAGES.classic, characters: [character, 'brick'], rules: { mode: 'training', stocks: 3, timeLimitSec: 0, respawnDelay: 70 } });
  const [me, tgt] = r.fighters;
  const top = r.world.platforms[3];
  const cpu = new CpuController(3, seed, skill);
  const ins = [makeInput(), makeInput()];
  for (let i = 0; i < 60; i++) r.step(ins);
  let dealt = 0;
  for (let t = 0; t < ticks; t++) {
    // it never leaves the platform: every hit is counted, then undone
    dealt += tgt.damage;
    if (tgt.damage > 0 || Math.abs(tgt.y - top.top) > 4 || Math.abs(tgt.x) > 30) {
      tgt.damage = 0;
      tgt.spawn(0, top.top - 1, 1);
      tgt.invuln = 0;
    }
    cpu.update(me, r.world, ins[0]);
    r.step(ins);
  }
  return dealt;
}

describe('CPU against a rival on a top platform', () => {
  it('jumps twice to reach it instead of hopping once below it for ever', () => {
    const none: string[] = [];
    for (const c of CORE_CHARACTER_LIST) for (const skill of [5, 9]) if (damageToTop(c.id, skill, 900) <= 0) none.push(`${c.id} skill ${skill}`);
    expect(none).toEqual([]);
  });
});
