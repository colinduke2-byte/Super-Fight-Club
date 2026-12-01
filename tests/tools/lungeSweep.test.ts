/**
 * Lunge sweep (measurement tool): how often does a CPU carry itself off the stage with one of its own moves started on the
 * ground (a lunging smash, a charged / travelling special) and die without being hit? Runs every fighter against a rotating
 * rival on stages with edges, over many seeds, and prints each such self-destruct with what the CPU saw when it started the
 * move (entry speed, platform left ahead, the move's charge, the CPU plan). Also counts the CPUs' footstools and jab resets,
 * and the KOs that followed one.
 *
 *   LUNGESWEEP=50 [LUNGESWEEP_STAGES=classic,reactor] [LUNGESWEEP_LEVEL=3] [LUNGESWEEP_SKILLS=9,5] npx vitest run tests/tools/lungeSweep.test.ts
 */
import { describe, expect, it } from 'vitest';
import { CpuController } from '../../src/ai/cpu';
import type { CpuLevel } from '../../src/ai/profiles';
import { offstage } from '../../src/ai/recovery';
import { CHARACTERS } from '../../src/characters';
import { makeInput } from '../../src/engine/buttons';
import { Fighter } from '../../src/engine/fighter';
import { Match } from '../../src/engine/match';
import { World } from '../../src/engine/world';
import { STAGES } from '../../src/stages';

const N = Number(process.env.LUNGESWEEP ?? 0);
const STAGE_IDS = (process.env.LUNGESWEEP_STAGES ?? 'classic,reactor,ring,temple,frostfang').split(',');
const LEVEL = Number(process.env.LUNGESWEEP_LEVEL ?? 3) as CpuLevel;
/** Per-slot skills 1..9 (e.g. 9,5), overriding the level. */
const SKILLS = process.env.LUNGESWEEP_SKILLS?.split(',').map(Number);

interface Start {
  move: string;
  tick: number;
  x: number;
  vx: number;
  facing: number;
  room: number;
  label: string;
}

export interface LungeSd extends Start {
  char: string;
  stage: string;
  seed: number;
  charge: number;
}

/**
 * One stock-match pairing; returns the lunge-off self-destructs, how many KOs happened in all, the CPUs' footstools and the
 * KOs that followed one (the victim KO'd within 180 ticks of being footstooled, no other hit between).
 */
export function lungeMatch(a: string, b: string, stage: string, seed: number, level: CpuLevel = LEVEL, skills?: number[]): { sds: LungeSd[]; kos: number; stools: number; stoolsOff: number; stoolKos: number; resets: number; resetKos: number } {
  const world = new World(STAGES[stage]);
  const fighters = [a, b].map((c, i) => new Fighter(i, CHARACTERS[c]));
  fighters.forEach((f) => world.addFighter(f));
  const match = new Match(world, { mode: 'stock', stocks: 3, timeLimitSec: 0, respawnDelay: 70 });
  const sp = STAGES[stage].spawns;
  const place = (f: Fighter, air = false): void => f.spawn(sp[f.id].x, sp[f.id].y - (air ? 130 : 1), sp[f.id].x <= 0 ? 1 : -1);
  fighters.forEach((f) => place(f));
  match.onRespawn = (f) => place(f, true);
  const cpus = fighters.map((_, i) => new CpuController(level, seed * 2 + i + 1, skills?.[i]));
  const hit = [-9999, -9999];
  const start: (Start | null)[] = [null, null];
  const left: (LungeSd | null)[] = [null, null];
  const sds: LungeSd[] = [];
  let kos = 0;
  let stools = 0;
  let stoolsOff = 0;
  let stoolKos = 0;
  const stooledAt = [-9999, -9999];
  let resets = 0;
  let resetKos = 0;
  const resetAt = [-9999, -9999];
  world.listener = (type, f, _x, _y, _m, extra) => {
    if (type === 'hit' || type === 'cinematicHit' || type === 'armorHit') {
      hit[f.id] = world.tick;
      stooledAt[f.id] = -9999;
    }
    if (type === 'jabReset') {
      resets++;
      resetAt[f.id] = world.tick;
    }
    if (type === 'footstool') {
      stools++;
      if (offstage(world.fighters[extra], world)) stoolsOff++;
      stooledAt[extra] = world.tick;
    }
    if (type === 'moveStart' && f.move) {
      const pl = f.groundPlat;
      start[f.id] =
        f.grounded && pl
          ? { move: f.move.id, tick: world.tick, x: Math.round(f.x), vx: +f.vx.toFixed(2), facing: f.facing, room: Math.round(f.facing > 0 ? pl.right - f.x : f.x - pl.x), label: cpus[f.id].planLabel }
          : null;
    }
    if (type === 'ko') {
      kos++;
      if (world.tick - stooledAt[f.id] < 180) stoolKos++;
      if (world.tick - resetAt[f.id] < 120) resetKos++;
      const l = left[f.id];
      if (l && world.tick - hit[f.id] > 120) sds.push(l);
      left[f.id] = null;
      match.onKo(f, extra);
    }
  };
  const ins = fighters.map(() => makeInput());
  for (let t = 0; t < 14400 && !match.over; t++) {
    fighters.forEach((f, i) => {
      cpus[i].update(f, world, ins[i]);
      const s = start[i];
      if (!left[i] && s && f.state === 'attack' && f.move?.id === s.move && offstage(f, world) && world.tick - hit[i] > 120) {
        left[i] = { ...s, char: f.data.id, stage, seed, charge: f.chargeFrames };
      }
      if (f.grounded || f.state === 'ledge') left[i] = null;
    });
    world.step(ins);
    match.step();
  }
  return { sds, kos, stools, stoolsOff, stoolKos, resets, resetKos };
}

describe.skipIf(!N)('lunge sweep', () => {
  it('lunge-off self-destructs per fighter', () => {
    const ids = Object.keys(CHARACTERS).filter((c) => c !== 'overseer' && c !== 'overseer-versus');
    const all: LungeSd[] = [];
    let kos = 0;
    let stools = 0;
    let stoolsOff = 0;
    let stoolKos = 0;
    let resets = 0;
    let resetKos = 0;
    let matches = 0;
    for (let s = 0; s < N; s++) {
      for (const stage of STAGE_IDS) {
        for (let i = 0; i < ids.length; i++) {
          const a = ids[i];
          const b = ids[(i + 1 + (s % (ids.length - 1))) % ids.length];
          const r = lungeMatch(a, b, stage, 1000 + s, LEVEL, SKILLS);
          all.push(...r.sds);
          kos += r.kos;
          stools += r.stools;
          stoolsOff += r.stoolsOff;
          stoolKos += r.stoolKos;
          resets += r.resets;
          resetKos += r.resetKos;
          matches++;
        }
      }
    }
    const by: Record<string, number> = {};
    for (const d of all) by[`${d.char}.${d.move}`] = (by[`${d.char}.${d.move}`] ?? 0) + 1;
    const lines = [`matches ${matches}, KOs ${kos}, lunge-off self-destructs ${all.length}, footstools ${stools} (on an off-stage rival ${stoolsOff}; KOs after one ${stoolKos}), jab resets ${resets} (KOs after one ${resetKos})`, JSON.stringify(by), ...all.map((d) => JSON.stringify(d))];
    process.stdout.write(`${lines.join('\n')}\n`);
    expect(matches).toBeGreaterThan(0);
  }, 3_600_000);
});
