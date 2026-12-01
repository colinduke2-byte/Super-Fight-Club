/**
 * v70 M3 regressions beside tests/accept/M3.test.ts: edge cancel (EDGE_CANCEL), stale landing lag and the run turnaround
 * burst (RUN_TURN_BURST) leave the neighbouring behaviour alone.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { Button, makeInput, type FighterInput } from '../src/engine/buttons';
import { EDGE_CANCEL, Fighter, RUN_TURN_BURST } from '../src/engine/fighter';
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
});
