// Browser smoke test: boot to the Title screen, run a few short CPU versus matches on different stages and lineups (a hazard
// stage, the boss arena with the boss, a 2-player and a 4-player match), fail on any uncaught page error.
//
//   node tests/e2e/smoke.mjs [url-or-path]       default dist/super-fight-club.html; or e.g. http://localhost:5173/
//
// Playwright is resolved from PLAYWRIGHT_MODULE (a path or package name) if set, else the `playwright` package, else the
// sandbox's copy at /opt/node-tools/node_modules/playwright/index.mjs.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const target = process.argv[2] || 'dist/super-fight-club.html';
const url = /^(https?|file):/.test(target) ? target : pathToFileURL(resolve(target)).href;
const MATCH_MS = Number(process.env.SMOKE_MATCH_MS || 6_000);
/** The longest a match may take to draw its first two frames (CI's software GPU warm-up, see WARMUP below). */
const WARMUP_TIMEOUT_MS = 60_000;
/** The matches to run: stage + characters (all CPUs). */
const MATCHES = [
  { stage: 'classic', chars: ['brick', 'vex', 'nova', 'gizmo'] },
  { stage: 'reactor', chars: ['agni', 'rime', 'obelisk', 'halcyon'] },
  { stage: 'apex', chars: ['riptide', 'overseer'] },
];

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', '/opt/node-tools/node_modules/playwright/index.mjs'].filter(Boolean);
  for (const c of candidates) {
    try {
      const spec = c.startsWith('/') || c.startsWith('.') ? pathToFileURL(resolve(c)).href : c;
      if (spec.startsWith('file:') && !existsSync(new URL(spec))) continue;
      return await import(spec);
    } catch {
      /* try the next one */
    }
  }
  throw new Error(`playwright not found (tried ${candidates.join(', ')}); set PLAYWRIGHT_MODULE`);
}

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e?.stack || e)));
/** Every warning / info line, for the diagnostics printed after each match (output only: nothing is asserted on them). */
const consoleNotes = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
  else if ((m.type() === 'warning' || m.type() === 'info') && !m.text().includes('GL Driver')) consoleNotes.push(`${m.type()}: ${m.text().slice(0, 200)}`);
});
/**
 * Diagnostics (output only): the page's art and boot timings (`art:*` / `boot:*` performance entries: worker jobs, inline
 * and main-thread sheet builds, sheet uploads, scene waits) and console notes since the last call.
 */
// long main-thread tasks and WebGL context loss / restore, to tell a blocked main thread from a stalled GPU process
await page.addInitScript(() => {
  const d = (window.__diag = { longtasks: [], gl: [] });
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) d.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* no long task timing in this browser */
  }
  for (const ev of ['webglcontextlost', 'webglcontextrestored']) document.addEventListener(ev, () => d.gl.push([ev, Math.round(performance.now())]), true);
});
let diagFrom = 0;
let notesFrom = 0;
async function diagnostics(label) {
  const d = await page.evaluate((from) => {
    const at = performance.now();
    const entries = performance
      .getEntries()
      .filter((e) => (e.name.startsWith('art:') || e.name.startsWith('boot:')) && e.startTime + e.duration >= from)
      .map((e) => `${e.name} @${Math.round(e.startTime)}${e.duration ? ` ${Math.round(e.duration)}ms` : ''}`);
    const long = window.__diag.longtasks.filter(([t, ms]) => t + ms >= from && ms >= 150).map(([t, ms]) => `${ms}ms@${t}`);
    const gl = window.__diag.gl.filter(([, t]) => t >= from).map(([e, t]) => `${e}@${t}`);
    return { at, entries, long, gl };
  }, diagFrom);
  console.log(`[smoke:diag] ${label}: main-thread tasks >= 150 ms: ${d.long.join(' ') || 'none'}; WebGL context events: ${d.gl.join(' ') || 'none'}`);
  diagFrom = d.at;
  console.log(`[smoke:diag] ${label}: ${d.entries.length} art/boot timings${d.entries.length ? '\n  ' + d.entries.join('\n  ') : ''}`);
  const notes = consoleNotes.slice(notesFrom);
  notesFrom = consoleNotes.length;
  if (notes.length) console.log(`[smoke:diag] ${label}: console\n  ${notes.join('\n  ')}`);
}

let failed = false;
const t0 = Date.now();
const step = (s) => console.log(`[smoke] ${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
try {
  step(`open ${url}`);
  await page.goto(url);
  await page.waitForFunction(() => window.__game?.scene?.isActive('Title'), null, { timeout: 180_000 });
  step('Title is up');
  console.log('[smoke:diag] environment:', JSON.stringify(await page.evaluate(() => ({ cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, ua: navigator.userAgent.replace(/.*(Chrome\/[\d.]+).*/, '$1') }))));
  await diagnostics('boot');
  for (const { stage, chars } of MATCHES) {
    await page.evaluate(({ stage, chars }) => {
      const s = window.__session;
      s.mode = 'versus';
      s.stage = stage;
      s.players = chars.map((character, index) => ({ index, type: 'cpu', device: null, character, cpuLevel: 3 }));
      const g = window.__game;
      // the Match scene is reused: remember its last match's fighter views, so the warm-up waits for this match's own
      window.__smokeStaleViews = g.scene.getScene('Match')?.views;
      // from the Title (first match) or wherever the last one left off
      const from = g.scene.getScenes(true)[0];
      for (const sc of g.scene.getScenes(true)) if (sc !== from) sc.scene.stop();
      from.scene.start('Match');
    }, { stage, chars });
    await page.waitForFunction(() => window.__game.scene.isActive('Match'), null, { timeout: 60_000 });
    const label = `${stage} (${chars.join(', ')})`;
    step(`match started: ${label}`);
    // WARMUP: the 6 s window opens once the match is built (its fighter views exist) and the loop is drawing steadily again
    // (at least 4 frames within one second). In CI, Chromium renders WebGL in software (SwiftShader) and its GPU process spends
    // about 4-5 s on the first frames that draw a new match's fighters, while the page's own main thread is idle (no long
    // tasks, no context loss: see the diagnostics below). This is not new: the same diagnostic smoke on main BEFORE PERF1
    // (0f4bf7c, runner pinned) shows the same blanks (reactor "3 0 0 0 0 27", apex "3 0 0 0 0 25" frames per second) and
    // passed only while the burst after the blank still fell inside the window; later runs failed when the blank reached
    // 5 s. Locally (and on real GPUs) there is no such blank. The check itself is unchanged: at least 10 frames in the 6 s
    // that follow. The warm-up is reported so it stays visible.
    const w0 = Date.now();
    await page.waitForFunction(
      () => {
        const v = window.__game.scene.getScene('Match')?.views;
        return (!!v && v !== window.__smokeStaleViews && v.length > 0) || window.__game.scene.isActive('Results');
      },
      null,
      { timeout: WARMUP_TIMEOUT_MS, polling: 100 },
    );
    // ...and then the loop is drawing steadily again: at least 4 frames within one second (the blank can come a few frames
    // after the build or the camera fade, so a fixed frame count is not enough)
    await page.evaluate(() => (window.__smokeFrames = []));
    await page.waitForFunction(
      () => {
        const now = performance.now();
        const h = window.__smokeFrames;
        h.push([now, window.__game.loop.frame]);
        while (h.length && now - h[0][0] > 1000) h.shift();
        return h.length > 1 && h[h.length - 1][1] - h[0][1] >= 4;
      },
      null,
      { timeout: WARMUP_TIMEOUT_MS, polling: 100 },
    );
    step(`WARMUP ${Date.now() - w0} ms (match built, then drawing >= 4 frames per second)`);
    const f0 = await page.evaluate(() => window.__game.loop.frame);
    // the same wait, in one-second samples so a stall shows when it happened (diagnostics only)
    const perSecond = [];
    let fPrev = f0;
    for (let waited = 0; waited < MATCH_MS; waited += 1000) {
      await page.waitForTimeout(Math.min(1000, MATCH_MS - waited));
      const f = await page.evaluate(() => window.__game.loop.frame);
      perSecond.push(f - fPrev);
      fPrev = f;
    }
    const state = await page.evaluate(() => ({
      frame: window.__game.loop.frame,
      match: window.__game.scene.isActive('Match'),
      results: window.__game.scene.isActive('Results'),
      stage: window.__session.stage,
      overlay: document.querySelector('[role="alert"]')?.textContent ?? null,
      // errors caught by the per-scene guard (src/errorOverlay.ts) do not reach pageerror
      caught: window.__errors ?? [],
    }));
    step(`after ${MATCH_MS / 1000}s: ${state.frame - f0} frames rendered, match=${state.match} results=${state.results}`);
    console.log(`[smoke:diag] ${label}: frames per second ${perSecond.join(' ')}`);
    await diagnostics(label);
    if (state.frame - f0 < 10) {
      console.error(`[smoke] FAIL (${label}): the game loop is not advancing`);
      failed = true;
    }
    if (!state.match && !state.results) {
      console.error(`[smoke] FAIL (${label}): neither Match nor Results is active`);
      failed = true;
    }
    if (state.caught.length) {
      console.error(`[smoke] FAIL (${label}): ${state.caught.length} error(s) caught in scenes:\n  ${state.caught.slice(0, 5).join('\n  ')}`);
      failed = true;
    }
    if (state.overlay) {
      console.error(`[smoke] FAIL (${label}): error overlay shown: ${state.overlay}`);
      failed = true;
    }
    if (failed) break;
  }
} catch (e) {
  console.error('[smoke] FAIL:', e?.message || e);
  failed = true;
}
if (consoleErrors.length) console.warn(`[smoke] ${consoleErrors.length} console error(s):\n  ${consoleErrors.slice(0, 10).join('\n  ')}`);
if (pageErrors.length) {
  console.error(`[smoke] FAIL: ${pageErrors.length} page error(s):\n  ${pageErrors.slice(0, 10).join('\n  ')}`);
  failed = true;
}
await browser.close();
step(failed ? 'FAILED' : 'passed');
process.exit(failed ? 1 : 0);
