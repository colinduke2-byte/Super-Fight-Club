import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/art/rng';
import { ALPHA, LOOKS, sequential, wilsonLower, zFor } from './ladderStats';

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
      const r = sequential(0, () => (rnd() < 0.05 ? null : rnd() < p));
      if (r.look >= 0) proven++;
      if (r.look === 0) first++;
      games += r.games;
    }
    return { proven: proven / runs, first: first / runs, games: games / runs };
  };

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
