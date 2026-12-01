/**
 * P1 acceptance: KO presentation variants for the TOP blast zone (presentation only, never the sim).
 *
 * Contract the worker must meet:
 *   module   src/ui/koStyle.ts  (pure: no Phaser import, no Math.random, no wall clock; imported dynamically here)
 *   export type KoStyle = 'blast' | 'star' | 'screen';
 *   export interface KoStyleInput {
 *     koX: number; koY: number;                 // Fighter.koX / Fighter.koY (world space, y grows downward)
 *     blast: { left: number; right: number; top: number; bottom: number };   // World.blast
 *     seed: number;                             // any integer, e.g. world.tick * 4 + fighter.id (never Math.random)
 *     reduceMotion?: boolean;                   // omitted: read settings.reduceMotion from src/settings.ts
 *   }
 *   export function koStyle(input: KoStyleInput): KoStyle;
 *
 *   - a TOP KO (koY < blast.top, koX inside [left, right]) returns 'star' or 'screen', picked from the seed;
 *     across 200 seeds each variant occurs at least 20% of the time (also for seeds that step by 4)
 *   - side KOs (koX < left or > right, koY inside [top, bottom]), bottom KOs (koY > bottom) and on-the-spot KOs
 *     (inside every zone: stamina mode) return 'blast' (the existing KoBlast)
 *   - same input, same output
 *   - reduceMotion on: every KO returns 'blast' (no new motion)
 *   - sounds 'koStar' and 'koScreen' are in SOUND_NAMES (src/audio/soundMap.ts) and have a real recipe in src/audio/sfx.ts
 *   - src/engine/ never imports it, and running it alongside a match leaves the world hash sequence unchanged
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { brick } from '../../src/characters/brick';
import { makeInput } from '../../src/engine/buttons';
import { Fighter } from '../../src/engine/fighter';
import { World } from '../../src/engine/world';
import { sandboxStage } from '../../src/stages/sandbox';
import { Sfx } from '../../src/audio/sfx';
import { SOUND_NAMES } from '../../src/audio/soundMap';
import { settings } from '../../src/settings';
import { RenderCtx } from '../audioRender';

type KoStyle = 'blast' | 'star' | 'screen';
interface KoStyleInput {
  koX: number;
  koY: number;
  blast: { left: number; right: number; top: number; bottom: number };
  seed: number;
  reduceMotion?: boolean;
}
type KoStyleFn = (input: KoStyleInput) => KoStyle;

// a variable path: a missing module fails the test at run time, not the type check
const MODULE = '../../src/ui/koStyle';
async function load(): Promise<KoStyleFn> {
  const mod = (await import(/* @vite-ignore */ MODULE)) as { koStyle?: unknown };
  expect(typeof mod.koStyle, 'src/ui/koStyle.ts must export function koStyle').toBe('function');
  return mod.koStyle as KoStyleFn;
}

const BLAST = sandboxStage.blast;
const top = (seed: number, reduceMotion = false): KoStyleInput => ({ koX: 40, koY: BLAST.top - 5, blast: BLAST, seed, reduceMotion });

describe('P1 koStyle: which KO presentation plays', () => {
  it('top KOs pick star or screen from the seed, each at least 20% of 200 seeds', async () => {
    const koStyle = await load();
    for (const seeds of [Array.from({ length: 200 }, (_, i) => i), Array.from({ length: 200 }, (_, i) => i * 4 + 1)]) {
      const n = { blast: 0, star: 0, screen: 0 };
      for (const s of seeds) n[koStyle(top(s))]++;
      expect(n.blast).toBe(0);
      expect(n.star).toBeGreaterThanOrEqual(40);
      expect(n.screen).toBeGreaterThanOrEqual(40);
    }
  });

  it('side, bottom and on-the-spot KOs keep the blast', async () => {
    const koStyle = await load();
    for (let s = 0; s < 100; s++) {
      expect(koStyle({ koX: BLAST.left - 5, koY: -100, blast: BLAST, seed: s, reduceMotion: false })).toBe('blast');
      expect(koStyle({ koX: BLAST.right + 5, koY: -100, blast: BLAST, seed: s, reduceMotion: false })).toBe('blast');
      expect(koStyle({ koX: 0, koY: BLAST.bottom + 5, blast: BLAST, seed: s, reduceMotion: false })).toBe('blast');
      expect(koStyle({ koX: 0, koY: -50, blast: BLAST, seed: s, reduceMotion: false })).toBe('blast');
    }
  });

  it('is deterministic: the same input gives the same answer', async () => {
    const koStyle = await load();
    for (let s = 0; s < 200; s++) {
      const a = koStyle(top(s));
      for (let k = 0; k < 3; k++) expect(koStyle(top(s))).toBe(a);
    }
  });

  it('reduce motion: every KO falls back to the blast (explicit flag, and settings.reduceMotion when omitted)', async () => {
    const koStyle = await load();
    for (let s = 0; s < 200; s++) expect(koStyle(top(s, true))).toBe('blast');
    const before = settings.reduceMotion;
    try {
      settings.reduceMotion = true;
      for (let s = 0; s < 50; s++) expect(koStyle({ koX: 0, koY: BLAST.top - 5, blast: BLAST, seed: s })).toBe('blast');
      settings.reduceMotion = false;
      const seen = new Set<KoStyle>();
      for (let s = 0; s < 50; s++) seen.add(koStyle({ koX: 0, koY: BLAST.top - 5, blast: BLAST, seed: s }));
      expect([...seen].sort()).toEqual(['screen', 'star']);
    } finally {
      settings.reduceMotion = before;
    }
  });
});

describe('P1 sounds', () => {
  it("'koStar' and 'koScreen' are in the sound map and each plays a real recipe", () => {
    const names: readonly string[] = SOUND_NAMES;
    for (const n of ['koStar', 'koScreen']) {
      expect(names, n).toContain(n);
      const s = new Sfx();
      s.attach(new RenderCtx(24000) as unknown as BaseAudioContext);
      (s.play as (name: string, intensity?: number) => void).call(s, n, 1);
      expect(s.activeSounds, `${n} has a recipe in src/audio/sfx.ts`).toBe(1);
    }
  });
});

describe('P1 sim invariance', () => {
  /** A brick at 300% launched straight up: a top-blast-zone KO. Returns the hash every 10 ticks and the KO seen. */
  function topKoRun(onKo?: (f: Fighter, w: World) => void): { hashes: number[]; ko: { x: number; y: number } | null } {
    const world = new World(sandboxStage);
    const f = new Fighter(0, brick);
    world.addFighter(f);
    f.spawn(0, -2);
    let ko: { x: number; y: number } | null = null;
    world.listener = (t, who) => {
      if (t === 'ko') {
        ko = { x: who.koX, y: who.koY };
        onKo?.(who, world);
      }
    };
    const hashes: number[] = [];
    for (let i = 0; i < 400; i++) {
      if (i === 30) {
        f.damage = 300;
        f.receiveHit({ damage: 20, base: 80, scaling: 1.5, angle: 90, direction: 1 }, world);
      }
      world.step([makeInput()]);
      if (i % 10 === 0) hashes.push(world.hash());
    }
    return { hashes, ko };
  }

  it('the scripted launch is a top KO and the run is deterministic (guard)', () => {
    const a = topKoRun();
    expect(a.ko, 'scripted launch reached a blast zone').not.toBeNull();
    expect(a.ko!.y).toBeLessThan(sandboxStage.blast.top);
    expect(topKoRun().hashes).toEqual(a.hashes);
  });

  it('choosing the KO style on the KO event changes no world hash', async () => {
    const koStyle = await load();
    const base = topKoRun();
    const picked: KoStyle[] = [];
    const withStyle = topKoRun((f, w) => picked.push(koStyle({ koX: f.koX, koY: f.koY, blast: w.blast, seed: w.tick * 4 + f.id, reduceMotion: false })));
    expect(picked.length).toBe(1);
    expect(['star', 'screen']).toContain(picked[0]);
    expect(withStyle.hashes).toEqual(base.hashes);
  });

  it('src/engine never imports the KO style module', () => {
    const dir = join(__dirname, '../../src/engine');
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/koStyle/);
    }
  });
});
