/**
 * F12 acceptance: a 12th playable fighter (an original sword fighter whose signature is a counter).
 *
 * Independent of the new fighter's id: it looks for exactly one fighter registered beyond the eleven known ones and holds
 * it to the same bar as the existing roster. Required move slots are derived from what every existing playable fighter
 * has in common (moves plus `variants` slots), so the check follows the roster instead of a hand-kept list.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CpuController } from '../../src/ai/cpu';
import { CHARACTER_AI } from '../../src/ai/profiles';
import { ALT_LOOKS, OUTFIT_NAMES, paletteCount } from '../../src/art/palettes';
import { BOSSES, CHARACTERS, CHARACTER_LIST, CORE_CHARACTER_LIST } from '../../src/characters';
import { makeInput } from '../../src/engine/buttons';
import type { CharacterData } from '../../src/engine/types';
import { buildGauntlet, endlessFight } from '../../src/game/ladder';
import { HOME_STAGE, RIVAL, ROUTE_SHAPE, ROUTES } from '../../src/game/routes';
import { MatchRunner } from '../../src/game/runner';
import { RIVAL_EPILOGUES } from '../../src/game/story';
import { STAGES } from '../../src/stages';

const KNOWN = ['brick', 'vex', 'nova', 'gizmo', 'agni', 'halcyon', 'riptide', 'obelisk', 'rime', 'havoc', 'overseer-versus'];
const PLAYABLE_OVERSEER = 'overseer-versus';
const SPECIAL_SLOTS = ['neutralB', 'sideB', 'upB', 'downB'];

const ROOT = join(__dirname, '..', '..');
const newIds = Object.keys(CHARACTERS).filter((id) => !KNOWN.includes(id) && !(id in BOSSES));
const existing = KNOWN.map((id) => CHARACTERS[id]).filter((c): c is CharacterData => !!c);
const core = existing.filter((c) => c.id !== PLAYABLE_OVERSEER);

/** Move slots a fighter has: its move ids plus every `variants` slot (Nova's / Agni's specials only exist as variants). */
function slotsOf(c: CharacterData): Set<string> {
  return new Set([...Object.keys(c.moves), ...Object.keys(c.variants ?? {})]);
}

/** Slots every existing playable fighter has. */
function requiredSlots(): string[] {
  const sets = existing.map(slotsOf);
  return [...sets[0]].filter((k) => sets.every((s) => s.has(k))).sort();
}

/** The one new fighter (throws with a clear message otherwise). */
function fighterX(): CharacterData {
  if (newIds.length !== 1) throw new Error(`expected exactly one new playable fighter beyond the 11 known ids, found ${newIds.length}: [${newIds.join(', ')}]`);
  return CHARACTERS[newIds[0]];
}

const camel = (id: string): string => id.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());

const VALID_STATES = new Set([
  'idle', 'run', 'crouch', 'jumpsquat', 'air', 'landing', 'ledge', 'ledgeClimb', 'hitstun', 'downed', 'tech', 'attack',
  'shield', 'shieldstun', 'shieldbreak', 'spotdodge', 'roll', 'airdodge', 'holding', 'grabbed', 'dash', 'tether', 'frozen',
  'stunned', 'ko',
]);

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** X (slot 0) vs a CPU on the classic stage, both CPU-controlled, for 60 s of ticks. */
function smoke(xId: string, foe: string, seed: number): { hash: number; xHits: number; ticks: number } {
  const r = new MatchRunner({ stage: STAGES.classic, characters: [xId, foe], rules: { mode: 'stock', stocks: 99, timeLimitSec: 0, respawnDelay: 70 } });
  const { world, fighters: fs } = r;
  let xHits = 0;
  r.subscribe((type, f) => {
    if (type === 'hit' && f.id === fs[1].id && f.lastHitBy === fs[0].id) xHits++;
  });
  const cpus = fs.map((_, i) => new CpuController(3, seed * 10 + i + 1));
  const ins = fs.map(() => makeInput());
  let t = 0;
  for (; t < 60 * 60 && !r.over; t++) {
    fs.forEach((f, i) => cpus[i].update(f, world, ins[i]));
    r.step(ins);
    fs.forEach((f, i) => {
      const who = i === 0 ? xId : foe;
      expect(VALID_STATES.has(f.state), `${who} in unknown state '${f.state}' at tick ${t}`).toBe(true);
      expect(Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.vx) && Number.isFinite(f.vy), `${who} non-finite position at tick ${t}`).toBe(true);
      expect(Number.isFinite(f.damage) && f.damage >= 0, `${who} bad damage ${f.damage} at tick ${t}`).toBe(true);
    });
  }
  return { hash: world.hash(), xHits, ticks: t };
}

describe('F12: a 12th playable fighter', () => {
  it('exactly one new playable fighter is registered beyond the eleven known ids', () => {
    expect(existing.length, 'all eleven known fighters are still registered').toBe(KNOWN.length);
    expect(newIds, 'new playable fighter ids (registered in CHARACTERS, not a boss)').toHaveLength(1);
    expect(CHARACTER_LIST.map((c) => c.id)).toContain(newIds[0]);
  });

  it('has the full moveset every existing fighter has (jab, tilts, smashes, aerials, grab + throws, four specials, ultimate)', () => {
    const x = fighterX();
    const need = requiredSlots();
    for (const k of ['jab1', 'ftilt', 'utilt', 'dtilt', 'fsmash', 'usmash', 'dsmash', 'nair', 'fair', 'bair', 'uair', 'dair', 'grab', 'fthrow', 'bthrow', 'uthrow', 'dthrow', ...SPECIAL_SLOTS, 'ultimate']) {
      expect(need, `derived key set lost '${k}'`).toContain(k);
    }
    const have = slotsOf(x);
    const missing = need.filter((k) => !have.has(k));
    expect(missing, `${x.id} lacks move slots`).toEqual([]);
    // a variant slot must point at real moves
    for (const [slot, v] of Object.entries(x.variants ?? {})) for (const id of v.ids) expect(x.moves[id], `${x.id} variant ${slot} -> ${id}`).toBeDefined();
    if (existing.every((c) => c.ultimate)) expect(x.ultimate, `${x.id} has no ultimate meter config`).toBeDefined();
  });

  it('has a counter special (move data `counter: { from, to, into }`, as Rime\'s Substitution)', () => {
    const x = fighterX();
    // the mechanism the engine already supports, confirmed on Rime
    expect(CHARACTERS.rime.moves.downB.counter, 'reference: Rime.downB is a data counter').toBeDefined();
    const specialIds = new Set<string>();
    for (const slot of SPECIAL_SLOTS) {
      if (x.moves[slot]) specialIds.add(slot);
      for (const id of x.variants?.[slot]?.ids ?? []) specialIds.add(id);
    }
    const counters = [...specialIds].map((id) => x.moves[id]).filter((m) => m?.counter);
    expect(counters.length, `${x.id}: no neutral/side/up/down special carries a counter window`).toBeGreaterThan(0);
    for (const m of counters) {
      const c = m.counter!;
      expect(m.kind).toBe('special');
      expect(c.to, `${x.id}.${m.id} counter window`).toBeGreaterThanOrEqual(c.from);
      const into = x.moves[c.into];
      expect(into, `${x.id}.${m.id} counters into unknown move '${c.into}'`).toBeDefined();
      expect(into.hitboxes.length, `${x.id}.${c.into} (the counter strike) has no hitbox`).toBeGreaterThan(0);
    }
  });

  it('has as many looks as every other fighter (8), with both alternate outfits', () => {
    const x = fighterX();
    const coreCounts = new Set(core.map((c) => paletteCount(c.id)));
    expect(coreCounts.size, `core fighters disagree on palette count: ${[...coreCounts]}`).toBe(1);
    expect([...coreCounts][0]).toBe(8);
    expect(paletteCount(x.id)).toBe(8);
    const alts = ALT_LOOKS[x.id] ?? [];
    expect(alts.filter((a) => (a.outfit ?? 0) === 0)).toHaveLength(3);
    expect(alts.filter((a) => a.outfit === 1)).toHaveLength(2);
    expect(alts.filter((a) => a.outfit === 2)).toHaveLength(2);
    expect(OUTFIT_NAMES[x.id], `${x.id} outfit names`).toHaveLength(3);
    for (const a of alts) expect(a.name, 'every look is named').toBeTruthy();
    expect(new Set(alts.map((a) => a.name)).size).toBe(alts.length);
  });

  it('has its own CPU profile', () => {
    const x = fighterX();
    expect(Object.prototype.hasOwnProperty.call(CHARACTER_AI, x.id), `CHARACTER_AI['${x.id}']`).toBe(true);
    const ai = CHARACTER_AI[x.id];
    expect(ai.recovery, `${x.id} CPU has no recovery`).toBeDefined();
    for (const m of [...(ai.finishers ?? []), ...(ai.closers ?? []), ...(ai.ranged ?? [])]) {
      expect(slotsOf(x).has(m), `CPU profile names unknown move '${m}'`).toBe(true);
    }
  });

  it('has a persona with intro / victory lines and a rival', () => {
    const x = fighterX();
    const p = x.persona;
    expect(p, `${x.id} persona`).toBeDefined();
    expect(p!.intro?.length ?? 0).toBeGreaterThan(10);
    expect(!!p!.victory || (p!.victories?.filter(Boolean).length ?? 0) > 0, 'victory line(s)').toBe(true);
    expect(p!.rival?.taunt, 'rival pre-fight line').toBeTruthy();
    expect(p!.rival?.victory, 'rival victory line').toBeTruthy();
    const rival = RIVAL[x.id];
    expect(rival, `RIVAL['${x.id}']`).toBeTruthy();
    expect(rival in CHARACTERS && rival !== x.id, `rival '${rival}' is another roster fighter`).toBe(true);
    expect(RIVAL_EPILOGUES[x.id], `RIVAL_EPILOGUES['${x.id}']`).toBeTruthy();
  });

  it('has an arcade route and a home stage', () => {
    const x = fighterX();
    const route = ROUTES[x.id];
    expect(route, `ROUTES['${x.id}']`).toBeDefined();
    expect(route.map((s) => s.kind)).toEqual([...ROUTE_SHAPE]);
    for (const s of route) {
      expect(STAGES[s.stage], `route stage '${s.stage}'`).toBeDefined();
      for (const f of s.foes) expect(f in CHARACTERS, `route foe '${f}'`).toBe(true);
      expect(s.reason.length).toBeGreaterThan(10);
    }
    expect(route.find((s) => s.kind === 'rival')?.foes).toContain(RIVAL[x.id]);
    expect(STAGES[HOME_STAGE[x.id]], `HOME_STAGE['${x.id}']`).toBeDefined();
  });

  it('has a current frame-data doc docs/frame-data-<id>.md', () => {
    const x = fighterX();
    const file = [x.id, camel(x.id)].map((n) => join(ROOT, 'docs', `frame-data-${n}.md`)).find((f) => existsSync(f));
    expect(file, `docs/frame-data-${x.id}.md`).toBeDefined();
    const md = readFileSync(file!, 'utf8');
    for (const id of Object.keys(x.moves)) expect(md.includes(`(\`${id}\`)`), `frame-data doc lists ${id}`).toBe(true);
  });

  it('is in character select data and in the Gauntlet / Endless pools like the other core fighters', () => {
    const x = fighterX();
    expect(CHARACTER_LIST.some((c) => c.id === x.id), 'character select roster').toBe(true);
    expect(x.difficulty, 'character-select difficulty bar').toBeGreaterThanOrEqual(1);
    expect(x.difficulty).toBeLessThanOrEqual(5);
    // pools: CORE_CHARACTER_LIST drives both; check the built runs too
    expect(core.every((c) => CORE_CHARACTER_LIST.includes(c))).toBe(true);
    expect(CORE_CHARACTER_LIST.map((c) => c.id)).toContain(x.id);
    const gauntlet = buildGauntlet('brick', seeded(7), 2);
    expect(gauntlet.fights.flatMap((f) => f.opponents.map((o) => o.character))).toContain(x.id);
    const rand = seeded(11);
    const endlessFoes = new Set<string>();
    for (let r = 0; r < 400; r++) for (const o of endlessFight('brick', r, rand).opponents) endlessFoes.add(o.character);
    expect([...endlessFoes]).toContain(x.id);
    for (const c of core) if (c.id !== 'brick') expect(endlessFoes.has(c.id), `endless pool sanity: ${c.id}`).toBe(true);
  });

  it('headless smoke: 60 s of X vs a CPU on classic, both CPU-controlled: no errors, X lands hits, valid states, deterministic', () => {
    const x = fighterX();
    const a = smoke(x.id, 'brick', 1);
    expect(a.ticks, 'match ran (no early end)').toBeGreaterThan(600);
    expect(a.xHits, `${x.id} never hit its opponent`).toBeGreaterThan(0);
    const b = smoke(x.id, 'brick', 1);
    expect(b.hash, 'world hash differs between two identical runs').toBe(a.hash);
    expect(b.xHits).toBe(a.xHits);
  }, 120_000);
});
