import { chordAtStep, STEPS_PER_BAR, type MusicEvent, type Track } from './tracks';

/** Master switch for the match-state music shift (false: the music never changes intensity). */
export const MATCH_MUSIC_INTENSITY = true;
/** Seconds left on a timed match's clock at which the music turns intense. */
export const FINAL_SECONDS = 30;

export interface MatchMusicState {
  /** Stocks left per fighter (0 = eliminated, ignored); empty for a pure timed match. */
  stocks: number[];
  /** Seconds left on the match clock, null when there is none. */
  timeLeft: number | null;
  suddenDeath: boolean;
}

/** 1 when any fighter still in the match is on its last stock, the clock is in its last 30 s, or it is sudden death. */
export function musicIntensity(s: MatchMusicState): 0 | 1 {
  if (!MATCH_MUSIC_INTENSITY) return 0;
  if (s.suddenDeath) return 1;
  if (s.timeLeft !== null && s.timeLeft <= FINAL_SECONDS) return 1;
  return s.stocks.some((n) => n === 1) ? 1 : 0;
}

/** Arpeggio contour (chord-tone index) of the intensity layer, one entry per sixteenth. */
const CONTOUR = [0, 1, 2, 3, 2, 1, 2, 3];

/**
 * The extra notes of the high-intensity arrangement at a step: a sixteenth-note hat with accents, a snare on the
 * backbeat's ghost, and a bright octave arpeggio that follows the track's own chords. Pure data, played on top of the
 * normal events, so the song keeps its place and its form.
 */
export function intensityEvents(track: Track, step: number): MusicEvent[] {
  const i = ((step % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
  const out: MusicEvent[] = [];
  out.push({ voice: 'hat', midi: 0, steps: 1, vel: i % 4 === 0 ? 0.9 : i % 2 === 0 ? 0.7 : 0.45 });
  if (i === 6 || i === 14) out.push({ voice: 'snare', midi: 0, steps: 1, vel: 0.35 });
  const ch = chordAtStep(track, step);
  const tri = [0, ch.minor ? 3 : 4, 7, 12];
  out.push({ voice: 'arp', midi: ch.root + 24 + tri[CONTOUR[i % CONTOUR.length]], steps: 1, vel: i % 4 === 0 ? 0.9 : 0.6 });
  return out;
}
