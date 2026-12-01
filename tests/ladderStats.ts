/**
 * The CPU skill ladder check, shared by tests/aiLadder.test.ts and tests/aiLadderTop.test.ts (two files so the slow top steps
 * run in parallel with the rest of the suite).
 *
 * Claim: for every N, skill N beats skill N-1 in more than half of their matches, shown with a one-sided confidence bound,
 * not a point estimate, so a neutral engine change cannot flip the result by luck.
 *
 * Design (one step N vs N-1):
 * - Paired games: each pairing (two different fighters, a stage, a seed) is played twice with the skills swapped, the
 *   fighters keeping their sides. Character balance, spawn side, stage and seed then favour both skills equally. Every
 *   playable fighter (Meridian included) rotates through both roles; the stages rotate.
 * - Group-sequential looks at LOOKS games (draws / time-outs do not count). At each look the one-sided Wilson lower bound of
 *   the win rate is computed at that look's error ALPHA; the step is proven as soon as it is above 0.5. Not proven by the
 *   last look = the test fails. The chance of "proving" a step that is really a coin flip is at most the sum of the
 *   ALPHA (Bonferroni: 0.05), whatever the step; a strong step (about 75% wins) is proven at the first look (120 games),
 *   a thin one (about 56%) needs more. Deterministic: the same build plays the same games and gets the same verdict.
 * - Power, from a 1000-game measurement per step on the v70 build: the top steps win .56-.62. At the last look (2000
 *   games, threshold about .52) a step at .56 fails about 1 run in 10,000, one at .54 about 1 in 25. The long last look
 *   costs nothing on a passing run: a step at .56-.62 is normally proven by 400 games; it is only played out when a step
 *   is already unproven at 400 (about 30 s more per such step).
 */
import { CHARACTERS } from '../src/characters';
import { competitiveStages, playMatch } from './tools/matchSim';

/** Decisive games at each look, and the one-sided error spent at it (sum 0.05). */
export const LOOKS = [120, 400, 2000] as const;
export const ALPHA = [0.005, 0.015, 0.03] as const;

/** One-sided upper normal quantile z with P(Z > z) = a (Acklam's rational approximation; |error| < 1e-8 for these a). */
export function zFor(a: number): number {
  // inverse normal CDF at 1 - a (a small)
  const q = Math.sqrt(-2 * Math.log(a));
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/** Wilson score lower bound of a win rate (`wins` of `n`) at one-sided z. */
export function wilsonLower(wins: number, n: number, z: number): number {
  if (n === 0) return 0;
  const p = wins / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

export interface StepResult {
  step: number;
  wins: number;
  games: number;
  /** The look the step was proven at (index into LOOKS), or -1. */
  look: number;
  lower: number;
}

const ids = Object.keys(CHARACTERS).filter((c) => c !== 'overseer' && c !== 'overseer-versus');
const stages = competitiveStages(2);

/**
 * The group-sequential decision on a stream of games: `next()` gives true (the higher skill won), false (it lost) or null (a
 * draw, not counted); stops at the first look whose lower bound is above 0.5, or after the last look.
 */
export function sequential(step: number, next: () => boolean | null): StepResult {
  let wins = 0;
  let games = 0;
  let lower = 0;
  for (let look = 0; look < LOOKS.length; ) {
    const r = next();
    if (r === null) continue;
    games++;
    if (r) wins++;
    if (games < LOOKS[look]) continue;
    lower = wilsonLower(wins, games, zFor(ALPHA[look]));
    if (lower > 0.5) return { step, wins, games, look, lower };
    look++;
  }
  return { step, wins, games, look: -1, lower };
}

/** Skill `n` against skill `n - 1`, paired games (see the top of the file), until proven or out of looks. */
export function ladderStep(n: number): StepResult {
  let j = 0;
  let swap = false;
  return sequential(n, () => {
    const a = ids[j % ids.length];
    const b = ids[(j + 1 + (Math.floor(j / ids.length) % (ids.length - 1))) % ids.length]; // never a mirror
    const stage = stages[(j * 7 + n) % stages.length];
    const skills = swap ? [n - 1, n] : [n, n - 1];
    const r = playMatch([a, b], stage, 3, 7000 + j * 13 + n * 101, { skills, stocks: 1 });
    if (swap) j++;
    swap = !swap;
    return r.winner < 0 ? null : skills[r.winner] === n;
  });
}

export function describeStep(r: StepResult): string {
  return `${r.step}v${r.step - 1}: ${r.wins}-${r.games - r.wins} (${((100 * r.wins) / r.games).toFixed(1)}%, lower bound ${r.lower.toFixed(3)}${r.look < 0 ? ', NOT PROVEN' : ''})`;
}
