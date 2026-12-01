import Phaser from 'phaser';
import { settings } from '../settings';
import { fastShapes } from './fastShapes';
import type { KoStyle } from './koStyle';

/** What the KO variant needs to draw the fighter: the sprite's current texture and frame (screen-space copy; the sim is never touched). */
export interface KoLook {
  key: string;
  frame: string | number;
  flipX: boolean;
}

interface Ko {
  kind: Exclude<KoStyle, 'blast'>;
  x: number;
  y: number;
  color: number;
  t: number;
  img: Phaser.GameObjects.Image;
  /** Sprite height in screen px at scale 1 (so sizes follow the screen, not the camera zoom). */
  baseH: number;
  /** Seeded rolls: crack angles / sparkle phase. */
  rolls: number[];
  dir: number;
  /** Where the screen KO's flash came from this frame (cleared each update). */
  played: boolean;
}

const STAR_FLY = 0.95;
const STAR_LIFE = 2.6;
const SCREEN_SLAM = 0.14;
const SCREEN_HOLD = 0.75;
const SCREEN_LIFE = 1.9;

/** Small seeded generator: presentation only, but deterministic for a given seed (no Math.random). */
function rolls(seed: number, n: number): number[] {
  let s = seed >>> 0 || 1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    s ^= s >>> 13;
    out.push((s & 0xffff) / 0x10000);
  }
  return out;
}

function lift(c: number, k: number): number {
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  return (Math.round(r + (255 - r) * k) << 16) | (Math.round(g + (255 - g) * k) << 8) | Math.round(b + (255 - b) * k);
}

const ease = (k: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);

/**
 * Two KO variants for the top blast zone, drawn in screen space (so they read at any camera zoom):
 *  - STAR: the fighter tumbles away into the background, shrinking and spinning, and ends as a twinkling star.
 *  - SCREEN: the fighter slams flat against the camera glass (big, facing us, a small crack), holds, then slides down out of view.
 * REDUCE FLASHES: no white flash and no fast pulsing (a soft tint instead). REDUCE MOTION never gets here (koStyle returns 'blast').
 */
export class KoStarScreen {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly kos: Ko[] = [];

  constructor(private readonly scene: Phaser.Scene, private readonly layer: Phaser.GameObjects.Layer) {
    this.g = fastShapes(scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD));
    layer.add(this.g);
  }

  /** `sx`: the KO's screen x (any value, kept on screen). */
  add(kind: Exclude<KoStyle, 'blast'>, sx: number, w: number, h: number, color: number, look: KoLook, seed: number): void {
    const size = Math.min(w, h);
    const x = Math.min(w * 0.88, Math.max(w * 0.12, sx));
    const img = this.scene.add.image(x, 0, look.key, look.frame as string).setFlipX(look.flipX).setVisible(false);
    this.layer.add(img);
    const baseH = Math.max(1, img.height);
    const r = rolls(seed, 16);
    this.kos.push({ kind, x, y: kind === 'star' ? h * 0.06 : h * 0.34, color, t: 0, img, baseH, rolls: r, dir: r[0] < 0.5 ? -1 : 1, played: false });
    // size is chosen per variant in update from `size`; keep the reference for cleanliness
    void size;
  }

  update(dt: number, w: number, h: number): void {
    const g = this.g;
    g.clear();
    const size = Math.min(w, h);
    const calm = settings.reduceFlashes;
    for (let i = this.kos.length - 1; i >= 0; i--) {
      const k = this.kos[i];
      k.t += dt;
      const life = k.kind === 'star' ? STAR_LIFE : SCREEN_LIFE;
      if (k.t >= life) {
        k.img.destroy();
        this.kos.splice(i, 1);
        continue;
      }
      if (k.kind === 'star') this.star(k, size, h, calm);
      else this.screen(k, size, w, h, calm);
    }
  }

  private star(k: Ko, size: number, h: number, calm: boolean): void {
    const g = this.g;
    const hot = lift(k.color, 0.6);
    const fly = Math.min(1, k.t / STAR_FLY);
    const e = ease(fly);
    // away and back: from the top edge to a spot up in the sky, shrinking as it goes
    const ex = k.x + k.dir * size * 0.1;
    const ey = h * 0.2;
    const px = k.x + (ex - k.x) * e;
    const py = k.y + (ey - k.y) * e;
    const start = (size * 0.2) / k.baseH;
    const end = (size * 0.012) / k.baseH;
    const sc = start + (end - start) * Math.pow(fly, 0.6);
    if (k.t < STAR_FLY) {
      k.img.setVisible(true).setPosition(px, py).setScale(sc).setRotation(k.dir * fly * fly * Math.PI * 7).setAlpha(1 - Math.pow(fly, 4)).setTint(lift(k.color, 0.25 * fly));
      // a faint trail behind it
      for (let j = 1; j <= 5; j++) {
        const f2 = Math.max(0, fly - j * 0.05);
        const e2 = ease(f2);
        g.fillStyle(hot, 0.22 * (1 - j / 6) * (1 - fly)).fillCircle(k.x + (ex - k.x) * e2, k.y + (ey - k.y) * e2, size * 0.02 * (1 - f2 * 0.7));
      }
    } else k.img.setVisible(false);
    // the star: pops in as the fighter vanishes, twinkles, then fades out
    const st = k.t - STAR_FLY * 0.85;
    if (st <= 0) return;
    const born = ease(st / 0.25);
    const fade = st < 1.2 ? 1 : Math.max(0, 1 - (st - 1.2) / (STAR_LIFE - STAR_FLY * 0.85 - 1.2));
    const twink = calm ? 0.95 + 0.05 * Math.sin(st * 4) : 0.8 + 0.2 * Math.sin(st * 14 + k.rolls[1] * 6);
    const R = size * 0.045 * born * twink;
    const a = fade * born;
    g.fillStyle(k.color, 0.18 * a).fillCircle(ex, ey, R * 2.6);
    g.fillStyle(hot, 0.35 * a).fillCircle(ex, ey, R * 1.5);
    // five-point star
    const spin = st * 0.6 * k.dir;
    const pts: Phaser.Math.Vector2[] = [];
    for (let j = 0; j < 10; j++) {
      const rr = j % 2 ? R * 0.45 : R;
      const an = spin - Math.PI / 2 + (j * Math.PI) / 5;
      pts.push(new Phaser.Math.Vector2(ex + Math.cos(an) * rr, ey + Math.sin(an) * rr));
    }
    g.fillStyle(calm ? hot : 0xffffff, 0.9 * a).fillPoints(pts, true);
    // the sparkle: a thin four-ray cross that flares once as the star settles
    const sp = Math.sin(Math.PI * Math.min(1, Math.max(0, (st - 0.15) / 0.7)));
    if (sp > 0.01) {
      const L = size * 0.11 * sp * (calm ? 0.6 : 1);
      const wd = size * 0.006;
      g.fillStyle(hot, 0.8 * a * sp);
      g.fillTriangle(ex - L, ey, ex, ey - wd, ex, ey + wd);
      g.fillTriangle(ex + L, ey, ex, ey - wd, ex, ey + wd);
      g.fillTriangle(ex, ey - L, ex - wd, ey, ex + wd, ey);
      g.fillTriangle(ex, ey + L, ex - wd, ey, ex + wd, ey);
    }
  }

  private screen(k: Ko, size: number, w: number, h: number, calm: boolean): void {
    const g = this.g;
    const hot = lift(k.color, 0.6);
    const t = k.t;
    const slam = ease(t / SCREEN_SLAM);
    const slideT = Math.max(0, t - SCREEN_SLAM - SCREEN_HOLD) / (SCREEN_LIFE - SCREEN_SLAM - SCREEN_HOLD);
    // flat against the glass: huge, a squash as it lands, then a slow slide down with a little ooze of speed
    const target = (size * 0.62) / k.baseH;
    const sc = target * (1.7 - 0.7 * slam);
    const squash = t < SCREEN_SLAM + 0.18 ? 1 + 0.12 * Math.sin(Math.PI * Math.min(1, (t - SCREEN_SLAM) / 0.18)) * (t > SCREEN_SLAM ? 1 : 0) : 1;
    const y = k.y + h * 0.9 * Math.pow(slideT, 2.2);
    const wob = Math.sin(t * 3) * size * 0.004 * (1 - slideT);
    const fadeIn = Math.min(1, t / 0.05);
    const fadeOut = 1 - Math.max(0, (slideT - 0.75) / 0.25);
    k.img.setVisible(true).setOrigin(0.5, 0.5).setPosition(k.x + wob, y).setScale(sc * squash, sc / squash).setRotation(0).setAlpha(fadeIn * fadeOut).setTint(lift(k.color, 0.12));
    // the impact: a soft tint over the glass (never a white flash under REDUCE FLASHES) and a ring pressed into the pane
    const ix = k.x;
    const iy = k.y;
    if (t < 0.22) {
      const fk = 1 - t / 0.22;
      if (calm) g.fillStyle(k.color, 0.06 * fk).fillRect(0, 0, w, h);
      else g.fillStyle(0xffffff, 0.22 * fk * fk).fillRect(0, 0, w, h);
    }
    const ring = ease(t / 0.35);
    if (t < 0.35) {
      g.lineStyle(Math.max(1, size * 0.01 * (1 - ring)), calm ? hot : 0xffffff, 0.6 * (1 - ring));
      g.strokeCircle(ix, iy, size * (0.1 + 0.28 * ring));
    }
    // the crack: thin jagged lines out from the impact that stay on the glass until the fighter slides off, then fade
    const cr = Math.min(1, t / 0.12);
    const crackA = (1 - Math.max(0, (t - SCREEN_SLAM - SCREEN_HOLD) / (SCREEN_LIFE - SCREEN_SLAM - SCREEN_HOLD)) ) * 0.8;
    if (crackA > 0.01) {
      const arms = 7;
      for (let a = 0; a < arms; a++) {
        const ang = (a / arms) * Math.PI * 2 + k.rolls[2 + a] * 0.5;
        const len = size * (0.1 + 0.16 * k.rolls[9 + (a % 6)]) * cr;
        let px = ix;
        let py = iy;
        g.lineStyle(Math.max(1, size * 0.004), calm ? hot : 0xffffff, crackA);
        for (let s = 1; s <= 3; s++) {
          const jit = (k.rolls[(a + s) % 16] - 0.5) * 0.7;
          const nx = ix + Math.cos(ang + jit) * len * (s / 3);
          const ny = iy + Math.sin(ang + jit) * len * (s / 3);
          g.lineBetween(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      }
    }
  }
}
