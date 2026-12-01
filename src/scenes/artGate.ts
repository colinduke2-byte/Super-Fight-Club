import Phaser from 'phaser';
import { ensureFightersReady, fighterTextureKey } from '../art/proceduralFighter';
import { PIXEL_FONT } from '../art/pixelFont';
import { bootTexturesDone, flushBootTextures } from '../art/bootTextures';
import type { CharacterData } from '../engine/types';
import { CHARACTER_LIST, characterById } from '../characters';
import { session } from '../game/session';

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

/** Gate every scene (once, at boot, before any of them starts): its sheets from ART_GATES, and the shared textures. */
export function installArtGates(game: Phaser.Game): void {
  for (const scene of game.scene.scenes) {
    const key = scene.sys.settings.key;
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
 * returns has its sheet. The wait is per visit:
 * a scene left while it waits is not built when the sheets land, and the next visit asks again.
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
  s.create = function (data?: object): void {
    if (!bootTexturesDone()) flushBootTextures();
    const my = ++visit;
    built = false;
    ready = null;
    const want = needs();
    const missing = missingSheets(scene.textures, want);
    if (!missing.length) {
      built = true;
      create.call(scene, data);
      return;
    }
    label = new WaitLabel(scene, want);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (visit === my) visit++;
      label?.destroy();
      label = null;
    });
    wait(scene, missing)
      .catch((err: unknown) => console.warn(`[art] ${scene.sys.settings.key}: waiting for sheets failed, building anyway:`, err))
      .then(() => {
        if (visit === my) ready = { visit: my, data };
      });
  };
  // the real create runs from update (inside the scene's guarded step, see errorOverlay), never from a promise callback
  s.update = function (time: number, delta: number): void {
    if (!built) {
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

/** The small LOADING label a gated scene shows while its sheets arrive: a count and a bar, in the boot screen's colours. */
class WaitLabel {
  private readonly text: Phaser.GameObjects.BitmapText | null;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly t0 = performance.now();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly want: readonly CharacterData[],
  ) {
    this.g = scene.add.graphics().setDepth(1e6);
    this.text = scene.cache.bitmapFont.exists(PIXEL_FONT) ? scene.add.bitmapText(0, 0, PIXEL_FONT, '').setOrigin(0.5).setTint(0xffe14a).setDepth(1e6) : null;
    this.draw();
  }

  draw(): void {
    if (!this.g.scene) return;
    const w = this.scene.scale.width;
    const h = this.scene.scale.height;
    const u = Math.max(1, Math.round(Math.min(h / 240, w / 200)));
    const n = this.want.length;
    const done = n - missingSheets(this.scene.textures, this.want).length;
    const dots = '.'.repeat(1 + (Math.floor((performance.now() - this.t0) / 350) % 3));
    this.text?.setText(`LOADING FIGHTERS${dots}`).setScale(u).setPosition(w / 2, h / 2 - 8 * u);
    const barW = Math.min(w * 0.5, 90 * u);
    const x0 = w / 2 - barW / 2;
    const y = h / 2 + 4 * u;
    this.g.clear().fillStyle(0x24203c, 1).fillRect(x0 - u, y - u, barW + 2 * u, 5 * u);
    this.g.fillStyle(0xffe14a, 1).fillRect(x0, y, (barW * done) / Math.max(1, n), 3 * u);
  }

  destroy(): void {
    this.text?.destroy();
    this.g.destroy();
  }
}
