import { launchSlots } from '../game/launch';
import { chosenCourse, setTargetCourse } from '../game/targetRuns';
import Phaser from 'phaser';
import { ensureFightersReady, ensurePalettesReady, fighterTextureKey, palettesReady, registerAnimations } from '../art/proceduralFighter';
import { assignPalettes } from '../art/palettes';
import { ensureSession } from './match/setup';
import { addCanvasTexture, context2d } from '../art/canvasTexture';
import { sheetLayout } from '../art/sheetLayout';
import type { CharacterData } from '../engine/types';
import { SheetPriority } from '../art/sheetPool';
import { installArtGates } from './artGate';
import { buildBootTexturesWhenIdle, queueBootTextures } from '../art/bootTextures';
import { buildEntityTextures } from '../art/entityTextures';
import { buildLadder } from '../game/ladder';
import { session } from '../game/session';
import { inputManager } from '../input/inputManager';
import { buildHudTextures } from '../art/hudTextures';
import { buildPixelFont } from '../art/pixelFont';
import { BOSSES, CHARACTER_LIST, characterById, devCharacter } from '../characters';

/**
 * Starts the generated art (the font now; fighter sheets on the art workers; the shared textures on demand and in the
 * background) or loads real sheets when a character supplies `sprite.sheetUrl`, then hands over to the first scene at once:
 * nothing waits for art it does not draw (see artGate.ts and bootTextures.ts). Boot timings are left as performance marks
 * (`boot:*`).
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    const list = [...CHARACTER_LIST, ...Object.values(BOSSES), ...(devCharacter() ? [devCharacter()!] : [])];
    for (const c of list) {
      if (c.sprite.sheetUrl) {
        this.load.spritesheet(`fighter:${c.id}`, c.sprite.sheetUrl, { frameWidth: c.sprite.frameSize, frameHeight: c.sprite.frameSize });
      }
    }
  }

  create(): void {
    performance.mark('boot:create');
    // the font first: every screen's text needs it
    buildPixelFont(this);
    // the shared generated textures (stage tiles and backdrops, items, HUD) are built on demand and in idle time, not here
    // (see bootTextures.ts): the title only draws a few of them
    queueBootTextures(this, [buildEntityTextures, buildHudTextures]);
    // screens that draw fighter sheets wait for exactly the ones they draw (see artGate): installed before any of them starts
    installArtGates(this.game);
    // the boss is only fought at the end of the arcade ladder (or a challenge): its sheet is built in the background after
    // the roster (see finish), not on the boot critical path
    const all = [...CHARACTER_LIST, ...(devCharacter() ? [devCharacter()!] : [])];
    this.cameras.main.setBackgroundColor('#07060f');
    const t0 = performance.now();
    // Every sheet is built in parallel off the main thread (sheetPool) and turned into a texture as it arrives, in the
    // background: the title does not wait for them (each fighter steps into its lineup as it lands), and a screen that
    // draws a sheet waits for that sheet (artGate, the match's LOADING card), which then goes to the front of the queue.
    // One fighter that fails to build gets a stand-in sheet: nothing hangs (or dies) on a single bad sheet.
    const jobs = all.map(async (c) => {
      try {
        if (c.sprite.sheetUrl) registerAnimations(this, c);
        else await ensureFightersReady(this, [c], SheetPriority.background);
        if (!this.textures.exists(fighterTextureKey(c.id))) throw new Error('no sheet');
      } catch (err) {
        console.error(`[boot] could not build ${c.id}'s sheet, using a stand-in:`, err);
        this.standInSheet(c);
      }
      performance.mark(`boot:sheet:${c.id}`);
    });
    void Promise.all(jobs).then(() => {
      performance.mark('boot:sheets-done');
      console.info(`[boot] ${all.length} fighter sheets built in ${Math.round(performance.now() - t0)} ms`);
    });
    // (stage art is not built here: each stage is built on the workers when it is focused in Stage Select, see
    // ensureStageArt, or on the spot when a match starts on it)
    // one macrotask, so the sheet pool's dispatch (also a macrotask) gets the workers going before the title is built
    setTimeout(() => {
      performance.mark('boot:finish');
      void this.finish().then(() => buildBootTexturesWhenIdle());
    }, 0);
  }

  /** Last resort for a fighter whose sheet failed to build: a flat silhouette in its colours on every frame, so it is still playable. */
  private standInSheet(c: CharacterData): void {
    try {
      const L = sheetLayout(c);
      const size = c.sprite.frameSize;
      const fw = c.sprite.frameWidth ?? size;
      const canvas = document.createElement('canvas');
      canvas.width = L.cols * fw;
      canvas.height = L.rows * size;
      const g = context2d(canvas);
      if (!g) return; // no canvas memory left: nothing more can be done for this fighter (already logged)
      const look = c.sprite.placeholder;
      for (let cell = 0; cell < L.total; cell++) {
        const x = (cell % L.cols) * fw;
        const y = Math.floor(cell / L.cols) * size;
        g.fillStyle = look.armor || '#8888aa';
        g.fillRect(x + fw * 0.3, y + size * 0.3, fw * 0.4, size * 0.66);
        g.fillStyle = look.accent || '#ffffff';
        g.fillRect(x + fw * 0.36, y + size * 0.14, fw * 0.28, size * 0.18);
      }
      const key = fighterTextureKey(c.id);
      if (this.textures.exists(key)) this.textures.remove(key);
      const tex = addCanvasTexture(this, key, canvas);
      for (let cell = 0; cell < L.total; cell++) tex.add(cell, 0, (cell % L.cols) * fw, Math.floor(cell / L.cols) * size, fw, size);
      registerAnimations(this, c);
    } catch (err) {
      console.error(`[boot] stand-in sheet for ${c.id} failed too:`, err);
    }
  }

  /** Fighters left out of boot (the boss): built in the background, or awaited when a shortcut skips the menus. */
  private deferredFighters(prio: number = SheetPriority.now): Promise<void> {
    return ensureFightersReady(this, Object.values(BOSSES), prio);
  }

  private async finish(): Promise<void> {
    // dev shortcuts: ?char=<id> drops straight into training; ?scene=<Key> opens any scene
    const q = new URLSearchParams(location.search);
    // the menus give the boss's background build plenty of time; a shortcut straight to the ladder, to any scene, or into
    // a match with the boss needs it at once
    const values = [...q.values()].flatMap((v) => v.split(','));
    const needsBoss = q.has('arcade') || q.has('scene') || Object.keys(BOSSES).some((id) => values.includes(id));
    if (needsBoss) await this.deferredFighters();
    // (a plain timer: this scene's own clock stops with it once the title starts)
    else setTimeout(() => void this.deferredFighters(SheetPriority.later), 300);
    const arcade = q.get('arcade');
    if (arcade) {
      // ?arcade=<char>[&fight=<0-6>] starts the ladder directly (keyboard player 1)
      inputManager.init();
      const human = { index: 0, type: 'human' as const, device: inputManager.keyboards[0], character: arcade, cpuLevel: 1 as const };
      session.mode = 'arcade';
      session.arcadeHuman = human;
      session.players = [human];
      session.ladder = buildLadder(arcade);
      session.ladder.index = Math.min(session.ladder.fights.length - 1, Math.max(0, Number(q.get('fight') ?? 0)));
      this.scene.start('LadderMap');
      return;
    }
    const tgt = q.get('targets');
    if (tgt) {
      // ?targets=<char>[&course=<id>] starts a Target Smash run directly (keyboard player 1)
      inputManager.init();
      // (&course=<id> plays that course instead of the fighter's own)
      const course = q.get('course');
      if (course) setTargetCourse(course);
      session.mode = 'targets';
      session.stage = chosenCourse(tgt).id;
      session.players = [{ index: 0, type: 'human', device: inputManager.keyboards[0], character: tgt, cpuLevel: 1 }];
      this.scene.start('Match');
      return;
    }
    const lch = q.get('launch');
    if (lch) {
      // ?launch=<char> starts a Launch Contest run directly (keyboard player 1)
      inputManager.init();
      session.mode = 'launch';
      session.stage = 'launch';
      session.players = launchSlots({ index: 0, type: 'human', device: inputManager.keyboards[0], character: lch, cpuLevel: 1 });
      this.scene.start('Match');
      return;
    }
    const next = q.get('scene') ?? (q.has('char') || q.has('stage') ? 'Match' : 'Title');
    if (next === 'Match' && !q.has('scene')) await this.prepareDirectMatch();
    this.scene.start(next);
  }

  /**
   * ?char / ?stage go straight into a match: build its outfits (duplicate fighters get bumped palettes, see
   * assignPalettes) on the workers first, so the match does not render them on the main thread when it starts.
   */
  private async prepareDirectMatch(): Promise<void> {
    try {
      ensureSession();
      const players = session.players;
      const palettes = assignPalettes(players);
      const wants = players.flatMap((p, i) => {
        const data = characterById(p.character);
        return data ? [{ data, palette: palettes[i] }] : [];
      });
      if (!palettesReady(this, wants)) await ensurePalettesReady(this, wants);
    } catch (err) {
      console.warn('[boot] could not prebuild the match outfits (the match builds them itself):', err);
    }
  }
}
