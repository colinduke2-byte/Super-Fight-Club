/**
 * M3 acceptance: edge cancel and run turnaround (v70).
 *
 * Measured on base (aa7aa3b), STAGES.classic (main stage right edge x=170, pass-through platform right edge x=135):
 * - A1: a jab / ftilt / fsmash / dashAttack that slides off an edge stays in 'attack' in the air until the move ends;
 *   dropping onto the main stage from the pass platform with the move still going costs its landing lag (8 frames).
 * - A2: gizmo nair at vx 3.5 lands on the pass platform, slides off it in 'landing', lands on the main stage: that
 *   second landing lasts 8 frames (gizmo nair landingLag), brick 10, instead of LANDING_FRAMES (2).
 * - B: after a 45-frame plain run, holding the stick fully back flips the facing in 4-6 frames and reaches 50% runSpeed
 *   the other way in 10-12 frames (every fighter); a sprint skid turn takes 5 / 5. Attack on skid frame 2 with the
 *   stick held back (nova) gives a dashAttack still facing +1.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTERS, CHARACTER_LIST } from '../../src/characters';
import { Button, Sprint, makeInput, type FighterInput } from '../../src/engine/buttons';
import { Fighter } from '../../src/engine/fighter';
import { World } from '../../src/engine/world';
import { STAGES } from '../../src/stages';

type Loose = Record<string, unknown>;
const loadMods = async (): Promise<Loose[]> => [
  (await import('../../src/engine/fighter')) as unknown as Loose,
  (await import('../../src/engine/constants')) as unknown as Loose,
];
const exported = async (name: string): Promise<unknown> => {
  for (const m of await loadMods()) if (name in m) return m[name];
  return undefined;
};
let LANDING = 2;

const inp = (o: Partial<FighterInput> = {}): FighterInput => ({ ...makeInput(), ...o });
const MAIN_EDGE = 170;
const PASS_EDGE = 135;

function setup(id: string, x: number, y: number): { world: World; f: Fighter } {
  const world = new World(STAGES.classic);
  const f = new Fighter(0, CHARACTERS[id]);
  world.addFighter(f);
  f.spawn(x, y);
  for (let i = 0; i < 40; i++) world.step([makeInput()]);
  f.invuln = 0;
  return { world, f };
}
const L = (f: Fighter): Loose => f as unknown as Loose;
const moveId = (f: Fighter): string | null => ((L(f).move as Loose | null)?.id as string | undefined) ?? null;

/** Count consecutive steps spent in 'landing' starting with the current one (the landing frame counts as 1). */
function landingLength(world: World, f: Fighter): number {
  let n = 0;
  while (f.state === 'landing' && n < 60) {
    n++;
    world.step([makeInput()]);
  }
  return n;
}

type Kind = 'jab' | 'tilt' | 'smash' | 'dash';
const KIND_DIST: Record<Kind, number> = { jab: 0, tilt: 0, smash: 2, dash: 16 };
const KIND_MOVE: Record<Kind, string> = { jab: 'jab1', tilt: 'ftilt', smash: 'fsmash', dash: 'dashAttack' };

/** Run right on a platform, start a grounded attack near its right edge, then let go. */
function edgeAttack(id: string, kind: Kind, plat: 'main' | 'pass') {
  const edge = plat === 'main' ? MAIN_EDGE : PASS_EDGE;
  const { world, f } = setup(id, plat === 'main' ? 60 : 80, plat === 'main' ? -2 : -72);
  let n = 0;
  while (f.x < edge - KIND_DIST[kind] && n++ < 200) world.step([inp({ stickX: 1 })]);
  const a =
    kind === 'jab' ? inp({ pressed: Button.Attack, held: Button.Attack })
    : kind === 'tilt' ? inp({ stickX: 0.6, pressed: Button.Attack, held: Button.Attack })
    : kind === 'smash' ? inp({ stickX: 1, pressed: Button.Smash })
    : inp({ stickX: 1, pressed: Button.Attack, held: Button.Attack });
  world.step([a]);
  const started = moveId(f);
  // step until the first frame off the floor
  let left = -1;
  for (let i = 1; i < 60; i++) {
    world.step([makeInput()]);
    if (!f.grounded) {
      left = i;
      break;
    }
  }
  return { world, f, started, left };
}

describe('M3 A1: edge cancel', () => {
  it('EDGE_CANCEL is exported (fighter.ts or constants.ts) and on', async () => {
    expect(await exported('EDGE_CANCEL')).toBeTruthy();
  });

  for (const id of ['gizmo', 'nova', 'brick']) {
    for (const plat of ['main', 'pass'] as const) {
      for (const kind of ['jab', 'tilt', 'smash', 'dash'] as Kind[]) {
        it(`${id} ${KIND_MOVE[kind]} sliding off the ${plat} edge is actable ('air', move null) on the first frame off the floor`, () => {
          const { f, started, left } = edgeAttack(id, kind, plat);
          expect(started).toBe(KIND_MOVE[kind]);
          expect(left).toBeGreaterThan(0); // it did slide off during the move
          expect({ state: f.state, move: moveId(f) }).toEqual({ state: 'air', move: null });
        });
      }
      if (plat === 'pass') {
        for (const kind of ['smash', 'dash'] as Kind[]) {
          it(`${id} ${KIND_MOVE[kind]} sliding off the pass platform: the landing on the main stage lasts <= LANDING_FRAMES`, async () => {
            LANDING = ((await exported('LANDING_FRAMES')) as number | undefined) ?? 2;
            const { world, f, left } = edgeAttack(id, kind, plat);
            expect(left).toBeGreaterThan(0);
            let n = 0;
            // drift back over the main stage (stick only, no buttons) and land
            while (f.state !== 'landing' && n++ < 90) world.step([inp({ stickX: -1 })]);
            expect(f.state).toBe('landing');
            expect(f.y).toBeCloseTo(0, 3); // on the main stage
            expect(landingLength(world, f)).toBeLessThanOrEqual(LANDING);
          });
        }
      }
    }
  }
});

describe('M3 A2: stale landing lag', () => {
  for (const id of ['gizmo', 'brick']) {
    it(`${id} nair at vx 3.5: lands on the pass platform, slides off, the main-stage landing lasts LANDING_FRAMES`, async () => {
      LANDING = ((await exported('LANDING_FRAMES')) as number | undefined) ?? 2;
      const world = new World(STAGES.classic);
      const f = new Fighter(0, CHARACTERS[id]);
      world.addFighter(f);
      f.spawn(100, id === 'gizmo' ? -100 : -90);
      f.vx = 3.5;
      world.step([inp({ pressed: Button.Attack, held: Button.Attack })]);
      expect(moveId(f)).toBe('nair');
      let n = 0;
      while (f.state !== 'landing' && n++ < 60) world.step([makeInput()]);
      expect(f.state).toBe('landing');
      expect(f.y).toBeCloseTo(-70, 3); // first landing: the pass platform, with the nair's landing lag
      n = 0;
      while (f.grounded && n++ < 30) world.step([makeInput()]);
      expect(f.grounded).toBe(false); // slid off the pass platform
      n = 0;
      while (!f.grounded && n++ < 90) world.step([makeInput()]);
      expect(f.y).toBeCloseTo(0, 3);
      expect(f.state).toBe('landing');
      expect(landingLength(world, f)).toBe(LANDING);
    });
  }
});

/** After a 45-frame plain run right, hold the stick fully left: frames until facing -1 and until vx <= -50% runSpeed. */
function runTurn(id: string): { face: number; half: number } {
  const { world, f } = setup(id, -150, -2);
  for (let i = 0; i < 45; i++) world.step([inp({ stickX: 1 })]);
  expect(f.facing).toBe(1);
  expect(L(f).sprinting).toBeFalsy();
  const rs = f.stats.runSpeed;
  let face = -1;
  let half = -1;
  for (let i = 1; i <= 30; i++) {
    world.step([inp({ stickX: -1 })]);
    if (face < 0 && f.facing === -1) face = i;
    if (half < 0 && f.vx <= -0.5 * rs) half = i;
  }
  return { face, half };
}

describe('M3 B: run turnaround', () => {
  it('RUN_TURN_BURST is exported (fighter.ts or constants.ts) and on', async () => {
    expect(await exported('RUN_TURN_BURST')).toBeTruthy();
  });

  it('covers every playable fighter (12 with Meridian)', () => {
    expect(CHARACTER_LIST.length).toBe(12);
  });

  for (const c of CHARACTER_LIST) {
    it(`${c.id}: reversing out of a 45-frame run faces the new way within 6 frames and hits 50% runSpeed within 7`, () => {
      const { face, half } = runTurn(c.id);
      expect(face).toBeGreaterThan(0);
      expect(face).toBeLessThanOrEqual(6);
      expect(half).toBeGreaterThan(0);
      expect(half).toBeLessThanOrEqual(7);
    });
  }

  it('nova: Attack on skid frame 2 with the stick held back comes out facing the new direction', () => {
    const { world, f } = setup('nova', -150, -2);
    for (let i = 0; i < 45; i++) world.step([inp({ stickX: 1 })]);
    world.step([inp({ stickX: -1 })]);
    world.step([inp({ stickX: -1, pressed: Button.Attack, held: Button.Attack })]);
    expect(f.state).toBe('attack');
    expect(moveId(f)).not.toBeNull();
    expect(f.facing).toBe(-1);
  });
});

describe('M3 guards (must hold on base too)', () => {
  /** Baseline traces recorded on base aa7aa3b: [x, y] every 10 frames over 60 frames, frames in 'attack', move ids. */
  const BASE: Record<string, { attackFrames: number; ids: string; rows: number[][] }> = {
    'gizmo/upB/main': { attackFrames: 37, ids: 'upB', rows: [[180.16, 5], [187.36, 52.1], [194.56, 118.1], [201.76, 184.1], [208.96, 250.1], [216.16, 316.1]] },
    'gizmo/upB/pass': { attackFrames: 22, ids: 'upB', rows: [[144.08, -65], [151.28, -17.9], [153.86, 0], [162.54, 0], [172.35, 0], [179, 23.75]] },
    'gizmo/hop/main': { attackFrames: 0, ids: '', rows: [[183.93, -42.87], [202.24, -61.61], [220.24, -30.35], [238.24, 34.7], [256.24, 100.7], [274.24, 166.7]] },
    'gizmo/hop/pass': { attackFrames: 0, ids: '', rows: [[148.73, -112.87], [167.04, -131.61], [185.04, -100.35], [203.04, -35.3], [221.04, 30.7], [239.04, 96.7]] },
    'nova/upB/main': { attackFrames: 40, ids: 'upB', rows: [[229.59, -79.96], [242.1, -71.9], [254.1, -53.08], [266.1, -23.52], [274.68, 28.94], [282.68, 90.94]] },
    'nova/upB/pass': { attackFrames: 40, ids: 'upB', rows: [[194.09, -149.96], [206.6, -141.9], [218.6, -123.08], [230.6, -93.52], [239.18, -41.06], [247.18, 20.94]] },
    'nova/hop/main': { attackFrames: 0, ids: '', rows: [[183.46, -41.49], [203.46, -64.21], [223.46, -43.93], [243.46, 13.33], [263.46, 75.33], [283.46, 137.33]] },
    'nova/hop/pass': { attackFrames: 0, ids: '', rows: [[148.26, -111.49], [168.26, -134.21], [188.26, -113.93], [208.26, -56.67], [228.26, 5.33], [248.26, 67.33]] },
    'brick/upB/main': { attackFrames: 47, ids: 'upB_g', rows: [[181.2, 1.86], [193.22, 48.36], [205.24, 132.02], [212.98, 216.02], [219.68, 300.02], [226.88, 375.62]] },
    'brick/upB/pass': { attackFrames: 21, ids: 'upB_g', rows: [[146.56, -66.28], [158.58, -13.58], [163.21, 0], [170.86, 0], [181, 26.6], [181, 26.6]] },
    'brick/hop/main': { attackFrames: 0, ids: '', rows: [[179.76, -45.23], [196.19, -71], [212.19, -34.78], [228.19, 46.98], [244.19, 130.98], [260.19, 214.98]] },
    'brick/hop/pass': { attackFrames: 0, ids: '', rows: [[145.76, -115.23], [162.19, -141], [178.19, -104.78], [194.19, -23.02], [210.19, 60.98], [226.19, 144.98]] },
  };

  function guardTrace(id: string, kind: 'upB' | 'hop', plat: 'main' | 'pass') {
    const edge = plat === 'main' ? MAIN_EDGE : PASS_EDGE;
    const { world, f } = setup(id, plat === 'main' ? 60 : 80, plat === 'main' ? -2 : -72);
    const d = kind === 'upB' ? 4 : 12;
    let n = 0;
    while (f.x < edge - d && n++ < 200) world.step([inp({ stickX: 1 })]);
    if (kind === 'upB') world.step([inp({ stickY: -1, pressed: Button.Special, held: Button.Special })]);
    else world.step([inp({ stickX: 1, pressed: Button.Jump, held: Button.Jump })]);
    const rows: number[][] = [];
    let attackFrames = 0;
    const ids = new Set<string>();
    for (let i = 1; i <= 60; i++) {
      world.step([kind === 'upB' ? inp({ stickX: 0.5 }) : inp({ stickX: 1, held: i < 6 ? Button.Jump : 0 })]);
      if (f.state === 'attack') attackFrames++;
      const m = moveId(f);
      if (m) ids.add(m);
      if (i % 10 === 0) rows.push([f.x, f.y]);
    }
    return { attackFrames, ids: [...ids].join(','), rows };
  }

  for (const key of Object.keys(BASE)) {
    const [id, kind, plat] = key.split('/') as [string, 'upB' | 'hop', 'main' | 'pass'];
    it(`${id} ${kind === 'upB' ? 'up-special' : 'running full hop'} near the ${plat} edge plays out exactly as on base`, () => {
      const got = guardTrace(id, kind, plat);
      const want = BASE[key];
      expect(got.attackFrames).toBe(want.attackFrames);
      expect(got.ids).toBe(want.ids);
      for (let i = 0; i < want.rows.length; i++) {
        expect(got.rows[i][0]).toBeCloseTo(want.rows[i][0], 1);
        expect(got.rows[i][1]).toBeCloseTo(want.rows[i][1], 1);
      }
    });
  }

  for (const id of ['nova', 'gizmo', 'brick']) {
    it(`${id}: a sprint skid turn still turns in 5 frames (SPRINT_TURN_FRAMES)`, () => {
      const { world, f } = setup(id, -150, -2);
      world.step([inp({ stickX: 1, pressed: Sprint.Right, held: Sprint.Right })]);
      for (let i = 0; i < 44; i++) world.step([inp({ stickX: 1, held: Sprint.Right })]);
      expect(L(f).sprinting).toBe(true);
      let face = -1;
      for (let i = 1; i <= 20; i++) {
        world.step([inp({ stickX: -1, pressed: i === 1 ? Sprint.Left : 0, held: Sprint.Left })]);
        if (face < 0 && f.facing === -1) face = i;
      }
      expect(face).toBe(5);
      expect(f.vx).toBeLessThan(0);
    });
  }

  it('determinism: an edge cancel and a run turnaround give the same world hash on two runs', () => {
    const once = (): number[] => {
      const a = edgeAttack('gizmo', 'dash', 'pass');
      for (let i = 0; i < 40; i++) a.world.step([makeInput()]);
      const { world, f } = setup('nova', -150, -2);
      for (let i = 0; i < 45; i++) world.step([inp({ stickX: 1 })]);
      for (let i = 0; i < 20; i++) world.step([inp({ stickX: -1 })]);
      void f;
      return [a.world.hash(), world.hash()];
    };
    expect(once()).toEqual(once());
  });
});
