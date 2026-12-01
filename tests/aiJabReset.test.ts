import { describe, expect, it } from 'vitest';
import { CpuController } from '../src/ai/cpu';
import { jabResets, killScore } from '../src/ai/knockout';
import { moveTable } from '../src/ai/moveInfo';
import { CHARACTERS } from '../src/characters';
import { makeInput } from '../src/engine/buttons';
import { Fighter, JAB_RESET_MAX, JAB_RESET_MAX_BASE, JAB_RESET_MAX_DAMAGE } from '../src/engine/fighter';
import { World } from '../src/engine/world';
import { STAGES } from '../src/stages';

const ids = Object.keys(CHARACTERS).filter((c) => c !== 'overseer' && c !== 'overseer-versus');

/** A skill-9 CPU (`atk`) next to a rival lying on the floor at `pct`%: does it KO it within `ticks`, and with how many resets? */
export function downedScene(atk: string, vic: string, pct: number, seed: number, ticks = 240): { ko: boolean; resets: number } {
  const world = new World(STAGES.classic);
  const a = new Fighter(0, CHARACTERS[atk]);
  const b = new Fighter(1, CHARACTERS[vic]);
  world.addFighter(a);
  world.addFighter(b);
  a.spawn(-24, -1, 1);
  b.spawn(24, -1, -1);
  const ins = [makeInput(), makeInput()];
  for (let i = 0; i < 30; i++) world.step(ins);
  a.invuln = b.invuln = 0;
  b.damage = pct;
  b.setState('downed');
  let resets = 0;
  world.listener = (type) => {
    if (type === 'jabReset') resets++;
  };
  const cpu = new CpuController(3, seed);
  for (let t = 0; t < ticks; t++) {
    cpu.update(a, world, ins[0]);
    world.step(ins);
    if (b.state === 'ko' || b.y > world.blast.bottom || b.x < world.blast.left || b.x > world.blast.right || b.y < world.blast.top) return { ko: true, resets };
  }
  return { ko: false, resets };
}

describe('CPU and jab resets', () => {
  it('the launch predictor knows a weak hit on a lying rival stands it up (never a KO)', () => {
    const world = new World(STAGES.classic);
    const a = new Fighter(0, CHARACTERS.brick);
    const b = new Fighter(1, CHARACTERS.vex);
    world.addFighter(a);
    world.addFighter(b);
    a.spawn(-24, -1, 1);
    b.spawn(24, -1, -1);
    for (let i = 0; i < 30; i++) world.step([makeInput(), makeInput()]);
    b.damage = 400; // anything that launches at all kills from here
    // the weak move (jab reset range) that launches hardest: standing, at 400% it kills
    const weak = moveTable(a.data).filter((m) => m.kb && m.kb.damage <= JAB_RESET_MAX_DAMAGE && (m.kb.setKb ?? m.kb.base) <= JAB_RESET_MAX_BASE);
    const jab = weak.sort((x, y) => y.kb!.scaling - x.kb!.scaling)[0];
    expect(jab, 'a weak move').toBeTruthy();
    const standing = killScore(a, b, world, jab!, 1);
    b.setState('downed');
    expect(jabResets(b, jab!.kb!)).toBe(true);
    expect(standing).toBeGreaterThan(0); // standing, the same hit launches (and at 400% it kills)
    expect(killScore(a, b, world, jab!, 1)).toBe(0);
    // only while resets are left: the next weak hit launches as usual
    b.jabResets = JAB_RESET_MAX;
    expect(jabResets(b, jab!.kb!)).toBe(false);
    expect(killScore(a, b, world, jab!, 1)).toBe(standing);
  });

  // measurement (JABSCENE=N seeds [JABSCENE_PCT=120]): KOs of a rival left lying at kill percent, every fighter attacking
  it.skipIf(!process.env.JABSCENE)('downed rival at kill percent: KOs within 4 s', () => {
    const n = Number(process.env.JABSCENE);
    const pct = Number(process.env.JABSCENE_PCT ?? 120);
    let ko = 0;
    let resets = 0;
    let runs = 0;
    for (let s = 0; s < n; s++)
      for (const atk of ids) {
        const r = downedScene(atk, ids[(ids.indexOf(atk) + 1 + (s % (ids.length - 1))) % ids.length], pct, 100 + s);
        runs++;
        if (r.ko) ko++;
        resets += r.resets;
      }
    process.stdout.write(`downed scene: ${runs} runs, KOs ${ko}, jab resets ${resets}\n`);
    expect(runs).toBeGreaterThan(0);
  }, 600_000);
});
