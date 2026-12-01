import { settings } from '../settings';

/** How a KO is shown: the existing blast, or one of the two top-zone variants. */
export type KoStyle = 'blast' | 'star' | 'screen';

export interface KoStyleInput {
  koX: number;
  koY: number;
  blast: { left: number; right: number; top: number; bottom: number };
  /** Any integer, e.g. world.tick * 4 + fighter.id. Never Math.random. */
  seed: number;
  /** Omitted: read settings.reduceMotion. */
  reduceMotion?: boolean;
}

/** Integer hash (murmur3 finaliser) so seeds that step by 4 still spread evenly over both variants. */
function mix(n: number): number {
  let h = n | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Pure presentation choice: a top-zone KO (not past a side or the bottom) is a star or a screen KO; everything else is the blast. */
export function koStyle(input: KoStyleInput): KoStyle {
  const { koX, koY, blast } = input;
  if (input.reduceMotion ?? settings.reduceMotion) return 'blast';
  if (koY >= blast.top || koX < blast.left || koX > blast.right) return 'blast';
  return mix(input.seed) & 1 ? 'screen' : 'star';
}
