import { describe, expect, it } from 'vitest';
import { describeStep, prove } from './ladderStats';

/**
 * The difficulty ladder is graded (see tests/ladderStats.ts for the design and its error rates). Here: skills 2..5 each beat
 * the skill just below them, and skill 7 beats skill 5, each proven with a one-sided bound above 50% (95% overall). The top
 * (9 beats 7; no adjacent top step significantly below a coin flip) is in aiLadderTop.test.ts, so the halves run side by
 * side. The full per-step proof is the env-gated tests/tools/ladderFull.test.ts.
 */
describe('CPU skill ladder', () => {
  it('skills 2..5 each beat the skill below, and 7 beats 5 (proven: one-sided bound above 50%)', () => {
    const rs = [prove(2, 1), prove(3, 2), prove(4, 3), prove(5, 4), prove(7, 5)];
    const log = rs.map((r) => describeStep(r)).join(', ');
    if (process.env.LADDER_LOG) process.stdout.write(`${log}\n`); // console.log is swallowed by the runner
    expect(rs.filter((r) => r.look < 0).map((r) => describeStep(r)), log).toEqual([]);
  }, 600_000);
});
