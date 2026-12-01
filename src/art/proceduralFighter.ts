import Phaser from 'phaser';
import { ALT_LOOKS } from './palettes';
import type { CharacterData, PlaceholderLook } from '../engine/types';
import { poseFor, setMovePoses, type Pose, type V2 } from './poses';
import { detailPass, type Anchors } from './spriteDetail';
import { animFrameIndex, sheetDims, sheetLayout } from './sheetLayout';
import { FLOW_FRAMES, flowOrder } from '../engine/movePoses';
export { animFrameIndex, sheetDims };
import { hasHeroArt } from './hero';
import { packedHeroSheet, sheetSpec, type PackedSheet } from './sheetPixels';
import { buildSheetPixels, raiseSheetPriority, SheetPriority } from './sheetPool';
import { addCanvasTexture, context2d, context2dOrBlank, maxTextureSize } from './canvasTexture';

/**
 * Placeholder pixel-art generator (64x64 frames). Draws every animation frame with canvas rects and
 * limbs, adds rim-light / under-shade / outline passes, then packs frames into a sprite sheet laid
 * out like a real one: one animation per row, frames left-to-right. Swapping in real art only needs
 * `sprite.sheetUrl` in the character data (see BootScene).
 */

type Ctx = CanvasRenderingContext2D;

// ---- colour helpers --------------------------------------------------------------------------
function rgb(hex: string): V2 & { 2?: number } {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as unknown as V2 & { 2?: number };
}
function shade(hex: string, k: number): string {
  const [r, g, b] = rgb(hex) as unknown as [number, number, number];
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(k >= 1 ? v + (255 - v) * (k - 1) : v * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function R(ctx: Ctx, color: string, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Thick line of w x w squares from (x0,y0) to (x1,y1): used for limbs so any pose is drawable. */
function limb(ctx: Ctx, color: string, x0: number, y0: number, x1: number, y1: number, w: number): void {
  const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  ctx.fillStyle = color;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    ctx.fillRect(Math.round(x0 + (x1 - x0) * t - w / 2), Math.round(y0 + (y1 - y0) * t - w / 2), w, w);
  }
}

interface Pal {
  skin: string;
  armor: string;
  light: string;
  dark: string;
  deep: string;
  accent: string;
  glow: string;
  steel: string;
  steelDark: string;
}

function palette(look: PlaceholderLook): Pal {
  return {
    skin: look.skin,
    armor: look.armor,
    light: shade(look.armor, 1.28),
    dark: look.armorDark,
    deep: shade(look.armorDark, 0.7),
    accent: look.accent,
    glow: shade(look.accent, 1.55),
    steel: '#a9b4cc',
    steelDark: '#6a7592',
  };
}

function drawFighterFrame(ctx: Ctx, size: number, look: PlaceholderLook, pose: Pose, phase = 0): Anchors | null {
  const P = palette(look);
  const b = look.build;
  const cx = size / 2 - 5; // body sits left of centre: the piston fist reaches forward
  const base = size - 2; // feet row (leaves 1px for outline)

  if (pose.lying) {
    drawLying(ctx, cx, base, P, b.legH * 2, b.torsoH * 2, b.headSize * 2);
    return null;
  }

  const legH = b.legH * 2 - pose.crouch;
  const torsoH = b.torsoH * 2;
  const tw = (b.shoulderW - 4) * 2; // torso width
  const hs = b.headSize * 2;
  const lean = pose.lean;

  const hipY = base - legH;
  const torsoTop = hipY - torsoH + 2 + pose.bob;
  const shoulderY = torsoTop + 5;
  const x0 = Math.round(cx - tw / 2 + lean);

  const foot = (f: V2, side: number): V2 => [cx + side * 4 + lean * 0.5 + f[0], base - f[1]];

  const extras = look.extras ?? [];
  const weapon = look.weapon ?? 'piston';
  // ---------- cloak / backpack (behind everything) ----------
  if (extras.includes('cloak')) drawCloak(ctx, P, cx + lean * 0.5 - 2, torsoTop0(hipY, torsoH, pose), base, tw, phase);
  if (extras.includes('toolbox')) drawToolbox(ctx, P, x0 - 9, hipY - torsoH + 1 + pose.bob, phase);

  // ---------- back arm (in shadow) ----------
  const bs: V2 = [x0 + 2, shoulderY + 2];
  const bh: V2 = [bs[0] - 4 + pose.backHand[0], bs[1] + b.armLen * 2 - 2 + pose.backHand[1]];
  limb(ctx, P.deep, bs[0], bs[1], bh[0], bh[1], 8);
  R(ctx, P.dark, bh[0] - 5, bh[1] - 3, 10, 9);
  if (weapon === 'blades') drawBlade(ctx, P, bs, bh, 11);
  if (weapon === 'gauntlet') drawGauntlet(ctx, P, bh, phase + 1, true);
  if (extras.includes('bracer')) {
    R(ctx, P.deep, bh[0] - 4, bh[1] - 6, 9, 5);
    R(ctx, P.accent, bh[0] - 3, bh[1] - 5, 7, 3);
    R(ctx, ((phase + 1) & 1) === 0 ? P.glow : P.accent, bh[0] - 1, bh[1] - 4, 3, 1);
  }
  if (extras.includes('grapple')) drawClaw(ctx, P, bs, bh);

  // ---------- back leg ----------
  const bf = foot(pose.backFoot, -1);
  if (b.round) {
    limb(ctx, P.deep, cx - 4 + lean * 0.5, hipY, bf[0], bf[1] - 4, 6);
    ellipse(ctx, P.deep, bf[0], bf[1] - 2, 8, 4);
    ellipse(ctx, P.dark, bf[0] - 1, bf[1] - 3, 6, 2);
  } else {
    limb(ctx, P.deep, cx - 5 + lean * 0.5, hipY, bf[0], bf[1] - 4, 10);
    R(ctx, P.deep, bf[0] - 6, bf[1] - 4, 13, 5); // boot
    R(ctx, P.dark, bf[0] - 6, bf[1] - 4, 13, 2);
  }

  // ---------- torso ----------
  if (b.round) drawRoundTorso(ctx, P, Math.round(cx + lean), torsoTop, tw, torsoH);
  else {
  R(ctx, P.armor, x0, torsoTop, tw, torsoH);
  R(ctx, P.light, x0 + 3, torsoTop, tw - 6, 2); // top highlight
  R(ctx, P.light, x0 + 3, torsoTop + 2, tw - 10, 6); // chest plate
  R(ctx, P.armor, x0 + 5, torsoTop + 3, tw - 14, 4);
  R(ctx, P.dark, x0, torsoTop + 2, 4, torsoH - 6); // shaded flank
  R(ctx, P.deep, x0, torsoTop + 2, 1, torsoH - 6);
  for (let y = torsoTop + 12; y < torsoTop + torsoH - 4; y += 3) R(ctx, P.dark, x0 + 6, y, tw - 10, 1); // abdomen plates
  // glowing seams
  R(ctx, P.accent, x0 + 5, torsoTop + 8, 1, torsoH - 14);
  R(ctx, P.accent, x0 + tw - 6, torsoTop + 8, 1, torsoH - 14);
  // reactor core
  R(ctx, P.deep, x0 + tw / 2 - 5, torsoTop + 4, 10, 10);
  R(ctx, P.accent, x0 + tw / 2 - 4, torsoTop + 5, 8, 8);
  R(ctx, P.glow, x0 + tw / 2 - 2, torsoTop + 7, 4, 4);
  // belt
  R(ctx, P.deep, x0, torsoTop + torsoH - 5, tw, 5);
  R(ctx, P.steel, x0 + tw / 2 - 3, torsoTop + torsoH - 4, 6, 3);
  }

  // ---------- front leg ----------
  const ff = foot(pose.frontFoot, 1);
  if (b.round) {
    limb(ctx, P.dark, cx + 4 + lean * 0.5, hipY, ff[0], ff[1] - 4, 7);
    limb(ctx, P.armor, cx + 4 + lean * 0.5, hipY, ff[0], ff[1] - 4, 5);
    ellipse(ctx, P.steelDark, (cx + 4 + lean * 0.5 + ff[0]) / 2, (hipY + ff[1] - 4) / 2, 4, 3); // ball joint
    ellipse(ctx, P.deep, ff[0], ff[1] - 2, 9, 4);
    ellipse(ctx, P.armor, ff[0], ff[1] - 3, 8, 3);
    ellipse(ctx, P.light, ff[0] - 2, ff[1] - 4, 4, 1);
    R(ctx, P.accent, ff[0] - 6, ff[1] - 1, 13, 1);
  } else {
  limb(ctx, P.armor, cx + 4 + lean * 0.5, hipY, ff[0], ff[1] - 4, 10);
  const kx = (cx + 4 + lean * 0.5 + ff[0]) / 2;
  const ky = (hipY + ff[1] - 4) / 2;
  R(ctx, P.light, kx - 3, ky - 2, 8, 4); // knee plate
  R(ctx, P.steel, kx, ky - 1, 2, 2);
  R(ctx, P.dark, ff[0] - 6, ff[1] - 5, 15, 6); // boot
  R(ctx, P.armor, ff[0] - 6, ff[1] - 5, 15, 2);
  R(ctx, P.deep, ff[0] - 6, ff[1], 15, 1);
  }

  // ---------- head ----------
  const headTop = torsoTop - hs + 4;
  const hx = Math.round(cx - hs / 2 + lean + 2);
  if (!b.round) R(ctx, P.dark, hx + 2, torsoTop - 1, hs - 5, 3); // neck
  if (extras.includes('scarf')) drawScarf(ctx, P, x0 + 5, torsoTop + 2, pose, phase);
  if (extras.includes('sash')) drawScarf(ctx, P, x0 + 4, torsoTop + torsoH - 3, pose, phase); // flame-trimmed sash from the belt
  if (b.round) drawRoundHead(ctx, P, hx, headTop + 2, hs, phase);
  else drawHead(ctx, look, P, hx, headTop, hs);

  // ---------- front shoulder + weapon arm ----------
  const sx = x0 + tw - 2;
  const sy = shoulderY + 2;
  const hand: V2 = [sx + 7 + pose.frontHand[0], sy + b.armLen * 2 + pose.frontHand[1] + 2];
  drawFrontArm(ctx, P, weapon, sx, sy, hand);
  return { cx, base, torso: { x: x0, y: torsoTop, w: tw, h: torsoH }, head: { x: hx, y: headTop, s: hs }, hand, backHand: bh, foot: ff, backFoot: bf };
}

/** Filled ellipse in pixel rows (soft shapes for round builds). */
function ellipse(ctx: Ctx, color: string, cx: number, cy: number, rx: number, ry: number): void {
  ctx.fillStyle = color;
  for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) {
    const k = 1 - (y * y) / (ry * ry);
    if (k < 0) continue;
    const half = Math.round(rx * Math.sqrt(k));
    ctx.fillRect(Math.round(cx - half), Math.round(cy + y), half * 2 + 1, 1);
  }
}

/** Rounded torso: pot belly with a glowing core, riveted belt and shaded underside. */
function drawRoundTorso(ctx: Ctx, P: Pal, cx: number, top: number, w: number, h: number): void {
  const cy = top + h / 2;
  const rx = w / 2 + 1;
  const ry = h / 2 + 1;
  ellipse(ctx, P.deep, cx, cy + 1, rx + 1, ry + 1);
  ellipse(ctx, P.armor, cx, cy, rx, ry);
  ellipse(ctx, P.dark, cx + 3, cy + 3, rx - 3, ry - 3); // underside shade
  ellipse(ctx, P.armor, cx - 1, cy - 1, rx - 3, ry - 4);
  ellipse(ctx, P.light, cx - 5, cy - ry / 2, rx / 2.5, 2); // top-left shine
  // belly hatch: steel ring, dark well, glowing core
  ellipse(ctx, P.steelDark, cx + 2, cy + 1, 7, 6);
  ellipse(ctx, P.deep, cx + 2, cy + 1, 5, 4);
  ellipse(ctx, P.accent, cx + 2, cy + 1, 3, 3);
  ellipse(ctx, P.glow, cx + 2, cy, 1, 1);
  // rivets and a seam
  for (const [dx, dy] of [[-9, -1], [-8, 4], [12, -1], [11, 4]] as const) R(ctx, P.steel, cx + dx, cy + dy, 2, 2);
  R(ctx, P.deep, cx - rx + 3, cy + ry - 4, w - 4, 1);
}

/** Domed robot head: neck ring, shell, big glass lens with a glint, side bolts and a blinking antenna. */
function drawRoundHead(ctx: Ctx, P: Pal, hx: number, top: number, hs: number, phase: number): void {
  const cx = hx + hs / 2;
  const cy = top + hs / 2;
  R(ctx, P.steelDark, cx - 5, cy + hs / 2 - 3, 10, 4); // neck ring
  ellipse(ctx, P.deep, cx, cy + 1, hs / 2 + 1, hs / 2 - 1);
  ellipse(ctx, P.armor, cx, cy, hs / 2, hs / 2 - 2);
  ellipse(ctx, P.dark, cx + 3, cy + 3, hs / 2 - 4, hs / 2 - 6);
  ellipse(ctx, P.armor, cx - 1, cy - 1, hs / 2 - 3, hs / 2 - 5);
  ellipse(ctx, P.light, cx - 4, cy - hs / 2 + 4, 5, 2); // shine
  // glass lens (faces forward / right)
  ellipse(ctx, P.deep, cx + 3, cy + 1, hs / 3 + 1, hs / 3 - 1);
  ellipse(ctx, P.skin, cx + 3, cy + 1, hs / 3 - 1, hs / 3 - 3);
  ellipse(ctx, P.accent, cx + 5, cy + 2, 3, 3); // eye
  ellipse(ctx, P.deep, cx + 5, cy + 2, 1, 1);
  R(ctx, '#ffffff', cx + 1, cy - 2, 3, 1); // glint
  // side bolt + antenna with a blinking bulb
  R(ctx, P.steel, cx - hs / 2 + 1, cy + 1, 3, 3);
  R(ctx, P.steelDark, cx - 1, top - 5, 2, 6);
  ellipse(ctx, (phase & 1) === 0 ? P.glow : P.accent, cx, top - 6, 2, 2);
}

function torsoTop0(hipY: number, torsoH: number, pose: Pose): number {
  return hipY - torsoH + 2 + pose.bob;
}

/** Steel blade from the hand along the arm direction. */
function drawBlade(ctx: Ctx, P: Pal, from: V2, hand: V2, len: number): void {
  let dx = hand[0] - from[0];
  let dy = hand[1] - from[1];
  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  // a hanging arm holds the blade angled forward-down instead of straight down
  if (dy > 0.8) {
    dx = 0.55;
    dy = 0.83;
  }
  const tip: V2 = [hand[0] + dx * len, hand[1] + dy * len];
  limb(ctx, P.steelDark, hand[0], hand[1], tip[0], tip[1], 3);
  limb(ctx, '#e8eef8', hand[0] + 1, hand[1], tip[0] + 1, tip[1], 1);
  R(ctx, P.accent, hand[0] - 2, hand[1] - 1, 5, 3); // hilt
}

function drawStaffLike(ctx: Ctx, P: Pal, from: V2, hand: V2, len: number, head: boolean): void {
  let dx = hand[0] - from[0];
  let dy = hand[1] - from[1];
  const l = Math.hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  if (dy > 0.7) {
    // resting: planted upright
    dx = 0.1;
    dy = -1;
  }
  const tip: V2 = [hand[0] + dx * len, hand[1] + dy * len];
  const tail: V2 = [hand[0] - dx * (len * 0.4), hand[1] - dy * (len * 0.4)];
  limb(ctx, '#6a4a2a', tail[0], tail[1], tip[0], tip[1], 3);
  limb(ctx, '#a87a44', tail[0] + 1, tail[1], tip[0] + 1, tip[1], 1);
  if (head) {
    R(ctx, P.accent, tip[0] - 3, tip[1] - 3, 7, 7);
    R(ctx, P.glow, tip[0] - 1, tip[1] - 1, 3, 3);
  }
}

function drawFrontArm(ctx: Ctx, P: Pal, weapon: NonNullable<PlaceholderLook['weapon']>, sx: number, sy: number, hand: V2): void {
  if (weapon === 'piston') {
    // arm housing -> exposed piston rod -> fist
    const mid: V2 = [sx + (hand[0] - sx) * 0.5, sy + (hand[1] - sy) * 0.5];
    limb(ctx, P.dark, sx, sy, mid[0], mid[1], 12);
    limb(ctx, P.armor, sx, sy, mid[0], mid[1], 10);
    limb(ctx, P.steel, mid[0], mid[1], hand[0], hand[1] - 5, 5);
    limb(ctx, P.steelDark, mid[0] + 1, mid[1], hand[0] + 1, hand[1] - 5, 2);
    R(ctx, P.dark, mid[0] - 6, mid[1] - 2, 12, 5); // piston collar
    R(ctx, P.accent, mid[0] - 6, mid[1], 12, 1);
    R(ctx, P.deep, hand[0] - 9, hand[1] - 8, 19, 16);
    R(ctx, P.armor, hand[0] - 8, hand[1] - 8, 17, 14);
    R(ctx, P.light, hand[0] - 8, hand[1] - 8, 17, 2);
    for (let k = 0; k < 3; k++) R(ctx, P.dark, hand[0] - 6 + k * 5, hand[1] - 2, 1, 7); // knuckle lines
    R(ctx, P.accent, hand[0] - 8, hand[1] + 4, 17, 2);
    // pauldron on top
    R(ctx, P.deep, sx - 8, sy - 8, 19, 13);
    R(ctx, P.armor, sx - 7, sy - 8, 17, 11);
    R(ctx, P.light, sx - 7, sy - 8, 17, 2);
    R(ctx, P.accent, sx - 7, sy + 1, 17, 2);
    R(ctx, P.steel, sx - 4, sy - 5, 2, 2);
    R(ctx, P.steel, sx + 4, sy - 5, 2, 2);
    return;
  }
  if (weapon === 'gauntlet') {
    // bare arm -> shoulder wrap -> flame gauntlet
    limb(ctx, P.deep, sx, sy, hand[0], hand[1], 8);
    limb(ctx, P.skin, sx, sy, hand[0], hand[1], 6);
    R(ctx, P.armor, sx - 5, sy - 4, 11, 7);
    R(ctx, P.light, sx - 5, sy - 4, 11, 1);
    R(ctx, P.accent, sx - 4, sy + 2, 9, 1);
    drawGauntlet(ctx, P, hand, 0, false);
    return;
  }
  // slimmer arm for the other styles
  limb(ctx, P.deep, sx, sy, hand[0], hand[1], 8);
  limb(ctx, P.armor, sx, sy, hand[0], hand[1], 6);
  limb(ctx, P.light, sx - 1, sy, hand[0] - 1, hand[1], 1);
  R(ctx, P.armor, sx - 5, sy - 4, 11, 7); // shoulder guard
  R(ctx, P.light, sx - 5, sy - 4, 11, 1);
  R(ctx, P.accent, sx - 4, sy + 2, 9, 1);
  R(ctx, P.skin, hand[0] - 3, hand[1] - 3, 6, 6); // hand
  if (weapon === 'blades') drawBlade(ctx, P, [sx, sy], hand, 15);
  else if (weapon === 'staff') drawStaffLike(ctx, P, [sx, sy], hand, 30, true);
  else {
    // wrench: handle + open-jaw head
    let dx = hand[0] - sx;
    let dy = hand[1] - sy;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    if (dy > 0.8) (dx = 0.5), (dy = 0.85);
    const tip: V2 = [hand[0] + dx * 12, hand[1] + dy * 12];
    limb(ctx, P.steelDark, hand[0], hand[1], tip[0], tip[1], 3);
    limb(ctx, '#e0e6f4', hand[0] + 1, hand[1], tip[0] + 1, tip[1], 1);
    R(ctx, P.steel, tip[0] - 4, tip[1] - 4, 9, 9);
    R(ctx, P.deep, tip[0] - 1, tip[1] - 2, 5, 5); // jaw gap
    R(ctx, P.accent, tip[0] - 4, tip[1] + 4, 9, 1);
  }
}

function drawCloak(ctx: Ctx, P: Pal, cx: number, top: number, base: number, tw: number, phase: number): void {
  for (let y = top; y < base - 1; y++) {
    const t = (y - top) / Math.max(1, base - top);
    const half = tw / 2 + 2 + t * 9;
    const sway = Math.round(Math.sin(phase * 1.3 + t * 3) * 2 * t) - Math.round(t * 3);
    const x0 = Math.round(cx - half + sway);
    const w = Math.round(half * 2);
    R(ctx, P.deep, x0, y, w, 1);
    R(ctx, P.dark, x0 + 2, y, w - 5, 1);
    R(ctx, P.armor, x0 + w - 4, y, 3, 1); // lit right edge
  }
  // scalloped hem
  for (let k = 0; k < 6; k++) R(ctx, P.accent, Math.round(cx - 14 + k * 5), base - 3 - (k % 2), 3, 1);
}

function drawToolbox(ctx: Ctx, P: Pal, x: number, y: number, phase: number): void {
  R(ctx, P.deep, x - 1, y - 1, 13, 18);
  R(ctx, P.dark, x, y, 11, 16);
  R(ctx, P.accent, x, y, 11, 3); // lid
  R(ctx, P.steel, x + 4, y - 3, 3, 3); // handle
  R(ctx, P.deep, x + 1, y + 6, 9, 1);
  R(ctx, P.steel, x + 3, y + 8, 5, 4);
  R(ctx, P.glow, x + 5, y + 9, 1, 2);
  // wrench handle sticking out of the top
  limb(ctx, P.steelDark, x + 9, y - 1, x + 12, y - 9, 2);
  R(ctx, P.steel, x + 10, y - 12, 5, 4);
  R(ctx, P.deep, x + 12, y - 11, 2, 2);
  if ((phase & 1) === 0) R(ctx, P.glow, x + 1, y + 1, 1, 1);
}

function drawClaw(ctx: Ctx, P: Pal, shoulder: V2, hand: V2): void {
  // grappling arm: cable-wrapped forearm ending in a three-prong claw
  limb(ctx, P.steelDark, shoulder[0], shoulder[1], hand[0], hand[1], 4);
  R(ctx, P.steel, hand[0] - 3, hand[1] - 2, 7, 5);
  R(ctx, P.accent, hand[0] - 3, hand[1] - 2, 7, 1);
  for (const dx of [-3, 0, 3]) limb(ctx, '#e0e6f4', hand[0] + dx, hand[1] + 3, hand[0] + dx + Math.sign(dx), hand[1] + 8, 1);
}

/** Flame gauntlet: armoured fist with glowing knuckles and a licking flame crest. */
function drawGauntlet(ctx: Ctx, P: Pal, hand: V2, phase: number, back: boolean): void {
  const [hx, hy] = hand;
  R(ctx, P.deep, hx - 7, hy - 7, 15, 14);
  R(ctx, back ? P.dark : P.armor, hx - 6, hy - 7, 13, 12);
  R(ctx, P.light, hx - 6, hy - 7, 13, 2);
  for (let k = 0; k < 3; k++) R(ctx, P.dark, hx - 4 + k * 4, hy - 2, 1, 6); // knuckle lines
  R(ctx, P.accent, hx - 6, hy + 3, 13, 2);
  R(ctx, P.glow, hx - 6 + (phase & 1), hy + 3, 3, 1);
  // flame crest on the back of the fist
  R(ctx, P.accent, hx - 4, hy - 10, 3, 4);
  R(ctx, P.accent, hx + 1, hy - 12 + (phase & 1), 3, 6);
  R(ctx, P.glow, hx - 3, hy - 9, 1, 2);
  R(ctx, P.glow, hx + 2, hy - 10, 1, 3);
}

function drawScarf(ctx: Ctx, P: Pal, nx: number, ny: number, pose: Pose, phase: number): void {
  // flows backward; streams level when running, trails up when airborne, droops when standing
  const flow = pose.lean > 2 ? 0 : pose.frontHand[1] < -8 ? -0.55 : 0.45;
  for (let i = 0; i < 16; i++) {
    const wave = Math.sin(phase * 1.2 + i * 0.55) * (1 + i * 0.12);
    const x = nx - 3 - i * 1.7;
    const y = ny + i * flow * 1.4 + wave;
    R(ctx, i % 5 === 4 ? P.light : P.accent, x, y, 3, 3);
    if (i > 2) R(ctx, P.deep, x, y + 3, 3, 1);
  }
  R(ctx, P.accent, nx - 2, ny - 1, 6, 4); // knot
}

function drawHead(ctx: Ctx, look: PlaceholderLook, P: Pal, hx: number, top: number, hs: number): void {
  switch (look.build.helmet) {
    case 'visor':
      R(ctx, P.deep, hx - 1, top + 2, hs + 2, hs - 1);
      R(ctx, P.armor, hx, top, hs, hs - 1); // shell
      R(ctx, P.light, hx + 1, top, hs - 2, 2);
      R(ctx, P.dark, hx + hs / 2 - 3, top - 3, 6, 4); // crest
      R(ctx, P.light, hx + hs / 2 - 2, top - 3, 4, 1);
      R(ctx, P.dark, hx, top + 2, 4, hs - 4); // rear shade
      R(ctx, P.deep, hx + 6, top + 6, hs - 5, 5); // visor recess
      R(ctx, P.accent, hx + 7, top + 7, hs - 7, 3);
      R(ctx, P.glow, hx + 9, top + 8, hs - 11, 1);
      R(ctx, P.dark, hx + 5, top + hs - 4, hs - 4, 4); // chin guard
      for (let k = 0; k < 3; k++) R(ctx, P.deep, hx + 1, top + 4 + k * 3, 3, 1); // vents
      break;
    case 'hood':
      R(ctx, P.dark, hx - 2, top - 1, hs + 4, hs + 2);
      R(ctx, P.deep, hx - 2, top + hs - 1, hs + 4, 1);
      R(ctx, P.skin, hx + hs / 2, top + 4, hs / 2, hs - 6);
      R(ctx, P.accent, hx + hs / 2 + 2, top + 6, 3, 2);
      break;
    case 'pointed':
      R(ctx, P.armor, hx, top + 2, hs, hs - 2);
      R(ctx, P.armor, hx + 3, top - 7, hs - 6, 9);
      R(ctx, P.light, hx + 3, top - 7, hs - 6, 2);
      R(ctx, P.skin, hx + hs / 2, top + 6, hs / 2, hs - 8);
      R(ctx, P.accent, hx + hs / 2 + 2, top + 8, 3, 2);
      break;
    case 'band':
      R(ctx, P.skin, hx, top + 1, hs, hs - 1);
      R(ctx, P.deep, hx, top - 1, hs, 4); // hair base
      for (let k = 0; k < 4; k++) {
        R(ctx, P.accent, hx + 1 + k * 3, top - 6 - (k % 2) * 3, 3, 7); // flame-spike hair
        R(ctx, P.glow, hx + 2 + k * 3, top - 5 - (k % 2) * 3, 1, 4);
      }
      R(ctx, P.light, hx, top + 3, hs, 3); // headband
      R(ctx, P.accent, hx, top + 4, hs, 1);
      R(ctx, P.accent, hx - 5, top + 4, 6, 2); // band tail
      R(ctx, P.deep, hx + hs - 5, top + 7, 3, 2); // eye
      R(ctx, P.dark, hx, top + 8, 4, hs - 9); // rear shade
      break;
    case 'dome':
      R(ctx, P.armor, hx, top, hs, hs);
      R(ctx, P.light, hx + 1, top, hs - 2, 2);
      R(ctx, P.skin, hx + 3, top + 4, hs - 6, hs - 8);
      R(ctx, P.accent, hx + hs - 6, top + 6, 3, 3);
      break;
  }
}

function drawLying(ctx: Ctx, cx: number, base: number, P: Pal, legH: number, torsoH: number, hs: number): void {
  const len = legH + torsoH;
  const x0 = cx - len / 2;
  R(ctx, P.deep, x0 + hs, base - 11, len - 4, 11);
  R(ctx, P.armor, x0 + hs + 2, base - 15, len - 12, 10);
  R(ctx, P.light, x0 + hs + 2, base - 15, len - 12, 2);
  R(ctx, P.accent, x0 + hs + 8, base - 13, 8, 5);
  R(ctx, P.glow, x0 + hs + 10, base - 11, 4, 2);
  R(ctx, P.dark, x0 + len - 4, base - 9, 10, 8); // boots
  R(ctx, P.armor, x0 - 4, base - 15, hs, hs - 2); // head
  R(ctx, P.accent, x0 - 4 + 2, base - 9, 7, 3);
  R(ctx, P.steel, x0 + hs - 6, base - 6, 12, 5); // fist
}

/** 1px passes: rim light on top edges, under-shade on bottom edges, then outline. */
function finish(ctx: Ctx, size: number, outlineColor: string): void {
  const img = ctx.getImageData(0, 0, size, size);
  const src = new Uint8ClampedArray(img.data);
  const A = (x: number, y: number): number => (x < 0 || y < 0 || x >= size || y >= size ? 0 : src[(y * size + x) * 4 + 3]);
  const [or, og, ob] = rgb(outlineColor) as unknown as [number, number, number];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (src[i + 3] > 0) {
        const k = !A(x, y - 1) ? 1.18 : !A(x, y + 1) ? 0.78 : 1;
        if (k !== 1) {
          img.data[i] = Math.min(255, src[i] * k);
          img.data[i + 1] = Math.min(255, src[i + 1] * k);
          img.data[i + 2] = Math.min(255, src[i + 2] * k);
        }
      } else if (A(x - 1, y) || A(x + 1, y) || A(x, y - 1) || A(x, y + 1)) {
        img.data[i] = or;
        img.data[i + 1] = og;
        img.data[i + 2] = ob;
        img.data[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function fighterTextureKey(id: string): string {
  return `fighter:${id}`;
}
/** Multiplier for UI that was laid out for 64px frames (portraits, menus). */
export function uiTexK(data: CharacterData): number {
  return (0.4 * data.sprite.pixelScale) / 0.29; // equal world size on screen, whatever the frame size
}
/** Crop rectangle of a fighter portrait (the head and shoulders of a 64px frame, scaled to the real frame size). */
export function portraitCrop(data: CharacterData): [number, number, number, number] {
  const f = data.sprite.frameSize;
  const pr = data.sprite.portrait;
  if (pr) return [pr[0], pr[1], pr[2], pr[2]];
  // hero art: head and upper body; a wider frame (room for a staff or anchor) keeps the body centred, so shift the crop with it
  const extra = ((data.sprite.frameWidth ?? f) - f) / 2;
  if (f >= 160) return [14 * (f / 160) + extra, 36 * (f / 160), 96 * (f / 160), 96 * (f / 160)];
  const k = f / 64;
  return [6 * k, 0, 40 * k, 40 * k];
}
/** Scale that makes a portrait crop fill a 40-unit well. */
export function portraitK(data: CharacterData): number {
  return 40 / portraitCrop(data)[2];
}

/** Texture / animation id of a fighter in a palette (palette 0 is the plain id). */
export function skinKey(id: string, palette = 0): string {
  return palette > 0 ? `${id}~${palette}` : id;
}

/** The character data of a fighter in an alternate palette (its own id, so its sheet and animations get their own keys). */
function paletteData(data: CharacterData, palette: number): CharacterData | null {
  const alt = palette > 0 ? ALT_LOOKS[data.id]?.[palette - 1] : undefined;
  if (!alt) return null;
  return { ...data, id: skinKey(data.id, palette), sprite: { ...data.sprite, sheetUrl: undefined, placeholder: { ...data.sprite.placeholder, armor: alt.armor, armorDark: alt.armorDark, accent: alt.accent, outfit: alt.outfit ?? 0 } } };
}

/** Outfit sheets built in the background (requestPalette), waiting to be turned into textures by ensurePalette. */
const readyOutfits = new Map<string, PackedSheet>();
/** Outfit builds in flight, by skin id (each resolves to the sheet, or null if it failed). */
const buildingOutfits = new Map<string, Promise<PackedSheet | null>>();
/** Bumped by releasePalettes: a background build that started before a release is stale and its result is dropped. */
let outfitGeneration = 0;

/** Start (or join) the background build of an outfit sheet. */
function outfitBuild(alt: CharacterData): Promise<PackedSheet | null> {
  const inFlight = buildingOutfits.get(alt.id);
  if (inFlight) return inFlight;
  const gen = outfitGeneration;
  const p = buildSheetPixels(sheetSpec(alt))
    .then((px): PackedSheet | null => {
      if (gen === outfitGeneration) {
        readyOutfits.set(alt.id, px);
        // keep only a few unclaimed sheets around (each is several MB): drop the oldest
        while (readyOutfits.size > 4) readyOutfits.delete(readyOutfits.keys().next().value!);
      }
      return px;
    })
    .catch((err: unknown) => {
      // not fatal: ensurePalette builds the sheet inline when it is needed
      console.warn(`[palette] background build of ${alt.id} failed:`, err);
      return null;
    })
    .finally(() => {
      if (buildingOutfits.get(alt.id) === p) buildingOutfits.delete(alt.id);
    });
  buildingOutfits.set(alt.id, p);
  return p;
}

/** Start building an alternate palette's sheet off the main thread, so ensurePalette is instant when it is needed. */
export function requestPalette(scene: Phaser.Scene, data: CharacterData, palette: number): void {
  const alt = paletteData(data, palette);
  if (!alt || scene.textures.exists(fighterTextureKey(alt.id)) || readyOutfits.has(alt.id)) return;
  void outfitBuild(alt);
}

/** A fighter in a palette, as passed to ensurePalettesReady / palettesReady. */
export interface PaletteWant {
  data: CharacterData;
  palette: number;
}

/** True when every listed fighter / palette can be shown without building anything (see ensurePalettesReady). */
export function palettesReady(scene: Phaser.Scene, wants: readonly PaletteWant[]): boolean {
  return wants.every((w) => scene.textures.exists(fighterTextureKey(w.data.id)) && paletteReady(scene, w.data, w.palette));
}

/**
 * Make every listed fighter's sheet in its palette ready without blocking the main thread: missing outfits (and base
 * sheets) are built on the art workers, or come from the persistent cache, and are registered as textures as they arrive.
 * Resolves with each entry's skin id (for fighterTextureKey / fighterAnimKey), in order, once all are registered; after
 * that ensurePalette is instant for them. Call it before a scene that needs the sheets (match start), e.g.
 * `const skins = await ensurePalettesReady(this, fighters.map((f, i) => ({ data: f.data, palette: palettes[i] })))`.
 */
export async function ensurePalettesReady(scene: Phaser.Scene, wants: readonly PaletteWant[]): Promise<string[]> {
  await ensureFightersReady(
    scene,
    wants.map((w) => w.data),
  );
  await Promise.all(
    wants.map(async (w) => {
      const alt = paletteData(w.data, w.palette);
      if (!alt || scene.textures.exists(fighterTextureKey(alt.id)) || readyOutfits.has(alt.id)) return;
      const px = await outfitBuild(alt);
      // registered straight away (not left in readyOutfits, which only keeps a few unclaimed sheets)
      if (px && !scene.textures.exists(fighterTextureKey(alt.id))) {
        readyOutfits.delete(alt.id);
        registerPixels(scene, alt, px);
      }
    }),
  );
  // anything still missing (a build that failed even inline) is attempted once more here, synchronously
  return wants.map((w) => ensurePalette(scene, w.data, w.palette));
}

/** Base-sheet builds in flight (fighters left out of boot, e.g. the boss), by fighter id. */
const buildingBase = new Map<string, Promise<void>>();

/**
 * Make sure each fighter's own (palette 0) sheet exists, building any that are missing off the main thread (or loading
 * them from the persistent cache). Boot starts the roster in the background (the title does not wait for it) and the boss
 * after it; anything that needs a sheet awaits this first. `prio` (SheetPriority) orders the workers' queue: the default,
 * `now`, is for someone waiting, and also moves a sheet already queued at a lower priority up.
 */
export function ensureFightersReady(scene: Phaser.Scene, datas: readonly CharacterData[], prio: number = SheetPriority.now): Promise<void> {
  const tm = scene.textures; // game-wide: outlives the scene that asked
  const anims = scene.anims;
  const target = { textures: tm, anims } as Phaser.Scene;
  return Promise.all(
    datas.map((data) => {
      if (tm.exists(fighterTextureKey(data.id))) return undefined;
      let p = buildingBase.get(data.id);
      // already on its way: needed sooner now? (a screen waiting for a sheet the boot build has queued in the background)
      if (p && hasHeroArt(data.sprite.placeholder)) raiseSheetPriority(sheetSpec(data), prio);
      if (!p) {
        p = (async () => {
          try {
            if (data.sprite.sheetUrl) return; // loaded by the boot preloader
            if (!hasHeroArt(data.sprite.placeholder)) buildPlaceholderSheet(target, data);
            else {
              const px = await buildSheetPixels(sheetSpec(data), prio);
              if (!tm.exists(fighterTextureKey(data.id))) registerPixels(target, data, px);
            }
          } catch (err) {
            console.error(`[fighters] could not build ${data.id}'s sheet:`, err);
          } finally {
            buildingBase.delete(data.id);
          }
        })();
        buildingBase.set(data.id, p);
      }
      return p;
    }),
  ).then(() => undefined);
}

/**
 * Free the sheets of alternate outfits that are no longer needed (each is several MB): every outfit texture and its
 * animations, except the skins listed in `keep` (e.g. the outfits the players picked).
 */
export function releasePalettes(scene: Phaser.Scene, keep: Iterable<string>): void {
  const kept = new Set(keep);
  const dropped: string[] = [];
  for (const key of scene.textures.getTextureKeys()) {
    // outfits only ('brick~2'): not the boss's phase-2 sheet ('overseer~rage', owned by its match) or a mech suit
    if (!key.startsWith('fighter:') || !/~\d+$/.test(key)) continue;
    const skin = key.slice('fighter:'.length);
    if (!kept.has(skin)) dropped.push(skin);
  }
  // animations first, then textures (see releaseSheet)
  removeAnims(
    scene.anims,
    dropped.map((d) => `${d}:`),
  );
  for (const skin of dropped) scene.textures.remove(fighterTextureKey(skin));
  readyOutfits.clear();
  // builds still in flight belong to the old generation: drop their results and let them be requested again
  outfitGeneration++;
  buildingOutfits.clear();
}

/** True when ensurePalette can return without building a sheet on the main thread. */
export function paletteReady(scene: Phaser.Scene, data: CharacterData, palette: number): boolean {
  const key = skinKey(data.id, palette);
  return palette === 0 || !ALT_LOOKS[data.id]?.[palette - 1] || scene.textures.exists(fighterTextureKey(key)) || readyOutfits.has(key);
}

/**
 * Build (once) the sheet for a fighter in an alternate palette and return its id for fighterTextureKey / fighterAnimKey.
 * Instant when the sheet is already registered or was built in the background (requestPalette / ensurePalettesReady);
 * otherwise it renders on the main thread as a last resort, which stalls for seconds: await ensurePalettesReady first.
 */
export function ensurePalette(scene: Phaser.Scene, data: CharacterData, palette: number): string {
  const alt = paletteData(data, palette);
  if (!alt) {
    // the base sheet of a fighter boot deferred (the boss), needed before its background build landed
    if (!data.sprite.sheetUrl && !scene.textures.exists(fighterTextureKey(data.id))) {
      console.warn(`[fighters] ${data.id}'s sheet was not ready: building it on the main thread (await ensureFightersReady first)`);
      buildPlaceholderSheet(scene, data);
    }
    return data.id;
  }
  if (scene.textures.exists(fighterTextureKey(alt.id))) return alt.id;
  const px = readyOutfits.get(alt.id);
  readyOutfits.delete(alt.id);
  if (px) registerPixels(scene, alt, px);
  else {
    console.warn(`[palette] ${alt.id} was not ready: building it on the main thread (await ensurePalettesReady first)`);
    buildPlaceholderSheet(scene, alt);
  }
  return alt.id;
}

/** A packed sheet drawn onto a canvas (the upload source: the same 2D-canvas path every sheet has always taken to the GPU). */
function sheetCanvas(px: PackedSheet): HTMLCanvasElement | null {
  const sheet = document.createElement('canvas');
  sheet.width = px.width;
  sheet.height = px.height;
  const g = context2d(sheet);
  if (!g) return null;
  g.putImageData(new ImageData(px.data as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0);
  return sheet;
}

/**
 * A packed sheet bigger than the GPU's largest texture: cut into tiles that each fit, every frame wholly inside one tile,
 * as one multi-source texture (the frames point into their tile), so nothing is scaled down. Tiles start at a frame's
 * corner and may overlap. Null when a single frame is bigger than the limit (nothing to cut it into).
 */
function registerTiled(scene: Phaser.Scene, key: string, px: PackedSheet, max: number): Phaser.Textures.Texture | null {
  const F = px.frames;
  const cells = F.length / 6;
  for (let c = 0; c < cells; c++) if (F[c * 6 + 2] > max || F[c * 6 + 3] > max) return null;
  const order = Array.from({ length: cells }, (_, c) => c).sort((a, b) => F[a * 6 + 1] - F[b * 6 + 1] || F[a * 6] - F[b * 6]);
  const tiles: { x: number; y: number; w: number; h: number }[] = [];
  const tileOf = new Int32Array(cells);
  for (const c of order) {
    const [x, y, w, h] = F.subarray(c * 6, c * 6 + 4);
    let t = tiles.findIndex((T) => x >= T.x && y >= T.y && x + w <= T.x + T.w && y + h <= T.y + T.h);
    if (t < 0) {
      t = tiles.length;
      tiles.push({ x, y, w: Math.min(max, px.width - x), h: Math.min(max, px.height - y) });
    }
    tileOf[c] = t;
  }
  const whole = new ImageData(px.data as Uint8ClampedArray<ArrayBuffer>, px.width, px.height);
  const canvases: HTMLCanvasElement[] = [];
  for (const T of tiles) {
    const c = document.createElement('canvas');
    c.width = T.w;
    c.height = T.h;
    const g = context2d(c);
    if (!g) return null;
    g.putImageData(whole, -T.x, -T.y, T.x, T.y, T.w, T.h);
    canvases.push(c);
  }
  const tex = scene.textures.create(key, canvases as unknown as HTMLImageElement[]);
  if (!tex) return null;
  for (let c = 0; c < cells; c++) {
    const o = c * 6;
    const T = tiles[tileOf[c]];
    tex.add(c, tileOf[c], F[o] - T.x, F[o + 1] - T.y, F[o + 2], F[o + 3])!.setTrim(px.cellW, px.cellH, F[o + 4], F[o + 5], F[o + 2], F[o + 3]);
  }
  return tex;
}

export function registerPixels(scene: Phaser.Scene, data: CharacterData, px: PackedSheet): void {
  const t0 = performance.now();
  try {
    registerSheetPixels(scene, data, px);
  } finally {
    // the main-thread upload of a sheet, for diagnostics (tests/e2e/smoke.mjs prints `art:*` measures)
    try {
      performance.measure(`art:register:${data.id}`, { start: t0 });
    } catch {
      /* diagnostics only */
    }
  }
}

function registerSheetPixels(scene: Phaser.Scene, data: CharacterData, px: PackedSheet): void {
  const key = fighterTextureKey(data.id);
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const max = maxTextureSize(scene.textures);
  if (px.width > max || px.height > max) {
    // a small GPU: split the sheet rather than lose it (the frames are the same pixels, just spread over several textures)
    console.warn(`[sheets] ${data.id}: ${px.width}x${px.height} sheet exceeds this GPU's ${max}px texture limit; splitting it`);
    if (registerTiled(scene, key, px, max)) {
      registerAnimations(scene, data);
      return;
    }
    console.error(`[sheets] ${data.id}: could not split the sheet for this GPU; it will not draw correctly`);
  }
  const spec = sheetSpec(data);
  const canvas = sheetCanvas(px);
  if (!canvas) throw new Error(`no canvas memory for ${data.id}'s ${px.width}x${px.height} sheet`);
  const tex = addCanvasTexture(scene, key, canvas, async () => sheetCanvas(await buildSheetPixels(spec)))!;
  const F = px.frames;
  for (let cell = 0; cell * 6 < F.length; cell++) {
    const o = cell * 6;
    tex.add(cell, 0, F[o], F[o + 1], F[o + 2], F[o + 3])!.setTrim(px.cellW, px.cellH, F[o + 4], F[o + 5], F[o + 2], F[o + 3]);
  }
  registerAnimations(scene, data);
}

/**
 * Free one generated sheet (an outfit, the mech suit, the boss's phase-2 sheet) and its animations. The animations go first,
 * while the texture still exists: a sprite still playing one is parked on a valid frame instead of one whose texture is gone.
 */
export function releaseSheet(scene: { textures: Phaser.Textures.TextureManager; anims: Phaser.Animations.AnimationManager }, id: string): void {
  removeAnims(scene.anims, [`${id}:`]);
  const key = fighterTextureKey(id);
  if (scene.textures.exists(key)) scene.textures.remove(key);
}

/** Remove every animation whose key starts with one of `prefixes` (one pass over the keys, no anims.toJSON()). */
function removeAnims(anims: Phaser.Animations.AnimationManager, prefixes: readonly string[]): void {
  if (!prefixes.length) return;
  const all = (anims as unknown as { anims: Phaser.Structs.Map<string, Phaser.Animations.Animation> }).anims.keys();
  for (const k of all) if (prefixes.some((d) => k.startsWith(d))) anims.remove(k);
}

export function fighterAnimKey(id: string, anim: string): string {
  return `${id}:${anim}`;
}

/** Build the sprite sheet + animations for a character from its placeholder look. */
export function buildPlaceholderSheet(scene: Phaser.Scene, data: CharacterData): void {
  if (hasHeroArt(data.sprite.placeholder)) {
    const t0 = performance.now();
    const px = packedHeroSheet(sheetSpec(data));
    try {
      // a whole sheet drawn on the main thread (the last resort), for diagnostics (tests/e2e/smoke.mjs)
      performance.measure(`art:mainthread:${data.id}`, { start: t0 });
    } catch {
      /* diagnostics only */
    }
    registerPixels(scene, data, px);
    return;
  }
  const { sprite } = data;
  const size = sprite.frameSize;
  const fw = sprite.frameWidth ?? size;
  const L = sheetLayout(data);
  const base = 64; // the poses are authored on a 64px grid; bigger frames are upscaled and then detailed at full resolution
  const ss = size / base;
  const sheet = document.createElement('canvas');
  sheet.width = L.cols * fw;
  sheet.height = L.rows * size;
  const sctx = context2dOrBlank(sheet);
  sctx.imageSmoothingEnabled = false;

  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = base;
  const tctx = context2dOrBlank(tmp, { willReadFrequently: true });
  const hero = hasHeroArt(sprite.placeholder);
  // the 64px template is upscaled 2x and detailed at 128px; frames may be larger (hero art), so it is placed bottom-centre
  const legacyS = base * 2;
  const hi = document.createElement('canvas');
  hi.width = hero ? fw : legacyS;
  hi.height = hero ? size : legacyS;
  const hctx = context2dOrBlank(hi, { willReadFrequently: true });
  hctx.imageSmoothingEnabled = false;
  const offX = Math.round((fw - legacyS) / 2 + (5 * (size / 64) - 10));
  const offY = size - legacyS - (size - 4 - (legacyS - 2));

  setMovePoses(Object.values(data.moves).flatMap((m) => (m.pose ? [{ anim: m.anim, pose: m.pose }] : [])));
  L.names.forEach((name) => {
    const def = sprite.animations[name];
    for (let f = 0; f < def.frames; f++) {
      const cell = L.start[name] + f;
      const pose = poseFor(name, f, def.frames);
      const dx = (cell % L.cols) * fw;
      const dy = Math.floor(cell / L.cols) * size;
      tctx.clearRect(0, 0, base, base);
      const anchors = drawFighterFrame(tctx, base, sprite.placeholder, pose, f);
      if (ss === 1) {
        finish(tctx, base, sprite.placeholder.outline);
        sctx.drawImage(tmp, dx, dy);
      } else {
        hctx.clearRect(0, 0, legacyS, legacyS);
        hctx.drawImage(tmp, 0, 0, legacyS, legacyS);
        detailPass(hctx, legacyS, legacyS, 2, sprite.placeholder, anchors, f);
        sctx.drawImage(hi, dx + offX, dy + offY);
      }
    }
  });

  registerSheet(scene, data, sheet);
}

function registerSheet(scene: Phaser.Scene, data: CharacterData, sheet: HTMLCanvasElement): void {
  const key = fighterTextureKey(data.id);
  const size = data.sprite.frameSize;
  const fw = data.sprite.frameWidth ?? size;
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = addCanvasTexture(scene, key, sheet)!;
  const L = sheetLayout(data);
  for (let cell = 0; cell < L.total; cell++) tex.add(cell, 0, (cell % L.cols) * fw, Math.floor(cell / L.cols) * size, fw, size);
  registerAnimations(scene, data);
}

/** Works for both generated and loaded sheets. */
export function registerAnimations(scene: Phaser.Scene, data: CharacterData): void {
  const key = fighterTextureKey(data.id);
  const L = sheetLayout(data);
  L.names.forEach((name) => {
    const def = data.sprite.animations[name];
    const animKey = fighterAnimKey(data.id, name);
    if (scene.anims.exists(animKey)) scene.anims.remove(animKey);
    scene.anims.create({
      key: animKey,
      // flowing attack rows store their extra beats after the six classic slots: played as an animation (menu demos) they
      // run in the order the move shows them
      frames: (name.startsWith('mv_') && def.frames >= FLOW_FRAMES ? flowOrder(def.frames) : Array.from({ length: def.frames }, (_, c) => c)).map((c) => ({ key, frame: L.start[name] + c })),
      frameRate: def.fps,
      repeat: def.loop ? -1 : 0,
    });
  });
}
