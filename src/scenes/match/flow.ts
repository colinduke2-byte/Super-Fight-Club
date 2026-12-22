import { up } from '../../art/pixelFont';
import { announcer } from '../../audio/announcer';
import { musicIntensity } from '../../audio/matchMusic';
import { music } from '../../audio/music';
import { sfx } from '../../audio/sfx';
import type { Fighter } from '../../engine/fighter';
import { challengeRunResult } from '../../game/challenges';
import { endDemo } from '../../game/demo';
import { recordMatch, recordMatchStats } from '../../game/records';
import { buildResult } from '../../game/results';
import { session, teamName } from '../../game/session';
import { menuInput } from '../../input/menuInput';
import { koStyle } from '../../ui/koStyle';
import { COLORS } from '../../ui/menuKit';
import type { MatchScene } from '../MatchScene';

/** Ticks between the end of the match (GAME!) and the Results screen. */
export const END_DELAY = 150;

/** Game-winning KO: real milliseconds the picture holds on the finishing hit before the KO blast. */
export const FINALE_MS = 600;

/**
 * Match flow around the rules MatchRunner applies: KO blasts, SUDDEN DEATH, the end banner (GAME! / TIME! / P1 WINS), leaving
 * a demo or a replay, and handing the result (and lifetime records) to the Results scene.
 */
export class MatchFlow {
  /** The held-back match-ending KO (its sound, sparks and blast), played when the finale freeze lets go. */
  private finaleKo: (() => void) | null = null;

  constructor(private readonly s: MatchScene) {}

  /** Does this KO (already scored) end the match? (Stock / stamina / sudden death: the last rival, or rival team, is out.) */
  endsMatch(f: Fighter): boolean {
    const s = this.s;
    const m = s.match;
    if (m.over || m.training || !m.scores[f.id]?.eliminated) return false;
    const alive = m.scores.map((sc, i) => (sc.eliminated ? -1 : i)).filter((i) => i >= 0);
    if (alive.length <= 1) return m.scores.length > 1;
    const t0 = s.fighters[alive[0]].team;
    return t0 >= 0 && alive.every((i) => s.fighters[i].team === t0);
  }

  /**
   * The match-ending KO: the picture freezes on the finishing hit (`hx, hy`) for FINALE_MS while the camera punches in and
   * the colour drains, then `ko` plays the KO itself (the blast) and GAME! follows. Returns false when this KO is not
   * the last one, or the match is being stepped / benchmarked (then it plays at once).
   */
  finale(f: Fighter, hx: number, hy: number, ko: () => void): boolean {
    const s = this.s;
    const st = s.st;
    if (s.bench || s.mode || st.stepMode || st.finaleMs >= 0 || !this.endsMatch(f)) return false;
    st.finaleMs = FINALE_MS;
    st.finaleX = hx;
    st.finaleY = hy;
    this.finaleKo = ko;
    if (!s.slots[f.id]?.boss) music.setDuck(0.25); // (the boss's own power-down sting plays over its finale)
    sfx.play('boom', 0.6, 0);
    return true;
  }

  /**
   * Per frame (not paused, not stepping): true while the picture holds (a parry's hit-pause or the finale freeze) and the sim
   * must not advance. Also eases the finale's punch-in / desaturation (MatchState.finaleK) in and back out.
   */
  holdSim(frameMs: number): boolean {
    const st = this.s.st;
    frameMs = Math.min(frameMs, 50); // a hitch never swallows the freeze in a single frame
    if (st.finaleMs >= 0) {
      st.finaleK = Math.min(1, st.finaleK + frameMs / 110);
      st.finaleMs -= frameMs;
      if (st.finaleMs >= 0) return true;
      st.finaleMs = -1;
      st.hitPauseMs = 0;
      music.setDuck(1);
      const ko = this.finaleKo;
      this.finaleKo = null;
      ko?.();
      return false;
    }
    if (st.finaleK > 0) st.finaleK = Math.max(0, st.finaleK - frameMs / 320);
    if (st.hitPauseMs > 0) {
      st.hitPauseMs -= frameMs;
      return true;
    }
    return false;
  }

  /** KO visual: a blast from the screen edge (or a burst where they stand, for a stamina KO on screen). The KO itself is already scored. */
  koFx(f: Fighter): void {
    const s = this.s;
    // down to their last stock (and still in it): a LAST STOCK! call over their plate, as the announcer says it
    const m = s.match;
    const sc = m.scores[f.id];
    if (!m.training && !m.over && m.cfg.mode === 'stock' && m.cfg.stocks > 1 && sc && !sc.eliminated && sc.stocks === 1) {
      s.hud.call(f.id, 'LAST STOCK!', f.team >= 0 ? COLORS.p[f.team] : COLORS.p[f.id % 4]);
      sfx.play('finalStock', 1, 0);
    }
    const v = s.worldCam.worldView;
    const sw = s.scale.width;
    const sh = s.scale.height;
    const col = f.team >= 0 ? COLORS.p[f.team] : COLORS.p[f.id % 4];
    if (f.koX > v.x && f.koX < v.right && f.koY > v.y && f.koY < v.bottom) {
      const e = s.effects;
      e.flash(f.koX, f.koY, 6, 0xffffff);
      e.ring(f.koX, f.koY, 60, col, 0.5);
      e.ring(f.koX, f.koY, 34, 0xffffff, 0.3);
      e.burst(f.koX, f.koY, 46, 240, col, 0.8, 4);
      e.burst(f.koX, f.koY, 30, 160, 0xffffff, 0.6, 3);
      return;
    }
    const sx = ((f.koX - v.x) / Math.max(1, v.width)) * sw;
    const sy = ((f.koY - f.h / 2 - v.y) / Math.max(1, v.height)) * sh;
    // top-zone KOs: a star or a screen KO (presentation only; the seed is world tick and fighter id, never random)
    const style = koStyle({ koX: f.koX, koY: f.koY, blast: s.world.blast, seed: s.world.tick * 4 + f.id });
    const spr = s.views[f.id]?.sprite;
    if (style !== 'blast' && spr) {
      s.koStarScreen.add(style, sx, sw, sh, col, { key: spr.texture.key, frame: spr.frame.name, flipX: spr.flipX }, s.world.tick * 4 + f.id);
      sfx.play(style === 'star' ? 'koStar' : 'koScreen', 1, 0);
      return;
    }
    s.koBlast.add(sx, sy, sw, sh, col);
  }

  /** Time ran out on a tie: the tied fighters are back at 300%. */
  suddenDeath(): void {
    const s = this.s;
    s.hud.showBanner('SUDDEN DEATH!', 0xff4a5a, 'ONE STOCK AT 300%', COLORS.text);
    announcer.say('Sudden death!');
    s.st.introTicks = 110;
    sfx.play('boom', 0.8, 0);
    s.camera.cam.snap();
  }

  /**
   * Match-state music: the stage song shifts to its intense arrangement on a fighter's last stock, in a timed match's final
   * 30 s, and in sudden death, and stays there (the match's rules never lower it). Mode music (boss, training, Launch
   * Contest, Target Smash) is left alone.
   */
  private updateMusic(): void {
    const s = this.s;
    const m = s.match;
    if (m.training || s.slots.some((sl) => sl.boss) || (m.cfg.mode !== 'stock' && m.cfg.mode !== 'time')) return;
    const timed = m.cfg.mode === 'time' && m.cfg.timeLimitSec > 0;
    const level = musicIntensity({
      stocks: m.cfg.mode === 'stock' && m.cfg.stocks > 1 ? m.scores.map((sc) => (sc.eliminated ? 0 : sc.stocks)) : [],
      timeLeft: timed ? m.ticksLeft / 60 : null,
      suddenDeath: m.suddenDeath,
    });
    if (level > music.intensity) music.setIntensity(level);
  }

  /** Attract mode: any button (or the end of the match, or a minute) goes back to the title. Returns true if it left. */
  demoExit(): boolean {
    const s = this.s;
    if (!session.demo) return false;
    if (menuInput.poll().length > 0 || s.match.over || s.world.tick > 60 * 60) {
      endDemo();
      s.scene.start('Title');
      return true;
    }
    return false;
  }

  /** Watching a replay: back to the (unchanged) result screen. */
  toResults(): void {
    this.s.scene.start('Results');
  }

  /**
   * After each sim step: the timed banner hides itself, and a moment after the match ends the result goes to Results.
   * Returns true if the scene was left.
   */
  afterStep(): boolean {
    const s = this.s;
    const st = s.st;
    const m = s.match;
    this.updateMusic();
    // (a Target Smash run that ended on this very tick still lets the banner clear, so COMPLETE! can show)
    const over = m.over && s.runner.targetTicks !== s.world.tick;
    if (st.introTicks > 0 && --st.introTicks === 0 && !over) s.hud.banner.setVisible(false);
    if (!m.over) return false;
    if (st.endTimer < 0) {
      st.endTimer = END_DELAY;
      return false;
    }
    if (--st.endTimer !== 0) return false;
    if (s.replay) {
      this.toResults();
      return true;
    }
    this.saveResult();
    s.scene.start('Results');
    return true;
  }

  private saveResult(): void {
    const s = this.s;
    const m = s.match;
    const w = s.world;
    s.mode?.saveResult();
    if (s.recorder) session.replay = s.recorder.finish();
    // (Endless and Gauntlet carry the player's damage into the next fight)
    session.endDamage = s.fighters.map((f) => Math.round(f.damage));
    session.lastResult = buildResult(s.slots, m.scores, w.damageDealt, s.runner.elimAt, m.cfg, m.winner, w.tick, s.fighters.map((f) => f.team), m.winnerTeam, w.bestCombo, s.tally, m.contenders);
    // lifetime records for the humans who played (versus and arcade)
    const chal = s.setup.chal;
    // (a Target Smash / Launch Contest challenge was scored by its mode's saveResult above: keep that)
    if (chal) session.challengeRun = challengeRunResult(chal, s.slots[0].character, session.lastResult);
    else if (!(s.isTargets || s.isLaunch)) session.challengeRun = null;
    if (!s.isTargets && !s.isLaunch && (session.mode === 'versus' || session.mode === 'arcade')) {
      const res = session.lastResult;
      for (const p of res.players) {
        if (p.type !== 'human') continue;
        const won = res.winnerTeam >= 0 ? p.team === res.winnerTeam : p.index === res.winner;
        recordMatch(p.character, won, p.kos, p.falls);
      }
      recordMatchStats(res, session.stage); // (each player's ultimate KOs ride on the result)
    }
  }

  /** Per frame: once the match is over and the last banner has cleared, the end banner. */
  overBanner(): void {
    const s = this.s;
    const m = s.match;
    const banner = s.hud.banner;
    if (!m.over || banner.visible || s.st.finaleMs >= 0) return;
    if (s.mode) {
      s.mode.overBanner(banner);
      return;
    }
    const w = m.winner;
    const head = m.cfg.mode === 'time' && !m.suddenDeath ? 'TIME!' : 'GAME!';
    // the arcade (team fights and co-op too) is won or lost by player 1's side
    const arcadeWon = m.winnerTeam >= 0 ? s.fighters[0]?.team === m.winnerTeam : w === 0;
    const tail = w < 0 && m.winnerTeam < 0 ? 'DRAW' : session.mode === 'arcade' ? (arcadeWon ? 'VICTORY' : 'DEFEATED') : m.winnerTeam >= 0 ? `TEAM ${teamName(m.winnerTeam)} WINS` : `${s.labels[w] ?? `P${w + 1}`} WINS`;
    // GAME! big in gold, who won under it in their colour (VICTORY / DEFEATED in the arcade)
    const subTint = w < 0 && m.winnerTeam < 0 ? COLORS.text : session.mode === 'arcade' ? (arcadeWon ? COLORS.good : COLORS.bad) : COLORS.p[m.winnerTeam >= 0 ? m.winnerTeam : (s.fighters[w]?.team ?? -1) >= 0 ? s.fighters[w].team : w % 4];
    s.hud.showBanner(head, 0xffe14a, up(tail), subTint);
    announcer.say(head === 'TIME!' ? 'Time!' : 'Game!', { pitch: 0.55, rate: 0.95 });
  }
}
