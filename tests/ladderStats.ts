/**
 * The CPU skill ladder check, shared by tests/aiLadder.test.ts, tests/aiLadderTop.test.ts (in the suite, two files run side
 * by side) and tests/tools/ladderFull.test.ts (the full per-step proof, env-gated: slow).
 *
 * What the suite proves (each with a one-sided confidence bound, not a point estimate, so a neutral engine change cannot
 * flip it by luck):
 * - skills 2..5 each beat the skill just below them in more than half of their matches (proven per step);
 * - at the top, where adjacent skills are close (they win ~55-60%), skill 7 beats 5 and skill 9 beats 7 (proven), and no
 *   adjacent step 6v5..9v8 is significantly below a coin flip (its upper bound is not under 0.5).
 * The full per-step proof of every step (2..9) takes ~2000 games per top step; tests/tools/ladderFull.test.ts runs it.
 *
 * Design:
 * - Paired games: each pairing (two different fighters, a stage, a seed) is played twice with the skills swapped, the
 *   fighters keeping their sides. Character balance, spawn side, stage and seed then favour both skills equally. Every
 *   playable fighter (Meridian included) rotates through both roles; the stages rotate.
 * - "Proven": group-sequential looks at LOOKS games (draws / time-outs do not count). At each look the one-sided Wilson
 *   lower bound of the win rate is computed at that look's error ALPHA; proven as soon as it is above 0.5, failed if not
 *   by the last look. The chance of "proving" a coin flip is at most the sum of the ALPHA (Bonferroni: 0.05). A strong
 *   step (about 70-75% wins) is proven at the first look (120 games). Deterministic: the same build gets the same verdict.
 * - "Not significantly below": NOT_BELOW_GAMES games, failed only if the one-sided 95% Wilson upper bound is under 0.5.
 *   A step at .55 fails that about 1 time in 500; one at .50 about 1 in 20.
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
  hi: number;
  lo: number;
  wins: number;
  games: number;
  /** The look the step was proven at (index into LOOKS), or -1 (not proven); 0 for a passed not-below check. */
  look: number;
  /** The bound that decided it: the lower bound (proof) or the upper bound (not-below check). */
  bound: number;
}

/** Decisive games of a not-significantly-below check. */
export const NOT_BELOW_GAMES = 160;

/** Wilson score upper bound of a win rate at one-sided z. */
export function wilsonUpper(wins: number, n: number, z: number): number {
  return n === 0 ? 1 : 1 - wilsonLower(n - wins, n, z);
}

const ids = Object.keys(CHARACTERS).filter((c) => c !== 'overseer' && c !== 'overseer-versus');
const stages = competitiveStages(2);

/**
 * The group-sequential decision on a stream of games: `next()` gives true (the higher skill won), false (it lost) or null (a
 * draw, not counted); stops at the first look whose lower bound is above 0.5, or after the last look.
 */
export function sequential(hi: number, lo: number, next: () => boolean | null): StepResult {
  let wins = 0;
  let games = 0;
  let bound = 0;
  for (let look = 0; look < LOOKS.length; ) {
    const r = next();
    if (r === null) continue;
    games++;
    if (r) wins++;
    if (games < LOOKS[look]) continue;
    bound = wilsonLower(wins, games, zFor(ALPHA[look]));
    if (bound > 0.5) return { hi, lo, wins, games, look, bound };
    look++;
  }
  return { hi, lo, wins, games, look: -1, bound };
}

/** `games` decisive games; failed (look -1) only if the one-sided 95% upper bound of the win rate is under 0.5. */
export function notBelow(hi: number, lo: number, next: () => boolean | null, games = NOT_BELOW_GAMES): StepResult {
  let wins = 0;
  let n = 0;
  while (n < games) {
    const r = next();
    if (r === null) continue;
    n++;
    if (r) wins++;
  }
  const bound = wilsonUpper(wins, n, zFor(0.05));
  return { hi, lo, wins, games: n, look: bound < 0.5 ? -1 : 0, bound };
}

/** Paired games of skill `hi` against skill `lo` (see the top of the file): true when `hi` won, null for a draw. */
export function pairedGames(hi: number, lo: number): () => boolean | null {
  let j = 0;
  let swap = false;
  return () => {
    const a = ids[j % ids.length];
    const b = ids[(j + 1 + (Math.floor(j / ids.length) % (ids.length - 1))) % ids.length]; // never a mirror
    const stage = stages[(j * 7 + hi) % stages.length];
    const skills = swap ? [lo, hi] : [hi, lo];
    const r = playMatch([a, b], stage, 3, 7000 + j * 13 + hi * 101 + lo * 7, { skills, stocks: 1 });
    if (swap) j++;
    swap = !swap;
    return r.winner < 0 ? null : skills[r.winner] === hi;
  };
}

/** Prove skill `hi` beats skill `lo`. */
export const prove = (hi: number, lo: number): StepResult => sequential(hi, lo, pairedGames(hi, lo));
/** Check skill `hi` is not significantly worse than skill `lo`. */
export const checkNotBelow = (hi: number, lo: number): StepResult => notBelow(hi, lo, pairedGames(hi, lo));

export function describeStep(r: StepResult, kind: 'proof' | 'not-below' = 'proof'): string {
  const pct = ((100 * r.wins) / r.games).toFixed(1);
  const what = kind === 'proof' ? `lower bound ${r.bound.toFixed(3)}${r.look < 0 ? ', NOT PROVEN' : ''}` : `upper bound ${r.bound.toFixed(3)}${r.look < 0 ? ', SIGNIFICANTLY BELOW' : ''}`;
  return `${r.hi}v${r.lo}: ${r.wins}-${r.games - r.wins} (${pct}%, ${what})`;
}
