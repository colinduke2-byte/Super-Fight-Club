import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { makeInput } from '../src/engine/buttons';
import { Fighter } from '../src/engine/fighter';
import { World } from '../src/engine/world';
import { STAGES } from '../src/stages';

// v70 (M2 deferred item): a launch clears any landing lag the fighter was serving, so the landing after it is a plain one.
describe('launch clears landing lag', () => {
  it('a fighter launched out of a long landing lands with plain landing frames afterwards', () => {
    const world = new World(STAGES.classic);
    const f = new Fighter(0, CHARACTERS.brick);
    world.addFighter(f);
    f.spawn(0, -1, 1);
    const inp = makeInput();
    for (let t = 0; t < 30; t++) world.step([inp]);
    // serving a 30-frame landing lag (a heavy aerial's), then launched by a weak upward hit
    f.setState('landing');
    f.lagFrames = 30;
    world.step([inp]);
    f.launch(0, -4, 6);
    let landed = -1;
    let actable = -1;
    for (let t = 0; t < 200; t++) {
      world.step([inp]);
      if (landed < 0 && f.state === 'landing') landed = t;
      if (landed >= 0 && f.state !== 'landing') {
        actable = t;
        break;
      }
    }
    expect(landed, 'it landed').toBeGreaterThanOrEqual(0);
    expect(actable - landed, 'landing frames after the launch').toBeLessThan(20);
  });
});
