/**
 * v70 M3 regressions beside tests/accept/M3.test.ts: edge cancel (EDGE_CANCEL), stale landing lag and the run turnaround
 * burst (RUN_TURN_BURST) leave the neighbouring behaviour alone.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { Button, Sprint, makeInput, type FighterInput } from '../src/engine/buttons';
import { EDGE_CANCEL, Fighter, RUN_TURN_BURST, RUN_TURN_MIN_SPEED } from '../src/engine/fighter';
import { World } from '../src/engine/world';
import { STAGES } from '../src/stages';

const inp = (o: Partial<FighterInput> = {}): FighterInput => ({ ...makeInput(), ...o });

function setup(id: string, x: number, y: number): { world: World; f: Fighter } {
  const world = new World(STAGES.classic);
  const f = new Fighter(0, CHARACTERS[id]);
  world.addFighter(f);
  f.spawn(x, y);
  for (let i = 0; i < 40; i++) world.step([makeInput()]);
  return { world, f };
}

describe('M3 regressions', () => {
  it('both mechanics are on', () => {
    expect(EDGE_CANCEL).toBe(true);
    expect(RUN_TURN_BURST).toBe(true);
    expect(RUN_TURN_MIN_SPEED).toBe(0.8);
  });

  it('a running Attack with the stick forward is still a dash attack', () => {
    const { world, f } = setup('nova', -150, -2);
    for (let i = 0; i < 30; i++) world.step([inp({ stickX: 1 })]);
    world.step([inp({ stickX: 1, pressed: Button.Attack, held: Button.Attack })]);
    expect(f.move?.id).toBe('dashAttack');
    expect(f.facing).toBe(1);
  });

  it('an edge-cancelled jab can jump on the next frame (coyote, as for a walk-off)', () => {
    const { world, f } = setup('nova', 80, -72);
    while (f.x < 135) world.step([inp({ stickX: 1 })]);
    world.step([inp({ pressed: Button.Attack, held: Button.Attack })]);
    expect(f.move?.id).toBe('jab1');
    let n = 0;
    while (f.grounded && n++ < 60) world.step([makeInput()]);
    expect(f.state).toBe('air');
    const jumps = f.jumpsLeft;
    world.step([inp({ pressed: Button.Jump, held: Button.Jump })]);
    expect(f.vy).toBeLessThan(0);
    expect(f.jumpsLeft).toBe(jumps); // the coyote jump is the ground jump, not a double jump
  });

  it('a slow walk reversal turns without a dash burst', () => {
    const { world, f } = setup('nova', -150, -2);
    const dashes: number[] = [];
    world.listener = (type) => {
      if (type === 'dash') dashes.push(world.tick);
    };
    for (let i = 0; i < 45; i++) world.step([inp({ stickX: 0.4 })]);
    for (let i = 0; i < 20; i++) world.step([inp({ stickX: -0.4 })]);
    expect(f.facing).toBe(-1);
    expect(dashes).toEqual([]);
  });

  it('reversing a run and letting go of the stick mid-skid brakes to a stop (no burst)', () => {
    const { world, f } = setup('nova', -150, -2);
    for (let i = 0; i < 45; i++) world.step([inp({ stickX: 1 })]);
    world.step([inp({ stickX: -1 })]);
    for (let i = 0; i < 30; i++) world.step([makeInput()]);
    expect(f.vx).toBe(0);
    expect(f.state).toBe('idle');
  });

  /** x every frame for 20 frames of stick-back, plus every 'dash' event. */
  const reverse = (world: World, f: Fighter): { xs: number[]; dashes: number } => {
    let dashes = 0;
    world.listener = (type) => {
      if (type === 'dash') dashes++;
    };
    const xs: number[] = [];
    for (let i = 0; i < 20; i++) {
      world.step([inp({ stickX: -1 })]);
      xs.push(+f.x.toFixed(2));
    }
    return { xs, dashes };
  };
  const near = (got: number[], want: number[]): void => {
    for (let i = 0; i < want.length; i++) expect(got[i]).toBeCloseTo(want[i], 1);
  };

  it('a 5-frame step then stick back turns exactly as on main (no burst: the skid did not start at run speed)', () => {
    // a human's device (Sprint.Managed: a raw stick snap is not a dash); traces recorded on main af250b4
    const MAIN: Record<string, number[]> = {
      nova: [-145.17, -144.55, -144.22, -144.2, -144.47, -145.01, -145.8, -146.86, -148.17, -149.75, -151.58, -153.68, -155.98, -158.28, -160.58, -162.88, -165.18, -167.48, -169.78, -172.08],
      brick: [-145.95, -145.48, -145.29, -145.38, -145.69, -146.22, -146.97, -147.94, -149.13, -150.54, -152.17, -154.02, -156.02, -158.02, -160.02, -162.02, -164.02, -166.02, -168.02, -170.02],
    };
    const human = (o: Partial<FighterInput> = {}): FighterInput => inp({ held: Sprint.Managed, ...o });
    for (const id of Object.keys(MAIN)) {
      const world = new World(STAGES.classic);
      const f = new Fighter(0, CHARACTERS[id]);
      world.addFighter(f);
      f.spawn(-150, -2);
      for (let i = 0; i < 40; i++) world.step([human()]);
      for (let i = 0; i < 5; i++) world.step([human({ stickX: 1 })]);
      let dashes = 0;
      world.listener = (type) => {
        if (type === 'dash') dashes++;
      };
      const xs: number[] = [];
      for (let i = 0; i < 20; i++) {
        world.step([human({ stickX: -1 })]);
        xs.push(+f.x.toFixed(2));
      }
      expect(dashes, id).toBe(0);
      near(xs, MAIN[id]);
    }
  });

  it('landing with full air drift then stick back turns exactly as on main (no burst: the skid did not start in a run)', () => {
    // obelisk and halcyon drift in the air at 0.99x / 0.94x their run speed; traces recorded on main af250b4
    const MAIN: Record<string, number[]> = {
      obelisk: [-107.01, -105.73, -104.85, -104.29, -104.05, -104.13, -104.45, -105.01, -105.81, -106.85, -108.13, -109.65, -111.41, -113.41, -115.43, -117.45, -119.47, -121.49, -123.51, -125.53],
      halcyon: [-94.32, -92.84, -91.76, -91.08, -90.72, -90.68, -90.96, -91.54, -92.42, -93.6, -95.08, -96.86, -98.94, -101.29, -103.64, -105.99, -108.34, -110.69, -113.04, -115.39],
    };
    for (const id of Object.keys(MAIN)) {
      const { world, f } = setup(id, -150, -2);
      world.step([inp({ stickX: 1, pressed: Button.Jump, held: Button.Jump })]);
      let n = 0;
      while (f.grounded && n++ < 10) world.step([inp({ stickX: 1 })]);
      n = 0;
      while (!f.grounded && n++ < 120) world.step([inp({ stickX: 1 })]);
      const r = reverse(world, f);
      expect(r.dashes, id).toBe(0);
      near(r.xs, MAIN[id]);
    }
  });

  it('Vex dash special, then back + Attack is still a dash attack facing forward (dash state keeps its dash attack)', () => {
    const { world, f } = setup('vex', -150, -2);
    world.step([inp({ stickX: 1 })]);
    expect(f.state).toBe('dash');
    world.step([inp({ stickX: 1 })]);
    world.step([inp({ stickX: -1, pressed: Button.Attack, held: Button.Attack })]);
    expect(f.move?.id).toBe('dashAttack');
    expect(f.facing).toBe(1);
  });
});
