/**
 * The full per-step proof of the CPU skill ladder (slow: up to ~2000 games per top step): every skill N = 2..9 beats N-1,
 * each proven with the group-sequential one-sided bound of tests/ladderStats.ts. The in-suite check (aiLadder*.test.ts)
 * proves less at the top to stay fast.
 *
 *   LADDERFULL=1 [LADDERFULL_STEPS=6,7] npx vitest run tests/tools/ladderFull.test.ts
 */
import { describe, expect, it } from 'vitest';
import { describeStep, prove } from '../ladderStats';

const STEPS = (process.env.LADDERFULL_STEPS ?? '2,3,4,5,6,7,8,9').split(',').map(Number);

describe.skipIf(!process.env.LADDERFULL)('CPU skill ladder, full per-step proof', () => {
  it('skill N beats skill N-1, each step proven', () => {
    const rs = STEPS.map((n) => prove(n, n - 1));
    const lines = rs.map((r) => `| ${r.hi}v${r.lo} | ${r.wins}-${r.games - r.wins} | ${((100 * r.wins) / r.games).toFixed(1)}% | ${r.bound.toFixed(3)} | ${r.look < 0 ? 'NOT PROVEN' : `proven at ${r.games}`} |`);
    process.stdout.write(`${lines.join('\n')}\n`);
    expect(rs.filter((r) => r.look < 0).map((r) => describeStep(r))).toEqual([]);
  }, 3_600_000);
});
