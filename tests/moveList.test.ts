import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { moveList, moveListText } from '../src/game/moveList';

describe('move list', () => {
  it('lists every fighter\'s core moves with an input, a name and a first active frame', () => {
    for (const c of Object.values(CHARACTERS)) {
      const rows = moveList(c);
      expect(rows.length, c.id).toBeGreaterThanOrEqual(18);
      for (const r of rows) {
        expect(r.name.length).toBeGreaterThan(0);
        expect(r.frame).toBeGreaterThan(0);
      }
      expect(moveListText(c)).toContain('MOVE LIST');
    }
  });

  it('shows every move name whole, with the columns still lined up', () => {
    for (const c of Object.values(CHARACTERS)) {
      const lines = moveListText(c).split('\n');
      const at = lines.findIndex((l) => l.startsWith('INPUT'));
      const rows = moveList(c);
      rows.forEach((r, i) => {
        const line = lines[at + 1 + i];
        expect(line, c.id).toContain(`${r.name.toUpperCase()} `);
        expect(line.length, c.id).toBe(lines[at].length);
      });
    }
  });
});
