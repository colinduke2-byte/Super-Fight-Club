import Phaser from 'phaser';
import { ensureFightersReady, fighterTextureKey } from '../art/proceduralFighter';
import { PIXEL_FONT } from '../art/pixelFont';
import { bootTexturesDone, flushBootTextures } from '../art/bootTextures';
import type { CharacterData } from '../engine/types';
import { CHARACTER_LIST, characterById } from '../characters';
import { session } from '../game/session';
import { menuInput } from '../input/menuInput';
import { inputManager } from '../input/inputManager';
import { wrapText } from '../input/prompts';
import { sfx } from '../audio/sfx';

/**
 * Boot no longer waits for every fighter's sheet: the title shows up as soon as its own art is ready and the roster is
 * built on the art workers in the background (see BootScene). Every screen that draws fighter sheets therefore waits for
 * exactly the sheets it draws before it builds: here, per scene key. While they are missing the screen shows a small
 * LOADING label, the sheets it waits for go to the front of the workers' queue, and the screen builds (its `create` runs)
 * the frame after the last one is registered. Ready sheets cost nothing: the screen is built at once, as before.
 *
 * Not listed, because they handle missing sheets themselves: Title (each fighter steps into the lineup as it arrives),
 * Home (its PLAY fighter appears once ready), Match (its own LOADING card, see prepareSkins) and Story (awaits its pair).
 *
 * The shared generated textures (bootTextures.ts) work the same way: Title and Home get the few they draw built on demand,
 * every other screen finishes whatever is still pending before it builds (a few hundred ms at most, and normally nothing:
 * they are built in idle time while the title is up).
 */
export const ART_GATES: Readonly<Record<string, () => readonly CharacterData[]>> = {
  CharacterSelect: roster,
  ModeSelect: roster,
  Credits: roster,
  Records: roster,
  Profiles: roster,
  HowToPlay: roster,
  Challenges: roster,
  LadderMap: roster,
  VersusSplash: players,
  Results: players,
};

function roster(): readonly CharacterData[] {
  return CHARACTER_LIST;
}

function players(): readonly CharacterData[] {
  return session.players.flatMap((p) => characterById(p.character) ?? []);
}

/** The listed fighters whose own sheet is not registered yet. */
export function missingSheets(textures: Phaser.Textures.TextureManager, datas: readonly CharacterData[]): CharacterData[] {
  return datas.filter((c) => !textures.exists(fighterTextureKey(c.id)));
}

/** Screens that draw only what they ask for (shared textures on demand, sheets as they arrive): not gated. */
export const UNGATED: readonly string[] = ['Boot', 'Title', 'Home'];

const NOTHING = (): readonly CharacterData[] => [];

/** The scene that shut down last (where BACK on a waiting screen returns to); Title when there is none. */
let lastLeft: string | null = null;

/** Gate every scene (once, at boot, before any of them starts): its sheets from ART_GATES, and the shared textures. */
export function installArtGates(game: Phaser.Game): void {
  for (const scene of game.scene.scenes) {
    const key = scene.sys.settings.key;
    scene.events.on(Phaser.Scenes.Events.SHUTDOWN, () => (lastLeft = key));
    if (!UNGATED.includes(key)) gateScene(scene, ART_GATES[key] ?? NOTHING);
  }
}

type Gated = {
  create?: (data?: object) => void;
  update?: (time: number, delta: number) => void;
  __artGated?: boolean;
};

/**
 * Build the shared textures still pending, then hold back a scene's `create` (and its `update`) until every fighter `needs`
 * returns has its sheet. The wait is per visit: a scene left while it waits is not built when the sheets land, and the next
 * visit asks again. BACK while it waits (Special / Shield, Esc / Backspace, or a tap on the BACK label) cancels the wait and
 * returns to the screen it came from.
 */
export function gateScene(scene: Phaser.Scene, needs: () => readonly CharacterData[], wait: (scene: Phaser.Scene, missing: CharacterData[]) => Promise<void> = (s, m) => ensureFightersReady(s, m)): void {
  const s = scene as unknown as Gated;
  if (s.__artGated || !s.create) return;
  s.__artGated = true;
  const create = s.create;
  const update = s.update;
  let visit = 0;
  /** Whether this visit's real create has run (update runs only then). */
  let built = false;
  /** This visit's data, once the sheets it waits for are in: built on the next update. */
  let ready: { visit: number; data?: object } | null = null;
  let label: WaitLabel | null = null;
  /** Where BACK goes while this visit waits. */
  let backTo = 'Title';
  s.create = function (data?: object): void {
    if (!bootTexturesDone()) flushBootTextures();
    const my = ++visit;
    // (never back into Boot, which would boot again, or into a match, which would restart it)
    backTo = lastLeft && lastLeft !== scene.sys.settings.key && lastLeft !== 'Boot' && lastLeft !== 'Match' ? lastLeft : 'Title';
    built = false;
    ready = null;
    const want = needs();
    const missing = missingSheets(scene.textures, want);
    if (!missing.length) {
      built = true;
      create.call(scene, data);
      return;
    }
    inputManager.init();
    menuInput.reset();
    label = new WaitLabel(scene, want, () => back());
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (visit === my) visit++;
      label?.destroy();
      label = null;
    });
    const t0 = performance.now();
    wait(scene, missing)
      .catch((err: unknown) => console.warn(`[art] ${scene.sys.settings.key}: waiting for sheets failed, building anyway:`, err))
      .then(() => {
        try {
          performance.measure(`art:gate:${scene.sys.settings.key}:${missing.map((c) => c.id).join(',')}`, { start: t0 });
        } catch {
          /* diagnostics only */
        }
        if (visit === my) ready = { visit: my, data };
      });
  };
  /** Give up waiting: this visit is never built, and the screen it came from starts again. */
  const back = (): void => {
    if (built) return;
    visit++;
    ready = null;
    label?.destroy();
    label = null;
    sfx.play('menuBack', 0.7, 0);
    scene.scene.start(backTo);
  };
  // the real create runs from update (inside the scene's guarded step, see errorOverlay), never from a promise callback
  s.update = function (time: number, delta: number): void {
    if (!built) {
      if (label && menuInput.poll().some((e) => e.action === 'back')) {
        back();
        return;
      }
      if (ready && ready.visit === visit) {
        const { data } = ready;
        ready = null;
        label?.destroy();
        label = null;
        built = true;
        create.call(scene, data);
      } else label?.draw();
      return;
    }
    update?.call(scene, time, delta);
  };
}

/** Gameplay tips, one at a time under the LOADING label (they used to rotate on the boot screen). */
export const TIPS: readonly string[] = [
  'SHIELD JUST AS A HIT LANDS TO PARRY IT, AND PUNISH WHILE THEY RECOVER.',
  'THE HIGHER YOUR DAMAGE, THE FURTHER HITS SEND YOU. KOS USUALLY START AROUND 110-140%.',
  'HOLD TOWARD THE STAGE WHEN LAUNCHED TO DRIFT YOUR ESCAPE ANGLE.',
  'YOUR UP SPECIAL IS YOUR RECOVERY: SAVE YOUR DOUBLE JUMP UNTIL YOU NEED IT.',
  'FILL THE ULTIMATE METER BY DEALING AND TAKING DAMAGE, THEN UNLEASH IT.',
  'A DODGE MAKES YOU UNTOUCHABLE FOR A MOMENT, BUT LEAVES YOU OPEN IF YOU GUESS WRONG.',
  'GRAB A FOE WHO HIDES BEHIND THEIR SHIELD.',
  'DROP THROUGH THIN PLATFORMS BY TAPPING DOWN.',
  'EVERY FIGHTER HAS THEIR OWN TRIALS IN THE CHALLENGES: TRY THEM TO LEARN THEIR TRICKS.',
  'TRAINING SHOWS HITBOXES AND FRAME DATA: FIND YOUR FASTEST MOVES.',
];
/** Seconds each tip stays up. */
const TIP_SECONDS = 4.5;
/** The tip shown next (carried across waits, so a second wait does not repeat the first one's tip). */
let nextTip = Math.floor(Math.random() * TIPS.length);

/**
 * The small LOADING label a gated scene shows while its sheets arrive: a count and a bar in the boot screen's colours, a
 * rotating gameplay tip, and a BACK label in the corner (tap it, or press back) to leave.
 */
class WaitLabel {
  private readonly text: Phaser.GameObjects.BitmapText | null;
  private readonly tip: Phaser.GameObjects.BitmapText | null;
  private readonly backLabel: Phaser.GameObjects.BitmapText | null;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly t0 = performance.now();
  private tipAt = -Infinity;
  private readonly onPointer = (p: { x: number; y: number }): void => {
    const b = this.backLabel;
    if (!b?.scene) return;
    // a finger-sized area around the label
    const pad = 8 * this.u();
    const r = b.getBounds();
    if (p.x >= r.x - pad && p.x <= r.right + pad && p.y >= r.y - pad && p.y <= r.bottom + pad) this.onBack();
  };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly want: readonly CharacterData[],
    private readonly onBack: () => void,
  ) {
    this.g = scene.add.graphics().setDepth(1e6);
    const font = scene.cache.bitmapFont.exists(PIXEL_FONT);
    this.text = font ? scene.add.bitmapText(0, 0, PIXEL_FONT, '').setOrigin(0.5).setTint(0xffe14a).setDepth(1e6) : null;
    this.tip = font ? scene.add.bitmapText(0, 0, PIXEL_FONT, '').setOrigin(0.5, 0).setTint(0xb8b4e8).setCenterAlign().setDepth(1e6) : null;
    this.backLabel = font ? scene.add.bitmapText(0, 0, PIXEL_FONT, '< BACK').setOrigin(0, 0).setTint(0xb8b4e8).setDepth(1e6) : null;
    scene.input?.on('pointerdown', this.onPointer);
    this.draw();
  }

  private u(): number {
    return Math.max(1, Math.round(Math.min(this.scene.scale.height / 240, this.scene.scale.width / 200)));
  }

  draw(): void {
    if (!this.g.scene) return;
    const w = this.scene.scale.width;
    const h = this.scene.scale.height;
    const u = this.u();
    const now = performance.now();
    const n = this.want.length;
    const done = n - missingSheets(this.scene.textures, this.want).length;
    const dots = '.'.repeat(1 + (Math.floor((now - this.t0) / 350) % 3));
    this.text?.setText(`LOADING FIGHTERS${dots}`).setScale(u).setPosition(w / 2, h / 2 - 8 * u);
    const barW = Math.min(w * 0.5, 90 * u);
    const x0 = w / 2 - barW / 2;
    const y = h / 2 + 4 * u;
    this.g.clear().fillStyle(0x24203c, 1).fillRect(x0 - u, y - u, barW + 2 * u, 5 * u);
    this.g.fillStyle(0xffe14a, 1).fillRect(x0, y, (barW * done) / Math.max(1, n), 3 * u);
    this.backLabel?.setScale(u).setPosition(6 * u, 6 * u);
    if (this.tip) {
      if ((now - this.tipAt) / 1000 > TIP_SECONDS) {
        this.tipAt = now;
        const per = Math.max(16, Math.floor((w * 0.86) / (7 * u)));
        this.tip.setText(wrapText(`TIP: ${TIPS[nextTip]}`, per));
        nextTip = (nextTip + 1) % TIPS.length;
      }
      const k = Math.min(u, (w * 0.9) / Math.max(1, this.tip.width / (this.tip.scaleX || 1)));
      this.tip
        .setScale(k)
        .setPosition(w / 2, y + 14 * u)
        .setAlpha(Math.min(1, (now - this.tipAt) / 300));
    }
  }

  destroy(): void {
    this.scene.input?.off('pointerdown', this.onPointer);
    for (const o of [this.text, this.tip, this.backLabel, this.g]) o?.destroy();
  }
}
