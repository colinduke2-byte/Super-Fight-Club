import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Phaser's build-time feature flags (`if (typeof WEBGL_RENDERER)` ...), replaced the way Phaser's own webpack build does, for
 * the trimmed Phaser the production build uses (src/vendor/phaser-trimmed.js). The game renders with WebGL only (main.ts shows
 * a help page when WebGL is missing, and the game is created with `type: Phaser.WEBGL`), so the Canvas renderer is left out;
 * it uses no Phaser sound (all audio is its own Web Audio graph) and no Phaser plugins.
 */
const PHASER_FLAGS: Record<string, boolean> = {
  WEBGL_RENDERER: true,
  CANVAS_RENDERER: false,
  FEATURE_SOUND: false,
  EXPERIMENTAL: false,
  PLUGIN_CAMERA3D: false,
  PLUGIN_FBINSTANT: false,
  WEBGL_DEBUG: false,
};

/** Phaser modules that require the whole Math namespace for its random generator only (see src/vendor/phaser-math-core.js). */
const MATH_CORE_USERS = ['/phaser/src/core/Config.js', '/phaser/src/utils/object/GetAdvancedValue.js'];

/** In production builds, those modules get the small math core instead of the whole Math namespace. */
function phaserMathCore(): Plugin {
  const core = fileURLToPath(new URL('./src/vendor/phaser-math-core.js', import.meta.url));
  return {
    name: 'phaser-math-core',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !MATH_CORE_USERS.some((u) => importer.endsWith(u))) return null;
      return /^\.\.\/(\.\.\/)?math\/?$/.test(source) ? core : null;
    },
  };
}

function phaserFlags(): Plugin {
  const re = new RegExp(`typeof (${Object.keys(PHASER_FLAGS).join('|')})\\b`, 'g');
  return {
    name: 'phaser-flags',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('/node_modules/phaser/src/') || !code.includes('typeof ')) return null;
      const out = code.replace(re, (_m, flag: string) => String(PHASER_FLAGS[flag]));
      return out === code ? null : { code: out, map: null };
    },
  };
}

/**
 * The art core (src/art/artCore.ts: the sheet and stage-structure builders the art workers run) ships ONCE in a production
 * build, as a classic script of its own (`assets/artcore-<hash>.js`, defining `__sfcArt`) that the page runs before the game:
 * - the game's imports of those modules become thin shims that read from `__sfcArt` (same code, same instances);
 * - each art worker is started from that same script (src/art/workerFactory.prod.ts swaps in for workerFactory.ts).
 * It used to ship twice: in the game bundle and again as the inline worker's source (~230 KB). The dev server and the tests
 * keep plain imports and the inline worker.
 */
function artCorePlugin(): Plugin {
  const artDir = fileURLToPath(new URL('./src/art/', import.meta.url));
  const entry = `${artDir}artCore.ts`;
  /** Module path under src/art (no extension) -> its value export names. */
  let names = new Map<string, string[]>();
  let code = '';
  let fileName = '';
  /** Vite's public base ('/' unless the build sets `base`, e.g. for hosting under a sub-path). */
  let base = '/';
  return {
    name: 'art-core',
    enforce: 'pre',
    configResolved(config) {
      base = config.base;
    },
    async buildStart() {
      const out = await viteBuild({
        configFile: false,
        logLevel: 'warn',
        build: { write: false, emptyOutDir: false, minify: true, lib: { entry, formats: ['iife'], name: '__sfcArt', fileName: () => 'artcore.js' } },
      });
      const chunk = (Array.isArray(out) ? out[0] : out) as { output: { type: string; code?: string }[] };
      code = chunk.output.find((o) => o.type === 'chunk')!.code!;
      fileName = `assets/artcore-${createHash('sha256').update(code).digest('hex').slice(0, 8)}.js`;
      // the export names of each module: load the script the way a worker does (no page globals) and read its namespaces
      const art = runInNewContext(`${code};__sfcArt`, { self: {} }) as { modules: Record<string, object> };
      names = new Map(Object.entries(art.modules).map(([k, ns]) => [k, Object.keys(ns)]));
      for (const k of names.keys()) this.addWatchFile(`${artDir}${k}.ts`);
    },
    async resolveId(source, importer, opts) {
      if (!importer || source.startsWith('\0')) return null;
      const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
      if (!r || r.external) return null;
      const id = r.id.split('?')[0];
      if (id === `${artDir}workerFactory.ts`) return `${artDir}workerFactory.prod.ts`;
      if (!id.startsWith(artDir) || !id.endsWith('.ts')) return null;
      const key = id.slice(artDir.length, -3);
      return names.has(key) ? `\0art-core:${key}` : null;
    },
    load(id) {
      if (!id.startsWith('\0art-core:')) return null;
      const key = id.slice('\0art-core:'.length);
      const list = names.get(key)!;
      return [
        `const m = globalThis.__sfcArt && globalThis.__sfcArt.modules[${JSON.stringify(key)}];`,
        `if (!m) throw new Error('art core script missing: ${key}');`,
        list.length ? `export const { ${list.join(', ')} } = m;` : 'export {};',
      ].join('\n');
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: code });
    },
    transformIndexHtml: {
      order: 'post',
      handler: () => [{ tag: 'script', attrs: { id: 'sfc-art', src: `${base.endsWith('/') ? base : `${base}/`}${fileName}` }, injectTo: 'head' }],
    },
  };
}

export default defineConfig(({ command }) => ({
  server: { port: 5173, host: true },
  // Production builds take Phaser from its sources with only the parts the game uses (src/vendor/phaser-trimmed.js: no
  // physics, tilemaps, sound, video, particles ...), ~0.4 MB smaller than the full prebuilt bundle. The dev server and the tests
  // keep the stock package.
  resolve: command === 'build' ? { alias: [{ find: /^phaser$/, replacement: fileURLToPath(new URL('./src/vendor/phaser-trimmed.js', import.meta.url)) }] } : undefined,
  plugins: command === 'build' ? [phaserFlags(), phaserMathCore(), artCorePlugin()] : [],
  // the game ships as ONE chunk by design, next to the art core script (artCorePlugin); make-artifact.mjs inlines both into a
  // single HTML file. The limit sits just above today's game chunk so real growth still warns (CI enforces a hard budget on
  // the two together: .github/workflows/ci.yml). No modulepreload polyfill: there is nothing to preload in a one-chunk page.
  build: { chunkSizeWarningLimit: 2300, modulePreload: { polyfill: false } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // a loaded machine (CI, several suites at once) can take far longer than the 5 s default on the long simulations
    testTimeout: 30000,
    // (isolate: false would save ~10% but tests/sheetPool.test.ts relies on a fresh module per file: it fails when another
    // file loaded the pool first)
  },
}));
