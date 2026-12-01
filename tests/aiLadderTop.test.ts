import { describe, expect, it } from 'vitest';
import { describeStep, ladderStep } from './ladderStats';

/** The top of the CPU skill ladder (the thinnest steps); the rest and the design are in aiLadder.test.ts / ladderStats.ts. */
describe('CPU skill ladder, top', () => {
  it('skill N beats skill N-1 (one-sided bound above 50%, 95% overall), for N = 8, 9', () => {
    const rs = [8, 9].map(ladderStep);
    const log = rs.map(describeStep).join(', ');
    if (process.env.LADDER_LOG) process.stdout.write(`${log}\n`);
    expect(rs.filter((r) => r.look < 0).map(describeStep), log).toEqual([]);
  }, 600_000);
});
