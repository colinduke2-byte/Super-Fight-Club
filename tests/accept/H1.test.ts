import { describe, expect, it } from 'vitest';
import { nova } from '../../src/characters/nova';
import { Button, type FighterInput, makeInput } from '../../src/engine/buttons';
import { Fighter } from '../../src/engine/fighter';
import type { HazardDef, StageData } from '../../src/engine/types';
import { World } from '../../src/engine/world';
import { STAGES } from '../../src/stages';

/**
 * H1 "Hazards" acceptance.
 *
 * 1. Every launching stage hazard KOs a middleweight (nova, weight 100) standing where it strikes no earlier than 110%
 *    (owner rule: KOs start at 110-140%). The victim gets no DI and no input; a KO counts when the launch itself carries
 *    the victim through a blast zone (during hitstun or within STRICT_GRACE frames of it ending), the same "strict" rule as
 *    tests/tools/killProbe.ts, so a victim that merely idles off a ledge afterwards is not a hazard KO.
 * 2. A fighter holding shield when a hazard strikes takes shield damage / shieldstun instead of being launched; a fighter
 *    not shielding is launched as before (guard).
 * 3. Determinism.
 *
 * Each hazard is measured on its own (a copy of its stage holding just that hazard), so a neighbouring hazard can never
 * be what lands the hit. Hazards are a pure function of world.tick, so the rig jumps the tick to just before the strike.
 */

const STRICT_GRACE = 15;
const KO_STEP = 5;
const KO_MAX = 300;
const KO_MIN = 110;
const LEAD = 40; // frames the victim stands before the strike window opens

interface Case {
  stage: string;
  index: number;
  h: HazardDef;
  /** Where the victim stands (x) for the KO measurement: the strike column, or along the floor for a rolling wall. */
  xs: number[];
  /** Feet y of the floor the hazard strikes at. */
  floor: number;
}

const loose = (o: unknown): Record<string, unknown> => o as Record<string, unknown>;

function floorOf(h: HazardDef): number {
  return h.kind === 'bolt' || h.kind === 'stalactite' ? h.y + h.h : h.y;
}

/** Main solid platform spanning x (the floor an avalanche rolls along). */
function avalancheXs(stage: StageData, h: HazardDef): number[] {
  const main = stage.platforms.find((p) => p.kind === 'solid' && Math.abs(p.y - h.y) < 1 && p.w > 200)!;
  const lo = main.x + 20;
  const hi = main.x + main.w - 20;
  const xs = [lo, lo / 2, 0, hi / 2, hi].map((v) => Math.round(v));
  // only positions the wall actually reaches
  const a = Math.min(h.x, h.x + (h.travel ?? 0));
  const b = Math.max(h.x, h.x + (h.travel ?? 0));
  return xs.filter((x) => x > a && x < b);
}

const CASES: Case[] = [];
for (const s of Object.values(STAGES)) {
  (s.hazards ?? []).forEach((h, index) => {
    CASES.push({ stage: s.id, index, h, xs: h.kind === 'avalanche' ? avalancheXs(s, h) : [h.x], floor: floorOf(h) });
  });
}

const label = (c: Case): string => `${c.stage}#${c.index} ${c.h.kind}${c.h.style ? `(${c.h.style})` : ''} @x=${c.h.x}`;

/** First tick >= one full period in where hazard `h` enters its active window. */
function strikeTick(h: HazardDef): number {
  const off = h.offset ?? 0;
  for (let t = h.period; ; t++) if ((t + off) % h.period === h.period - h.active) return t;
}

interface Rig {
  world: World;
  f: Fighter;
}

function rig(c: Case, x: number, withHazard = true): Rig {
  const base = STAGES[c.stage];
  const stage: StageData = { ...base, hazards: withHazard ? [c.h] : [] };
  const world = new World(stage);
  const f = new Fighter(0, nova);
  world.addFighter(f);
  world.tick = strikeTick(c.h) - LEAD;
  for (const p of world.platforms) p.update(world.tick);
  f.spawn(x, c.floor - 1, x <= c.h.x ? 1 : -1);
  f.invuln = 0;
  return { world, f };
}

/** Did the hazard connect with f this tick? (percent went up, or a hit / shield-hit reaction, or the hit ledger recorded it) */
function wasHit(world: World, f: Fighter, dmgBefore: number, shieldBefore: number, c: Case): boolean {
  if (f.damage > dmgBefore + 1e-6) return true;
  if (f.state === 'hitstun' || f.state === 'shieldstun' || f.state === 'shieldbreak' || f.hitstun > 0) return true;
  if (f.shieldHP < shieldBefore - 0.5) return true;
  const ledger = loose(world).hazardHit as number[][] | undefined;
  const h = c.h;
  const cycle = Math.floor((world.tick + (h.offset ?? 0)) / h.period);
  return !!ledger && ledger[0]?.[f.id] === cycle;
}

/** Step until the hazard hits f (or its active window is long over). Returns the number of frames stepped, or -1 if it never hit. */
function stepToHit(r: Rig, c: Case, input: (frame: number) => FighterInput): number {
  const { world, f } = r;
  const limit = LEAD + c.h.active + 20;
  for (let i = 0; i < limit; i++) {
    const d = f.damage;
    const sh = f.shieldHP;
    f.invuln = 0;
    world.step([input(i)]);
    if (wasHit(world, f, d, sh, c)) return i;
  }
  return -1;
}

const idle = (): FighterInput => makeInput();

/** KO'd by the launch from `pct`%? (no DI, no input; strict launch rule) */
function launchKOs(c: Case, x: number, pct: number): { hit: boolean; ko: boolean } {
  const r = rig(c, x);
  const { world, f } = r;
  // let the victim settle on the floor first, then set the percent just before the strike lands
  let hitAt = -1;
  const limit = LEAD + c.h.active + 20;
  for (let i = 0; i < limit; i++) {
    if (i === LEAD - 2) f.damage = pct;
    const d = f.damage;
    const sh = f.shieldHP;
    f.invuln = 0;
    world.step([idle()]);
    if (i >= LEAD - 2 && wasHit(world, f, d, sh, c)) {
      hitAt = i;
      break;
    }
  }
  if (hitAt < 0) return { hit: false, ko: false };
  let lastStun = 0;
  for (let t = 1; t <= 600; t++) {
    world.step([idle()]);
    if (f.state === 'ko') return { hit: true, ko: t - lastStun <= STRICT_GRACE };
    if (f.hitstun > 0 || f.state === 'hitstun') lastStun = t;
    else if (t - lastStun > STRICT_GRACE) return { hit: true, ko: false };
  }
  return { hit: true, ko: false };
}

/** Lowest percent (multiple of KO_STEP) at which the hazard KOs nova from x; Infinity if never up to KO_MAX. */
function lowestKo(c: Case, x: number): { pct: number; hit: boolean } {
  let anyHit = false;
  for (let p = 0; p <= KO_MAX; p += KO_STEP) {
    const r = launchKOs(c, x, p);
    anyHit ||= r.hit;
    if (r.ko) return { pct: p, hit: true };
  }
  return { pct: Infinity, hit: anyHit };
}

const LAUNCHERS = CASES.filter((c) => c.h.base > 0 || c.h.scaling > 0);

describe('H1 hazards: launch KOs start at 110%+', () => {
  it('there are hazards to check (reactor geyser, storm bolts, wreck spouts, hollow stalactites, frostfang avalanches, stormrunner bolt)', () => {
    const kinds = new Set(LAUNCHERS.map((c) => `${c.stage}:${c.h.kind}`));
    for (const k of ['reactor:geyser', 'storm:bolt', 'wreck:geyser', 'hollow:stalactite', 'frostfang:avalanche', 'stormrunner:bolt']) expect(kinds, k).toContain(k);
  });

  const rows: string[] = [];
  for (const c of LAUNCHERS) {
    it(`${label(c)} does not KO a middleweight before ${KO_MIN}%`, () => {
      const results = c.xs.map((x) => ({ x, ...lowestKo(c, x) }));
      const line = results.map((r) => `x=${r.x}: ${r.pct === Infinity ? `never<=${KO_MAX}` : `${r.pct}%`}${r.hit ? '' : ' (no hit)'}`).join(', ');
      rows.push(`${label(c)} -> ${line}`);
      console.log(`[H1 KO%] ${label(c)} vs nova (no DI, strict launch KO): ${line}`);
      // the rig must actually put nova in the hazard's path
      expect(results.some((r) => r.hit), `${label(c)} never hit nova in the rig`).toBe(true);
      for (const r of results) expect(r.pct, `${label(c)} from x=${r.x} KOs nova at ${r.pct}% (< ${KO_MIN}%)`).toBeGreaterThanOrEqual(KO_MIN);
    }, 120_000);
  }
});

/** Hold shield from frame 0 (pressed on the first frame). */
const shieldIn = (frame: number): FighterInput => ({ ...makeInput(), held: Button.Shield, pressed: frame === 0 ? Button.Shield : 0 });

/** Shield-test x: the strike column, or for a rolling wall a spot it reaches early in its roll. */
function shieldX(c: Case): number {
  if (c.h.kind !== 'avalanche') return c.h.x;
  const dir = (c.h.travel ?? 0) >= 0 ? 1 : -1;
  return c.xs.reduce((a, b) => (dir > 0 ? (b < a ? b : a) : b > a ? b : a));
}

describe('H1 hazards: shields block hazards', () => {
  for (const c of CASES) {
    it(`${label(c)}: an unshielded fighter is launched (guard)`, () => {
      const r = rig(c, shieldX(c));
      const at = stepToHit(r, c, idle);
      expect(at, 'hazard never hit').toBeGreaterThanOrEqual(0);
      const { f } = r;
      expect(f.damage).toBeGreaterThan(0);
      let launched = f.hitstun > 0 || f.state === 'hitstun';
      for (let i = 0; i < 20 && !launched; i++) {
        r.world.step([idle()]);
        launched = f.hitstun > 0 || f.state === 'hitstun' || !f.grounded;
      }
      expect(launched).toBe(true);
    });

    it(`${label(c)}: a shielding fighter takes shield damage, is not launched and stays grounded`, () => {
      const x = shieldX(c);
      const r = rig(c, x);
      const ctl = rig(c, x, false);
      const { f, world } = r;
      // let both settle, then raise the shield ~25 frames before the strike window (well past the parry window)
      const raiseAt = LEAD - 25;
      const input = (i: number): FighterInput => (i < raiseAt ? idle() : shieldIn(i - raiseAt));
      let frames = 0;
      let at = -1;
      const limit = LEAD + c.h.active + 20;
      for (let i = 0; i < limit; i++) {
        const d = f.damage;
        const sh = f.shieldHP;
        f.invuln = 0;
        ctl.f.invuln = 0;
        world.step([input(i)]);
        ctl.world.step([input(i)]);
        frames = i;
        if (i >= raiseAt + 2 && wasHit(world, f, d, sh, c)) {
          at = i;
          break;
        }
      }
      expect(at, 'hazard never reached the shielding fighter').toBeGreaterThanOrEqual(0);
      expect(ctl.f.state, 'control fighter should be shielding').toMatch(/^shield/);
      // over the next frames: never in hitstun, never airborne, shield still up (or in shieldstun)
      let launched = false;
      let airborne = false;
      for (let k = 0; k <= 30; k++) {
        if (k > 0) {
          world.step([input(frames + k)]);
          ctl.world.step([input(frames + k)]);
        }
        if (f.hitstun > 0 || f.state === 'hitstun') launched = true;
        if (!f.grounded) airborne = true;
        if (k === 0) {
          expect(['shield', 'shieldstun'], `state right after the strike: ${f.state}`).toContain(f.state);
          expect(f.shieldHP, `shield HP ${f.shieldHP.toFixed(2)} vs unhit control ${ctl.f.shieldHP.toFixed(2)}`).toBeLessThan(ctl.f.shieldHP - 1);
        }
      }
      expect(launched, 'shielding fighter was put in hitstun / launched').toBe(false);
      expect(airborne, 'shielding fighter left the ground').toBe(false);
    });
  }
});

describe('H1 hazards: determinism', () => {
  it('two identical runs (KO launch and shielded strike on every hazard) give the same world hash', () => {
    const run = (): number[] => {
      const out: number[] = [];
      for (const c of CASES) {
        const a = rig(c, shieldX(c));
        a.f.damage = 120;
        for (let i = 0; i < LEAD + c.h.active + 200; i++) {
          a.f.invuln = 0;
          a.world.step([idle()]);
        }
        out.push(a.world.hash());
        const b = rig(c, shieldX(c));
        for (let i = 0; i < LEAD + c.h.active + 60; i++) {
          b.f.invuln = 0;
          b.world.step([i < LEAD - 25 ? idle() : shieldIn(i - (LEAD - 25))]);
        }
        out.push(b.world.hash());
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});
