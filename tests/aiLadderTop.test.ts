import { describe, expect, it } from 'vitest';
import { checkNotBelow, describeStep, prove } from './ladderStats';

/**
 * The top of the CPU skill ladder, where adjacent skills are close (see tests/ladderStats.ts): skill 9 beats skill 7
 * (proven: one-sided bound above 50%), and no adjacent step 6v5..9v8 is significantly below a coin flip (its one-sided 95%
 * upper bound is not under 50%). This does not prove each top step on its own; tests/tools/ladderFull.test.ts does.
 */
describe('CPU skill ladder, top', () => {
  it('9 beats 7 (proven), and 6v5, 7v6, 8v7, 9v8 are not significantly below 50%', () => {
    const proof = prove(9, 7);
    const steps = [checkNotBelow(6, 5), checkNotBelow(7, 6), checkNotBelow(8, 7), checkNotBelow(9, 8)];
    const log = [describeStep(proof), ...steps.map((r) => describeStep(r, 'not-below'))].join(', ');
    if (process.env.LADDER_LOG) process.stdout.write(`${log}\n`);
    const bad = [...(proof.look < 0 ? [describeStep(proof)] : []), ...steps.filter((r) => r.look < 0).map((r) => describeStep(r, 'not-below'))];
    expect(bad, log).toEqual([]);
  }, 600_000);
});
