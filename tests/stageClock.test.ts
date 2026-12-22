import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHARACTERS } from '../src/characters';
import { makeInput } from '../src/engine/buttons';
import { hazardPhase } from '../src/engine/hazards';
import { MatchRunner } from '../src/game/runner';
import { STAGES } from '../src/stages';

describe('the stage during a cinematic ultimate', () => {
  it('moving platforms and hazards wait with the fighters, and carry on from where they were', () => {
    const cin = Object.values(CHARACTERS).filter((c) => c.moves.ultimate?.cinematic);
    expect(cin.length).toBeGreaterThan(0);
    for (const c of cin) {
      const r = new MatchRunner({ stage: STAGES.reactor, characters: [c.id, 'brick'], rules: { mode: 'training', stocks: 3, timeLimitSec: 0, respawnDelay: 70 } });
      const ins = [makeInput(), makeInput()];
      const [a, b] = r.fighters;
      const geyser = STAGES.reactor.hazards![0];
      const plats = r.world.platforms.filter((p) => p.moving);
      const eruptions: number[] = [];
      r.subscribe((type) => {
        if (type === 'hazardWarn') eruptions.push(r.world.tick);
      });
      const warnAt = geyser.period - geyser.active - geyser.warn;
      while (r.world.tick < warnAt - 20) r.step(ins);
      const at = plats.map((p) => [p.x, p.y]);
      a.startMove('ultimate', null, r.world);
      r.world.startCinematic(a, b, a.move!);
      let frozen = 0;
      for (let i = 0; i < 1200 && r.world.cinematic; i++) {
        r.step(ins);
        frozen++;
        expect(plats.map((p) => [p.x, p.y]), c.id).toEqual(at);
        // (nothing to interpolate between while they stand still)
        for (const p of plats) expect([p.x - p.prevX, p.y - p.prevY]).toEqual([0, 0]);
      }
      expect(frozen).toBeGreaterThan(20);
      expect(hazardPhase(geyser, r.world.stageTick)).toBe('idle');
      for (let i = 0; i < 40; i++) {
        r.step(ins);
        for (const p of plats) expect(Math.hypot(p.dx, p.dy)).toBeLessThan(3); // no jump to where it would have been
      }
      expect(eruptions).toEqual([warnAt + frozen]);
    }
  });

  it('what draws or predicts the stage reads its clock, not the match tick', () => {
    const src = (f: string): string => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    for (const f of ['ai/cpu.ts', 'engine/hazards.ts', 'scenes/MatchScene.ts', 'scenes/match/camera.ts']) expect(src(f), f).not.toMatch(/(hazardPhase|pathOffset|avalancheX|stagePhase|hazardView\?\.update)\([^;\n]*world\.tick/);
  });
});
