import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { makeInput, type FighterInput } from '../src/engine/buttons';
import { Fighter, SDI_DIST } from '../src/engine/fighter';
import type { PlatformDef } from '../src/engine/types';
import { World } from '../src/engine/world';
import { classicStage } from '../src/stages/classic';

const FLOOR: PlatformDef = { x: -300, y: 0, w: 600, h: 80, kind: 'solid', ledges: true };
/** x, y and state of a victim over its hit-stop and the first frames of its launch, flicking (dx, dy) on every other frame. */
function flick(id: string, x: number, dx: number, dy: number, platforms: PlatformDef[], angle = 60): { x: number; y: number }[] {
  const world = new World({ ...classicStage, platforms });
  const [a, b] = ['brick', id].map((c, i) => new Fighter(i, CHARACTERS[c]));
  world.addFighter(a);
  world.addFighter(b);
  a.spawn(-250, -1, 1);
  b.spawn(x, -1, -1);
  const ins: FighterInput[] = [makeInput(), makeInput()];
  for (let i = 0; i < 130; i++) world.step(ins);
  b.receiveHit({ damage: 10, base: 40, scaling: 0.4, angle, direction: 1, hitlag: 12, attackerId: 0 }, world);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < 16; i++) {
    ins[1].stickX = i % 2 === 0 ? dx : 0;
    ins[1].stickY = i % 2 === 0 ? dy : 0;
    world.step(ins);
    out.push({ x: b.x, y: b.y });
  }
  return out;
}

const MAX = SDI_DIST * 3 + 0.01;
const WALL = 100;
const LAYOUTS: Record<string, { x: number; platforms: PlatformDef[] }> = {
  'open floor': { x: 0, platforms: [FLOOR] },
  'beside a wall': { x: WALL - 30, platforms: [FLOOR, { x: WALL, y: -120, w: 60, h: 120, kind: 'solid' }] },
  'under a ceiling': { x: 0, platforms: [FLOOR, { x: -80, y: -110, w: 160, h: 50, kind: 'solid' }] },
};

describe('hit-stop nudges (SDI) and solid ground', () => {
  for (const [name, l] of Object.entries(LAYOUTS)) {
    it(`${name}: no flick moves any fighter further than the nudges themselves`, () => {
      const bad: string[] = [];
      for (const id of Object.keys(CHARACTERS)) {
        if (name === 'under a ceiling' && CHARACTERS[id].body.height > 55) continue; // does not fit under it
        for (const [dx, dy] of [[0, 1], [0.8, 0.8], [-0.8, 0.8], [0, -1], [0.8, -0.8], [1, 0], [-1, 0]]) {
          const still = flick(id, l.x, 0, 0, l.platforms);
          const got = flick(id, l.x, dx, dy, l.platforms);
          // (the last frames are the launch, which the held stick may bend a little)
          for (let i = 0; i < 12; i++) if (Math.abs(got[i].x - still[i].x) > MAX || Math.abs(got[i].y - still[i].y) > MAX) bad.push(`${id} ${dx},${dy} frame ${i}: ${Math.round(got[i].x - still[i].x)},${Math.round(got[i].y - still[i].y)}`);
          const [g, s] = [got[15], still[15]];
          if (Math.abs(g.x - s.x) > MAX + 12 || Math.abs(g.y - s.y) > MAX + 12) bad.push(`${id} ${dx},${dy} after: ${Math.round(g.x - s.x)},${Math.round(g.y - s.y)}`);
        }
      }
      expect(bad).toEqual([]);
    });
  }

  it('a diagonal flick into the floor still slides sideways', () => {
    const still = flick('brick', 0, 0, 0, [FLOOR]);
    const got = flick('brick', 0, 0.8, 0.8, [FLOOR]);
    expect(got[11].x - still[11].x).toBeGreaterThan(SDI_DIST * 1.5);
    expect(got[11].y).toBeCloseTo(still[11].y);
  });
});
