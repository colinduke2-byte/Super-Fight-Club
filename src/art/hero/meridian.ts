import type { PlaceholderLook } from '../../engine/types';
import { drawFace } from './face';
import { col, mix, mul, type Raster, type RGB, type V2 } from './raster';
import { drape, solveLimb, type Skel } from './skeleton';

const rad = (d: number): number => (d * Math.PI) / 180;

/**
 * Meridian: a dawnblade duelist. A slim figure in a high-collared long coat whose split tails stream behind, a fitted dark
 * undersuit and tall boots, a gold sun-dial crest standing behind the head like a half halo, short swept hair, and the
 * Noonglass: a long, slender sword of pale glass with a glowing edge and a dial-shaped guard, held in the front hand along
 * the pose's aim axis. Values step from the pale coat to the mid gold trim and the dark undersuit, so the limbs part from
 * the body.
 *
 * Outfits: 1 = Solstice (plate pauldrons and cuirass over the coat, a radiant sun helm, a short mantle), 2 = Eclipse (a
 * dark sci-fi bodysuit, a glowing visor band and a ring halo, a broader blade).
 */
export function drawMeridian(r: Raster, k0: Skel, look: PlaceholderLook): void {
  // limb ends pulled inside the frame so a hand is never cut off at an edge
  const fit = (q: V2, mx: number, top: number, bot: number): V2 => [Math.max(mx, Math.min(k0.W - mx, q[0])), Math.max(top, Math.min(k0.H - bot, q[1]))];
  const handF = fit(k0.handF, 10, 10, 12);
  const handB = fit(k0.handB, 10, 10, 12);
  const k: Skel = {
    ...k0,
    handF,
    handB,
    elbowF: handF === k0.handF ? k0.elbowF : solveLimb(k0.shF, handF, k0.armBone, 1).mid,
    elbowB: handB === k0.handB ? k0.elbowB : solveLimb(k0.shB, handB, k0.armBone, 1).mid,
  };
  const armor = col(look.armor);
  const dark = col(look.armorDark);
  const deep = mul(dark, 0.55);
  const accent = col(look.accent);
  guardGlow(r, accent); // only parts made emissive on purpose bloom
  const o = look.outfit ?? 0;
  const glowC = mix(accent, [255, 255, 255], 0.5);
  const skin = col(look.skin);
  const suit: RGB = o === 2 ? mix(deep, [16, 18, 28], 0.5) : mix(dark, deep, 0.35);
  const goldC: RGB = mix(accent, [150, 110, 40], 0.35);
  const P = {
    coat: r.part(armor, { soft: true }),
    coatL: r.part(mix(armor, [255, 255, 255], 0.3), { soft: true }),
    coatD: r.part(mul(armor, 0.72), { soft: true }),
    lining: r.part(mix(dark, accent, 0.18), { soft: true }),
    suit: r.part(suit, { soft: true }),
    suitL: r.part(mix(suit, armor, 0.22), { soft: true }),
    suitD: r.part(mul(suit, 0.7), { soft: true }),
    dark: r.part(dark),
    deep: r.part(deep),
    plate: r.part(mix(armor, [210, 220, 236], 0.4)),
    plateL: r.part(mix(armor, [255, 255, 255], 0.45)),
    gold: r.part(goldC),
    goldFlat: r.part(goldC, { flat: true }),
    skin: r.part(skin, { soft: true }),
    skinD: r.part(mul(skin, 0.78), { soft: true }),
    sclera: r.part([236, 236, 246], { flat: true }),
    iris: r.part(mix(dark, [40, 60, 140], 0.5), { flat: true }),
    line: r.part(mul(skin, 0.4), { flat: true }),
    hair: r.part(o === 2 ? [40, 40, 56] : mix([58, 44, 52], dark, 0.3), { soft: true }),
    hairL: r.part(o === 2 ? [70, 70, 92] : mix([104, 82, 92], dark, 0.2), { soft: true }),
    boot: r.part(mix(deep, [20, 20, 30], 0.4)),
    bootL: r.part(mix(deep, armor, 0.2)),
    glass: r.part(mix([214, 226, 246], armor, 0.15)),
    glassD: r.part(mix([150, 168, 206], dark, 0.2)),
    edge: r.part(glowC, { emissive: true }),
    glow: r.part(accent, { emissive: true }),
    seam: r.part(mul(deep, 0.8), { flat: true }),
  };
  const T = k.torso;
  const ph = k.phase;
  const pose = k.pose;
  const run = pose.lean > 2;
  const air = pose.frontHand[1] < -8 || pose.frontFoot[1] > 4;
  const sway = (i: number, a = 2): number => Math.sin(ph * 1.3 + i * 0.8) * a;

  // ---- behind: the crest / halo, coat tails or mantle ----
  const hx = k.head.x;
  const hy = k.head.y;
  const hs = k.head.s;
  const hcx = hx + hs / 2;
  const hcy = hy + hs / 2;
  if (o === 0) {
    // the sun-dial crest: a half disc of gold standing behind the head, its hour lines etched in
    const disc = (R: number): V2[] => {
      const pts: V2[] = [];
      for (let a = 170; a <= 370; a += 10) pts.push([hcx - 4 + Math.cos(rad(a)) * R, hcy - 1 + Math.sin(rad(a)) * R]);
      return pts;
    };
    r.poly(P.deep, disc(hs * 0.98));
    r.poly(P.gold, disc(hs * 0.9));
    r.poly(P.lining, disc(hs * 0.62));
    for (let a = 195; a <= 345; a += 30) {
      const t = rad(a);
      r.seg(P.seam, hcx - 4 + Math.cos(t) * hs * 0.64, hcy - 1 + Math.sin(t) * hs * 0.64, hcx - 4 + Math.cos(t) * hs * 0.88, hcy - 1 + Math.sin(t) * hs * 0.88, 1, 1);
    }
    r.ellipse(P.glow, hcx - 4, hcy - 1 - hs * 0.76, 1.8, 1.8); // the noon mark
  } else if (o === 2) {
    // the eclipse ring: a dark disc with a burning rim behind the head
    r.ellipse(P.glow, hcx - 3, hcy - 2, hs * 0.95, hs * 0.95);
    r.ellipse(P.deep, hcx - 3, hcy - 2, hs * 0.8, hs * 0.8);
  }

  // coat tails (two split panels streaming behind; a short mantle for Solstice, none for Eclipse)
  if (o !== 2) {
    const top = T.y + T.h - 10;
    const len = o === 1 ? 20 : 34;
    const flow = run ? -0.6 : air ? -0.8 : 0.15;
    const hang = (dx: number, dy: number): V2 => {
      const [u, v] = drape(k, dx, dy);
      return [T.x + 6 + u, top + v];
    };
    for (let s = 0; s < 2; s++) {
      const back = s === 0;
      const ox = back ? -2 : 6;
      const pts: V2[] = [];
      pts.push(hang(ox, 0), hang(ox + 10, 0));
      const tipX = ox - 4 - (run ? 18 : 6) + sway(s + 1, 2.5) - (back ? 4 : 0);
      const tipY = len * (1 + flow * (run ? 0.2 : 0.1)) + (run ? -len * 0.45 : 0) + sway(s + 3, 1.5);
      pts.push(hang(tipX + 8, tipY - 2), hang(tipX, tipY));
      const pp = pts.map(([x, y]): V2 => [Math.max(6, Math.min(r.w - 6, x)), Math.max(6, Math.min(r.h - 8, y))]);
      r.poly(back ? P.lining : P.coatD, pp);
    }
  }

  // ---- back leg ----
  leg(r, P, k.hipB, k.kneeB, k.ankleB, true, o);

  // ---- back arm (a slim undersleeve, an open hand) ----
  {
    const el = k.elbowB;
    const h = k.handB;
    r.seg(P.suitD, k.shB[0], k.shB[1], el[0], el[1], 8, 7);
    r.seg(o === 2 ? P.suitD : P.coatD, el[0], el[1], h[0], h[1], 7, 6);
    r.ellipse(P.skinD, h[0], h[1], 3.6, 3.6);
  }

  // ---- torso: the high-collared coat over the undersuit ----
  {
    const x0 = T.x;
    const top = T.y;
    const w = T.w;
    const h = T.h;
    // the undersuit shows at the open front
    r.poly(P.suit, [[x0 + 2, top + 2], [x0 + w - 2, top + 2], [x0 + w, top + h], [x0 + 2, top + h]]);
    if (o === 2) {
      // Eclipse: a fitted bodysuit with glowing seams and a chest plate
      r.poly(P.suitL, [[x0 + 6, top + 4], [x0 + w - 3, top + 4], [x0 + w - 4, top + h - 10], [x0 + 8, top + h - 10]]);
      r.seg(P.edge, x0 + w / 2 + 2, top + 6, x0 + w / 2 - 2, top + h - 4, 1.2, 1.2);
      r.seg(P.edge, x0 + 6, top + 10, x0 + w - 4, top + 8, 1, 1);
    } else {
      // coat: the back panel darker, the front panel lapelled open
      r.poly(P.coatD, [[x0 - 1, top + 3], [x0 + 9, top + 1], [x0 + 10, top + h + 4], [x0 - 2, top + h + 6]]);
      r.poly(P.coat, [[x0 + 8, top + 1], [x0 + w - 2, top + 1], [x0 + w + 1, top + 8], [x0 + w - 6, top + h + 6], [x0 + 12, top + h + 6], [x0 + 9, top + 10]]);
      r.poly(P.coatL, [[x0 + 12, top + 3], [x0 + w - 6, top + 3], [x0 + w - 4, top + 8], [x0 + 14, top + 10]]);
      // the open front: a strip of undersuit and a gold placket line
      r.poly(P.suit, [[x0 + w - 9, top + 6], [x0 + w - 4, top + 6], [x0 + w - 6, top + h + 4], [x0 + w - 11, top + h + 4]]);
      r.seg(P.goldFlat, x0 + w - 10, top + 7, x0 + w - 12, top + h + 4, 1, 1);
      if (o === 1) {
        // Solstice: a plate cuirass with a sun boss
        r.poly(P.plate, [[x0 + 6, top + 4], [x0 + w, top + 4], [x0 + w - 2, top + h - 6], [x0 + 8, top + h - 6]]);
        r.poly(P.plateL, [[x0 + 10, top + 6], [x0 + w - 3, top + 6], [x0 + w - 5, top + 12], [x0 + 12, top + 12]]);
        r.ellipse(P.gold, x0 + w / 2 + 3, top + h / 2 - 2, 4.5, 4.5);
        r.ellipse(P.glow, x0 + w / 2 + 3, top + h / 2 - 2, 1.8, 1.8);
      }
    }
    // belt and buckle
    r.rect(P.deep, x0 + 1, top + h - 6, w - 1, 5);
    r.rect(P.goldFlat, x0 + 1, top + h - 6, w - 1, 1);
    r.rect(P.gold, x0 + w / 2 + 1, top + h - 6, 5, 5);
    // the high collar
    if (o !== 2) {
      r.poly(P.coat, [[x0 + 6, top - 2], [x0 + 14, top - 6], [x0 + w - 2, top - 4], [x0 + w, top + 4], [x0 + 6, top + 5]]);
      r.poly(P.lining, [[x0 + w - 8, top - 3], [x0 + w - 2, top - 3], [x0 + w - 1, top + 3], [x0 + w - 7, top + 3]]);
      r.seg(P.goldFlat, x0 + 6, top + 4, x0 + w, top + 3, 1, 1);
    }
  }

  // ---- front leg ----
  leg(r, P, k.hipF, k.kneeF, k.ankleF, false, o);

  // ---- head ----
  {
    const fy = hy;
    r.rect(P.skinD, hx + 8, T.y - 8, hs - 14, 10); // neck
    if (o === 1) {
      // Solstice: a sun helm with a face opening and radiant spikes
      for (let i = 0; i < 7; i++) {
        const a = rad(200 + i * 24);
        const len = i % 2 ? hs * 0.55 : hs * 0.8;
        r.seg(P.gold, hcx + Math.cos(a) * hs * 0.4, hcy - 2 + Math.sin(a) * hs * 0.4, hcx + Math.cos(a) * (hs * 0.4 + len), hcy - 2 + Math.sin(a) * (hs * 0.4 + len), 4, 1);
      }
      drawFace(r, { skin: P.skin, skinD: P.skinD, eye: P.sclera, pupil: P.iris, line: P.line }, hx + 6, fy + 6, hs - 4, hs - 6, { grim: 0.4 });
      r.poly(P.plate, [[hx + 1, fy + 10], [hx + 4, fy], [hx + hs - 2, fy - 2], [hx + hs + 2, fy + 4], [hx + hs - 4, fy + 7], [hx + 10, fy + 8], [hx + 10, fy + hs - 2], [hx + 2, fy + hs - 4]]);
      r.poly(P.plateL, [[hx + 5, fy + 1], [hx + hs - 3, fy - 1], [hx + hs - 5, fy + 3], [hx + 7, fy + 4]]);
      r.rect(P.goldFlat, hx + 2, fy + 6, hs + 1, 2);
      r.ellipse(P.glow, hcx, fy + 2, 2, 2);
    } else {
      // short swept hair, the face in profile
      r.ellipse(P.hair, hcx - 1, fy + hs * 0.42, hs * 0.55, hs * 0.5);
      drawFace(r, { skin: P.skin, skinD: P.skinD, eye: P.sclera, pupil: P.iris, line: P.line }, hx + 6, fy + 6, hs - 4, hs - 6, { grim: 0.35 });
      // a fringe swept forward over the brow and locks blown back
      r.poly(P.hair, [[hx + 2, fy + 2], [hx + hs - 2, fy - 1], [hx + hs + 3, fy + 5], [hx + hs - 4, fy + 6], [hx + 8, fy + 9], [hx + 2, fy + 12]]);
      r.poly(P.hairL, [[hx + 6, fy + 1], [hx + hs - 4, fy], [hx + hs - 6, fy + 3], [hx + 8, fy + 4]]);
      for (let i = 0; i < 3; i++) {
        const [dx, dy] = drape(k, -7 - i * 2 - (run ? 4 : 0) + sway(i, 1.2), 2 + i * 3);
        r.seg(P.hair, hx + 3, fy + 3 + i * 3, hx + 3 + dx, fy + 3 + i * 3 + dy, 4, 1.5);
      }
      if (o === 2) {
        // Eclipse: a glowing visor band over the eyes
        r.poly(P.deep, [[hx + 6, fy + 9], [hx + hs + 3, fy + 8], [hx + hs + 3, fy + 14], [hx + 6, fy + 14]]);
        r.rect(P.edge, hx + 10, fy + 10, hs - 6, 2);
      } else {
        // a gold circlet with a small dial stone
        r.seg(P.goldFlat, hx + 3, fy + 6, hx + hs + 1, fy + 4, 1.4, 1.4);
        r.ellipse(P.glow, hx + hs - 2, fy + 4.5, 1.6, 1.6);
      }
    }
  }

  // ---- the Noonglass ----
  const G = k.handF;
  {
    let ang = pose.aim;
    if (ang === undefined) {
      // no authored aim: the blade follows the forearm, tipped up into a guard
      const fa = Math.atan2(G[1] - k.elbowF[1], G[0] - k.elbowF[0]) * (180 / Math.PI);
      ang = Math.max(-80, Math.min(40, fa - 70));
    }
    const u: V2 = [Math.cos(rad(ang)), Math.sin(rad(ang))];
    const nx = -u[1];
    const ny = u[0];
    // the blade foreshortens rather than leave the frame
    const room = (want: number, m: number): number => {
      let L = want;
      const ok = (t: number): boolean => {
        const x = G[0] + u[0] * t;
        const y = G[1] + u[1] * t;
        return x >= m && x <= r.w - m && y >= m && y <= r.h - m;
      };
      while (L > 12 && !ok(L)) L -= 1;
      return L;
    };
    const L = room(o === 2 ? 70 : 74, 4);
    const bw = o === 2 ? 4.6 : 3.4;
    const base: V2 = [G[0] + u[0] * 5, G[1] + u[1] * 5];
    const tip: V2 = [G[0] + u[0] * L, G[1] + u[1] * L];
    // pommel and grip behind the hand
    const pom: V2 = [G[0] - u[0] * 8, G[1] - u[1] * 8];
    r.seg(P.deep, pom[0], pom[1], base[0], base[1], 3, 3);
    r.ellipse(P.gold, pom[0], pom[1], 2.6, 2.6);
    // the blade: a glass body, a darker spine, the glowing edge and a bright point
    r.poly(P.glass, [
      [base[0] + nx * bw, base[1] + ny * bw],
      [tip[0] - u[0] * 10 + nx * bw * 0.8, tip[1] - u[1] * 10 + ny * bw * 0.8],
      [tip[0], tip[1]],
      [tip[0] - u[0] * 10 - nx * bw * 0.8, tip[1] - u[1] * 10 - ny * bw * 0.8],
      [base[0] - nx * bw, base[1] - ny * bw],
    ]);
    r.seg(P.glassD, base[0] - nx * bw * 0.4, base[1] - ny * bw * 0.4, tip[0] - u[0] * 8 - nx * bw * 0.3, tip[1] - u[1] * 8 - ny * bw * 0.3, 1.2, 1);
    r.seg(P.edge, base[0] + nx * (bw - 0.6), base[1] + ny * (bw - 0.6), tip[0] - u[0] * 2, tip[1] - u[1] * 2, 1.2, 1);
    r.ellipse(P.edge, tip[0] - u[0] * 3, tip[1] - u[1] * 3, 1.8, 1.8);
    // the dial guard: a half disc across the blade's root
    for (let a = -90; a <= 90; a += 30) {
      const t = rad(a);
      const gx = -u[0] * Math.cos(t) * 0 + nx * Math.sin(t);
      const gy = -u[1] * Math.cos(t) * 0 + ny * Math.sin(t);
      r.seg(P.gold, base[0], base[1], base[0] + gx * 7 - u[0] * Math.cos(t) * 3, base[1] + gy * 7 - u[1] * Math.cos(t) * 3, 2.6, 1.4);
    }
    r.ellipse(P.glow, base[0], base[1], 1.6, 1.6);
  }

  // ---- front arm: sleeve, cuff, gloved fist on the grip ----
  {
    const [sx, sy] = k.shF;
    const el = k.elbowF;
    r.seg(P.deep, sx, sy + 1, el[0], el[1] + 1, 11, 9);
    r.seg(P.deep, el[0], el[1] + 1, G[0], G[1] + 1, 9, 8);
    r.seg(o === 2 ? P.suitL : P.coat, sx, sy, el[0], el[1], 9, 8);
    r.seg(o === 2 ? P.suit : P.coatL, el[0], el[1], G[0], G[1], 8, 7);
    // a gold cuff band
    let dx = G[0] - el[0];
    let dy = G[1] - el[1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    r.seg(P.goldFlat, G[0] - dx * 6 + dy * 4, G[1] - dy * 6 - dx * 4, G[0] - dx * 6 - dy * 4, G[1] - dy * 6 + dx * 4, 1.6, 1.6);
    r.ellipse(P.dark, G[0], G[1], 4.6, 4.6);
    r.ellipse(P.suitL, G[0] - 0.6, G[1] - 0.6, 3.2, 3.2);
    if (o === 1) {
      // Solstice: a round pauldron
      r.ellipse(P.deep, sx + 1, sy, 9, 7);
      r.ellipse(P.plate, sx, sy - 1, 8, 6);
      r.ellipse(P.plateL, sx - 1, sy - 3, 5, 3);
      r.rect(P.goldFlat, sx - 8, sy + 3, 16, 1.5);
    } else {
      r.ellipse(o === 2 ? P.suitL : P.coatL, sx, sy - 1, 6, 5);
    }
  }
}

type Parts = Record<'coat' | 'coatL' | 'coatD' | 'lining' | 'suit' | 'suitL' | 'suitD' | 'dark' | 'deep' | 'plate' | 'plateL' | 'gold' | 'goldFlat' | 'skin' | 'skinD' | 'sclera' | 'iris' | 'line' | 'hair' | 'hairL' | 'boot' | 'bootL' | 'glass' | 'glassD' | 'edge' | 'glow' | 'seam', number>;

/** A leg: fitted undersuit on the thigh, a tall boot with a gold band at the knee. */
function leg(r: Raster, P: Parts, hip: V2, kn0: V2, ankle0: V2, back: boolean, o: number): void {
  const kn: V2 = [kn0[0], Math.min(r.h - 16, kn0[1])];
  const ankle: V2 = [ankle0[0], Math.min(r.h - 12, ankle0[1])];
  r.seg(back ? P.suitD : P.suit, hip[0], hip[1], kn[0], kn[1], 11, 9);
  r.seg(back ? P.boot : P.bootL, kn[0], kn[1], ankle[0], ankle[1], 9, 8);
  if (!back) r.rect(o === 2 ? P.edge : P.goldFlat, kn[0] - 4, kn[1] + 1, 9, 1.5);
  const bx = ankle[0];
  const by = ankle[1];
  r.poly(back ? P.boot : P.bootL, [[bx - 5, by - 6], [bx + 5, by - 6], [bx + 6, by], [bx + 13, by + 4], [bx + 13, by + 8], [bx - 6, by + 8]]);
  r.rect(P.deep, bx - 6, by + 7, 20, 2);
}

/**
 * `x` nudged just far enough that none of the tones the shader can give it (rim light, cast shade, volume) lands within
 * reach of the accent or its bloom white: the finishing pass treats any pixel near those as self-lit and blooms it.
 * (The same guard the other hero drawers use.)
 */
function keepClear(x: RGB, accent: RGB, o: { flat?: boolean; soft?: boolean }): { c: RGB; steps: number } {
  const hot = mul(accent, 1.55);
  const far = (a: RGB, b: RGB): boolean => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) >= 50;
  const warm: RGB = [255, 242, 214];
  const cool: RGB = [28, 18, 72];
  const tones = (v: RGB): RGB[] => {
    if (o.flat) return [v];
    const out: RGB[] = [];
    for (const vol of [0.92, 1.06]) {
      const b = mul(v, vol);
      const lit = mix(mul(b, o.soft ? 1.12 : 1.3), warm, 0.1);
      out.push(b, lit, mul(b, 1.1), mix(mul(b, o.soft ? 0.8 : 0.66), cool, 0.2), mix(mul(lit, o.soft ? 0.8 : 0.66), cool, 0.2), mix(mul(b, 0.86), cool, 0.08), mul(b, 0.92));
    }
    return out;
  };
  const ok = (v: RGB): boolean => tones(v).every((t) => far(t, accent) && far(t, hot));
  if (ok(x)) return { c: x, steps: 0 };
  const hues: RGB[] = x[0] + x[1] + x[2] > 600 ? [[176, 194, 244], mul(x, 0.55)] : [mul(x, 0.55)];
  for (let n = 1; n <= 14; n++)
    for (const h of hues) {
      const v = mix(x, h, Math.min(1, n * 0.07));
      if (ok(v)) return { c: v, steps: n };
    }
  return { c: mul(x, 0.5), steps: 15 };
}

/** Routes every non-emissive part through keepClear (pale lit parts that would grey out are painted flat instead). */
function guardGlow(r: Raster, accent: RGB): void {
  const raw = r.part.bind(r);
  r.part = (c: RGB, o: { emissive?: boolean; flat?: boolean; soft?: boolean } = {}): number => {
    if (o.emissive) return raw(c, o);
    const kc = keepClear(c, accent, o);
    if (kc.steps > 3 && !o.flat && c[0] + c[1] + c[2] > 600) return raw(keepClear(c, accent, { flat: true }).c, { flat: true });
    return raw(kc.c, { flat: o.flat, soft: o.soft });
  };
}
