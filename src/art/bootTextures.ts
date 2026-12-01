import type Phaser from 'phaser';
import { stageTextureJobs } from './stageTextures';

/**
 * The generated textures every screen shares (stage tiles and backdrops, items and projectiles, the HUD panel), off the
 * boot critical path. Building them all took ~0.6 s of main thread before the title could appear, and the title and Home
 * only draw a handful (their skyline backdrop). Now:
 *
 * - each stage texture is built on demand: the first time anything asks the texture manager for its key (`get`,
 *   `exists`, `getFrame`), it is built right there, before the answer, so a screen never sees it missing;
 * - whatever nobody asked for is built in the background once the title is up, in short slices between frames;
 * - `flushBootTextures` builds everything still pending at once: every screen other than the title and Home calls it before
 *   it builds (see artGate.ts), so the groups that cannot be built per key (items, projectiles, HUD) are always there.
 *
 * The jobs are the same builders as before (seeded per texture), so not a pixel changes; only when each runs.
 */

type Job = () => void;

/** Stage textures not built yet, by key. */
const pending = new Map<string, Job>();
/** Builders that make several textures at once (no per-key entry): run in the background or by a flush. */
const groups: Job[] = [];
let tm: Phaser.Textures.TextureManager | null = null;
let idleScheduled = false;

type Lookup = (key: string, ...rest: unknown[]) => unknown;
const HOOKED = ['get', 'exists', 'getFrame'] as const;

/**
 * Queue the shared textures for `scene`'s game (once, at boot) and hook its texture manager so a pending one is built the
 * moment it is asked for. `extra` are builders of several textures each, run after the per-key ones.
 */
export function queueBootTextures(scene: Phaser.Scene, extra: readonly ((scene: Phaser.Scene) => void)[]): void {
  for (const [key, job] of stageTextureJobs(scene)) pending.set(key, job);
  for (const build of extra) groups.push(() => build(scene));
  tm = scene.textures;
  const manager = tm as unknown as Record<string, Lookup>;
  for (const name of HOOKED) {
    const original = manager[name];
    manager[name] = function (this: unknown, key: string, ...rest: unknown[]): unknown {
      if (typeof key === 'string' && pending.size) buildNow(key);
      return original.call(this, key, ...rest);
    };
  }
}

/** Build one pending stage texture now (no-op when it is built or not one of them). */
function buildNow(key: string): void {
  const job = pending.get(key);
  if (!job) return;
  // out of the map first: building it asks the manager about its own key again
  pending.delete(key);
  run(job, key);
  if (done()) unhook();
}

function run(job: Job, what: string): void {
  try {
    job();
  } catch (err) {
    // the old boot loop's rule: one bad texture is logged and skipped, its users draw without it
    console.error(`[boot] could not build ${what}:`, err);
  }
}

/** True once every shared texture is built. */
export function bootTexturesDone(): boolean {
  return done();
}

function done(): boolean {
  return pending.size === 0 && groups.length === 0;
}

/** Build every shared texture still pending, now. */
export function flushBootTextures(): void {
  // one key at a time from the live map (not a snapshot): a job that asked for another pending key has built it already
  while (pending.size) buildNow(pending.keys().next().value!);
  while (groups.length) run(groups.shift()!, 'textures');
  unhook();
}

/**
 * Build what is still pending in the background: short slices between frames (at least one texture, then more while the
 * slice is under SLICE_MS), each a macrotask, so input and rendering keep running between them. (Not requestIdleCallback:
 * a page that animates every frame gets almost no idle time, and its timeout fallback is throttled to seconds.)
 */
export function buildBootTexturesWhenIdle(): void {
  if (idleScheduled || done()) return;
  idleScheduled = true;
  const one = (): void => {
    const next = pending.keys().next();
    if (!next.done) buildNow(next.value);
    else if (groups.length) run(groups.shift()!, 'textures');
  };
  const step = (): void => {
    const t0 = performance.now();
    do one();
    while (!done() && performance.now() - t0 < SLICE_MS);
    if (done()) {
      unhook();
      performance.mark('boot:textures-done');
      return;
    }
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

/** Main-thread time one background slice may take before it yields (one texture always fits, however long it takes). */
const SLICE_MS = 10;

/** Every texture is built: the manager goes back to its own lookups. */
function unhook(): void {
  if (!tm || !done()) return;
  const manager = tm as unknown as Record<string, unknown>;
  for (const name of HOOKED) delete manager[name];
  tm = null;
}
