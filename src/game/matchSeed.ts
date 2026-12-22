/**
 * The random seed of a live match, rolled here (outside the engine) and handed to everything that draws random numbers in
 * it: the item drops, the CPUs and the boss script. It is stored with the match's replay, so the replay plays back the same.
 */

/** Dev URL parameters that start a match directly: those runs keep the fixed seeds, so they repeat exactly. */
const DEV_PARAMS = ['char', 'stage', 'players', 'arcade', 'targets', 'launch', 'scene', 'bench'];

/** The boss script's seed in a match without one (dev URL runs, tests, replays from before seeds were stored). */
export const DEFAULT_BOSS_SEED = 1;

/** A new match's seed (a uint32), or undefined for the fixed seeds. `?seed=<n>` in the URL sets it. */
export function rollMatchSeed(search: string = typeof location === 'undefined' ? '' : location.search, rand: () => number = Math.random): number | undefined {
  const q = new URLSearchParams(search);
  const own = q.get('seed');
  if (own && Number.isFinite(Number(own))) return Number(own) >>> 0;
  if (DEV_PARAMS.some((k) => q.has(k))) return undefined;
  return Math.floor(rand() * 4294967296) >>> 0;
}
