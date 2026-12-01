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
  if (!m) return null;
  // a namespace built above the Phaser object (`Input: Input,`): its definition, up to the closing `;`, with each member on
  // one line (`    Pointer: require(...)`) rewritten as `Pointer: require(...)` so the checks below read it the same way
  const v = /^(\w+),?$/.exec(m[1].trim());
  if (!v) return m[1];
  const def = new RegExp(`^var ${v[1]} = ([\\s\\S]*?);$`, 'm').exec(vendor);
  return def ? `{ ${def[1].replace(/\s+/g, ' ')} }` : m[1];
}

describe('trimmed Phaser', () => {
  it('provides every Phaser.<namespace>.<member> the game references', () => {
    const NS = ['Actions', 'Curves', 'Geom', 'Math', 'Display', 'Structs', 'Utils', 'DOM', 'Data', 'Create', 'FX', 'Input', 'Tweens'];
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
          // the FIRST member must be named; anything deeper only exists if that member is a whole module directory
          // (Display.Color -> display/color/index.js) or a nested object naming it (Geom.Polygon.Earcut). A single class file
          // (Geom.Rectangle -> rectangle/Rectangle.js) does not carry the statics its stock namespace adds (.Contains)
          const first = parts.length ? new RegExp(`\\b${parts[0]}: (?:require\\('([^']+)'\\)|(\\{))`).exec(e) : null;
          const deepOk = parts.length < 2 || (first?.[1] ? existsSync(join(SRC, '../node_modules', first[1], 'index.js')) : new RegExp(`\\b${parts[1]}: `).test(e));
          if (!first || !deepOk) missing.push(`Phaser.${ns}${rest} (${f.slice(SRC.length)})`);
        }
      }
    }
    // the scan above only sees literal `Phaser.<ns>.<member>` chains: no aliasing or computed access of a trimmed namespace
    const TRIMMED = 'Actions|Curves|Geom|Math|Display|Structs|Utils|DOM|Create|FX|Input|Tweens';
    const indirect = new RegExp(`\\bPhaser\\s*\\[|=\\s*Phaser\\s*[;,)\\n]|\\}\\s*=\\s*Phaser\\b|\\bPhaser\\.(?:${TRIMMED})\\b(?![.\\w])`);
    for (const f of files(SRC)) {
      const src = readFileSync(f, 'utf8');
      const m = indirect.exec(src);
      if (m && !/^\s*(\/\/|\*)/.test(src.slice(src.lastIndexOf('\n', m.index) + 1, m.index))) missing.push(`${f.slice(SRC.length)}: '${m[0].trim()}' reads a trimmed Phaser namespace indirectly; write the full Phaser.<ns>.<member>`);
    }
    expect(seen.size).toBeGreaterThan(5);
    expect(missing).toEqual([]);
  });

  it("Phaser's core reads only RND / RandomDataGenerator from its Math namespace (the build gives it a small math core)", () => {
    const PH = new URL('../node_modules/phaser/src/', import.meta.url).pathname;
    const core = readFileSync(join(SRC, 'vendor/phaser-math-core.js'), 'utf8');
    for (const [file, name] of [
      ['core/Config.js', 'PhaserMath'],
      ['utils/object/GetAdvancedValue.js', 'MATH'],
    ]) {
      const used = new Set([...readFileSync(join(PH, file), 'utf8').matchAll(new RegExp(`\\b${name}\\.(\\w+)`, 'g'))].map((m) => m[1]));
      expect(used.size, file).toBeGreaterThan(0);
      for (const u of used) expect(core, `${file} reads Math.${u}`).toMatch(new RegExp(`\\b${u}: `));
    }
  });
  it('keeps every module that registers itself (a scene plugin, an add.* factory) when the game uses what it registers', () => {
    // a namespace left out or trimmed also drops the modules only it required; some of those register a plugin or a game
    // object factory as a side effect of being required (scene.data comes from one)
    const PH = new URL('../node_modules/phaser/src/', import.meta.url).pathname;
    const game = files(SRC).map((f) => readFileSync(f, 'utf8')).join('\n');
    const problems: string[] = [];
    for (const ns of ['actions', 'curves', 'geom', 'math', 'display', 'structs', 'utils', 'dom', 'data', 'create', 'fx', 'input', 'tweens']) {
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
        // scene plugins (scene.data) and input plugins (scene.input.keyboard / .gamepad: the game has its own of both)
        for (const m of src.matchAll(/(Input)?PluginCache\.register\('(\w+)', \w+, '(\w+)'/g)) {
          const use = m[1] ? new RegExp(`\\binput\\.${m[3]}\\b`) : new RegExp(`\\.${m[3]}\\b`);
          if (!required && use.test(game)) problems.push(`${rel} registers the ${m[1] ? 'input' : 'scene'} plugin ${m[3]} which the game uses`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
