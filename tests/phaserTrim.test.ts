/**
 * The production build ships a trimmed Phaser (src/vendor/phaser-trimmed.js) whose utility namespaces hold only the members
 * the game reads through `Phaser.*`. The dev server and the tests use the stock package, so a `Phaser.Math.Foo` the trimmed
 * build lacks would only break in the shipped page. This fails as soon as the game references such a member.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../src/', import.meta.url).pathname;
const vendor = readFileSync(join(SRC, 'vendor/phaser-trimmed.js'), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === 'vendor' ? [] : files(p)) : p.endsWith('.ts') ? [p] : [];
  });
}

/** The `Phaser` namespace entry for `ns` in the vendor file: its whole line (a require, or an object of members). */
function entry(ns: string): string | null {
  const m = new RegExp(`^ {4}${ns}: (.*)$`, 'm').exec(vendor.slice(vendor.indexOf('var Phaser = {')));
  return m ? m[1] : null;
}

describe('trimmed Phaser', () => {
  it('provides every Phaser.<namespace>.<member> the game references', () => {
    const NS = ['Actions', 'Curves', 'Geom', 'Math', 'Display', 'Structs', 'Utils', 'DOM', 'Data', 'Create', 'FX'];
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const f of files(SRC)) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\bPhaser\.([A-Za-z]+)((?:\.[A-Za-z0-9_]+)*)/g)) {
        const [ns, rest] = [m[1], m[2]];
        if (!NS.includes(ns)) continue;
        seen.add(`Phaser.${ns}${rest}`);
        const e = entry(ns);
        // a whole namespace (`require('phaser/src/math')`) has everything; a trimmed one must name each member in the path
        if (e === null) missing.push(`Phaser.${ns}${rest} (${f.slice(SRC.length)}): namespace left out`);
        else if (!e.startsWith('require(')) {
          const parts = rest.split('.').filter(Boolean);
          // members of a required module (Display.Color.HSVToRGB: Color is the whole color module) are present with it
          const named = parts.filter((p) => new RegExp(`\\b${p}: `).test(e));
          if (!parts.length || !named.length) missing.push(`Phaser.${ns}${rest} (${f.slice(SRC.length)})`);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(5);
    expect(missing).toEqual([]);
  });
  it('keeps every module that registers itself (a scene plugin, an add.* factory) when the game uses what it registers', () => {
    // a namespace left out or trimmed also drops the modules only it required; some of those register a plugin or a game
    // object factory as a side effect of being required (scene.data comes from one)
    const PH = new URL('../node_modules/phaser/src/', import.meta.url).pathname;
    const game = files(SRC).map((f) => readFileSync(f, 'utf8')).join('\n');
    const problems: string[] = [];
    for (const ns of ['actions', 'curves', 'geom', 'math', 'display', 'structs', 'utils', 'dom', 'data', 'create', 'fx']) {
      const NS = { dom: 'DOM', fx: 'FX' }[ns] ?? ns[0].toUpperCase() + ns.slice(1);
      const e = entry(NS);
      if (e?.startsWith('require(') || !existsSync(join(PH, ns))) continue; // whole: everything in it is required
      const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith('.js') ? [join(d, f)] : []));
      for (const f of walk(join(PH, ns))) {
        const src = readFileSync(f, 'utf8');
        const rel = f.slice(PH.length).replace(/\.js$/, '');
        const required = vendor.includes(`'phaser/src/${rel}'`);
        for (const m of src.matchAll(/(GameObjectFactory|GameObjectCreator)\.register\('(\w+)'/g)) {
          const use = m[1] === 'GameObjectFactory' ? `add.${m[2]}(` : `make.${m[2]}(`;
          if (!required && game.includes(use)) problems.push(`${rel} registers ${use} which the game uses`);
        }
        for (const m of src.matchAll(/PluginCache\.register\('(\w+)', \w+, '(\w+)'/g)) {
          if (!required && new RegExp(`\\.${m[2]}\\b`).test(game)) problems.push(`${rel} registers the scene plugin ${m[2]} which the game uses`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
