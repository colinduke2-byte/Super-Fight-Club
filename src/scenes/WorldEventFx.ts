import Phaser from 'phaser';
import { announcer } from '../audio/announcer';
import { footsteps, type StepSource } from '../audio/footsteps';
import { footstepFor, hazardSounds, hazardWarnSounds, hitLayer, soundsFor } from '../audio/soundMap';
import { heldState } from '../engine/items';
import { sfx } from '../audio/sfx';
import type { Fighter } from '../engine/fighter';
import type { Match } from '../engine/match';
import { flawlessWin, koEndsMatch, styleOf } from '../audio/matchCalls';
import type { World, WorldEventType } from '../engine/world';
import { basicHitFx, color, fighterTrailColor, playRecipe, runOps, type FxContext } from '../fx/runner';
import { BASIC_KINDS, basicOf } from '../fx/basicFx';
import { hitboxActive } from '../engine/combat';
import { predictLaunch } from '../engine/physics';
import { settings } from '../settings';
import type { Effects } from '../ui/Effects';
import type { FighterView } from '../ui/FighterView';

/** What the presenter needs from the match scene (kept narrow so the scene stays small and this file is testable). */
export interface WorldEventHost {
  readonly effects: Effects;
  readonly world: World;
  views(): FighterView[];
  /** Stereo pan (-1..1) for a world x. */
  pan(x: number): number;
  /** Camera shake / push-in requests (the scene keeps the max). */
  shake(amount: number): void;
  punch(amount: number): void;
  /** Briefly run the sim at `scale` x speed for `ticks` sim ticks (kill cam / heavy-hit crunch). */
  slow(scale: number, ticks: number): void;
  rumble(f: Fighter, strong: number, weak: number, ms: number): void;
  /** KO visual (the blast from the screen edge). Presentation only: MatchRunner has already scored the KO. */
  koFx(f: Fighter, lastHitBy: number): void;
  /** Freeze the whole picture (the sim waits) for `ms` real milliseconds: a parry's hit-pause. */
  hitPause?(ms: number): void;
  /** A full-screen tint that fades out fast (`alpha` is damped by the host under REDUCE FLASHES). */
  screenFlash?(color: number, alpha: number): void;
  /** A big word popping out of a world point ("PARRY!"). */
  popup?(text: string, x: number, y: number, color: number): void;
  /** A sky flash on the backdrop (a lightning hazard striking; dimmed by the backdrop under REDUCE FLASHES). */
  skyFlash?(): void;
  /**
   * A KO that ends the match: the host may take it over (freeze, punch-in on `hitX, hitY`, desaturate) and play the KO
   * itself later through `playKo`. Returns true if it did.
   */
  finale?(f: Fighter, hitX: number, hitY: number, replay: () => void): boolean;
  /** The boss has entered its second phase (an `fx` event tagged `bossPhase2`). */
  bossPhase2?(f: Fighter): void;
  /**
   * The match's rules state (stocks, eliminations), or null where KOs are not called (training, Target Smash, Launch
   * Contest). Without it the announcer stays out of KOs.
   */
  match?(): Match | null;
}

/** KOs within this long of each other are one multi-KO call ("Double K.O.!"). */
const MULTI_KO_MS = 1200;
/** Per fighter, the least time between two grunts of one kind (ms): voices punctuate, they never chatter. */
const GRUNT_GAP = { voxAttack: 2200, voxHurt: 1600, voxKo: 0, voxTaunt: 600 } as const;
/** Damage from which a hit draws a hurt grunt. */
const HURT_DAMAGE = 14;
/** Scratch for the KO guess on a hit (predictLaunch writes the path into it). */
const LAUNCH_PATH: number[] = [];

/**
 * What a hit is made of (the hitbox's `fx`), drawn over the shared impact so a flame hit, a frost hit and a splash read apart:
 * the tint of its sparks, the shaped bits it throws (embers rise, crystals and drops fall) and, for the elements with no bits,
 * a drawn mark (a cut line, crackling arcs, wind curls, a puff of smoke).
 */
interface Element {
  spark: number;
  p?: string;
  cols?: readonly number[];
  n?: number;
  grav?: number;
  mark?: 'cut' | 'arc' | 'wind' | 'smoke';
}
const ELEMENTS: Record<string, Element> = {
  fire: { spark: 0xffa040, p: 'ember', cols: [0xff6a20, 0xffb040, 0xfff0a0], n: 5, grav: -110 },
  ice: { spark: 0xa8e6ff, p: 'crystal', cols: [0xbfeaff, 0xffffff], n: 5, grav: 220 },
  water: { spark: 0x7ad4ff, p: 'drop', cols: [0x3ab8ff, 0xe6fbff], n: 6, grav: 340 },
  crystal: { spark: 0xd8b4ff, p: 'shard', cols: [0xc898f6, 0xf0e2ff, 0x7a4ab8], n: 5, grav: 260 },
  zap: { spark: 0xa8f4ff, mark: 'arc' },
  shock: { spark: 0xa8f4ff, mark: 'arc' },
  gust: { spark: 0xf0f6ff, mark: 'wind' },
  slash: { spark: 0xfff6d8, mark: 'cut' },
  pierce: { spark: 0xfff6d8, mark: 'cut' },
  whip: { spark: 0xffd0f0, mark: 'cut' },
  meteor: { spark: 0xffc060 },
  blast: { spark: 0xffb04a, mark: 'smoke' },
  burst: { spark: 0xffd46a, mark: 'smoke' },
};

export class WorldEventFx {
  /** Where each fighter was last struck (world space; NaN = never): the game-winning KO punches in there. */
  private readonly hitX: number[] = [];
  private readonly hitY: number[] = [];
  /** Set while a KO the host held back (the game-winning one) is being played. */
  private replaying = false;

  /** Recent KO times (ms) for multi-KO calls, and each fighter's last grunt of each kind. */
  private kos: number[] = [];
  private readonly grunts = new Map<string, number>();
  private readonly steps: StepSource;

  constructor(private readonly host: WorldEventHost) {
    // footsteps follow the fighters every frame (driven from the ambience update the match already calls)
    this.steps = { fighters: host.world.fighters, stageId: host.world.stage.id, tick: () => host.world.tick, pan: (x) => host.pan(x) };
    footsteps.attach(this.steps);
    announcer.warm();
  }

  /** A fighter's grunt, if they have not made that sound too recently. */
  private grunt(name: keyof typeof GRUNT_GAP, f: Fighter, x: number, intensity = 0.85): void {
    const now = performance.now();
    const key = `${name}:${f.id}`;
    if (now - (this.grunts.get(key) ?? -1e9) < GRUNT_GAP[name]) return;
    this.grunts.set(key, now);
    sfx.play(name, intensity, this.host.pan(x), styleOf(f));
  }

  /** The announcer's KO calls: K.O. (or a multi-KO), "Last stock!", and "Perfect!" after a flawless win. */
  private callKo(f: Fighter): void {
    const m = this.host.match?.();
    if (!m || m.training) return;
    const now = performance.now();
    this.kos = this.kos.filter((t) => now - t < MULTI_KO_MS);
    this.kos.push(now);
    if (koEndsMatch(m, this.host.world.fighters, f)) {
      // GAME! follows straight away: no KO call over it, but a flawless winner gets "Perfect!" after it
      if (flawlessWin(m, this.host.world.fighters) && typeof window !== 'undefined') window.setTimeout(() => announcer.perfect(), 400);
      return;
    }
    announcer.ko(this.kos.length);
    const sc = m.scores[f.id];
    if (sc && !sc.eliminated && m.cfg.mode === 'stock' && sc.stocks === 1 && m.cfg.stocks > 1) announcer.lastStock();
  }

  /** Where fighter `id` was last hit, or null. */
  lastHit(id: number): { x: number; y: number } | null {
    const x = this.hitX[id];
    return x === undefined || Number.isNaN(x) ? null : { x, y: this.hitY[id] };
  }

  handle(type: WorldEventType, f: Fighter, x: number, y: number, mag: number, extra: number, tag?: string): void {
    const e = this.host.effects;
    if (type === 'hit') {
      this.hitX[f.id] = x;
      this.hitY[f.id] = y;
    }
    if (type === 'ko' && !this.replaying && this.host.finale) {
      // the match-ending KO: the host freezes on the finishing hit first, then plays this KO (sound, sparks, blast)
      const at = this.lastHit(f.id) ?? { x: Phaser.Math.Clamp(f.koX, this.host.world.blast.left, this.host.world.blast.right), y: f.koY };
      const replay = (): void => {
        this.replaying = true;
        try {
          this.handle(type, f, x, y, mag, extra, tag);
        } finally {
          this.replaying = false;
        }
      };
      if (this.host.finale(f, at.x, at.y, replay)) return;
    }
    if (type === 'fx' && tag === 'bossPhase2') this.host.bossPhase2?.(f);
    const cues = soundsFor(type, mag, extra, tag);
    const pan = this.host.pan(x);
    // sound flavour: swings use the mover's style, hits use the attacker's
    let style = styleOf(f);
    if (type === 'hit') style = styleOf(this.host.world.fighters[f.lastHitBy]);
    if (type === 'moveStart') {
      const kind = f.move?.kind;
      const loud = kind === 'smash' ? 0.7 : kind === 'ultimate' ? 0.8 : kind === 'aerial' || kind === 'dashAttack' ? 0.45 : kind === 'tilt' ? 0.35 : kind === 'jab' ? 0.22 : 0.4;
      sfx.play('swing', loud, pan, style);
      // a shout on the big swings (not every one: a voice that punctuates, not a voice that chatters)
      if (kind === 'ultimate' || (kind === 'smash' && Math.random() < 0.5)) this.grunt('voxAttack', f, x);
    } else {
      // projectiles from a held ray gun get their own shot
      const ray = type === 'projectile' && heldState(this.host.world, f.id).kind === 'raygun';
      for (const c of cues) sfx.play(ray && c.name === 'shoot' ? 'rayShot' : c.name, c.intensity, pan, style);
    }
    if (type === 'fx' && tag === 'taunt') this.grunt('voxTaunt', f, x, 0.8);
    if (type === 'land' && mag > 3) {
      // the floor answers a landing: the stage's surface under the generic thud
      const step = footstepFor(this.host.world.stage.id, 8, (f.stats.weight || 100) / 100);
      sfx.play(step.name, Math.min(0.9, step.intensity + 0.1), pan);
    }
    if (type === 'hit') {
      if (extra >= HURT_DAMAGE && f.state !== 'ko') this.grunt('voxHurt', f, x, Math.min(1, 0.6 + extra / 40));
      const layer = hitLayer(this.hitFxOf(f, this.host.world.fighters[f.lastHitBy]), mag, extra); // (this hit's fx: lastHitFx still names the last one)
      if (layer) sfx.play(layer.name, layer.intensity, pan);
      // (lastHitBy is -1 for a hit nobody owns: a stage hazard, a stray item)
      if (f.lastHitBy >= 0 && heldState(this.host.world, f.lastHitBy).kind === 'sword') sfx.play('swordHit', 0.8, pan);
    }
    switch (type) {
      case 'fx':
        this.moveFx(tag ?? '', f, x, y, mag);
        break;
      case 'projectile':
        // a muzzle pop in the shooter's own colour
        e.flash(x, y, 0.6, fighterTrailColor(f, this.host.world.tick));
        break;
      case 'projectileHit':
        if (mag > 0) {
          e.flash(x, y, 0.9, 0xffffff);
          e.burst(x, y, 6, 70, 0xffffff, 0.25, 2);
        }
        break;
      case 'teleport':
        this.host.views()[f.id]?.afterimage(f.tpFromX, f.tpFromY, 0x7fe8ff, 12);
        e.trail(f.tpFromX, f.tpFromY - f.h / 2, x, y - f.h / 2, 0x7fe8ff);
        e.ring(f.tpFromX, f.tpFromY - f.h / 2, 14, 0x7fe8ff, 0.25);
        e.ring(x, y - f.h / 2, 18, 0xffffff, 0.3);
        e.burst(x, y - f.h / 2, 10, 70, 0x7fe8ff, 0.3, 2);
        break;
      case 'reflect':
        e.ring(x, y, 20, 0xc080ff, 0.3);
        e.flash(x, y, 1.4, 0xe0b0ff);
        break;
      case 'deploy':
        e.dust(x, y, 5, 0);
        break;
      case 'deployableTrigger':
        e.burst(x, y, 20, 120, 0xffa040, 0.4, 3);
        e.ring(x, y, 28, 0xffd46a, 0.35);
        e.flash(x, y, 2.4, 0xffe9a8);
        this.host.shake(5);
        break;
      case 'counter': {
        // a counter: the struck body was a decoy; it bursts where it stood and the counterer strikes from behind
        const ice = f.data.fx?.slash === 'frost';
        e.flash(x, y, 2.6, 0xffffff);
        e.ring(x, y, 30, ice ? 0xbfeaff : 0xfff0c0, 0.3);
        e.burst(x, y, 24, 150, ice ? 0xbfeaff : 0xffe08a, 0.45, 3);
        this.host.shake(5);
        this.host.views()[f.id]?.afterimage(x, y + f.h / 2, ice ? 0x9fe0ff : 0xffffff, 16);
        break;
      }
      case 'blast': {
        // an explosion (grenade, missile, airstrike): white core, a fireball ring, smoke and a jolt by size
        const k = Math.min(1.5, mag / 30);
        e.flash(x, y, 2 + k, 0xfff4d0);
        e.ring(x, y, mag, 0xffb04a, 0.35);
        e.burst(x, y, Math.round(18 + mag * 0.6), 120 + mag * 2, 0xff8a2a, 0.45, 3);
        e.burst(x, y, 10, 70, 0x6a6a72, 0.9, 4);
        this.host.shake(Math.min(9, 3 + mag * 0.15));
        break;
      }
      case 'splat': {
        // a hard slam into the scenery: a crack of light, a puff of debris and a jolt that grows with the speed
        const k = Math.min(1.4, mag / 10);
        e.flash(x, y, 1.6 + k, 0xfff4dc);
        e.ring(x, y, 16 + mag * 2.5, 0xffc78a, 0.28);
        e.burst(x, y, Math.round(10 + mag * 1.5), 70 + mag * 10, 0xd8b48a, 0.4, 3);
        e.dust(x, y, 6, 0);
        this.host.shake(Math.min(10, 3 + mag * 0.8));
        break;
      }
      case 'collide': {
        // human projectile: a starburst where the bodies meet, a shockwave ring and a jolt scaled by the speed
        const k = Math.min(1.6, mag / 9);
        e.flash(x, y, 2.2 + k, 0xffffff);
        e.ring(x, y, 22 + mag * 3, 0xfff0c0, 0.32);
        e.burst(x, y, Math.round(14 + mag * 2), 90 + mag * 12, 0xffe08a, 0.45, 3);
        e.burst(x, y, 8, 60, 0xffffff, 0.3, 2);
        this.host.shake(Math.min(12, 4 + mag));
        sfx.play('boom', Math.min(1, 0.4 + mag / 20), this.host.pan(x));
        break;
      }
      case 'pillarShatter':
        // a crystal pillar bursts: purple shards, a white crack of light and a jolt (mag = -height)
        e.burst(x, y, 26, 160, 0xc898f6, 0.5, 3);
        e.burst(x, y, 10, 90, 0xf0e2ff, 0.35, 2);
        e.ring(x, y, 34, 0xe0c0ff, 0.3);
        e.flash(x, y, 2.2, 0xf0e2ff);
        this.host.shake(5);
        break;
      case 'pillarCrumble':
        // sinking back into the ground: rubble and dust at the base
        e.dust(x, y, 8, 0);
        e.burst(x, y - 4, 8, 50, 0x8a7a70, 0.45, 2);
        break;
      case 'deployableDestroyed':
        e.burst(x, y, 14, 100, 0xffd46a, 0.35, 3);
        e.flash(x, y, 1.2, 0xffffff);
        break;
      case 'status': {
        if (extra === 7) {
          // Frostbite: frost crystals cling on, more with every stack
          e.burst(x, y, 4 + (mag | 0) * 2, 40 + mag * 6, 0xbfeaff, 0.4, 2);
          e.burst(x, y, 3, 30, 0xffffff, 0.3, 2);
          break;
        }
        if (extra === 6) {
          // soaked: a couple of drops falling off
          e.shaped(x + (Math.random() - 0.5) * f.hw * 1.2, y + 2, (Math.random() - 0.5) * 10, 10, 0.5, 0x6ac8ff, 'fx-p-drop', 3, 320, 0, false);
          e.burst(x, y + 4, 2, 22, 0x6ac8ff, 0.4, 2);
          break;
        }
        if (extra === 4) {
          // soaked: a splash of spray
          e.burst(x, y, 14, 80, 0x6ac8ff, 0.4, 2);
          e.burst(x, y, 6, 50, 0xe0f6ff, 0.3, 2);
          break;
        }
        if (extra === 5) {
          // fire meets water: a puff of steam
          e.burst(x, y - 6, 12, 50, 0xe8eef6, 0.6, 3);
          break;
        }
        this.statusFx(extra | 0, f, x, y);
        break;
      }
      case 'tether':
        e.flash(x, y, 0.9, 0xffffff);
        break;
      case 'hazardWarn': {
        const hz = this.host.world.stage.hazards?.[mag | 0];
        e.burst(x, y, 8, 40, hz?.kind === 'bolt' ? 0x9fd8ff : hz?.kind === 'stalactite' ? 0xc898f6 : hz?.kind === 'avalanche' ? 0xf4f8ff : hz?.style === 'water' ? 0xbff0ff : 0xff8a30, 0.6, 2);
        for (const c of hazardWarnSounds(hz?.kind, hz?.style)) sfx.play(c.name, c.intensity, this.host.pan(x));
        break;
      }
      case 'hazardFire': {
        { const hz = this.host.world.stage.hazards?.[mag | 0]; for (const c of hazardSounds(hz?.kind, hz?.style)) sfx.play(c.name, c.intensity, this.host.pan(x)); }
        if (this.host.world.stage.hazards?.[mag | 0]?.kind === 'bolt') {
          // lightning: a white-blue strike with a crackle and a hard flash
          e.burst(x, y - 8, 36, 190, 0xbfe6ff, 0.5, 3);
          e.ring(x, y - 4, 52, 0xffffff, 0.35);
          e.flash(x, y - 30, 4, 0xe8f6ff);
          this.host.skyFlash?.();
          this.host.shake(9);
          break;
        }
        if (this.host.world.stage.hazards?.[mag | 0]?.kind === 'avalanche') {
          // the avalanche breaks loose: a roar, a long rumble and powder bursting off the slope
          e.burst(x, y - 30, 30, 140, 0xf4f8ff, 0.8, 4);
          e.dust(x, y, 12, 0);
          this.host.shake(10);
          break;
        }
        if (this.host.world.stage.hazards?.[mag | 0]?.kind === 'stalactite') {
          // the spike hits the floor and bursts into crystal shards
          e.burst(x, y - 6, 28, 160, 0xc898f6, 0.5, 3);
          e.burst(x, y - 4, 12, 90, 0xf0e2ff, 0.35, 2);
          e.dust(x, y, 8, 0);
          e.flash(x, y - 8, 2, 0xf0e2ff);
          this.host.shake(7);
          break;
        }
        if (this.host.world.stage.hazards?.[mag | 0]?.style === 'water') {
          // water spout: a burst of spray and a roar of surf
          e.burst(x, y - 20, 34, 170, 0xbff0ff, 0.6, 4);
          e.ring(x, y - 4, 44, 0x8adcf0, 0.4);
          this.host.shake(6);
          break;
        }
        e.burst(x, y - 20, 30, 160, 0xffa040, 0.6, 4);
        e.ring(x, y - 4, 40, 0xffd46a, 0.4);
        e.flash(x, y - 40, 3, 0xffe9a8);
        this.host.shake(6);
        break;
      }
      case 'cinematicStart':
        announcer.ultimate(f.data.name.replace('The ', ''));
        e.ring(x, y, 60, 0xffffff, 0.5);
        e.flash(x, y, 4, 0xffffff);
        this.host.shake(6);
        break;
      case 'cinematicHit': {
        const atk = this.host.world.cinematic?.attacker;
        if (atk?.data.fx?.cinematicHit) runOps(atk.data.fx.cinematicHit, this.fxContext(atk, x, y, mag, extra));
        // falls through to the generic impact below
        e.flash(x, y, 2 + extra * 0.1, 0xffffff);
        e.burst(x, y, 16, 120, 0xffe14a, 0.4, 3);
        this.host.shake(mag > 0 ? 12 : 5);
        if (mag > 0) {
          // the finisher: a beat of slow motion, a double shockwave and a boom under the launch
          this.host.slow(0.3, 26);
          e.ring(x, y, 110, 0xffffff, 0.8);
          e.ring(x, y, 70, atk ? parseInt(atk.data.sprite.placeholder.accent.slice(1), 16) : 0xffe14a, 0.7);
          sfx.play('boom', 1, 0);
        }
        break;
      }
      case 'cinematicEnd':
        e.ring(x, y, 80, 0xffe14a, 0.6);
        break;
      case 'meterFull':
        e.ring(x, y + f.h * 0.5, 24, 0xffd040, 0.5);
        e.burst(x, y + f.h * 0.5, 10, 60, 0xffd040, 0.4, 2);
        break;
      case 'jump':
        // push-off: a soft puff of the floor's own dust out from both feet (wall, ledge and coyote jumps start in the air)
        // a wall jump (extra 1, emitted at the body's middle) kicks off the wall it pushed from: the puff leaves the wall face
        // in the new jump direction
        if (extra === 1) e.kickDust(x - f.facing * f.hw, y, 3, f.facing);
        else if (this.onFloor(x, y)) {
          e.kickDust(x - 3, y, 2, -1);
          e.kickDust(x + 3, y, 2, 1);
        }
        break;
      case 'doubleJump':
        if (playRecipe('doubleJump', this.fxContext(f, x, y, mag))) break; // a fighter's own flap / jump burst
        e.burst(x, y - f.h / 2, 8, 40, 0x9af3ff, 0.3, 2);
        break;
      case 'land':
        // a real drop (not a step off a ledge) splashes dust out both ways, more the harder it lands
        // (heavier bodies throw more of it, from under wider feet: it matches FighterView's weight-tuned landing squash)
        if (mag > 3) {
          const heavy = Math.max(0.85, Math.min(1.3, f.data.stats.weight / 100));
          const n = 2 + Math.min(5, Math.round((mag - 3) * 0.6 * heavy));
          const off = Math.max(4, f.hw * 0.45 * f.sizeMul);
          e.kickDust(x - off, y, n, -1);
          e.kickDust(x + off, y, n, 1);
        }
        break;
      case 'landBounce':
        e.dust(x, y, 10, 0);
        e.burst(x, y, 10, 90, 0xffb02e, 0.3, 3);
        this.host.shake(3);
        break;
      case 'hit': {
        // the impact scales with the hit: a small spark, a starburst with a white flash on the victim, a ring with debris
        // thrown along the launch, and for a hit that will KO a bigger flash, a camera punch-in and lingering debris
        const dmg = extra;
        const tier = this.hitTier(f, dmg, mag);
        const atk = f.lastHitBy >= 0 ? this.host.world.fighters[f.lastHitBy] : undefined;
        this.host.rumble(f, 0.15 + dmg * 0.04 + tier * 0.1, 0.3 + dmg * 0.03, 60 + dmg * 8 + tier * 40);
        this.host.views()[f.id]?.hitFlash?.(tier);
        const hot = dmg > 12 || tier >= 2 ? 0xffffff : 0xfff3b0;
        const el = ELEMENTS[this.hitFxOf(f, atk)];
        if (tier === 0) {
          e.flash(x, y, 0.55 + Math.min(0.4, dmg * 0.06), el?.spark ?? 0xfff3b0);
          e.burst(x, y, 5 + Math.min(4, dmg), 60 + mag * 0.3, el?.spark ?? 0xffe14a, 0.22, 2);
        } else {
          // (the star always pops white-hot; an element's flash cools to its own colour instead of white)
          e.flash(x, y, (tier === 3 ? 2.6 : tier === 2 ? 1.6 : 1.05) + Math.min(1.4, dmg * 0.06), el && tier < 3 ? el.spark : hot);
          e.burst(x, y, 10 + Math.min(16, dmg) + tier * 4, 80 + mag * 0.4, dmg > 12 ? 0xffffff : (el?.spark ?? 0xffe14a), 0.3 + Math.min(0.3, dmg * 0.012), dmg > 12 ? 4 : 3);
          // a heavy hit keeps its white core; its element shows in a second, tinted ring of sparks
          if (dmg > 12 && el) e.burst(x, y, 6 + tier * 2, 60 + mag * 0.3, el.spark, 0.3, 2);
        }
        if (atk) basicHitFx(atk, e, this.host.world.tick, x, y);
        this.elementHit(el, atk, x, y, dmg, tier, Math.atan2(f.vy, f.vx));
        this.host.shake(Math.min(tier === 3 ? 11 : 9, 1 + dmg * 0.3 + mag * 0.01 + tier));
        if (tier === 3) this.host.punch(settings.reduceMotion ? 0.02 : 0.085);
        else if (dmg >= 10) this.host.punch(Math.min(0.06, dmg * 0.0035));
        this.impactLines(f, x, y, dmg, mag, tier, atk, el?.spark ?? 0xffffff);
        if (dmg >= 14 || tier === 3) this.host.slow(0.55, tier === 3 ? 10 : 7);
        break;
      }
      case 'parry':
        // a perfect shield: the whole picture stops for a beat, the screen flashes cold and PARRY! pops out of the bubble
        e.ring(x, y, mag + 10, 0xffffff, 0.3);
        e.ring(x, y, mag + 30, 0x8fe6ff, 0.45);
        e.flash(x, y, 2.4, 0xbff4ff);
        e.burst(x, y, 18, 130, 0x8fe6ff, 0.35, 2);
        e.burst(x, y, 8, 80, 0xffffff, 0.25, 2);
        this.host.views()[f.id]?.shieldRipple(1.6);
        this.host.shake(3);
        this.host.rumble(f, 0.3, 0.6, 70);
        this.host.hitPause?.(117); // 7 frames
        this.host.screenFlash?.(0x8fe6ff, 0.32);
        this.host.popup?.('PARRY!', x, y - f.h * 0.6, 0x9ff0ff);
        announcer.parry();
        sfx.play('clang', 0.7, this.host.pan(x));
        break;
      case 'burst':
        e.ring(x, y, mag, 0xffe14a, 0.4);
        e.flash(x, y, 2.5, 0xffffff);
        e.burst(x, y, 20, 150, 0xffe14a, 0.4, 3);
        this.host.shake(6);
        this.host.rumble(f, 0.6, 0.5, 120);
        break;
      case 'sdi':
        e.burst(x, y, 3, 30, 0xffffff, 0.15, 2);
        break;
      case 'footstool': {
        // a stomp: a puff under the stomper's feet and a springy ring (REDUCE MOTION: the puff alone, fewer bits)
        const calm = settings.reduceMotion;
        e.dust(x, y, calm ? 3 : 6, 0);
        if (!calm) {
          e.ring(x, y, 22, 0xfff0c0, 0.25);
          e.burst(x, y, 6, 60, 0xffe08a, 0.25, 2);
        }
        break;
      }
      case 'jabReset':
        // a body shoved up off the floor: a short thud of dust where it lay
        e.dust(x, y + (f.h / 2), settings.reduceMotion ? 2 : 4, 0);
        break;
      case 'trump':
        e.burst(x, y, 10, 70, 0xffd46a, 0.3, 3);
        e.ring(x, y, 16, 0xffffff, 0.25);
        break;
      case 'armorHit':
        e.flash(x, y, 1, 0xc070ff);
        e.burst(x, y, 10, 60, 0xc070ff, 0.3, 3);
        this.host.shake(2.5);
        break;
      case 'shieldHit':
        e.flash(x, y, 0.8, 0x8fe6ff);
        e.burst(x, y, 8, 60, 0x66d9ff, 0.25, 2);
        this.host.views()[f.id]?.shieldRipple(Math.min(1.5, 0.6 + extra * 0.05));
        break;
      case 'shieldBreak': {
        // the bubble shatters: a cold flash, a ring where it stood and glassy shards flung out and falling
        e.flash(x, y, 2.4, 0xbff4ff);
        e.ring(x, y, 34, 0x8fe6ff, 0.4);
        e.burst(x, y, 30, 160, 0x66d9ff, 0.6, 4);
        const n = Math.max(2, Math.round(10 * e.density));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
          const v = 90 + Math.random() * 70;
          e.shaped(x + Math.cos(a) * 12, y + Math.sin(a) * 14, Math.cos(a) * v, Math.sin(a) * v - 40, 0.7 + Math.random() * 0.3, i % 3 ? 0x9ff0ff : 0xffffff, 'fx-p-shard', 5, 300, 10 * (i % 2 ? 1 : -1), true, a);
        }
        this.host.shake(6);
        break;
      }
      case 'bounce':
        e.burst(x, y, 10, 70, 0xff9a4a, 0.3, 3);
        this.host.shake(2.5);
        break;
      case 'tech':
        // a clean recovery off the floor or wall: a crisp ring and glint over the burst
        e.flash(x, y, 0.9, 0xbff4ff);
        e.ring(x, y, 18, 0xffffff, 0.25);
        e.burst(x, y, 12, 80, 0x66d9ff, 0.35, 3);
        break;
      case 'ledgeGrab':
        e.burst(x, y - f.h, 6, 40, 0xffffff, 0.25, 2);
        break;
      case 'grab': {
        // the catch: a tight ring snapping shut on the victim in the grabber's colour
        const by = f.grabbedBy >= 0 ? this.host.world.fighters[f.grabbedBy] : undefined;
        const gc = by ? fighterTrailColor(by, this.host.world.tick) : 0xffee55;
        e.flash(x, y, 0.8, 0xffffff);
        e.ring(x, y, 14, gc, 0.2);
        e.burst(x, y, 8, 50, gc, 0.25, 2);
        break;
      }
      case 'throw': {
        // the release: a white pop with a ring and sparks in the thrower's colour, and the throw's element on top
        const by = f.lastHitBy >= 0 ? this.host.world.fighters[f.lastHitBy] : undefined;
        const tc = by ? fighterTrailColor(by, this.host.world.tick) : 0xffe14a;
        e.flash(x, y, 2, 0xffffff);
        e.ring(x, y, 24, tc, 0.3);
        e.burst(x, y, 10, 100, 0xffffff, 0.35, 3);
        e.burst(x, y, 8, 80, tc, 0.35, 2);
        this.elementHit(ELEMENTS[f.lastHitFx], by, x, y, extra, 1, Math.atan2(f.vy, f.vx));
        this.host.shake(4);
        break;
      }
      case 'pummel':
        e.flash(x, y, 0.5, 0xfff3b0);
        e.burst(x, y, 4, 40, 0xffee55, 0.2, 2);
        break;
      case 'trade':
        e.flash(x, y, 2, 0xff5a7a);
        e.burst(x, y, 16, 100, 0xff5a7a, 0.3, 3);
        break;
      case 'target': {
        // a target shatters: white flash, red and white shards, a bright ding (higher pitch as the course empties)
        e.flash(x, y, 2.6, 0xffffff);
        e.ring(x, y, 20, 0xff4a5a, 0.3);
        e.burst(x, y, 16, 140, 0xff3a4a, 0.5, 3);
        e.burst(x, y, 10, 110, 0xffffff, 0.4, 2);
        this.host.shake(2);
        sfx.play(mag === 0 ? 'boom' : 'ding', 0.9, this.host.pan(x));
        sfx.play('break', 0.5, this.host.pan(x));
        break;
      }
      case 'clank':
        // blades meeting: a bright spark, a ring and a metallic ring-out
        e.flash(x, y, 2.4, 0xfff6c8);
        e.ring(x, y, 16 + mag, 0xffffff, 0.25);
        e.burst(x, y, 18, 150, 0xffe08a, 0.3, 2);
        this.host.shake(3);
        sfx.play('clang', Math.min(1, 0.5 + mag / 20), this.host.pan(x));
        break;
      case 'fastFall':
        // the classic fast-fall glint
        e.flash(x, y, 0.55, 0xffffff);
        break;
      case 'dash':
        // initial dash: a kick of dust behind the feet and a soft scuff
        e.dust(x - extra * 5, y, 3, -extra);
        sfx.play('dodge', 0.22, this.host.pan(x));
        break;
      case 'dodge':
        e.dust(x, y, 4, 0);
        break;
      case 'sprint': {
        // sprint start: a puff of the floor's own dust kicked back off the feet, a speed-line streak off the back, and the
        // fighter's flavour (fx.json recipe sprintStart: Agni's flare, Rime's frost, Brick's exhaust...)
        e.kickDust(x - extra * 6, y, 7, -extra);
        const hh = f.h * f.sizeMul;
        const col = fighterTrailColor(f, this.host.world.tick);
        e.trail(x - extra * 10, y - hh * 0.55, x - extra * 46, y - hh * 0.55, col);
        if (!settings.reduceMotion) e.trail(x - extra * 6, y - hh * 0.25, x - extra * 34, y - hh * 0.25, 0xffffff);
        playRecipe('sprintStart', this.fxContext(f, x, y, extra));
        this.surfaceStep(f, x, 0.7); // (the whoosh itself is the event's cue, see soundMap)
        break;
      }
      case 'skid':
        // braking out of a sprint / a skid turn: grit thrown forward off the planted front foot
        e.kickDust(x + extra * 8, y, 4 + Math.min(4, Math.round(mag)), extra);
        playRecipe('sprintSkid', this.fxContext(f, x, y, extra));
        this.surfaceStep(f, x, 0.55);
        break;
      case 'itemSpawn':
        e.ring(x, y, 14, 0xffffff, 0.4);
        e.burst(x, y, 8, 40, 0xffe14a, 0.4, 2);
        break;
      case 'itemPickup':
        e.ring(x, y, 22, 0xffe14a, 0.4);
        e.burst(x, y, 14, 90, [0x5fe08a, 0xffd04a, 0xff6a5a, 0x3ad0e8, 0xf0e0ff, 0x5ae8ff, 0x5af0c0, 0xffd8a0, 0xffc84a][mag | 0] ?? 0xffffff, 0.5, 3);
        sfx.play('pickup', 0.8, 0);
        this.host.rumble(f, 0.2, 0.4, 80);
        break;
      case 'itemKnock':
        // an attack bats a loose item away: a spark and a clack
        e.flash(x, y, 1.2, 0xffffff);
        e.burst(x, y, 8 + Math.round(mag), 60 + mag * 8, 0xfff0b0, 0.3, 2);
        sfx.play('clang', Math.min(0.8, 0.3 + mag / 16), this.host.pan(x));
        break;
      case 'itemThrow':
        sfx.play('swing', 0.6, this.host.pan(x));
        break;
      case 'itemBoom':
        // shock burst: white flash, an expanding ring at the blast radius, cyan arcs and hot sparks
        e.flash(x, y, 3.2, 0xffffff);
        e.ring(x, y, mag, 0xa0f4ff, 0.35);
        e.ring(x, y, mag * 0.6, 0xffffff, 0.22);
        e.burst(x, y, 30, 180, 0x3ad0e8, 0.45, 3);
        e.burst(x, y, 18, 120, 0xffe08a, 0.6, 3);
        e.dust(x, y + 6, 6, 0);
        this.host.shake(7);
        sfx.play('boom', 1, this.host.pan(x));
        break;
      case 'ko': {
        const kx = Phaser.Math.Clamp(f.koX, this.host.world.blast.left, this.host.world.blast.right);
        const ky = Phaser.Math.Clamp(f.koY, this.host.world.blast.top, this.host.world.blast.bottom);
        e.flash(kx, ky, 5, 0xffffff);
        e.burst(kx, ky, 40, 220, 0xffffff, 0.7, 4);
        e.burst(kx, ky, 24, 140, 0xff5a7a, 0.9, 5);
        this.host.shake(10);
        this.host.rumble(f, 1, 0.6, 300);
        this.host.koFx(f, extra);
        this.host.slow(0.35, 40);
        this.grunt('voxKo', f, kx, 0.9);
        this.callKo(f);
        break;
      }
      default:
        break;
    }
  }

  /** 0 weak, 1 medium, 2 strong, 3 a launch that will reach a blast zone (no DI: a presentation guess, never the sim's call). */
  private hitTier(f: Fighter, dmg: number, kb: number): number {
    if (dmg >= 5 && kb >= 55 && f.state === 'hitstun' && predictLaunch(f, this.host.world, LAUNCH_PATH, 200, 8) === 'ko') return 3;
    if (dmg >= 12 || kb >= 95) return 2;
    return dmg >= 5.5 ? 1 : 0;
  }

  /**
   * Directional impact lines: sparks thrown along the victim's launch direction (longer for stronger launches), a shockwave ring
   * and angled debris for strong hits (more, and lingering, for a KO), and ground debris when the victim is standing.
   */
  private impactLines(f: Fighter, x: number, y: number, dmg: number, kb: number, tier: number, atk: Fighter | undefined, ringCol: number): void {
    const e = this.host.effects;
    const sp = Math.hypot(f.vx, f.vy);
    const ang = Math.atan2(f.vy, f.vx);
    const lines = tier === 0 ? 2 : Math.max(2, Math.min(7, Math.round(2 + dmg / 4) + tier));
    const colour = dmg > 12 ? 0xffffff : 0xfff3b0;
    for (let i = 0; i < lines; i++) {
      const a = ang + (Math.random() - 0.5) * 0.9;
      const len = (tier === 0 ? 8 : 12) + Math.random() * 10 + Math.min(28, sp * 2 + kb * 0.04);
      e.trail(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, colour);
    }
    if (tier >= 2) {
      e.ring(x, y, tier === 3 ? 34 + dmg * 1.4 : 18 + dmg * 1.2, tier === 3 ? 0xffffff : ringCol, tier === 3 ? 0.32 : 0.22);
      if (tier === 3) e.ring(x, y, 20 + dmg, atk ? fighterTrailColor(atk, this.host.world.tick) : 0xffe14a, 0.4);
      // debris flung along the launch: chunks for a strong hit, a longer-lived spray for a KO
      const tint = atk ? basicOf(atk)?.impact : undefined;
      const look = tint?.p ?? 'debris';
      const n = Math.round((tier === 3 ? 12 : 6) * e.density) || 1;
      for (let i = 0; i < n; i++) {
        const a = ang + (Math.random() - 0.5) * 0.8;
        const v = 110 + Math.random() * 120 + sp * 6;
        const cols = tint?.colors;
        const c = cols && atk ? color(cols[i % cols.length], { fx: e, shake: () => {}, f: atk, tick: this.host.world.tick }) : i % 3 ? 0xd8d0c8 : 0xffffff;
        e.shaped(x, y, Math.cos(a) * v, Math.sin(a) * v, tier === 3 ? 0.9 + Math.random() * 0.6 : 0.45, c, `fx-p-${look}`, 4, 220, 9 * (Math.random() < 0.5 ? -1 : 1), false, Math.random() * 6.3);
      }
    } else if (dmg >= 10) e.ring(x, y, 18 + dmg * 1.2, ringCol, 0.22);
    if (f.grounded && dmg >= 6) e.dust(f.x, f.y, 3 + Math.round(dmg / 4), Math.sign(f.vx));
  }

  /**
   * The `fx` of the hitbox that just landed on `f`. (The victim's lastHitFx is only written after the hit event, so it still
   * names the previous hit here: the move the hit is credited to is looked up instead: its live hitbox, else its first one with
   * an fx, else the hit of the projectile it fires.)
   */
  private hitFxOf(f: Fighter, atk: Fighter | undefined): string {
    const mv = atk?.data.moves[f.lastHitMove];
    if (!atk || !mv) return '';
    const hbs = mv.hitboxes;
    if (hbs) {
      if (atk.move === mv) for (let i = 0; i < hbs.length; i++) if (hbs[i].fx && hitboxActive(atk, mv, hbs[i])) return hbs[i].fx!;
      for (let i = 0; i < hbs.length; i++) if (hbs[i].fx) return hbs[i].fx!;
    }
    const evs = mv.events;
    if (evs) for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (ev.action === 'projectile') return atk.data.projectiles?.[ev.id]?.hit?.fx ?? '';
    }
    return '';
  }

  /**
   * The element layer of a hit (see ELEMENTS): its shaped bits, or its drawn mark. A special, throw or projectile with no element
   * bits throws a few of the attacker's own impact bits instead (the basic moves already do, through their `hit` emitters).
   */
  private elementHit(el: Element | undefined, atk: Fighter | undefined, x: number, y: number, dmg: number, tier: number, ang: number): void {
    const e = this.host.effects;
    const k = 1 + tier * 0.35 + Math.min(0.6, dmg * 0.03);
    let look = el?.p;
    let cols = el?.cols;
    let grav = el?.grav ?? 200;
    const basicMove = !!atk && atk.state === 'attack' && !!atk.move && BASIC_KINDS.has(atk.move.kind);
    if (!look && !el?.mark && atk && !basicMove) {
      const imp = basicOf(atk)?.impact;
      if (imp?.p && imp.p !== 'debris') {
        look = imp.p;
        grav = imp.p === 'ember' || imp.p === 'wisp' ? -90 : 220;
      }
    }
    if (look) {
      const n = Math.max(1, Math.round((el?.n ?? 3) * k * e.density));
      const tick = this.host.world.tick;
      for (let i = 0; i < n; i++) {
        const a = ang + (Math.random() - 0.5) * 2.4;
        const v = 50 + Math.random() * 70 + tier * 20;
        let c = 0xffffff;
        if (cols) c = cols[i % cols.length];
        else if (atk) {
          const ic = basicOf(atk)?.impact?.colors;
          c = ic && ic.length ? color(ic[i % ic.length], { fx: e, shake: () => {}, f: atk, tick }) : fighterTrailColor(atk, tick);
        }
        e.shaped(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6, Math.cos(a) * v, Math.sin(a) * v - 20, 0.4 + Math.random() * 0.25, c, `fx-p-${look}`, 4, grav, 8 * (Math.random() < 0.5 ? -1 : 1), true, Math.random() * 6.3);
      }
    }
    switch (el?.mark) {
      case 'cut': {
        // a clean cut across the hit: a long white slash with a thinner echo, crossing the launch line
        const a = ang + 1.15;
        const L = 14 + Math.min(14, dmg * 1.1) + tier * 3;
        const cx = Math.cos(a) * L;
        const cy = Math.sin(a) * L;
        e.trail(x - cx, y - cy, x + cx, y + cy, 0xffffff);
        if (tier >= 1) e.trail(x - cx * 0.7 + 3, y - cy * 0.7 - 3, x + cx * 0.7 + 3, y + cy * 0.7 - 3, el.spark);
        break;
      }
      case 'arc': {
        // crackling arcs: short jagged forks jumping off the body
        const forks = tier >= 2 ? 3 : 2;
        for (let i = 0; i < forks; i++) {
          let px = x;
          let py = y;
          let a = Math.random() * Math.PI * 2;
          for (let j = 0; j < 3; j++) {
            a += (Math.random() - 0.5) * 1.6;
            const l = 6 + Math.random() * 6;
            const nx = px + Math.cos(a) * l;
            const ny = py + Math.sin(a) * l;
            e.trail(px, py, nx, ny, j === 0 ? 0xffffff : el.spark);
            px = nx;
            py = ny;
          }
        }
        break;
      }
      case 'wind': {
        // wind curls: two short arcs swept along the launch, as chained segments
        for (let side = -1; side <= 1; side += 2) {
          let a = ang + side * 1.2;
          let px = x + Math.cos(ang + side * 1.57) * 6;
          let py = y + Math.sin(ang + side * 1.57) * 6;
          for (let j = 0; j < 3; j++) {
            a -= side * 0.55;
            const nx = px + Math.cos(a) * 8;
            const ny = py + Math.sin(a) * 8;
            e.trail(px, py, nx, ny, j === 2 ? 0xffffff : el.spark);
            px = nx;
            py = ny;
          }
        }
        break;
      }
      case 'smoke': {
        // a blast leaves a puff of smoke rolling up off the hit
        const n = Math.max(1, Math.round((2 + tier) * e.density));
        for (let i = 0; i < n; i++) e.emit(x + (Math.random() - 0.5) * 10, y + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 24, -10 - Math.random() * 14, 0.55 + Math.random() * 0.25, i % 2 ? 0x5a5662 : 0x7a7480, 7, -12, false);
        break;
      }
      default:
        break;
    }
  }

  /** A footfall on the stage's own surface (metal, stone, wood, snow...) under a sprint start or a skid. */
  private surfaceStep(f: Fighter, x: number, k: number): void {
    const c = footstepFor(this.host.world.stage.id, 8, f.data.stats.weight / 100);
    sfx.play(c.name, c.intensity * k, this.host.pan(x));
  }

  private fxContext(f: Fighter, x: number, y: number, mag: number, extra = 0): FxContext {
    return { fx: this.host.effects, shake: (n) => this.host.shake(n), punch: (n) => this.host.punch(n), f, tick: this.host.world.tick, x, y, mag, extra };
  }

  /** A platform top right under (x, y): dust belongs on a floor, not in mid-air. */
  private onFloor(x: number, y: number): boolean {
    const ps = this.host.world.stage.platforms;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (Math.abs(p.y - y) < 3 && x >= p.x - 2 && x <= p.x + p.w + 2) return true;
    }
    return false;
  }

  /** Status pops (extra = 0 burn, 1 slow, 2 freeze, 3 stun): burn ticks repeat every 12 frames, so they stay small. */
  private statusFx(kind: number, f: Fighter, x: number, y: number): void {
    const e = this.host.effects;
    const hh = f.h * f.sizeMul;
    const q = e.density;
    switch (kind) {
      case 0: {
        // burning: flames licking up off the body, embers rising
        const n = Math.max(1, Math.round(3 * q));
        for (let i = 0; i < n; i++) {
          const px = x + (Math.random() - 0.5) * f.hw * 1.6;
          const py = y + (Math.random() - 0.2) * hh * 0.5;
          e.shaped(px, py, (Math.random() - 0.5) * 16, -30 - Math.random() * 20, 0.4 + Math.random() * 0.2, i % 2 ? 0xffb040 : 0xff6a20, 'fx-p-ember', 4, -60, 3, true);
        }
        e.burst(x, y, 4, 30, 0xff8a30, 0.3, 2);
        break;
      }
      case 1: {
        // slowed: heavy violet motes sinking off the body
        e.ring(x, y, 14, 0x8aa0ff, 0.3);
        const n = Math.max(1, Math.round(5 * q));
        for (let i = 0; i < n; i++) e.emit(x + (Math.random() - 0.5) * f.hw * 2, y + (Math.random() - 0.5) * hh * 0.6, 0, 14 + Math.random() * 10, 0.5, i % 2 ? 0x8aa0ff : 0xc8d0ff, 2, 20, true);
        break;
      }
      case 2: {
        // frozen solid: a cold flash, a ring and frost crystals bursting off
        e.flash(x, y, 1.1, 0xbfeaff);
        e.ring(x, y, 20, 0x9fe9ff, 0.3);
        const n = Math.max(1, Math.round(6 * q));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          e.shaped(x, y, Math.cos(a) * 60, Math.sin(a) * 60 - 20, 0.45, i % 2 ? 0xbfeaff : 0xffffff, 'fx-p-crystal', 4, 180, 6, true, a);
        }
        break;
      }
      case 3: {
        // stunned: stars circling over the head
        const hy = y - hh * 0.55;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          e.emit(x + Math.cos(a) * 10, hy + Math.sin(a) * 3, -Math.sin(a) * 36, Math.cos(a) * 8, 0.5, i % 2 ? 0xffff60 : 0xffffff, 3, 0, true);
        }
        e.flash(x, hy, 0.6, 0xffff80);
        break;
      }
      default:
        e.burst(x, y, 6, 40, 0xffffff, 0.3, 2);
    }
  }

  /** Visuals for move events tagged `fx`: the fighter's own recipe, else the shared library (see src/fx). */
  private moveFx(tag: string, f: Fighter, x: number, y: number, dir: number): void {
    playRecipe(tag, this.fxContext(f, x, y, dir));
  }
}
