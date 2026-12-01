// Release smoke test for the built single file (v70). Runs headless Chromium against dist/super-fight-club.html and prints one
// named line per check:  PASS / FAIL / TIMEOUT / INFO.  Exit code is non-zero on any FAIL or TIMEOUT.
//
//   npm run artifact && npm run smoke:release          (or: node tests/e2e/release.mjs [url-or-path])
//
// Checks (see the lead's brief):
//   1  boots to the Title with no console / page errors
//   2  versus match via dev URL parameters; a KO through the TOP blast zone creates a KO presentation object (KoBlast)
//   3  forced match end: the Results scene plays the winner's victory animation
//   4  1-3 again with REDUCE MOTION + REDUCE FLASHES on (localStorage 'sfc.settings.v1')
//   5  record a short match, play it back through the replay system, compare the world hash of every tick
//   6  ?bench frame-time stats for a 4-CPU match (informational only)
//
// The page is driven through the dev hooks main.ts leaves on window in production builds too: __game (Phaser.Game),
// __session (the lobby/session state) and __errors (errors caught by the per-scene guard). Nothing else is needed; no product
// code is touched. The replay classes are module-private in the bundle, so playback goes through the game itself
// (session.watchReplay + the Match scene) and the world hash is read via world.hash() each tick.
//
// Env: PLAYWRIGHT_MODULE (as smoke.mjs), RELEASE_TIMEOUT_MS (per wait, default 120000), BENCH_SECONDS (default 10).
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const target = process.argv[2] || 'dist/super-fight-club.html';
const base = /^(https?|file):/.test(target) ? target : pathToFileURL(resolve(target)).href;
const WAIT = Number(process.env.RELEASE_TIMEOUT_MS || 120_000);
const REPLAY_SECONDS = Number(process.env.REPLAY_SECONDS || 12); // a short timed match that ends by itself
const BENCH_SECONDS = Number(process.env.BENCH_SECONDS || 10);
const SETTINGS_KEY = 'sfc.settings.v1'; // src/settings.ts: { version, values }
const SETTINGS_VERSION = 2;
const DEV_MATCH = '?stage=classic&players=2&cpu=3&auto&vs=vex'; // slot 1 is brick (default), slot 2 vex: two different fighters, so a wrong winner shows // README "Dev URL parameters"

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

const results = []; // { name, status, detail }
const t0 = Date.now();
const log = (status, name, detail = '') => {
  results.push({ name, status });
  console.log(`${status.padEnd(7)} ${name}${detail ? ` - ${detail}` : ''}  [${((Date.now() - t0) / 1000).toFixed(0)}s]`);
};

class Fail extends Error {}
/** Thrown by a check that cannot run here: reported as INFO, never PASS, never FAIL. */
class Skip extends Error {}
const isTimeout = (e) => e?.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(String(e?.message));

/** Runs `fn`; a timeout is retried once and reported as TIMEOUT (not FAIL); anything else thrown is a FAIL. */
async function attempt(name, fn) {
  for (let n = 1; n <= 2; n++) {
    try {
      const detail = await fn();
      log('PASS', name, detail || '');
      return true;
    } catch (e) {
      if (e instanceof Skip) {
        log('INFO', name, e.message);
        return true;
      }
      if (isTimeout(e)) {
        if (n === 1) {
          console.log(`TIMEOUT ${name} - attempt 1 timed out, retrying once: ${String(e.message).split('\n')[0]}`);
          continue;
        }
        log('TIMEOUT', name, `timed out twice: ${String(e.message).split('\n')[0]}`);
        return false;
      }
      log('FAIL', name, e instanceof Fail ? e.message : String(e?.stack || e).split('\n').slice(0, 4).join(' | '));
      return false;
    }
  }
  return false;
}

/** A fresh page with error collection; `reduce` seeds REDUCE MOTION + REDUCE FLASHES before the game loads. */
async function openPage(search, reduce) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.__errs = [];
  page.on('pageerror', (e) => page.__errs.push(`pageerror: ${String(e?.message || e).slice(0, 300)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') page.__errs.push(`console.error: ${m.text().slice(0, 300)}`);
  });
  if (reduce) {
    await page.addInitScript(
      ([key, version]) => {
        localStorage.setItem(key, JSON.stringify({ version, values: { reduceMotion: true, reduceFlashes: true } }));
      },
      [SETTINGS_KEY, SETTINGS_VERSION],
    );
  }
  await page.goto(base + search);
  return page;
}

/** Throws a Fail listing every error seen on the page (console, page errors, and the scene guard's __errors). */
async function expectNoErrors(page) {
  const caught = await page.evaluate(() => [...(window.__errors ?? [])]).catch(() => []);
  const all = [...page.__errs, ...caught.map((c) => `scene guard: ${String(c).slice(0, 300)}`)];
  if (all.length) throw new Fail(`${all.length} error(s): ${all.slice(0, 4).join(' || ')}`);
}

const closePage = (page) => page.context().close().catch(() => {});

const waitTitle = (page) => page.waitForFunction(() => window.__game?.scene?.isActive('Title'), null, { timeout: WAIT });
/** A live match past its countdown (the sim ticks). */
const waitMatchRunning = (page, minTick = 1) =>
  page.waitForFunction((t) => {
    const s = window.__game?.scene?.getScene('Match');
    return window.__game.scene.isActive('Match') && s.fighters.length > 0 && s.runner.world.tick >= t;
  }, minTick, { timeout: WAIT });

// ---- check 2 -------------------------------------------------------------------------------------------------------------

/** Wraps the two KO presentations so every KO's style is logged (the entries themselves expire after ~1 s of game time). */
async function installKoSpy(page) {
  await page.evaluate(() => {
    const s = window.__game.scene.getScene('Match');
    window.__koLog = [];
    const blast = s.koBlast.add.bind(s.koBlast);
    s.koBlast.add = (...a) => {
      window.__koLog.push({ kind: 'blast', y: a[1], tick: s.world.tick });
      return blast(...a);
    };
    const ss = s.koStarScreen.add.bind(s.koStarScreen);
    s.koStarScreen.add = (kind, ...a) => {
      window.__koLog.push({ kind, tick: s.world.tick });
      return ss(kind, ...a);
    };
  });
}

/**
 * The KO-style contract (src/ui/koStyle.ts, MatchScene.koStarScreen): a top-zone KO is drawn as a KoStarScreen 'star' or
 * 'screen' entry and NO KoBlast is added for it; with REDUCE MOTION on, the existing KoBlast is used instead.
 * Runs after the forced top KOs; `wantBoth` (normal run only) reports whether both variants were seen.
 */
async function assertTopKoStyle(page, reduce) {
  const info = await page.evaluate(() => {
    const s = window.__game.scene.getScene('Match');
    return { log: window.__koLog, live: s.koStarScreen.kos.length, liveBlasts: s.koBlast.blasts.length };
  });
  const kinds = info.log.map((e) => e.kind);
  if (!kinds.length) throw new Fail('no KO presentation was created for the top KO');
  if (reduce) {
    if (kinds.some((k) => k !== 'blast')) throw new Fail(`reduce motion: expected only KoBlast, saw ${kinds.join(',')}`);
    if (info.liveBlasts < 1) throw new Fail('reduce motion: no live KoBlast object');
    if (info.log[0].y > 1) throw new Fail(`reduce motion: KoBlast did not start at the top edge (y=${info.log[0].y})`);
    return `KoBlast x${kinds.length} (reduce motion), at the top edge`;
  }
  if (kinds.some((k) => k !== 'star' && k !== 'screen')) throw new Fail(`expected only star/screen KOs, saw ${kinds.join(',')} (a KoBlast was added for a top KO?)`);
  if (info.live < 1) throw new Fail('no live KoStarScreen entry after the forced top KO');
  const seen = [...new Set(kinds)].sort().join('+');
  return `${kinds.length} top KO(s) as ${seen}${seen === 'screen+star' ? ' (both variants)' : ' (only one variant came up)'}; no KoBlast`;
}

/** Puts a living `victim` above the top blast zone; the engine's own blast-zone check then KOs it. Waits for the KO's presentation. */
async function forceTopKo(page, victim) {
  await page.waitForFunction((v) => {
    const s = window.__game.scene.getScene('Match');
    const f = s.fighters[v];
    return f.state !== 'ko' && !s.match.scores[v].eliminated && !s.match.over;
  }, victim, { timeout: WAIT });
  const before = await page.evaluate((v) => {
    const s = window.__game.scene.getScene('Match');
    const f = s.fighters[v];
    const n = window.__koLog.length;
    f.placeAt(f.x, s.world.blast.top - 300); // (a bare f.y = ... is undone by the grounded-fighter snap)
    return n;
  }, victim);
  await page.waitForFunction((n) => window.__koLog.length > n, before, { timeout: WAIT });
  const f = await page.evaluate((v) => {
    const s = window.__game.scene.getScene('Match');
    return { koY: s.fighters[v].koY, top: s.world.blast.top };
  }, victim);
  if (!(f.koY < f.top)) throw new Fail(`KO did not come through the top blast zone (koY=${f.koY}, top=${f.top})`);
}

/** Keeps KO'ing everyone but fighter 0 (through the top zone) until the match is over. */
async function forceMatchEnd(page, keep = 0) {
  await page.evaluate((keep) => {
    const s = window.__game.scene.getScene('Match');
    window.__e2eKeep = keep;
    window.__e2eKill = setInterval(() => {
      const m = s.match;
      if (m.over) return clearInterval(window.__e2eKill);
      s.fighters.forEach((f, i) => {
        if (i !== window.__e2eKeep && !m.scores[i].eliminated && f.state !== 'ko') {
          f.placeAt(f.x, s.world.blast.top - 300);
        }
      });
    }, 40);
  }, keep);
  await page.waitForFunction(() => window.__game.scene.getScene('Match').match.over, null, { timeout: WAIT });
}

/** Results must show the victory animation of whoever actually won (`expectIndex`: the fighter the test kept alive). */
async function checkResultsVictory(page, expectIndex) {
  await page.waitForFunction(() => window.__game.scene.isActive('Results'), null, { timeout: WAIT });
  const r = await page.evaluate(() => {
    const lr = window.__session.lastResult;
    const w = lr?.players?.find((p) => p.index === lr.winner);
    return { winner: lr?.winner, char: w?.character, chars: lr?.players?.map((p) => p.character) };
  });
  if (r.winner !== expectIndex) throw new Fail(`expected fighter ${expectIndex} to win, result says winner=${r.winner}`);
  if (new Set(r.chars).size < 2) throw new Fail(`both fighters are ${r.chars[0]}: the check could not tell winner from loser`);
  // the champion plays its victory action half a second in (ResultsScene.strike -> playResultPose)
  await page.waitForFunction(() => /:victory/.test(window.__game.scene.getScene('Results').champ?.anims?.currentAnim?.key ?? ''), null, { timeout: 20_000 });
  const key = await page.evaluate(() => window.__game.scene.getScene('Results').champ.anims.currentAnim.key);
  const skin = await page.evaluate(() => window.__game.scene.getScene('Results').champSkin);
  if (key !== `${skin}:victory`) throw new Fail(`champion animation ${key} is not ${skin}:victory`);
  if (!skin.includes(r.char)) throw new Fail(`champion skin ${skin} does not belong to the winner (${r.char}); the loser is ${r.chars.filter((c) => c !== r.char).join(',')}`);
  return `winner P${r.winner + 1} (${r.char}, not first: ${r.winner > 0}) animation key ${key}`;
}

/**
 * A1 (match-state music): after a stock match in which a fighter reached its last stock, music.intensity must have reached 1.
 * The `music` singleton is module-private and the build exposes no window handle for it (only __game/__session/__errors), so
 * this is an INFO skip until a handle exists. It looks for window.__music?.intensity, so adding one needs no change here.
 */
async function musicIntensityInfo(page) {
  const v = await page.evaluate(() => (typeof window.__music?.intensity === 'number' ? { peak: window.__musicPeak, first: window.__musicFirst } : null));
  if (!v) throw new Skip('skipped: music.intensity is not reachable (no window.__music handle in the build)');
  if (v.first !== 0) throw new Fail(`music.intensity was ${v.first} before any fighter was on its last stock (expected 0)`);
  if (v.peak !== 1) throw new Fail(`music.intensity peaked at ${v.peak} with a fighter on its last stock (expected 1)`);
  return 'intensity 0 before, peaked at 1 with a fighter on its last stock';
}

// ---- runs ----------------------------------------------------------------------------------------------------------------

async function bootCheck(label, reduce) {
  await attempt(`1${label} boots to Title, no errors`, async () => {
    const page = await openPage('', reduce);
    try {
      await waitTitle(page);
      await page.waitForTimeout(1500);
      if (reduce) {
        const s = await page.evaluate(([k]) => JSON.parse(localStorage.getItem(k)).values, [SETTINGS_KEY]);
        if (!s.reduceMotion || !s.reduceFlashes) throw new Fail('reduce settings did not stick in localStorage');
      }
      await expectNoErrors(page);
    } finally {
      await closePage(page);
    }
    return reduce ? 'reduceMotion + reduceFlashes on' : '';
  });
}

async function matchChecks(label, reduce) {
  let page = null;
  const ok2 = await attempt(`2${label} versus match, top-blast KOs use the ${reduce ? 'KoBlast (reduce motion)' : 'star/screen KO, not KoBlast'}`, async () => {
    if (page) await closePage(page);
    page = await openPage(DEV_MATCH, reduce);
    await waitMatchRunning(page, 30);
    await installKoSpy(page);
    // two KOs at least; keep going (alternating victims, each keeps one stock) until both variants have come up
    for (let i = 0; i < 4; i++) {
      await forceTopKo(page, i % 2);
      if (i >= 1) {
        const kinds = await page.evaluate(() => window.__koLog.map((e) => e.kind));
        if (reduce || (kinds.includes('star') && kinds.includes('screen'))) break;
      }
    }
    return await assertTopKoStyle(page, reduce);
  });
  if (!ok2) {
    if (page) await closePage(page);
    log('FAIL', `3${label} results show winner's victory animation`, 'skipped: check 2 did not pass');
    return;
  }
  // the winner is the SECOND fighter (vex): brick is KO'd until the match is over
  await attempt(`3${label} forced match end (fighter 2 wins) shows the winner's victory animation`, async () => {
    await forceMatchEnd(page, 1);
    const detail = await checkResultsVictory(page, 1);
    await expectNoErrors(page);
    return detail;
  });
  await closePage(page);
  if (reduce) return;
  await attempt('3b forced match end (fighter 1 wins) shows the winner\'s victory animation', async () => {
    const p2 = await openPage(DEV_MATCH, false);
    try {
      await waitMatchRunning(p2, 30);
      await forceMatchEnd(p2, 0);
      const detail = await checkResultsVictory(p2, 0);
      await expectNoErrors(p2);
      return detail;
    } finally {
      await closePage(p2);
    }
  });
}

/** After a stock match with a last-stock fighter: music.intensity (A1). Own page: two KOs leave fighter 2 on its last stock. */
async function musicCheck() {
  await attempt('7 music.intensity reached 1 when a fighter was on its last stock', async () => {
    const page = await openPage(DEV_MATCH, false);
    try {
      await waitMatchRunning(page, 30);
      await installKoSpy(page);
      // track the intensity: the value before any KO, and the highest value seen (the song may calm again at Results)
      await page.evaluate(() => {
        const m = window.__music;
        if (!m) return;
        window.__musicFirst = m.intensity;
        window.__musicPeak = m.intensity;
        const set = m.setIntensity.bind(m);
        m.setIntensity = (l) => {
          set(l);
          window.__musicPeak = Math.max(window.__musicPeak, m.intensity);
        };
      });
      await forceTopKo(page, 1);
      await forceTopKo(page, 1); // 3 stocks -> 1 left: fighter 2 is on its last stock
      await page.waitForFunction(() => window.__musicPeak >= 1 || !window.__music, null, { timeout: 20_000 }).catch(() => {});
      await forceMatchEnd(page, 0);
      return await musicIntensityInfo(page);
    } finally {
      await closePage(page);
    }
  });
}

async function replayCheck() {
  await attempt('5 replay playback ends on the same world hash', async () => {
    const page = await openPage(`${DEV_MATCH}&time=${REPLAY_SECONDS}`, false);
    try {
      await waitMatchRunning(page, 0);
      // record a world hash after every tick of the live match (the scene's world is rebuilt per match: hook this one)
      await page.evaluate(() => {
        const s = window.__game.scene.getScene('Match');
        const w = s.runner.world;
        if (w.tick !== 0) throw new Error(`hash hook installed late (tick ${w.tick})`);
        window.__hashes = [];
        const step = w.step.bind(w);
        w.step = (i) => {
          step(i);
          window.__hashes.push(w.hash());
        };
        window.__liveWorld = w;
      });
      // (nothing is forced here: a forced KO is not in the recorded inputs, so the replay could not reproduce it)
      await page.waitForFunction(() => window.__game.scene.isActive('Results'), null, { timeout: WAIT * 2 });
      const live = await page.evaluate(() => ({ ticks: window.__session.replay?.ticks, n: window.__hashes.length, end: window.__hashes[window.__hashes.length - 1] }));
      if (!live.ticks) throw new Fail('no replay was recorded (session.replay empty)');
      // (the scene can step a few more ticks in the frame it leaves for Results: only the recorded ticks count)
      if (live.n < live.ticks) throw new Fail(`replay has ${live.ticks} ticks but the live match stepped only ${live.n}`);
      // play it back through the game's own replay path (Results' WATCH REPLAY item does the same)
      await page.evaluate(() => {
        window.__liveHashes = window.__hashes.slice(0, window.__session.replay.ticks);
        window.__hashes = null;
        window.__session.watchReplay = true;
        window.__game.scene.getScene('Results').scene.start('Match');
      });
      await page.waitForFunction(
        () => {
          const s = window.__game.scene.getScene('Match');
          return window.__game.scene.isActive('Match') && s.replay && s.runner?.world && s.runner.world !== window.__liveWorld;
        },
        null,
        { timeout: WAIT },
      );
      await page.evaluate(() => {
        const s = window.__game.scene.getScene('Match');
        const w = s.runner.world;
        if (w.tick !== 0) throw new Error(`replay hash hook installed late (tick ${w.tick})`);
        window.__hashes = [];
        const step = w.step.bind(w);
        w.step = (i) => {
          step(i);
          window.__hashes.push(w.hash());
        };
      });
      await page.waitForFunction(() => window.__game.scene.isActive('Results') && window.__hashes.length > 0, null, { timeout: WAIT });
      const cmp = await page.evaluate(() => {
        const a = window.__liveHashes;
        const b = window.__hashes.slice(0, a.length);
        let bad = -1;
        for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) { bad = i; break; }
        return { live: a.length, replay: b.length, firstMismatch: bad, liveEnd: a[a.length - 1], replayEnd: b[b.length - 1] };
      });
      if (cmp.replay < cmp.live) throw new Fail(`replay stepped only ${cmp.replay} of ${cmp.live} recorded ticks`);
      if (cmp.firstMismatch >= 0) throw new Fail(`world hash diverged at tick ${cmp.firstMismatch + 1}`);
      if (cmp.liveEnd !== cmp.replayEnd) throw new Fail(`end hash differs: live ${cmp.liveEnd} vs replay ${cmp.replayEnd}`);
      await expectNoErrors(page);
      return `${cmp.live} ticks, every per-tick hash equal, end hash ${cmp.liveEnd}`;
    } finally {
      await closePage(page);
    }
  });
}

async function benchInfo() {
  const name = `6 bench ${BENCH_SECONDS}s, 4 CPUs (informational)`;
  for (let n = 1; n <= 2; n++) {
    let page = null;
    try {
      page = await openPage(`?stage=reactor&players=4&cpu=3&auto&bench=${BENCH_SECONDS}`, false);
      await page.waitForFunction(() => window.__benchResult, null, { timeout: WAIT + BENCH_SECONDS * 1000 });
      const r = await page.evaluate(() => window.__benchResult);
      log('INFO', name, JSON.stringify(r));
      if (page.__errs.length) console.log(`INFO    bench page logged ${page.__errs.length} error(s): ${page.__errs.slice(0, 3).join(' || ')}`);
      await closePage(page);
      return;
    } catch (e) {
      if (page) await closePage(page);
      if (n === 1) {
        console.log(`TIMEOUT ${name} - attempt 1 failed (${String(e.message).split('\n')[0]}), retrying once`);
        continue;
      }
      // numbers are never a failure in the cloud; a bench that cannot run is reported, not failed
      log('INFO', name, `no result: ${String(e.message).split('\n')[0]}`);
    }
  }
}

try {
  await bootCheck('', false);
  await matchChecks('', false);
  await bootCheck('r', true);
  await matchChecks('r', true); // 4 = checks 1-3 again with reduce motion + reduce flashes
  await replayCheck();
  await musicCheck();
  await benchInfo();
} finally {
  await browser.close();
}
const bad = results.filter((r) => r.status === 'FAIL' || r.status === 'TIMEOUT');
console.log(`\n${results.filter((r) => r.status === 'PASS').length} passed, ${results.filter((r) => r.status === 'FAIL').length} failed, ${results.filter((r) => r.status === 'TIMEOUT').length} timed out`);
process.exit(bad.length ? 1 : 0);
