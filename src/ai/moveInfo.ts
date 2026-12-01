import { moveTotal, type HitboxDef, type MoveDef } from '../engine/moves';
import type { CharacterData } from '../engine/types';
import type { CharacterAi } from './profiles';

/** What the CPU needs to know about one normal move, derived from its frame data. */
export interface AiMove {
  id: string;
  /** Position in the character's table (for per-move counters without string keys). */
  index: number;
  kind: 'jab' | 'tilt' | 'smash' | 'aerial' | 'grab' | 'dash' | 'special';
  startup: number;
  active: number;
  total: number;
  /** Damage of the strongest hitbox plus a share of the rest (multi-hit moves). */
  dmg: number;
  /** Strongest single hit (compared against an opponent's armor threshold). */
  maxHit: number;
  /** Launch strength proxy: base + scaling. */
  power: number;
  /** Union of hitboxes, forward-relative to the fighter's feet. */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  charge: boolean;
  /** Reach comes (partly) from a projectile the move fires (Havoc's rocket / mortar), not only from hitboxes. */
  proj: boolean;
  /** Horizontal px the move's own motion carries the fighter (lunging smashes): see `travel`. */
  travel: number;
  /** Px of that travel already covered when the last hitbox ends (what extends the reach). */
  travelHit: number;
  /** The launching hit (strongest base + scaling at ~100%): base, scaling, angle, move weight, damage. Used to predict KOs. */
  kb: { base: number; scaling: number; angle: number; weight?: number; damage: number; away?: boolean; setKb?: number } | null;
  /** Aerials: landing lag (frames) if it lands mid-move. */
  landingLag: number;
  /** Specials: the input slot (neutralB / sideB / upB / downB) and, for variant moves, the variant id this entry describes. */
  slot?: string;
  /** A command grab (a special whose hitbox grabs). */
  cmdGrab?: boolean;
  /** The move only works from the air (dives) / only on the ground. */
  air?: boolean;
}

/** The stick direction and button that start each normal. */
export interface MoveInput {
  /** -1 back, 0 neutral, 1 forward (relative to facing). */
  fwd: -1 | 0 | 1;
  up: -1 | 0 | 1;
  button: 'attack' | 'smash' | 'grab';
  /** Half-pressed stick (tilts): full deflection in the same frame would be read as a smash flick. */
  tilt?: boolean;
  /** Dash attack: only out of a run (Attack with the stick held forward once the dash flick has expired). */
  dash?: boolean;
}

export const NORMAL_INPUTS: Record<string, MoveInput> = {
  jab1: { fwd: 0, up: 0, button: 'attack' },
  ftilt: { fwd: 1, up: 0, button: 'attack', tilt: true },
  utilt: { fwd: 0, up: -1, button: 'attack', tilt: true },
  dtilt: { fwd: 0, up: 1, button: 'attack', tilt: true },
  fsmash: { fwd: 1, up: 0, button: 'smash' },
  usmash: { fwd: 0, up: -1, button: 'smash' },
  dsmash: { fwd: 0, up: 1, button: 'smash' },
  dashAttack: { fwd: 1, up: 0, button: 'attack', dash: true },
  nair: { fwd: 0, up: 0, button: 'attack' },
  fair: { fwd: 1, up: 0, button: 'attack' },
  bair: { fwd: -1, up: 0, button: 'attack' },
  uair: { fwd: 0, up: -1, button: 'attack' },
  dair: { fwd: 0, up: 1, button: 'attack' },
  grab: { fwd: 0, up: 0, button: 'grab' },
};

/** Frames of a projectile's flight the CPU counts as a normal's reach (later than that the target has moved anyway). */
const PROJ_FRAMES = 36;

/**
 * Horizontal distance (px, forward) a move's motion steps carry a grounded fighter (lunges like Vex's fsmash or a Shark
 * Lunge): each step sets the speed, which then bleeds off at `decel` px/frame (ground friction during attacks).
 */
export function travel(m: MoveDef | undefined, decel: number, upTo = Infinity): number {
  const mo = m?.motion;
  if (!m || !mo) return 0;
  const total = Math.min(upTo, moveTotal(m));
  let v = 0;
  let d = 0;
  for (let f = 1; f <= total; f++) {
    for (let i = 0; i < mo.length; i++) {
      const vx = mo[i].vx;
      if (mo[i].frame === f && vx !== undefined) v = mo[i].mode === 'add' ? v + vx : vx;
    }
    d += v;
    v = v > 0 ? Math.max(0, v - decel) : Math.min(0, v + decel);
  }
  return Math.max(0, d);
}

/**
 * Where a grounded move started now carries the fighter, following the engine's order (Fighter.updateAttack): the entry
 * speed `v0` (px/frame, + = the way the move faces) keeps sliding, `hold` extra frames are spent on the charge frame of a
 * held charge (Charge Shoulder, smash charge), each motion step sets / adds speed, friction `decel` bleeds it off every frame,
 * and `drift` (px/frame, a conveyor) is added on top. Returns the furthest px reached [forward, backward] in a shared array
 * (overwritten by the next call: read it at once). `travel` is the from-a-standstill special case of this (no momentum, no
 * hold, plain footing). No move (`m` undefined) = a hold with no end in sight (the charge bank): attack friction all the way.
 * With `air` (the fighter's gravity, air friction and fall speed), a motion step that lifts off (vy < 0: Meridian's hopping
 * dash) flies with air friction and gravity (the move's gravityScale) until it is back at floor height; without it every
 * frame is on the ground. A teleport event moves the fighter by its distance (TELEPORT_REACH: as far forward as it can go,
 * the worst case for the edge ahead). Travel set by behaviour hooks (Brick's steerable ground spin) is outside the model.
 */
const slideOut: [number, number] = [0, 0];
/**
 * Forward share of a teleport's distance, by its direction: 'forward' and 'stick8' (a CPU aims Blink Strike at the rival,
 * straight ahead) all of it, 'back' all of it backward, 'up8' its sideways lean (0.6 / hypot(0.6, 1)), 'up' none.
 */
const TELEPORT_REACH: Record<string, number> = { forward: 1, stick8: 1, back: -1, up8: 0.6 / Math.hypot(0.6, 1), up: 0 };
export function slidePath(m: MoveDef | undefined, decel: number, v0: number, hold = 0, drift = 0, air?: { gravity: number; friction: number; fall: number }): readonly [number, number] {
  let v = v0;
  let d = 0;
  // height above the floor (engine y: + is down) and vertical speed while a lift-off step has us airborne
  let y = 0;
  let vy = 0;
  let up = false;
  const gs = m?.gravityScale ?? 1;
  let fwd = 0;
  let back = 0;
  const total = m ? moveTotal(m) : 0;
  const c = m?.charge;
  let held = 0;
  let f = 0;
  // frames left: the move, plus the frames held at the charge frame
  for (let n = total + hold; n > 0; n--) {
    if (c && f === c.frame && held < hold) held++;
    else {
      f++;
      const mo = m?.motion;
      if (mo)
        for (const s of mo) {
          if (s.frame !== f) continue;
          if (s.vx !== undefined) v = s.mode === 'add' ? v + s.vx : s.vx;
          if (air && s.vy !== undefined) {
            vy = s.mode === 'add' ? vy + s.vy : s.vy;
            if (s.vy < 0) up = true;
          }
        }
      const evs = m?.events;
      if (evs)
        for (const e of evs) {
          if (e.frame !== f || e.action !== 'teleport') continue;
          d += e.dist * (TELEPORT_REACH[e.dir ?? 'stick8'] ?? 1);
          if (d > fwd) fwd = d;
          if (-d > back) back = -d;
        }
    }
    if (up && air) {
      // airborne (Fighter.attackPhysics, stick neutral): gravity, the fall cap, air friction
      vy = Math.min(air.fall, vy + air.gravity * gs);
      v = v > 0 ? Math.max(0, v - air.friction) : Math.min(0, v + air.friction);
      y += vy;
      d += v;
      if (y >= 0 && vy > 0) {
        // back on the floor: the move ends in a landing, which brakes at the idle rate (the tail below)
        if (d > fwd) fwd = d;
        if (-d > back) back = -d;
        break;
      }
    } else {
      v = v > 0 ? Math.max(0, v - decel) : Math.min(0, v + decel);
      d += v + drift;
    }
    if (d > fwd) fwd = d;
    if (-d > back) back = -d;
  }
  // speed left when the move ends: the rest of the slide, braking at the idle rate (attack friction is 0.7 of it, see
  // attackDecel); with no move, the whole hold is in the attack state, so attack friction
  if (v !== 0 && decel > 0) {
    const brake = m ? decel / 0.7 : decel;
    const rest = (v * v) / (2 * brake) + Math.abs(v) / 2;
    if (v > 0) fwd = Math.max(fwd, d + rest);
    else back = Math.max(back, -d + rest);
  }
  slideOut[0] = fwd;
  slideOut[1] = back;
  return slideOut;
}

/** Frames a CPU holding the button for `holdFrames` from the press spends on move `m`'s charge frame (0 without a charge). */
export function chargeHold(m: MoveDef | undefined, holdFrames: number): number {
  const c = m?.charge;
  if (!c || holdFrames <= c.frame) return 0;
  const h = holdFrames - c.frame;
  // a storable charge keeps holding at full while the button is down; a plain one releases at its max
  return c.store ? h : Math.min(h, c.max);
}

/** Ground friction during an attack (see Fighter.attackPhysics), for `travel`. */
export function attackDecel(data: CharacterData): number {
  return data.stats.groundFriction * 0.7;
}

const cache = new Map<string, AiMove[]>();

/** The hit that launches hardest at ~100% (what decides whether the move kills). */
function launcher(hbs: readonly HitboxDef[], best: AiMove['kb']): AiMove['kb'] {
  let out = best;
  for (const h of hbs) {
    if (h.damage <= 0 && !h.base) continue;
    if (!out || h.base + h.scaling * 100 > out.base + out.scaling * 100) out = { base: h.base, scaling: h.scaling, angle: h.angle, weight: h.weight, damage: h.damage, away: h.dir === 'away', setKb: h.setKb };
  }
  return out;
}

/** Analyse one move (normal or special) into an AiMove; null if it cannot hit anything. */
function analyse(data: CharacterData, id: string, m: MoveDef, index: number, kind: AiMove['kind']): AiMove | null {
  const hbs = m.hitboxes.filter((h) => !h.throw);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let best = 0;
  let rest = 0;
  let power = 0;
  let kb: AiMove['kb'] = null;
  // projectile normals (rocket launcher, mortar): their reach is the first stretch of the shot's flight path
  let proj = false;
  for (const ev of m.events ?? []) {
    if (ev.action !== 'projectile') continue;
    const pd = data.projectiles?.[ev.id];
    if (!pd) continue;
    proj = true;
    let px = ev.x;
    let py = ev.y;
    let vx = ev.vx;
    let vy = ev.vy;
    const r = pd.blast?.radius ?? 0;
    for (let t = 0; t < Math.min(pd.life, PROJ_FRAMES) && py < 4; t++) {
      minX = Math.min(minX, px - pd.w / 2 - r * 0.5);
      maxX = Math.max(maxX, px + pd.w / 2 + r * 0.5);
      minY = Math.min(minY, py - pd.h / 2 - r * 0.5);
      maxY = Math.max(maxY, py + pd.h / 2 + r * 0.5);
      vy = Math.min(pd.maxFall ?? Infinity, vy + (pd.gravity ?? 0));
      vx *= 1 - (pd.drag ?? 0);
      px += vx;
      py += vy;
    }
    const hit = pd.blast?.hit ?? pd.hit;
    kb = launcher([hit], kb);
    if (hit.damage > best) {
      rest += best * 0.4;
      best = hit.damage;
      power = hit.base + hit.scaling;
    }
  }
  if (hbs.length === 0 && !proj) return null;
  let lastEnd = m.startup;
  let cmdGrab = false;
  for (const h of hbs) {
    minX = Math.min(minX, h.x - h.w / 2);
    maxX = Math.max(maxX, h.x + h.w / 2);
    minY = Math.min(minY, h.y - h.h / 2);
    maxY = Math.max(maxY, h.y + h.h / 2);
    lastEnd = Math.max(lastEnd, m.startup + (h.window ? h.window[1] : m.active));
    if (h.grab) cmdGrab = true;
    if (h.damage > best) {
      rest += best * 0.4;
      best = h.damage;
      power = h.base + h.scaling;
    } else rest += h.damage * 0.4;
  }
  kb = launcher(hbs, kb);
  // jab strings: count the follow-up hits (the CPU keeps pressing while they connect)
  let chainDmg = 0;
  let chainFrames = 0;
  for (let nx = m.next ? data.moves[m.next.id] : undefined, n = 0; nx && n < 4; nx = nx.next ? data.moves[nx.next.id] : undefined, n++) {
    chainDmg += Math.max(0, ...nx.hitboxes.map((h) => h.damage)) * 0.7;
    chainFrames += nx.next ? nx.next.at : moveTotal(nx);
  }
  // a command grab's slam (`thenMove`) is where its damage and launch come from
  if (cmdGrab) {
    const then = hbs.find((h) => h.thenMove)?.thenMove;
    const tm = then ? data.moves[then] : undefined;
    if (tm) {
      for (const h of tm.hitboxes) best = Math.max(best, h.damage);
      kb = launcher(tm.hitboxes, kb);
    }
  }
  const decel = attackDecel(data);
  return {
    id,
    index,
    kind,
    startup: m.startup,
    active: m.active,
    total: moveTotal(m) + chainFrames * 0.5,
    dmg: best + rest + chainDmg,
    maxHit: best,
    power,
    minX,
    maxX,
    minY,
    maxY,
    charge: !!m.charge,
    proj,
    travel: travel(m, decel),
    travelHit: travel(m, decel, lastEnd),
    kb,
    landingLag: m.landingLag ?? 0,
    cmdGrab,
  };
}

/** Analyse a character's normals (and dash attack) once. */
export function moveTable(data: CharacterData): AiMove[] {
  const hit = cache.get(data.id);
  if (hit) return hit;
  const out: AiMove[] = [];
  for (const id of Object.keys(NORMAL_INPUTS)) {
    const m = data.moves[id];
    if (!m || m.hidden) continue;
    const kind: AiMove['kind'] = m.kind === 'grab' ? 'grab' : m.kind === 'dashAttack' ? 'dash' : (m.kind as AiMove['kind']);
    const a = analyse(data, id, m, out.length, kind);
    if (a) out.push(a);
  }
  cache.set(data.id, out);
  return out;
}

const specialCache = new Map<string, AiMove[]>();

/**
 * Close-range specials the profile names (command grab, resource spender, dive), one entry per variant (Agni's Flare
 * Burst has one per flame level: pick the one `Fighter.resolveVariant` names). Indices continue after the normals.
 */
export function specialTable(data: CharacterData, ai: CharacterAi): AiMove[] {
  const hit = specialCache.get(data.id);
  if (hit) return hit;
  const out: AiMove[] = [];
  const base = moveTable(data).length;
  const slots: [string, boolean | undefined][] = [];
  if (ai.commandGrab) slots.push([ai.commandGrab, undefined]);
  if (ai.spender) slots.push([ai.spender.slot, undefined]);
  if (ai.dive) slots.push([ai.dive, true]);
  for (const [slot, air] of slots) {
    const ids = data.moves[slot] ? [slot] : Object.keys(data.moves).filter((k) => k.startsWith(`${slot}_`));
    for (const id of ids) {
      const a = analyse(data, id, data.moves[id], base + out.length, 'special');
      if (!a) continue;
      a.slot = slot;
      a.air = air;
      out.push(a);
    }
  }
  specialCache.set(data.id, out);
  return out;
}
