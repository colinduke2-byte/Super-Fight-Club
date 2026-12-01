import { describe, expect, it } from 'vitest';
import { punishWindow } from '../src/ai/cpu';
import { brick } from '../src/characters/brick';
import { makeInput } from '../src/engine/buttons';
import { deliverHit, hitsShieldBubble } from '../src/engine/combat';
import { Fighter, JAB_RESET_FRAMES, JAB_RESET_MAX, JAB_RESET_MAX_DAMAGE } from '../src/engine/fighter';
import type { CharacterData, CharacterStats } from '../src/engine/types';
import { World } from '../src/engine/world';
import { sandboxStage } from '../src/stages/sandbox';

const withStats = (extra: Partial<CharacterStats>): CharacterData => ({ ...brick, stats: { ...brick.stats, ...extra } });

function pair(data: CharacterData = brick): { world: World; a: Fighter; b: Fighter; events: string[]; tick: () => void } {
  const world = new World(sandboxStage);
  const a = new Fighter(0, brick);
  const b = new Fighter(1, data);
  world.addFighter(a);
  world.addFighter(b);
  a.spawn(-20, -1, 1);
  b.spawn(20, -1, -1);
  const events: string[] = [];
  world.listener = (t) => events.push(t as string);
  const tick = (): void => world.step([makeInput(), makeInput()]);
  for (let i = 0; i < 125; i++) tick();
  b.invuln = 0;
  events.length = 0;
  return { world, a, b, events, tick };
}

const hit = (r: ReturnType<typeof pair>, moveId: string): void => {
  const hb = brick.moves[moveId].hitboxes[0];
  deliverHit(r.world, { atk: r.a, ownerId: r.a.id, def: r.b, hb, damage: hb.damage, facing: 1, originX: r.a.x, kbMult: 1 });
};

describe('per-fighter defensive stats: every consumer', () => {
  it('defaults are today’s constants', () => {
    const f = new Fighter(0, brick);
    expect([f.rollFrames, f.rollSpeed, f.spotdodgeFrames, f.airDodgeSpeed]).toEqual([32, 3.4, 24, 4.6]);
    expect(f.rollInvuln).toEqual([3, 22]);
    expect(f.spotdodgeInvuln).toEqual([2, 20]);
  });

  it('a shorter roll / spot dodge scales its intangibility window proportionally', () => {
    const f = new Fighter(0, withStats({ rollFrames: 16, spotdodgeFrames: 12 }));
    expect(f.rollInvuln).toEqual([2, 11]); // round(3/2), round(22/2)
    expect(f.spotdodgeInvuln).toEqual([1, 10]);
    // and the roll actually is intangible only on those frames
    const r = pair(withStats({ rollFrames: 16 }));
    r.b.setState('roll');
    (r.b as unknown as { rollDir: number }).rollDir = 1;
    const inv: number[] = [];
    for (let i = 0; i < 20 && r.b.state === 'roll'; i++) {
      r.tick();
      if (r.b.state === 'roll' && r.b.invuln > 0) inv.push(r.b.stateFrame);
    }
    expect(inv[0]).toBe(2);
    expect(inv[inv.length - 1]).toBe(11);
  });

  it('shieldSize scales the bubble the combat hit test uses', () => {
    const base = new Fighter(0, brick);
    const big = new Fighter(1, withStats({ shieldSize: 1.5 }));
    for (const f of [base, big]) {
      f.spawn(0, 0, 1);
      f.shieldHP = 50;
    }
    // a small box just outside the default bubble (radius 20) but inside the 1.5x one (30)
    const cy = -base.h / 2;
    const rect = [25, cy - 1, 2, 2];
    expect(hitsShieldBubble(base, rect)).toBe(false);
    expect(hitsShieldBubble(big, rect)).toBe(true);
  });

  it('the CPU punish window follows the target’s own roll / spot dodge timing', () => {
    const f = new Fighter(0, brick);
    f.setState('roll');
    f.stateFrame = 25;
    expect(punishWindow(f)).toBe(7); // as before: 32 - 25
    f.setState('spotdodge');
    f.stateFrame = 18;
    expect(punishWindow(f)).toBe(6); // 24 - 18
    const g = new Fighter(1, withStats({ rollFrames: 40, spotdodgeFrames: 30 }));
    g.setState('roll');
    g.stateFrame = 25;
    expect(punishWindow(g)).toBe(0); // still intangible (window ends at round(22 * 40 / 32) = 28)
    g.stateFrame = 30;
    expect(punishWindow(g)).toBe(10);
    g.setState('spotdodge');
    g.stateFrame = 23;
    expect(punishWindow(g)).toBe(7);
  });
});

describe('jab reset details', () => {
  it('constants: weak hits up to 7%, two resets, a stand-up of at least 10 frames', () => {
    expect(JAB_RESET_MAX_DAMAGE).toBe(7);
    expect(JAB_RESET_MAX).toBe(2);
    expect(JAB_RESET_FRAMES).toBeGreaterThanOrEqual(10);
  });

  it('the forced stand-up has no invulnerability and lasts JAB_RESET_FRAMES after hitlag', () => {
    const r = pair();
    r.b.setState('downed');
    r.tick();
    hit(r, 'jab1');
    expect(r.b.state).toBe('landing');
    expect(r.b.invuln).toBe(0);
    let n = 0;
    while (r.b.hitlag > 0) r.tick();
    while (r.b.state === 'landing' && n < 100) {
      r.tick();
      n++;
    }
    expect(r.b.state).toBe('idle');
    expect(n).toBe(JAB_RESET_FRAMES);
  });

  it('a new knockdown gets a fresh pair of resets', () => {
    const r = pair();
    for (let k = 0; k < 2; k++) {
      r.b.setState('downed');
      r.tick();
      hit(r, 'jab1');
      while (r.b.hitlag > 0) r.tick();
      hit(r, 'jab1');
      while (r.b.hitlag > 0) r.tick();
      expect(r.b.state).toBe('landing');
      for (let i = 0; i < 60; i++) r.tick();
      expect(r.b.state).toBe('idle');
    }
    expect(r.events.filter((e) => e === 'jabReset').length).toBe(4);
  });

  it('a weak hit on an ordinary landing (not a forced stand-up) is a normal hit', () => {
    const r = pair();
    r.b.lagFrames = 20;
    r.b.setState('landing');
    hit(r, 'jab1');
    expect(r.events).not.toContain('jabReset');
    expect(r.b.state).toBe('hitstun');
  });
});
