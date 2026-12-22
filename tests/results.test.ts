import { describe, expect, it } from 'vitest';
import { buildResult } from '../src/game/results';
import type { PlayerSlot } from '../src/game/session';

const slots: PlayerSlot[] = [0, 1, 2].map((i) => ({ index: i, type: i ? 'cpu' : 'human', device: null, character: 'brick', cpuLevel: 1 }));
const sc = (stocks: number, kos: number, falls: number, eliminated: boolean) => ({ stocks, kos, falls, damageDealt: 0, eliminated });

describe('buildResult', () => {
  it('ranks stock matches by elimination order', () => {
    const r = buildResult(slots, [sc(1, 3, 2, false), sc(0, 1, 3, true), sc(0, 0, 3, true)], [50, 20, 40], [-1, 900, 600], { mode: 'stock' }, 0, 1200);
    expect(r.players.map((p) => p.placement)).toEqual([1, 2, 3]);
    expect(r.durationSec).toBe(20);
    expect(r.players[0].damageDealt).toBe(50);
  });
  it('ranks time matches by KOs minus falls', () => {
    const r = buildResult(slots, [sc(3, 2, 1, false), sc(3, 4, 0, false), sc(3, 0, 2, false)], [], [-1, -1, -1], { mode: 'time' }, 1, 600);
    expect(r.players.map((p) => p.placement)).toEqual([2, 1, 3]);
  });
  it('a draw: the tied fighters share 1st, and nobody else does', () => {
    // two of three fall on the same tick, the third went out earlier
    const stock = buildResult(slots, [sc(0, 1, 3, true), sc(0, 1, 3, true), sc(0, 0, 3, true)], [], [900, 900, 600], { mode: 'stock' }, -1, 900);
    expect(stock.winner).toBe(-1);
    expect(stock.players.map((p) => p.placement)).toEqual([1, 1, 3]);
    // time up, level on points
    const time = buildResult(slots, [sc(3, 2, 1, false), sc(3, 1, 0, false), sc(3, 0, 2, false)], [], [-1, -1, -1], { mode: 'time' }, -1, 600);
    expect(time.players.map((p) => p.placement)).toEqual([1, 1, 3]);
  });
  it('the fighters who went to sudden death rank above the rest, however the points ended up', () => {
    // 0 and 1 tied at the bell on +1; 1 fell in sudden death and now has fewer points than 2, who was out at the bell
    const r = buildResult(slots, [sc(1, 3, 1, false), sc(0, 1, 2, true), sc(3, 1, 1, true)], [], [-1, 1000, 600], { mode: 'time' }, 0, 1000, [], -1, [], null, [0, 1]);
    expect(r.players.map((p) => p.placement)).toEqual([1, 2, 3]);
    // nobody fell in time: the contenders share 1st
    const d = buildResult(slots, [sc(1, 2, 1, false), sc(1, 1, 0, false), sc(3, 0, 0, true)], [], [-1, -1, 600], { mode: 'time' }, -1, 5000, [], -1, [], null, [0, 1]);
    expect(d.players.map((p) => p.placement)).toEqual([1, 1, 3]);
  });
});
