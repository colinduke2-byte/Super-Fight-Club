/**
 * ART1 acceptance: pose defects found by the art audit (aerial strikes pointing the wrong way, grounded legs in the air,
 * indistinguishable / idle-like rows). Measured on the same data the sheet builder uses (sheetPixels.ts): the resolved
 * skeleton (stylePose + skeleton) per frame, and, where only the drawing knows (weapons, wings, drawers that ignore part of
 * the pose), that frame's rendered alpha mask from renderHeroImage + finishHeroImage. Only the rows under test are drawn.
 *
 * Units: hi-res sheet pixels (the 2px-per-authoring-unit grid every hero drawer uses). Thresholds and their calibration
 * are documented next to each check; the calibration fighters (nova / halcyon dair, the light fighters' aerials, nova's
 * moves) are asserted too, so a threshold can't silently drift past them.
 */
import { beforeAll, describe, expect, it } from 'vitest';

// Node has no ImageData: the hero renderer only needs its shape
class ImageDataShim {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') {
      this.width = a;
      this.height = b;
      this.data = new Uint8ClampedArray(a * b * 4);
    } else {
      this.data = a;
      this.width = b;
      this.height = c ?? a.length / 4 / b;
    }
  }
}
const g = globalThis as { ImageData?: unknown };
if (typeof g.ImageData === 'undefined') g.ImageData = ImageDataShim;

type V2 = [number, number];
/* eslint-disable @typescript-eslint/no-explicit-any */
let M: { chars: any; sheet: any; poses: any; skel: any; hero: any; detail: any; movePoses: any; moves: any };
let ROSTER: any[] = [];

beforeAll(async () => {
  M = {
    chars: await import('../../src/characters'),
    sheet: await import('../../src/art/sheetPixels'),
    poses: await import('../../src/art/poses'),
    skel: await import('../../src/art/hero/skeleton'),
    hero: await import('../../src/art/hero'),
    detail: await import('../../src/art/spriteDetail'),
    movePoses: await import('../../src/engine/movePoses'),
    moves: await import('../../src/engine/moves'),
  };
  // every playable fighter (the registry); the boss body 'overseer' lives in BOSSES and is not part of it
  ROSTER = (Object.values(M.chars.CHARACTERS) as any[]).filter((c) => c.id !== 'overseer');
});

const IDS = ['brick', 'vex', 'nova', 'gizmo', 'agni', 'halcyon', 'riptide', 'obelisk', 'rime', 'havoc', 'overseer-versus', 'meridian'];

interface Frame {
  k: any;
  W: number;
  H: number;
  mask: Uint8Array;
}

const cache = new Map<string, Frame>();
function fighter(id: string): any {
  const c = ROSTER.find((x) => x.id === id);
  if (!c) throw new Error(`no fighter ${id}`);
  return c;
}
/** One frame of a fighter's sheet row: resolved skeleton + rendered alpha mask (exactly what packedHeroSheet draws). */
function frame(id: string, anim: string, f: number, pixels = true): Frame {
  const key = `${id}/${anim}/${f}/${pixels}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = fighter(id);
  const s = c.sprite;
  const H = s.frameSize;
  const W = s.frameWidth ?? H;
  const look = s.placeholder;
  const n = s.animations[anim].frames;
  M.poses.setMovePoses(M.sheet.sheetSpec(c).poses);
  const pose = M.poses.poseFor(anim, f, n);
  const k = M.skel.skeleton(look, M.poses.stylePose(pose, look.build.helmet), W, H, f);
  let mask = new Uint8Array(0);
  if (pixels) {
    const img = M.hero.renderHeroImage(W, H, look, pose, f);
    M.detail.finishHeroImage(img, look);
    mask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) mask[i] = img.data[i * 4 + 3] ? 1 : 0;
  }
  const fr = { k, W, H, mask };
  cache.set(key, fr);
  return fr;
}
const frames = (id: string, anim: string): number => fighter(id).sprite.animations[anim]?.frames ?? 0;

/** The row frames shown while the move's hitboxes are live (movePoses.ts maps move frames onto row frames). */
function strikeFrames(id: string, anim: string): number[] {
  const c = fighter(id);
  const m = (Object.values(c.moves) as any[]).find((x) => x.anim === anim);
  if (!m) throw new Error(`${id}: no move for ${anim}`);
  const n = frames(id, anim);
  const { hitboxStart, hitboxEnd, moveTotal } = M.moves;
  const live = (f: number): boolean =>
    m.hitboxes.length === 0 ? f > m.startup && f <= m.startup + m.active : m.hitboxes.some((hb: any) => f >= hitboxStart(m, hb) && f <= hitboxEnd(m, hb));
  const out = new Set<number>();
  for (let f = 0; f <= moveTotal(m); f++) if (live(f)) out.add(M.movePoses.movePoseFrame(m, f, n));
  return [...out].filter((f) => f < n).sort((a, b) => a - b);
}

function extent(fr: Frame): { x0: number; x1: number; y1: number } {
  let x0 = fr.W;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < fr.H; y++)
    for (let x = 0; x < fr.W; x++)
      if (fr.mask[y * fr.W + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        y1 = y;
      }
  return { x0, x1, y1 };
}
const torsoMid = (k: any): number => k.torso.x + k.torso.w / 2;

// ---- 1. down-air strikes down ---------------------------------------------------------------------------------------

/**
 * At a dair strike frame: the lowest opaque pixel (x = mean of the bottom 3 rows' pixels) must be
 *  - DEPTH_MIN px below the LOWER ankle + the fighter's own boot depth (idle: lowest pixel - ankle), so it is not just a foot
 *    planted on the baseline (a "stomp" that is really a standing stance) or one leg dangling lower than the other;
 *  - within ANGLE_MAX degrees of straight down from the hip centre, and inside the torso's width (± SIDE px): under the body.
 * Calibration (base): nova depth 26 / angle 47 deg, halcyon 18-20 / 29-39 deg pass. Defects measure: stomp fighters
 * (brick, vex, agni, obelisk, havoc) and rime depth ~0; gizmo 56-65 deg, riptide 59-64 deg (forward), overseer-versus's lowest
 * point is far behind the torso (dx -69).
 */
const DEPTH_MIN = 10;
const ANGLE_MAX = 50;
const SIDE = 8;
function dairStrike(id: string, f: number): { depth: number; angle: number; inside: boolean; ok: boolean } {
  const fr = frame(id, 'mv_dair', f);
  const k = fr.k;
  const idle = frame(id, 'idle', 0);
  const boot = extent(idle).y1 - Math.max(idle.k.ankleF[1], idle.k.ankleB[1]);
  const { y1 } = extent(fr);
  let sx = 0;
  let sn = 0;
  for (let y = y1 - 2; y <= y1; y++)
    for (let x = 0; x < fr.W; x++)
      if (fr.mask[y * fr.W + x]) {
        sx += x;
        sn++;
      }
  const lx = sx / sn;
  const hx = (k.hipF[0] + k.hipB[0]) / 2;
  const depth = y1 - Math.max(k.ankleF[1], k.ankleB[1]) - boot;
  const angle = (Math.atan2(Math.abs(lx - hx), y1 - k.hipY) * 180) / Math.PI;
  const inside = lx >= k.torso.x - SIDE && lx <= k.torso.x + k.torso.w + SIDE;
  return { depth, angle, inside, ok: depth >= DEPTH_MIN && angle <= ANGLE_MAX && inside };
}

// ---- 2. back-air strikes behind -------------------------------------------------------------------------------------

/**
 * At a bair strike frame (the fighter faces +x), both must hold:
 *  (a) reach excess: how much further the silhouette reaches behind the torso centre than in the fighter's neutral airborne
 *      frame (fall 0, wings / cloth / tails flared the same way), minus the same for the front, is >= 0;
 *  (b) strike mass: of the pixels the strike frame ADDS over the row's wind-up frame 0 (aligned on the torso centre), the
 *      distance-weighted share lying behind the torso centre is >= BACK_SHARE.
 * Calibration (base): nova (a +67, b .81), vex (+13, .85), rime (+26, .81), havoc (+19, .75), agni (+5, .71), brick (+23, .61),
 * gizmo (+17, .64: the audit's "weak" one). Defects: halcyon (a -3: the spear goes forward past the flared wings),
 * riptide (b .51), obelisk (b .42).
 */
const BACK_SHARE = 0.55;
function bairStrike(id: string, f: number): { excess: number; share: number; ok: boolean } {
  const fr = frame(id, 'mv_bair', f);
  const c = torsoMid(fr.k);
  const e = extent(fr);
  const ref = frame(id, 'fall', 0);
  const rc = torsoMid(ref.k);
  const re = extent(ref);
  const excess = c - e.x0 - (rc - re.x0) - (e.x1 - c - (re.x1 - rc));
  const w0 = frame(id, 'mv_bair', 0);
  const sh = Math.round(c - torsoMid(w0.k));
  let back = 0;
  let front = 0;
  for (let y = 0; y < fr.H; y++)
    for (let x = 0; x < fr.W; x++) {
      if (!fr.mask[y * fr.W + x]) continue;
      const xs = x - sh;
      if (xs >= 0 && xs < fr.W && w0.mask[y * fr.W + xs]) continue;
      const d = x - c;
      if (d < 0) back -= d;
      else front += d;
    }
  const share = back / (back + front || 1);
  return { excess, share, ok: excess >= 0 && share >= BACK_SHARE };
}

// ---- 3. airborne legs -----------------------------------------------------------------------------------------------

/**
 * A frame is a GROUNDED STANCE when both ankles sit within LIFT_MAX of the standing leg (idle hip-to-ankle drop) above the
 * floor line AND the feet are spread more than SPREAD_MIN of it apart: feet flat on the baseline, legs planted. Tucked
 * (feet lifted), knee-up or dangling-together legs are all fine. Every frame of every aerial row and jump / fall must not be a
 * grounded stance; jump frame 0 is the take-off push and is exempt. Calibration (base): nova and gizmo pass every row,
 * halcyon / riptide / every fighter's nair / fair / bair / uair keep their feet >= 0.26 standing legs up. Defects: the
 * dair "stomps" of brick, vex, agni, obelisk, havoc land both feet on the floor; every long-legged fighter's fall row (and
 * overseer-versus's nair / uair) hangs both feet a few px off the floor, spread wide.
 */
const LIFT_MAX = 0.25;
const SPREAD_MIN = 0.5;
const AIR_ROWS = ['jump', 'fall', 'mv_nair', 'mv_fair', 'mv_bair', 'mv_uair', 'mv_dair'];
function groundedFrames(id: string, anim: string): number[] {
  const idle = frame(id, 'idle', 0, false).k;
  const stand = idle.base - 8 - idle.hipY;
  const out: number[] = [];
  for (let f = anim === 'jump' ? 1 : 0; f < frames(id, anim); f++) {
    const k = frame(id, anim, f, false).k;
    const lift = (a: V2): number => (k.base - 8 - a[1]) / stand;
    const spread = Math.abs(k.ankleF[0] - k.ankleB[0]) / stand;
    if (Math.max(lift(k.ankleF), lift(k.ankleB)) < LIFT_MAX && spread > SPREAD_MIN) out.push(f);
  }
  return out;
}

// ---- 4. distinguishable rows ----------------------------------------------------------------------------------------

/** RMS distance of the resolved joints (hands, elbows, knees, ankles, shoulders, head centre), over the idle body height. */
function jointDist(id: string, a: [string, number], b: [string, number]): number {
  const J = (r: string, f: number): number[][] => {
    const k = frame(id, r, f, false).k;
    return [k.handF, k.handB, k.elbowF, k.elbowB, k.kneeF, k.kneeB, k.ankleF, k.ankleB, k.shF, k.shB, [k.head.x + k.head.s / 2, k.head.y + k.head.s / 2]];
  };
  const idle = frame(id, 'idle', 0, false).k;
  const scale = idle.base - idle.head.y;
  const p = J(...a);
  const q = J(...b);
  return Math.sqrt(p.reduce((t, v, i) => t + (v[0] - q[i][0]) ** 2 + (v[1] - q[i][1]) ** 2, 0) / p.length) / scale;
}
/** Silhouette distance 1 - IoU of two frames' alpha masks at the best shift within ±16px (so a mere shift / crouch of the same drawing reads as the same). */
function maskDist(a: Frame, b: Frame): number {
  const { W, H } = a;
  let best = 1;
  for (let dy = -16; dy <= 16; dy += 2)
    for (let dx = -16; dx <= 16; dx += 2) {
      let i = 0;
      let u = 0;
      for (let y = 0; y < H; y++) {
        const yb = y + dy;
        const inY = yb >= 0 && yb < H;
        for (let x = 0; x < W; x++) {
          const av = a.mask[y * W + x];
          const xb = x + dx;
          const bv = inY && xb >= 0 && xb < W ? b.mask[yb * W + xb] : 0;
          i += av & bv;
          u += av | bv;
        }
      }
      best = Math.min(best, 1 - i / u);
    }
  return best;
}
/**
 * Pairwise: the 8 moves' first strike frames differ by >= POSE_MIN in joint distance. Calibrated on nova, vex and agni,
 * whose most similar pair of these 8 moves (nova jab1~fsmash .089, vex .072, agni .152) clearly read as different moves:
 * POSE_MIN = 0.055 (~0.6x nova's closest pair). overseer-versus measures dashAttack~fsmash .040 and jab1~ftilt .054 on base.
 * Versus idle: every frame of the row (its most different frame counts) differs from idle frame 0 by >= IDLE_MIN in shift-aligned
 * silhouette distance. Calibrated on nova (hurt .42, mv_taunt .34, lose .35) and vex (.53 / .45 / .40): IDLE_MIN = 0.32.
 * Base: overseer-versus hurt .29, mv_taunt .31; obelisk hurtD .27, lose .27 fail.
 */
const POSE_MIN = 0.055;
const IDLE_MIN = 0.32;
const OV_MOVES = ['jab1', 'ftilt', 'dashAttack', 'fsmash', 'fair', 'nair', 'fthrow', 'neutralB'];
function closePairs(id: string): string[] {
  const c = fighter(id);
  // (a calibration fighter may lack one of these rows, e.g. nova has no mv_neutralB row; overseer-versus must have all 8)
  const have = OV_MOVES.filter((m) => c.moves[m]?.anim && frames(id, c.moves[m].anim));
  if (id === 'overseer-versus' && have.length !== OV_MOVES.length) throw new Error(`${id}: missing rows ${OV_MOVES.filter((m) => !have.includes(m))}`);
  const at = have.map((m) => {
    const anim = c.moves[m].anim;
    return [anim, strikeFrames(id, anim)[0] ?? Math.min(3, frames(id, anim) - 1)] as [string, number];
  });
  const bad: string[] = [];
  for (let i = 0; i < at.length; i++)
    for (let j = i + 1; j < at.length; j++) {
      const d = jointDist(id, at[i], at[j]);
      if (d < POSE_MIN) bad.push(`${have[i]}~${have[j]} ${d.toFixed(3)}`);
    }
  return bad;
}
function idleLike(id: string, anim: string): string | null {
  const n = frames(id, anim);
  if (!n) throw new Error(`${id}: no ${anim} row`);
  const idle = frame(id, 'idle', 0);
  let mx = 0;
  for (let f = 0; f < n; f++) mx = Math.max(mx, maskDist(frame(id, anim, f), idle));
  return mx < IDLE_MIN ? `${anim} ${mx.toFixed(2)}` : null;
}

// ---- the checks -----------------------------------------------------------------------------------------------------

describe('ART1 acceptance', () => {
  it('the roster under test is every playable fighter', () => {
    expect(ROSTER.map((c) => c.id).sort()).toEqual([...IDS].sort());
  });

  describe('1. down-air strikes down, under the body', () => {
    it.each(IDS)('%s', (id) => {
      const fs = strikeFrames(id, 'mv_dair');
      expect(fs.length).toBeGreaterThan(0);
      const r = fs.map((f) => ({ f, ...dairStrike(id, f) }));
      const msg = r.map((x) => `f${x.f}: depth ${x.depth.toFixed(0)}px (>=${DEPTH_MIN}), angle ${x.angle.toFixed(0)}deg (<=${ANGLE_MAX}), under torso ${x.inside}`).join('; ');
      expect(r.some((x) => x.ok), `${id} mv_dair ${msg}`).toBe(true);
    });
  });

  describe('2. back-air strikes behind', () => {
    it.each(IDS)('%s', (id) => {
      const fs = strikeFrames(id, 'mv_bair');
      expect(fs.length).toBeGreaterThan(0);
      const r = fs.map((f) => ({ f, ...bairStrike(id, f) }));
      const msg = r.map((x) => `f${x.f}: back-minus-front reach excess ${x.excess.toFixed(0)}px (>=0), added-mass back share ${x.share.toFixed(2)} (>=${BACK_SHARE})`).join('; ');
      expect(r.some((x) => x.ok), `${id} mv_bair ${msg}`).toBe(true);
    });
  });

  describe('3. airborne rows keep the feet off the floor (no planted, spread stance)', () => {
    it.each(IDS)('%s', (id) => {
      const bad = AIR_ROWS.filter((r) => frames(id, r)).map((r) => [r, groundedFrames(id, r)] as const).filter(([, fs]) => fs.length);
      expect(bad.map(([r, fs]) => `${r} frames ${fs.join(',')}`), `${id}: grounded-stance frames in aerial rows`).toEqual([]);
    });
  });

  describe('4. distinct poses', () => {
    it('overseer-versus: jab1/ftilt/dashAttack/fsmash/fair/nair/fthrow/neutralB strike poses are pairwise distinct', () => {
      expect(closePairs('overseer-versus')).toEqual([]);
    });
    it('overseer-versus: hurt and taunt differ from idle', () => {
      expect([idleLike('overseer-versus', 'hurt'), idleLike('overseer-versus', 'mv_taunt')].filter(Boolean)).toEqual([]);
    });
    it('obelisk: hurtL / hurtU / hurtD / lose differ from idle', () => {
      expect(['hurtL', 'hurtU', 'hurtD', 'lose'].map((r) => idleLike('obelisk', r)).filter(Boolean)).toEqual([]);
    });
    it('riptide: lose differs from idle', () => {
      expect(idleLike('riptide', 'lose')).toBeNull();
    });
  });

  describe('calibration (thresholds sit on the safe side of the fighters the audit calls fine)', () => {
    it('nova and halcyon dair strike down', () => {
      for (const id of ['nova', 'halcyon']) expect(strikeFrames(id, 'mv_dair').some((f) => dairStrike(id, f).ok), id).toBe(true);
    });
    it('nova, vex, rime, havoc bair strike behind', () => {
      for (const id of ['nova', 'vex', 'rime', 'havoc']) expect(strikeFrames(id, 'mv_bair').some((f) => bairStrike(id, f).ok), id).toBe(true);
    });
    it('light fighters keep every aerial row off the floor (nova, gizmo all rows; halcyon, riptide attack aerials)', () => {
      for (const id of ['nova', 'gizmo']) for (const r of AIR_ROWS) expect(groundedFrames(id, r), `${id} ${r}`).toEqual([]);
      for (const id of ['halcyon', 'riptide']) for (const r of AIR_ROWS.slice(2)) expect(groundedFrames(id, r), `${id} ${r}`).toEqual([]);
    });
    it('nova, vex, agni: the 8 moves are pairwise distinct; nova and vex hurt / taunt / lose differ from idle', () => {
      for (const id of ['nova', 'vex', 'agni']) expect(closePairs(id), id).toEqual([]);
      for (const id of ['nova', 'vex']) for (const r of ['hurt', 'mv_taunt', 'lose']) expect(idleLike(id, r), `${id} ${r}`).toBeNull();
    });
  });
});
