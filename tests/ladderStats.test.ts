import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/art/rng';
import { ALPHA, LOOKS, notBelow, sequential, wilsonLower, wilsonUpper, zFor } from './ladderStats';

/** The statistics behind the skill ladder check (tests/ladderStats.ts), checked on simulated coin flips. */
describe('skill ladder statistics', () => {
  it('normal quantiles and the Wilson bound are right', () => {
    expect(zFor(0.05)).toBeCloseTo(1.6449, 3);
    expect(zFor(0.025)).toBeCloseTo(1.96, 3);
    expect(zFor(0.005)).toBeCloseTo(2.5758, 3);
    expect(ALPHA.reduce((s, a) => s + a, 0)).toBeCloseTo(0.05, 10);
    // 60 of 100 at 95% one-sided: 0.518 (textbook Wilson)
    expect(wilsonLower(60, 100, zFor(0.05))).toBeCloseTo(0.518, 3);
    expect(wilsonLower(50, 100, zFor(0.05))).toBeLessThan(0.5);
  });

  /** Share of `runs` simulated steps with true win rate `p` (and 5% draws) that the procedure proves, and the mean games. */
  const simulate = (p: number, runs: number, seed: number): { proven: number; first: number; games: number } => {
    const rnd = mulberry32(seed);
    let proven = 0;
    let first = 0;
    let games = 0;
    for (let i = 0; i < runs; i++) {
      const r = sequential(1, 0, () => (rnd() < 0.05 ? null : rnd() < p));
      if (r.look >= 0) proven++;
      if (r.look === 0) first++;
      games += r.games;
    }
    return { proven: proven / runs, first: first / runs, games: games / runs };
  };

  it('the not-below check fails a step at 55% rarely and a coin flip about 5% of the time', () => {
    expect(wilsonUpper(40, 100, zFor(0.05))).toBeCloseTo(1 - wilsonLower(60, 100, zFor(0.05)), 10);
    for (const [p, lo, hi] of [
      [0.55, 0, 0.006],
      [0.5, 0.03, 0.07],
    ] as const) {
      const rnd = mulberry32(Math.round(p * 100));
      let fails = 0;
      for (let i = 0; i < 4000; i++) if (notBelow(1, 0, () => rnd() < p).look < 0) fails++;
      expect(fails / 4000, `p=${p}`).toBeGreaterThanOrEqual(lo);
      expect(fails / 4000, `p=${p}`).toBeLessThan(hi);
    }
  });

  it('a coin-flip step is "proven" at most 5% of the time (the sum of the looks\' errors)', () => {
    const r = simulate(0.5, 4000, 1);
    expect(r.proven).toBeLessThan(0.05 + 0.01); // Monte Carlo slack (sd ~0.0035)
  });

  it('a step at 54% (below the thinnest measured, 56%) is still proven; one at 75% is proven at the first look', () => {
    const thin = simulate(0.54, 2000, 2);
    expect(thin.proven).toBeGreaterThan(0.93);
    const strong = simulate(0.75, 1000, 3);
    expect(strong.first).toBeGreaterThan(0.99);
    expect(strong.games).toBeLessThan(LOOKS[0] + 5);
  });
});
