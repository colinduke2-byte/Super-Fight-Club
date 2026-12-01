/**
 * Acceptance check for v70 stream A1, "Match-state music".
 *
 * Contract (everything below is what the worker must provide):
 *
 * 1. `src/audio/matchMusic.ts` exports a pure function
 *      musicIntensity(state: { stocks: number[]; timeLeft: number | null; suddenDeath: boolean }): 0 | 1
 *    - `stocks`: stocks left per fighter (an entry of 0 is an eliminated fighter and does not count); `[]` for a pure
 *      timed match.
 *    - `timeLeft`: seconds left on the match clock, `null` when the match has no clock.
 *    - Returns 1 when any fighter still in the match has exactly 1 stock left, or `timeLeft !== null && timeLeft <= 30`,
 *      or `suddenDeath` is true; otherwise 0. (Whether a 1-stock match is intense from the start is not tested.)
 *
 * 2. `Music` (src/audio/music.ts) gains `setIntensity(level: 0 | 1): void` and a getter `intensity: 0 | 1`.
 *    - At 1 the playing track shifts to a higher-intensity arrangement (extra percussion / arpeggio layer and/or a tempo
 *      lift) WITHOUT restarting the song (songTime keeps advancing). Rendered (classic, seeded, switched at 20 s): the
 *      output before 19.8 s is identical to intensity 0 (difference < -60 dB), the 20..21 s window differs by more than
 *      -24 dB (relative to intensity 0), and so does every 4 s window from 21 s to 80 s.
 *    - `play()` of a different track and `stop()` reset intensity to 0.
 *    - For every stage track (the music of every stage in STAGES except the mode tracks launch / targets / training and
 *      the boss's own phase music), the intensity-1 full song:
 *        a. stays within the musicLevels limits: integrated within MUSIC_TARGET +/- 1 dB, peak below -3 dBFS;
 *        b. differs clearly from intensity 0: the difference signal is no more than 14 dB under the intensity-0 song,
 *           AND it is busier or louder: `fluxRate` (defined below) at least 2% higher OR integrated loudness at least
 *           0.4 dB higher.
 *
 * 3. A "final stock" stinger: the sound name `'finalStock'` is in SOUND_NAMES (src/audio/soundMap.ts), has a
 *    LOUDNESS_TARGET no louder than 'ko', and renders (measureSound) as a cue audible above -60 dBFS for 0.25 s .. 2.5 s,
 *    momentary loudness within 1.5 dB of its target (the existing audioLevels checks also apply to it).
 *
 * 4. Wiring: the match scene (src/scenes/MatchScene.ts or src/scenes/match/*.ts) calls `musicIntensity(` and
 *    `setIntensity(`, and plays `'finalStock'`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSIC_TARGET, Music, loopSeconds } from '../../src/audio/music';
import { LOUDNESS_TARGET, sfx } from '../../src/audio/sfx';
import { SOUND_NAMES, type SoundName } from '../../src/audio/soundMap';
import { TRACKS } from '../../src/audio/tracks';
import { settings } from '../../src/settings';
import { STAGES } from '../../src/stages';
import { measureSound } from '../audioMeasure';
import { RenderCtx, lufs, peakDb, seeded } from '../audioRender';

type Level = 0 | 1;
interface IntensityMusic {
  setIntensity(level: Level): void;
  readonly intensity: Level;
}
type IntensityFn = (state: { stocks: number[]; timeLeft: number | null; suddenDeath: boolean }) => Level;

const SR = 24000;
const SLOW = { timeout: 180000 };
const MODE_TRACKS = new Set(['launch', 'targets', 'training', 'boss', 'boss2']);
const STAGE_TRACKS = [...new Set(Object.values(STAGES).map((s) => s.music ?? ''))].filter((id) => id && !MODE_TRACKS.has(id)).sort();

const im = (m: Music): IntensityMusic => m as unknown as IntensityMusic;

/** Render `seconds` of a track with the real scheduler, dry and at full volume (as tests/audioMeasure.ts does). */
function renderSong(id: string, seconds: number, opts: { intensity?: Level; switchAt?: number; probe?: (m: Music, t: number) => void } = {}): Float32Array {
  const before = { m: settings.masterVolume, mu: settings.musicVolume };
  settings.masterVolume = 1;
  settings.musicVolume = 1;
  try {
    return seeded(() => {
      const ctx = new RenderCtx(SR);
      sfx.attach(ctx as unknown as BaseAudioContext);
      const mix = (sfx as unknown as { mix: { disconnect(): void; connect(n: unknown): void } }).mix;
      mix.disconnect();
      mix.connect(ctx.destination);
      const m = new Music();
      m.play(id);
      if (opts.intensity === 1) im(m).setIntensity(1);
      let switched = false;
      const x = ctx.render(seconds, (t) => {
        if (opts.switchAt !== undefined && !switched && t >= opts.switchAt) {
          im(m).setIntensity(1);
          switched = true;
        }
        m.tick();
        opts.probe?.(m, t);
      });
      m.stop();
      return x;
    });
  } finally {
    settings.masterVolume = before.m;
    settings.musicVolume = before.mu;
  }
}

const rms = (x: Float32Array, a = 0, b = x.length): number => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};
/** dB of (a - b) relative to b, over samples [from, to). */
function diffDb(a: Float32Array, b: Float32Array, from = 0, to = Math.min(a.length, b.length)): number {
  let d = 0,
    r = 0;
  for (let i = from; i < to; i++) {
    const e = a[i] - b[i];
    d += e * e;
    r += b[i] * b[i];
  }
  return 10 * Math.log10((d + 1e-20) / (r + 1e-20));
}

/**
 * Rhythmic activity ("flux rate"): the signal's first difference (a crude high-pass that favours attacks) in 128-sample
 * frames (5.3 ms at 24 kHz); the sum of every rise in frame RMS from one frame to the next, divided by the sum of the frame
 * RMS, times frames per second. Level-independent; more attacks per second (a faster tempo, an extra percussion or
 * arpeggio layer) raise it.
 */
function fluxRate(x: Float32Array, sr = SR): number {
  const F = 128;
  const n = Math.floor(x.length / F);
  const e = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = f * F + 1; i < (f + 1) * F; i++) {
      const d = x[i] - x[i - 1];
      s += d * d;
    }
    e[f] = Math.sqrt(s);
  }
  let up = 0,
    tot = 0;
  for (let f = 1; f < n; f++) {
    up += Math.max(0, e[f] - e[f - 1]);
    tot += e[f];
  }
  return (up / Math.max(tot, 1e-12)) * (sr / F);
}

describe('A1 match-state music: when the match turns intense', () => {
  it('musicIntensity: a fighter on its last stock, the final 30 s, or sudden death', async () => {
    const mod = (await import('../../src/audio/' + 'matchMusic')) as { musicIntensity: IntensityFn };
    const f = mod.musicIntensity;
    expect(typeof f).toBe('function');
    const S = (stocks: number[], timeLeft: number | null = null, suddenDeath = false) => f({ stocks, timeLeft, suddenDeath });
    // stock matches
    expect(S([3, 3])).toBe(0);
    expect(S([2, 2, 3, 2])).toBe(0);
    expect(S([3, 1])).toBe(1);
    expect(S([1, 1])).toBe(1);
    expect(S([2, 3, 1, 2])).toBe(1);
    // an eliminated fighter (0 stocks) is not "on its last stock"
    expect(S([2, 0, 3])).toBe(0);
    expect(S([0, 1, 2])).toBe(1);
    // timed matches
    expect(S([], 180)).toBe(0);
    expect(S([], 31)).toBe(0);
    expect(S([], 30.5)).toBe(0);
    expect(S([], 30)).toBe(1);
    expect(S([], 12.5)).toBe(1);
    expect(S([], 0)).toBe(1);
    // stock + time
    expect(S([3, 3], 25)).toBe(1);
    expect(S([3, 3], 90)).toBe(0);
    // sudden death, whatever else
    expect(S([], null, true)).toBe(1);
    expect(S([3, 3], 200, true)).toBe(1);
    expect(S([1, 1], 0, true)).toBe(1);
  });

  it('Music.setIntensity: defaults to 0, holds 1, and play() of another track or stop() resets it', () => {
    const m = new Music();
    expect(typeof im(m).setIntensity).toBe('function');
    expect(im(m).intensity).toBe(0);
    m.play('classic');
    im(m).setIntensity(1);
    expect(im(m).intensity).toBe(1);
    m.play('classic'); // same track: keeps playing as is
    expect(im(m).intensity).toBe(1);
    m.play('ring');
    expect(im(m).intensity).toBe(0);
    im(m).setIntensity(1);
    m.stop();
    expect(im(m).intensity).toBe(0);
  });
});

describe('A1 match-state music: rendered', () => {
  it('stage tracks under test', () => {
    expect(STAGE_TRACKS.length).toBeGreaterThanOrEqual(8);
    for (const id of STAGE_TRACKS) expect(TRACKS[id], id).toBeDefined();
  });

  it('the shift starts within 1 s, does not restart the song, and stays (classic, switched at 20 s)', SLOW, () => {
    expect(typeof im(new Music()).setIntensity).toBe('function');
    const SW = 20;
    const END = 80;
    let before = 0,
      after = 0;
    const base = renderSong('classic', END);
    const lifted = renderSong('classic', END, {
      switchAt: SW,
      probe: (m, t) => {
        if (t < SW) before = m.songTime;
        else if (t >= SW + 5 && t < SW + 5.02) after = m.songTime;
      },
    });
    // nothing changes before the switch
    expect(diffDb(lifted, base, 0, Math.floor((SW - 0.2) * SR))).toBeLessThan(-60);
    // audible within 1 s
    expect(diffDb(lifted, base, SW * SR, (SW + 1) * SR)).toBeGreaterThan(-24);
    // the song carries on from where it was
    expect(after).toBeGreaterThan(before);
    // and the shift holds: every 4 s window from 21 s to the end differs
    for (let t = SW + 1; t + 4 <= END; t += 4) expect(diffDb(lifted, base, t * SR, (t + 4) * SR), `${t}s`).toBeGreaterThan(-24);
  });

  for (const id of STAGE_TRACKS) {
    it(`${id}: the intensity-1 song stays in the music level limits and is clearly busier or louder than intensity 0`, SLOW, () => {
      expect(typeof im(new Music()).setIntensity).toBe('function');
      const secs = loopSeconds(TRACKS[id]) + 0.3;
      const x0 = renderSong(id, secs, { intensity: 0 });
      const x1 = renderSong(id, secs, { intensity: 1 });
      const l0 = lufs(x0, SR).integrated;
      const l1 = lufs(x1, SR).integrated;
      expect(l1).toBeGreaterThan(MUSIC_TARGET - 1);
      expect(l1).toBeLessThan(MUSIC_TARGET + 1);
      expect(peakDb(x1)).toBeLessThan(-3);
      expect(rms(x1)).toBeGreaterThan(0);
      // not a subtle nudge
      expect(diffDb(x1, x0)).toBeGreaterThan(-14);
      const r0 = fluxRate(x0);
      const r1 = fluxRate(x1);
      const busier = r1 >= r0 * 1.02;
      const louder = l1 >= l0 + 0.4;
      expect(busier || louder, `flux rate ${r0.toFixed(2)} -> ${r1.toFixed(2)}, LUFS ${l0.toFixed(2)} -> ${l1.toFixed(2)}`).toBe(true);
    });
  }
});

describe('A1 final-stock stinger', () => {
  it("'finalStock' is a sound with a loudness target no louder than a KO", () => {
    expect(SOUND_NAMES as readonly string[]).toContain('finalStock');
    const T = LOUDNESS_TARGET as Record<string, number>;
    expect(typeof T.finalStock).toBe('number');
    expect(T.finalStock).toBeLessThanOrEqual(T.ko);
  });

  it("'finalStock' renders as a short audible cue near its target", SLOW, () => {
    expect(SOUND_NAMES as readonly string[]).toContain('finalStock');
    const m = measureSound('finalStock' as SoundName);
    const T = (LOUDNESS_TARGET as Record<string, number>).finalStock;
    expect(m.momentary).toBeGreaterThan(T - 1.5);
    expect(m.momentary).toBeLessThan(T + 1.5);
    let s = -1,
      e = -1;
    const th = Math.pow(10, -60 / 20);
    for (let i = 0; i < m.x.length; i++)
      if (Math.abs(m.x[i]) > th) {
        if (s < 0) s = i;
        e = i;
      }
    const span = (e - s) / 48000;
    expect(span).toBeGreaterThan(0.25);
    expect(span).toBeLessThan(2.5);
  });
});

describe('A1 wiring', () => {
  it('the match scene drives the music intensity and plays the stinger', () => {
    const root = join(__dirname, '../../src/scenes');
    const files = [join(root, 'MatchScene.ts'), ...readdirSync(join(root, 'match')).filter((n) => n.endsWith('.ts')).map((n) => join(root, 'match', n))];
    const src = files.map((p) => readFileSync(p, 'utf8')).join('\n');
    expect(src).toMatch(/musicIntensity\(/);
    expect(src).toMatch(/setIntensity\(/);
    expect(src).toMatch(/['"]finalStock['"]/);
  });
});
