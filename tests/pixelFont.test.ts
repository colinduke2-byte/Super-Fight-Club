import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CHARS } from '../src/art/pixelFont';

vi.mock('phaser', () => ({ default: {} }));

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));

/** The string and template literals of a source file (each `${...}` read as a space, its own literals listed too). */
function literals(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  let prev = '';
  const esc = (): string => {
    const c = s[i + 1];
    if (c === 'u' && s[i + 2] !== '{') {
      i += 6;
      return String.fromCharCode(parseInt(s.slice(i - 4, i), 16));
    }
    i += 2;
    return c === 'n' ? '\n' : c;
  };
  const template = (): void => {
    let b = '';
    i++;
    while (i < s.length && s[i] !== '`') {
      if (s[i] === '\\') b += esc();
      else if (s[i] === '$' && s[i + 1] === '{') {
        i += 2;
        code(true);
        i++;
        b += ' ';
      } else b += s[i++];
    }
    i++;
    out.push(b);
  };
  const code = (inner: boolean): void => {
    let depth = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '/' && s[i + 1] === '/') {
        while (i < s.length && s[i] !== '\n') i++;
      } else if (c === '/' && s[i + 1] === '*') i = s.indexOf('*/', i) + 2;
      else if (c === '/' && /[(,=:[!&|?{};]/.test(prev)) {
        // a regular expression
        let set = false;
        for (i++; i < s.length && (s[i] !== '/' || set); i++) {
          if (s[i] === '\\') i++;
          else if (s[i] === '[') set = true;
          else if (s[i] === ']') set = false;
        }
        i++;
        prev = '/';
      } else if (c === "'" || c === '"') {
        let b = '';
        i++;
        while (i < s.length && s[i] !== c) b += s[i] === '\\' ? esc() : s[i++];
        i++;
        prev = c;
        out.push(b);
      } else if (c === '`') {
        template();
        prev = '`';
      } else {
        if (c === '{') depth++;
        if (c === '}' && depth-- === 0 && inner) return;
        if (!/\s/.test(c)) prev = c;
        i++;
      }
    }
  };
  code(false);
  return out;
}

/** Words for the player: not CSS, a replacement pattern, a module path or an internal key. */
const words = (t: string): boolean => /[A-Za-z]{2}/.test(t) && !/[\w-]+:[^\s;]+;|\{[^}]*:[^}]*\}|\$\d|^\.\.?\//.test(t) && !/^\S*~\S*$/.test(t);

describe('the pixel font', () => {
  it('has a glyph for every character in the game\'s text (a missing one is silently left out)', () => {
    const missing: string[] = [];
    let seen = 0;
    for (const f of files('src')) {
      for (const t of literals(readFileSync(f, 'utf8')).filter(words)) {
        seen++;
        const bad = [...new Set(t.toUpperCase())].filter((c) => c !== '\n' && !CHARS.includes(c));
        if (bad.length) missing.push(`${f}: ${bad.join(' ')} in "${t.slice(0, 80)}"`);
      }
    }
    expect(seen).toBeGreaterThan(3000);
    expect(missing).toEqual([]);
  });
});
