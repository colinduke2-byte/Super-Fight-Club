import type Phaser from 'phaser';
import { ensurePalette, ensurePalettesReady, palettesReady, type PaletteWant } from '../../art/proceduralFighter';
import { CHARACTERS } from '../../characters';
import type { MatchConfig } from '../../engine/match';
import type { StageData } from '../../engine/types';
import { challengeById, challengeRules, type Challenge } from '../../game/challenges';
import { rulesForSlots } from '../../game/ladder';
import { rollMatchSeed } from '../../game/matchSeed';
import { ruledCharacter, ruledStage } from '../../game/modifiers';
import { recordsReplay, ReplayRecorder, type Replay } from '../../game/replay';
import type { RunnerSetup } from '../../game/runner';
import { DEFAULT_RULES, runnerExtras, seriesBeforeMatch, session, type MatchRules, type PlayerSlot } from '../../game/session';
import { MergedDevice } from '../../input/device';
import { inputManager } from '../../input/inputManager';
import { settings } from '../../settings';
import { STAGES } from '../../stages';
import { sandboxStage } from '../../stages/sandbox';
import { targetCourseById } from '../../stages/targetCourses';

/** Training and Launch Contest: no stocks, falls just respawn. */
export const TRAINING: MatchConfig = { mode: 'training', stocks: 3, timeLimitSec: 0, respawnDelay: 70 };

/** Who plays what where, resolved from the session (or the replay being watched) when the match scene starts. */
export interface MatchSetup {
  /** The replay being watched (null for a live match). */
  replay: Replay | null;
  slots: PlayerSlot[];
  isTraining: boolean;
  isLaunch: boolean;
  /** Target Smash was asked for (it only runs if the stage has targets: see MatchRunner.isTargets). */
  wantsTargets: boolean;
  chal: Challenge | undefined;
  rules: MatchRules;
  stage: StageData;
  cfg: MatchConfig;
  runner: RunnerSetup;
  /** The match's random seed (undefined: the fixed seeds; see matchSeed.ts). */
  seed: number | undefined;
  /** Recording of the live match (versus, arcade and challenge matches). */
  recorder: ReplayRecorder | null;
}

/** Reads the session (consuming `watchReplay`) and works out the match to play. */
export function resolveMatchSetup(): MatchSetup {
  const replay = session.watchReplay && session.replay ? session.replay : null;
  session.watchReplay = false;
  if (!replay) ensureSession();
  const rep = replay;
  const slots: PlayerSlot[] = rep ? rep.players.map((p, i) => ({ index: i, type: 'cpu' as const, device: null, character: p.character, cpuLevel: 1 as const, palette: p.palette, stocks: p.stocks, boss: p.boss })) : session.players;
  const isTraining = !rep && session.mode === 'training';
  const isLaunch = !rep && session.mode === 'launch' && slots.length === 2;
  const chal = !rep && session.mode === 'challenge' ? challengeById(session.challenge) : undefined;
  // versus rules (timed, stamina, modifiers, stage forms...) belong to versus: training, arcade and the single-player modes always play standard stocks
  // (ladder fights: standard stocks plus what the fight sets up: teams, carried-over damage, a metal rival)
  const arcade = !rep && session.mode === 'arcade' && !!session.ladder;
  const rules = rep ? rep.rules : chal ? challengeRules(chal) : session.mode === 'versus' ? session.rules : arcade ? rulesForSlots(slots) : { ...DEFAULT_RULES };
  const stageId = rep ? rep.stage : session.stage;
  const base = STAGES[stageId] ?? targetCourseById(stageId)?.stage ?? sandboxStage;
  // the stage in the rules' form, hazards per the rules (versus, challenges, replays), damage ratio and launch rate
  const stage = ruledStage(base, rules, !!(rep || session.mode === 'versus' || chal));
  if (!rep && session.mode === 'versus' && !session.demo) seriesBeforeMatch(session);
  const wantsTargets = !rep && session.mode === 'targets';
  const isTargets = wantsTargets && (stage.targets?.length ?? 0) > 0;
  const cfg: MatchConfig = isTraining || isLaunch ? TRAINING : { mode: rules.mode, stocks: rules.stocks, timeLimitSec: rules.timeSec, respawnDelay: 70, staminaHp: rules.staminaHp };
  const seed = rep ? rep.seed : rollMatchSeed();
  const runner: RunnerSetup = {
    stage,
    characters: slots.map((s, i) => ruledCharacter(s.character, rules, i)),
    rules: cfg,
    stocks: isTraining ? undefined : slots.map((s) => s.stocks),
    teams: rules.teams && !isTraining && !!(rep || session.mode === 'versus' || chal || arcade),
    itemRate: isTraining || isTargets || isLaunch || (!rep && session.mode === 'arcade') ? 0 : rules.items,
    itemSeed: seed,
    launch: isLaunch,
    targets: wantsTargets,
    smashFlick: rep ? rep.smashFlick : settings.smashMode === 'flick',
    // teams, team attack, handicaps, item switches, sudden death, stock time limit
    ...(isTraining || isLaunch || wantsTargets ? {} : runnerExtras(rules, slots.length)),
  };
  // versus, arcade fights (the boss too) and challenges are recorded; only the last match is kept (session.replay)
  const mode = session.mode;
  const recorder =
    !rep && !isTraining && !isLaunch && !wantsTargets && recordsReplay(mode, !!session.demo)
      ? new ReplayRecorder(
          session.stage,
          rules,
          slots.map((sl) => ({ character: sl.character, palette: sl.palette, type: sl.type, ...(sl.stocks ? { stocks: sl.stocks } : {}), ...(sl.boss ? { boss: true } : {}) })),
          settings.smashMode === 'flick',
          mode,
          seed,
        )
      : null;
  return { replay, slots, isTraining, isLaunch, wantsTargets, chal, rules, stage, cfg, runner, seed, recorder };
}

/**
 * Booting straight into a match (dev shortcut / reload): `?char=<id>` training, or `?stage=<id>&players=<2-4>` for a
 * versus match against idle CPUs (no menus needed for screenshots and perf checks).
 */
export function ensureSession(): void {
  if (session.players.length >= 2 || (session.mode === 'targets' && session.players.length === 1)) return;
  const q = new URLSearchParams(location.search);
  const id = q.get('char') ?? 'brick';
  const n = Math.min(4, Math.max(1, Number(q.get('players') ?? 1)));
  const device = new MergedDevice('p1', 'Keyboard + Gamepad', () => [...inputManager.keyboards, ...inputManager.padList]);
  const ids = Object.keys(CHARACTERS);
  session.mode = n > 1 ? 'versus' : 'training';
  session.rules.teams = q.has('teams');
  session.rules.items = Math.min(2, Math.max(0, Number(q.get('items') ?? 0))) as 0 | 1 | 2;
  session.stage = q.get('stage') ?? 'sandbox';
  // ?form=battlefield|plain plays a stage form; ?mod=giant|tiny|metal|lowgrav|turbo a match modifier
  const form = q.get('form');
  if (form === 'battlefield' || form === 'plain') session.rules.stageForm = form;
  const mod = q.get('mod');
  if (mod === 'giant' || mod === 'tiny' || mod === 'metal' || mod === 'lowgrav' || mod === 'turbo') session.rules.modifier = mod;
  if (q.has('stamina')) {
    session.rules.mode = 'stamina'; // ?stamina=<hp> plays a stamina match
    session.rules.staminaHp = Math.max(30, Number(q.get('stamina')) || 150);
  }
  if (q.has('time')) {
    session.rules.mode = 'time'; // ?time=<seconds> plays a timed match
    session.rules.timeSec = Math.max(5, Number(q.get('time')) || 120);
  }
  const auto = q.get('auto') !== null; // spectate: every slot is a CPU
  session.players = [{ index: 0, type: auto ? 'cpu' : 'human', device: auto ? null : device, character: id, cpuLevel: 3 }];
  const lvl = Math.min(3, Math.max(1, Number(q.get('cpu') ?? 1))) as 1 | 2 | 3;
  for (let i = 1; i < Math.max(2, n); i++) {
    const vs = q.get('vs')?.split(',').filter((c) => c in CHARACTERS); // ?vs=a,b,c picks the other slots
    const pick = vs?.[i - 1] ?? (q.has('mirror') ? id : ids.filter((c) => c !== id)[(i - 1) % (ids.length - 1)]); // ?mirror: everyone plays the same fighter
    session.players.push({ index: i, type: 'cpu', device: null, character: pick, cpuLevel: lvl });
  }
  // ?pal=a,b,c,d picks each slot's palette (outfit and colour)
  q.get('pal')?.split(',').forEach((v, i) => {
    if (session.players[i]) session.players[i].palette = Math.max(0, Number(v) || 0);
  });
}

/**
 * The fighters' sheets in their palettes, built off the main thread when they are not ready yet (a palette nobody picked
 * before, the boss). Calls `done` with each fighter's skin id: at once (returns true) when everything is already there,
 * otherwise once the art workers deliver (returns false: the caller shows a LOADING card meanwhile). `alive` is asked before
 * `done` runs late, so a scene that was left meanwhile is not built.
 */
export function prepareSkins(scene: Phaser.Scene, wants: PaletteWant[], done: (skins: string[]) => void, alive: () => boolean): boolean {
  if (palettesReady(scene, wants)) {
    done(wants.map((w) => ensurePalette(scene, w.data, w.palette)));
    return true;
  }
  ensurePalettesReady(scene, wants)
    .catch((err: unknown) => {
      console.warn('[match] background sheet build failed; building on the main thread', err);
      return wants.map((w) => ensurePalette(scene, w.data, w.palette));
    })
    .then((skins) => {
      if (alive()) done(skins);
    });
  return false;
}
