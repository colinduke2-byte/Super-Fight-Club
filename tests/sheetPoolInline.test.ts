/**
 * The art pool without workers (no Worker in the browser, or a CSP that blocks them): every sheet is built on the main
 * thread, so the builds must not run in the task that asked for them (boot would hold the title until the whole roster
 * was drawn), must leave a gap between each other for frames and input, and must still serve a sheet someone waits for
 * ahead of the background roster.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const g = globalThis as unknown as { Worker?: unknown };
const hadWorker = 'Worker' in g;
const saved = g.Worker;
/** When each stand-in sheet was built (performance.now), by size. */
const builtAt: [number, number][] = [];
let pool: typeof import('../src/art/sheetPool');

beforeAll(async () => {
  delete g.Worker;
  vi.doMock('../src/art/sheetPixels', () => ({
    packedHeroSheet: (spec: { sprite: { frameSize: number } }) => {
      builtAt.push([spec.sprite.frameSize, performance.now()]);
      return { inline: true, size: spec.sprite.frameSize };
    },
    sheetCost: (spec: { sprite: { frameSize: number } }) => spec.sprite.frameSize,
  }));
  pool = await import('../src/art/sheetPool');
});

afterAll(() => {
  if (hadWorker) g.Worker = saved;
});

const spec = (frameSize: number) => ({ sprite: { frameSize }, poses: [] }) as never;

describe('art pool without workers', () => {
  it('builds inline one sheet at a time, never in the task that asked, a frame or two apart', async () => {
    const P = pool.SheetPriority;
    const t0 = performance.now();
    const sheets = [1, 2, 3, 4].map((s) => pool.buildSheetPixels(spec(s), P.background));
    // the caller's task (and the microtasks after it) finish with nothing built: the title can start
    await Promise.resolve();
    await Promise.resolve();
    expect(builtAt).toEqual([]);
    // a timer queued now runs before the first build too
    let timerRan = false;
    setTimeout(() => (timerRan = true), 0);
    const out = (await Promise.all(sheets)) as unknown as { size: number }[];
    expect(timerRan).toBe(true);
    expect(out.map((o) => o.size)).toEqual([1, 2, 3, 4]);
    expect(builtAt.map(([s]) => s)).toEqual([1, 2, 3, 4]);
    const times = [t0, ...builtAt.map(([, t]) => t)];
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(25);
  });

  it('serves a sheet someone waits for ahead of the background roster, and the boss last', async () => {
    builtAt.length = 0;
    const P = pool.SheetPriority;
    const all = [
      pool.buildSheetPixels(spec(10), P.background),
      pool.buildSheetPixels(spec(11), P.later),
      pool.buildSheetPixels(spec(12), P.background),
      pool.buildSheetPixels(spec(13)), // a screen waits for it
    ];
    await Promise.all(all);
    expect(builtAt.map(([s]) => s)).toEqual([13, 10, 12, 11]);
  });
});
