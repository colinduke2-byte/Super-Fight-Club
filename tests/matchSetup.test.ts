import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Button, makeInput } from '../src/engine/buttons';
import { CHARACTERS } from '../src/characters';
import { createProfile, reloadProfiles, setActiveProfiles } from '../src/game/profiles';
import { slotLabels } from '../src/scenes/match/labels';
import { memStorage } from './tools/memStorage';
import { rollMatchSeed } from '../src/game/matchSeed';
import { decodeReplay, encodeReplay, replayMeta, ReplayRecorder, replayRunnerSetup, ReplaySim, type Replay } from '../src/game/replay';
import { MatchRunner } from '../src/game/runner';
import { DEFAULT_RULES, newSession, session, type PlayerSlot } from '../src/game/session';
import { MatchControllers } from '../src/scenes/match/controllers';
import { resolveMatchSetup, type MatchSetup } from '../src/scenes/match/setup';

const g = globalThis as { location?: { search: string } };
beforeEach(() => {
  Object.assign(session, newSession());
  g.location = { search: '' };
});
afterEach(() => {
  delete g.location;
});

const cpu = (index: number, character: string, o: Partial<PlayerSlot> = {}): PlayerSlot => ({ index, type: 'cpu', device: null, character, cpuLevel: 3, ...o });

/** Plays the match `setup` describes the way the match scene does; item drop spots as text, and the finished recording. */
function play(setup: MatchSetup, ticks: number): { drops: string; hash: number; opening: string; replay: Replay } {
  const r = new MatchRunner(setup.runner);
  const ctl = new MatchControllers(setup.slots, r, { replay: false, isTraining: false, isLaunch: false, seed: setup.seed });
  const drops: string[] = [];
  const live = new Set<number>();
  const moves: string[] = [];
  r.subscribe((type, f) => {
    if (type === 'moveStart' && f?.id === 1 && f.move) moves.push(f.move.id);
  });
  for (let t = 0; t < ticks && !r.over; t++) {
    ctl.updateControllers(r.fighters, r.world);
    setup.recorder?.record(ctl.inputs);
    r.step(ctl.inputs);
    r.world.items.forEach((it, i) => {
      if (it.active && !live.has(i)) drops.push(`${it.kind}@${Math.round(it.x)}`);
      if (it.active) live.add(i);
      else live.delete(i);
    });
  }
  return { drops: drops.join(' '), hash: r.world.hash(), opening: moves.slice(0, 12).join(' '), replay: setup.recorder!.finish() };
}

describe('match setup', () => {
  it('training plays its own rules, not the last versus modifiers, form and ratios', () => {
    session.mode = 'training';
    session.stage = 'classic';
    session.players = [cpu(0, 'vex', { type: 'human' }), cpu(1, 'brick')];
    session.rules = { ...DEFAULT_RULES, modifier: 'giant', stageForm: 'plain', damageRatio: 2, launchRate: 0.5 };
    const s = resolveMatchSetup();
    const r = new MatchRunner(s.runner);
    expect(s.stage.form ?? 'normal').toBe('normal');
    expect(r.world.config.damageRatio ?? 1).toBe(1);
    expect(r.fighters.map((f) => f.stats.weight)).toEqual([CHARACTERS.vex.stats.weight, CHARACTERS.brick.stats.weight]);
  });

  it('a replay from the vault labels its fighters P1-P4, not with the names playing now', () => {
    memStorage();
    reloadProfiles();
    const p = createProfile('ANNA');
    setActiveProfiles([p.ok ? p.profile.id : null]);
    const slots = [cpu(0, 'vex'), cpu(1, 'brick'), cpu(2, 'nova'), cpu(3, 'overseer', { boss: true })];
    const recorded = [{ character: 'vex', type: 'human' as const }, { character: 'brick', type: 'human' as const }, { character: 'nova', type: 'cpu' as const }, { character: 'overseer', type: 'cpu' as const, boss: true }];
    expect(slotLabels(slots, { recorded, named: false })).toEqual(['P1', 'P2', 'CPU', 'BOSS']);
    expect(slotLabels(slots, { recorded, named: true })).toEqual(['ANNA', 'P2', 'CPU', 'BOSS']);
    setActiveProfiles([]);
  });
});

describe('match seeds', () => {
  it('rolls a seed per match; dev URL runs keep the fixed one unless they name one', () => {
    expect(rollMatchSeed('', () => 0.5)).toBe(2 ** 31);
    expect(rollMatchSeed('?stage=classic&players=2')).toBeUndefined();
    expect(rollMatchSeed('?char=vex')).toBeUndefined();
    expect(rollMatchSeed('?stage=classic&seed=7')).toBe(7);
  });

  it('two matches of the same setup get different drops and CPUs; the same seed repeats, and the replay plays back exactly', () => {
    const start = (search = ''): MatchSetup => {
      g.location = { search };
      session.mode = 'versus';
      session.stage = 'classic';
      session.players = [cpu(0, 'brick'), cpu(1, 'vex')];
      session.rules = { ...DEFAULT_RULES, items: 2 };
      return resolveMatchSetup();
    };
    const a = play(start('?seed=11'), 1500);
    const b = play(start('?seed=12'), 1500);
    const again = play(start('?seed=11'), 1500);
    expect(a.drops).not.toBe('');
    expect(b.drops).not.toBe(a.drops);
    expect(again.hash).toBe(a.hash);
    expect(start().seed).not.toBe(start().seed);
    // through the share-code codec, headless (seeking) and as the scene sets a replay up
    const { replay } = decodeReplay(encodeReplay(a.replay, replayMeta(a.replay, null, 1)));
    expect(replay.seed).toBe(11);
    const sim = new ReplaySim(replay);
    sim.runTo(Infinity);
    expect(sim.runner.world.hash()).toBe(a.hash);
    session.replay = replay;
    session.watchReplay = true;
    expect(resolveMatchSetup().runner.itemSeed).toBe(11);
  });

  it('a replay without a seed (saved before seeds were stored) keeps the old fixed drops', () => {
    g.location = { search: '?stage=classic&players=2' };
    session.players = [cpu(0, 'brick'), cpu(1, 'vex')];
    session.rules = { ...DEFAULT_RULES, items: 2 };
    const old = play(resolveMatchSetup(), 1500);
    expect(old.replay.seed).toBeUndefined();
    const sim = new ReplaySim(old.replay);
    expect(sim.runner.world.itemSeed).toBe(12345);
    sim.runTo(Infinity);
    expect(sim.runner.world.hash()).toBe(old.hash);
  });

  it('SMASH ATTACKS changed mid-match (pause menu) is recorded, so the replay stays in step', () => {
    const rules = { ...DEFAULT_RULES };
    const players = ['brick', 'vex'].map((character) => ({ character }));
    const rec = new ReplayRecorder('classic', rules, players, true);
    const r = new MatchRunner(replayRunnerSetup({ stage: 'classic', rules, players, smashFlick: true, ticks: 0, sticks: new Float64Array(), buttons: new Int32Array() }));
    const ins = [makeInput(), makeInput()];
    const moves: string[] = [];
    r.subscribe((type, f) => {
      if (type === 'moveStart' && f?.id === 0 && f.move) moves.push(f.move.id);
    });
    for (let t = 0; t < 400; t++) {
      // a side flick with attack every 100 ticks: a smash with STICK FLICK, a tilt with BUTTON ONLY
      const on = t % 100 >= 60 && t % 100 < 63;
      ins[0].stickX = on ? 1 : 0;
      ins[0].held = on ? Button.Attack : 0;
      ins[0].pressed = t % 100 === 60 ? Button.Attack : 0;
      ins[0].released = t % 100 === 63 ? Button.Attack : 0;
      r.smashFlick = t < 200 || t >= 300;
      rec.record(ins, r.smashFlick);
      r.step(ins);
    }
    expect(moves[1]).toBe('fsmash');
    expect(moves[2]).not.toBe('fsmash');
    const live = rec.finish();
    expect(live.flickChanges).toEqual([[200, false], [300, true]]);
    const { replay } = decodeReplay(encodeReplay(live, replayMeta(live, null, 1)));
    expect(replay.flickChanges).toEqual(live.flickChanges);
    const sim = new ReplaySim(replay);
    sim.runTo(Infinity);
    expect(sim.runner.world.hash()).toBe(r.world.hash());
  });

  it('the Overseer opens differently from match to match, and its replay stays in step', () => {
    const start = (seed: number): MatchSetup => {
      g.location = { search: `?seed=${seed}` };
      session.mode = 'arcade';
      session.stage = 'apex';
      session.players = [cpu(0, 'vex', { stocks: 3 }), cpu(1, 'overseer', { stocks: 2, boss: true })];
      return resolveMatchSetup();
    };
    const runs = [21, 22, 23].map((s) => play(start(s), 2400));
    expect(new Set(runs.map((r) => r.opening)).size).toBeGreaterThan(1);
    for (const r of runs) {
      const sim = new ReplaySim(r.replay);
      sim.runTo(Infinity);
      expect(sim.runner.world.hash()).toBe(r.hash);
    }
  });
});

