/**
 * The art core (src/art/artCore.ts) ships once in a production build, as its own script that both the page and the art
 * workers run; the game's imports of its modules read from it (vite.config.ts, artCorePlugin). That only holds if the list in
 * artCore.ts is exactly what the workers reach: a module the worker imports but the list leaves out would be built into the
 * art core AND the game, twice, with two separate copies of its state. And nothing in it may run page code on import, since
 * a worker loads it too.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

const ART = new URL('../src/art/', import.meta.url).pathname;

/** Value imports and re-exports of a module (type-only ones are erased and do not count). */
function deps(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)) {
    const spec = m[1];
    if (!spec.startsWith('.')) {
      out.push(spec);
      continue;
    }
    const p = normalize(join(dirname(file), spec));
    out.push([`${p}.ts`, join(p, 'index.ts'), p].find((c) => existsSync(c) && c.endsWith('.ts')) ?? p);
  }
  return out;
}

describe('art core', () => {
  it('lists exactly the modules the art worker reaches, all under src/art, none importing a package', () => {
    const seen = new Set<string>();
    const stack = [join(ART, 'sheetWorker.ts')];
    while (stack.length) {
      const f = stack.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      for (const d of deps(f)) {
        expect(d.startsWith('/'), `${f} imports the package '${d}'`).toBe(true);
        expect(d.startsWith(ART), `${f} imports ${d}, outside src/art`).toBe(true);
        stack.push(d);
      }
    }
    const reached = [...seen].map((f) => f.slice(ART.length, -3)).sort();
    const core = readFileSync(join(ART, 'artCore.ts'), 'utf8');
    const listed = [...core.matchAll(/^import \* as \w+ from '\.\/([^']+)';$/gm)].map((m) => m[1]).sort();
    expect(listed).toEqual(reached);
    for (const k of listed) expect(core, k).toContain(`'${k}': `);
  });

  it('the worker module only installs its handler when asked (it is also loaded by the page)', () => {
    const src = readFileSync(join(ART, 'sheetWorker.ts'), 'utf8');
    expect(src).toMatch(/export function workerMain\(/);
    expect(src).not.toMatch(/^(?:self|ctx)\.onmessage/m);
    expect(readFileSync(join(ART, 'sheetWorkerEntry.ts'), 'utf8')).toMatch(/workerMain\(self\)/);
  });
});
