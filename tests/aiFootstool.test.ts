import { describe, expect, it } from 'vitest';
import { CpuController } from '../src/ai/cpu';
import { CHARACTERS } from '../src/characters';
import { makeInput } from '../src/engine/buttons';
import { Fighter } from '../src/engine/fighter';
import { World } from '../src/engine/world';
import { STAGES } from '../src/stages';

/**
 * A skill-9 CPU (fighter 0) in the air at Classic's right edge (over the stage, so not recovering) with its feet on the head
 * of a rival just off the stage (and, with `ally`, a teammate a little nearer under the feet, team attack on). Returns the
 * victims of the footstools in the next 6 ticks.
 */
function stoolScene(seed: number, ally: boolean): number[] {
  const world = new World(STAGES.classic);
  if (ally) world.config.teamAttack = true;
  const chars = ally ? ['agni', 'vex', 'brick'] : ['agni', 'brick'];
  const fs = chars.map((c, i) => new Fighter(i, CHARACTERS[c]));
  fs.forEach((f) => world.addFighter(f));
  if (ally) {
    fs[0].team = fs[1].team = 0;
    fs[2].team = 1;
  }
  fs.forEach((f, i) => f.spawn(-60 + i * 30, -1, 1));
  const ins = fs.map(() => makeInput());
  for (let t = 0; t < 30; t++) world.step(ins);
  const edge = world.platforms[0].right;
  const rival = fs[fs.length - 1];
  const place = (f: Fighter, x: number, y: number): void => {
    Object.assign(f, { x, y, prevX: x, prevY: y, vx: 0, vy: 1, grounded: false, groundPlat: null, invuln: 0 });
    f.setState('air');
  };
  // all in the air above floor level; we are within the stage's width (not off the stage, so not recovering), the rival
  // (and the teammate, nearer under the feet) just past the edge
  const y = -20;
  place(rival, edge + 10, y);
  if (ally) place(fs[1], edge + 6, y);
  place(fs[0], edge + 2, y - rival.hurtH + 1);
  const victims: number[] = [];
  world.listener = (type, _f, _x, _y, _m, extra) => {
    if (type === 'footstool') victims.push(extra);
  };
  const cpu = new CpuController(3, seed);
  for (let t = 0; t < 6; t++) {
    cpu.update(fs[0], world, ins[0]);
    world.step(ins);
  }
  return victims;
}

describe('CPU footstool edge-guard', () => {
  it('a skill-9 CPU with its feet on an off-stage rival footstools it (most seeds: one skill roll per approach)', () => {
    let n = 0;
    for (let s = 1; s <= 20; s++) {
      const v = stoolScene(s, false);
      expect(v.every((id) => id === 1)).toBe(true);
      if (v.length) n++;
    }
    expect(n).toBeGreaterThanOrEqual(10);
  });

  it('never footstools a teammate the engine would pick instead (team attack on, the ally nearer under the feet)', () => {
    for (let s = 1; s <= 20; s++) expect(stoolScene(s, true), `seed ${s}`).not.toContain(1);
  });
});
