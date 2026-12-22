import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('../src/audio/announcer', () => ({ announcer: { say: () => undefined } }));
vi.mock('../src/audio/sfx', () => ({ sfx: { play: () => undefined } }));
vi.mock('../src/ui/menuKit', () => ({ COLORS: {} }));
vi.mock('../src/ui/RunSummary', () => ({ RunSummary: class { visible = false; show(): void {} } }));

import { resetLaunchBoardCache } from '../src/game/launch';
import { invalidateRecordsCache } from '../src/game/records';
import { LaunchMode } from '../src/scenes/match/launchMode';
import { memStorage } from './tools/memStorage';

/** The end banner of a contest whose best attempt flew `distance` metres. */
function endBanner(distance: number): string {
  const lc = { attachPlayer: () => undefined, total: 3, distance, bestDamage: 90, bestAttempt: 0, attempts: [{ distance, damage: 90 }], phase: 'done', over: true };
  const scene = { fighters: [{}], slots: [{ character: 'vex' }], setup: { stage: { id: 'launch' } }, st: {}, hud: {}, uiLayer: {}, ctl: { inputs: [] } };
  const mode = new LaunchMode(scene as never, lc as never);
  mode.afterStep();
  let text = '';
  const banner = { setText: (t: string) => ((text = t), banner), setVisible: () => banner, setTint: () => banner };
  mode.overBanner(banner as never);
  return text;
}

describe('Launch Contest end banner', () => {
  beforeEach(() => {
    memStorage();
    invalidateRecordsCache();
    resetLaunchBoardCache();
  });

  it('says NEW RECORD only when the records took it (distances are kept rounded, as shown)', () => {
    expect(endBanner(80.02)).toBe('80.0 M\nNEW RECORD!');
    expect(endBanner(80.04)).toBe('80.0 M'); // the same 80.0 again
    expect(endBanner(80.1)).toBe('80.1 M\nNEW RECORD!');
    expect(endBanner(70)).toBe('70.0 M');
  });
});
