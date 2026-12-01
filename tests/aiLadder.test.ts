import { describe, expect, it } from 'vitest';
import { describeStep, ladderStep } from './ladderStats';

/**
 * The difficulty ladder is graded: every CPU skill beats the one just below it more often than not, proven with a confidence
 * bound over paired headless matches (see tests/ladderStats.ts for the design and its error rates). Steps 2..7 here; the
 * thinnest steps (8, 9) are in aiLadderTop.test.ts so the two halves run side by side.
 */
describe('CPU skill ladder', () => {
  it('skill N beats skill N-1 (one-sided bound above 50%, 95% overall), for N = 2..7', () => {
    const rs = [2, 3, 4, 5, 6, 7].map(ladderStep);
    const log = rs.map(describeStep).join(', ');
    if (process.env.LADDER_LOG) process.stdout.write(`${log}\n`); // console.log is swallowed by the runner
    expect(rs.filter((r) => r.look < 0).map(describeStep), log).toEqual([]);
  }, 600_000);
});
