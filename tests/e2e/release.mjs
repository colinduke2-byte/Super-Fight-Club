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
//   8  Meridian: in the character select roster; plays 20 s vs a CPU with no errors and lands a hit
//   9-12 footstool, teeter, jab reset, edge cancel: scripted scenarios on the real engine objects of the built page
//   13-15 Esc resumes a paused match for good; a lost graphics context pauses it; fullscreen shows the whole page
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
async function openPage(search, reduce, viewport = { width: 1280, height: 720 }) {
  const ctx = await browser.newContext({ viewport });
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

// ---- checks 8-12: Meridian, footstool, teeter, jab reset, edge cancel -----------------------------------------------------
// Scenario checks drive the real engine objects of the built page. A harness wraps the running match's world: every tick it
// can overwrite the fighters' inputs (the CPUs are frozen so nothing else moves), runs a small script before and after the
// step, and logs every world event. Fighters are put in place with the same public calls the M1/M2/M3 acceptance tests use.

/** Page side: wraps world.step / world.emit once per match scene. `freeze`: every fighter gets neutral input unless a script sets it. */
function installHarness(freeze) {
  const s = window.__game.scene.getScene('Match');
  const w = s.runner.world;
  if (w.__h) {
    w.__h.freeze = freeze;
    return;
  }
  const h = (w.__h = { ev: [], freeze, sc: null, res: null });
  window.__h = h;
  const emit = w.emit.bind(w);
  w.emit = (t, f, x, y, m, extra, tag) => {
    h.ev.push({ t, id: f.id, extra, tick: w.tick });
    return emit(t, f, x, y, m, extra, tag);
  };
  const step = w.step.bind(w);
  w.step = (ins) => {
    if (h.freeze || h.sc) {
      for (const i of ins) {
        i.stickX = 0;
        i.stickY = 0;
        i.held = 0;
        i.pressed = 0;
        i.released = 0;
      }
    }
    const sc = h.sc;
    if (sc && !h.res && sc.pre) sc.pre(ins, w, h);
    step(ins);
    if (sc && !h.res && sc.post) {
      const r = sc.post(w, h);
      if (r) h.res = r;
    }
  };
}

/** Runs a scenario script (source of an object literal: { setup(s,h), pre(ins,w,h), post(w,h) -> result }) to its result. */
async function runScenario(page, src, ms = 120_000) {
  const res = await page.evaluate(
    async ([src, ms]) => {
      const h = window.__h;
      h.ev.length = 0;
      h.res = null;
      h.sc = null;
      const sc = (0, eval)(`(${src})`);
      if (sc.setup) sc.setup(window.__game.scene.getScene('Match'), h);
      h.sc = sc;
      const t0 = Date.now();
      while (!h.res && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100));
      h.sc = null;
      return h.res ?? { timeout: true };
    },
    [src, ms],
  );
  if (res.timeout) {
    const e = new Error(`scenario produced no result within ${ms}ms`);
    e.name = 'TimeoutError';
    throw e;
  }
  return res;
}

const SC_FOOTSTOOL = `{
  n: 0,
  setup(s) { s.fighters[0].spawn(60, -2, 1); s.fighters[1].spawn(-90, -2, 1); },
  pre(ins, w) {
    const [a, b] = w.fighters;
    this.n++;
    if (this.n === 40) a.invuln = b.invuln = 0;
    if (this.n === 41) { // the jumper's feet a few units inside the top of the rival's hurtbox
      a.x = a.prevX = b.x; a.y = a.prevY = b.y - b.hurtH + 3; a.vx = 0; a.vy = 1; a.grounded = false; a.groundPlat = null; a.setState('air');
    }
    if (this.n >= 42 && this.n < 46) { ins[0].held = 1; if (this.n === 42) ins[0].pressed = 1; } // Button.Jump
  },
  post(w, h) {
    const [a, b] = w.fighters;
    const ev = h.ev.find((e) => e.t === 'footstool');
    if (ev) return { ok: true, jumper: ev.id, rival: ev.extra, rivalState: b.state, hitstun: b.hitstun, stooled: b.stooled, dmgRival: b.damage, dmgJumper: a.damage, jumperVy: a.vy };
    if (this.n > 70) return { ok: false, why: 'no footstool event', aState: a.state, aY: a.y, bY: b.y, hurtH: b.hurtH, bState: b.state };
  },
}`;

const scTeeter = (x) => `{
  n: 0,
  setup(s) { s.fighters[0].spawn(${x}, -2, 1); s.fighters[1].spawn(-150, -2, 1); },
  pre(ins, w) { this.n++; if (this.n === 40) w.fighters[0].invuln = 0; },
  post(w) { if (this.n >= 80) { const a = w.fighters[0]; return { anim: a.anim, state: a.state, grounded: a.grounded, x: a.x, teeter: a.teeter }; } },
}`;

const SC_JABRESET = `{
  n: 0,
  setup(s) { s.fighters[0].spawn(-20, -2, 1); s.fighters[1].spawn(20, -2, -1); },
  pre(ins, w) {
    const [a, b] = w.fighters;
    this.n++;
    if (this.n === 40) a.invuln = b.invuln = 0;
    if (this.n === 41) { b.setState('downed'); b.invuln = 0; }
    if (this.n === 43) { ins[0].pressed = 2; ins[0].held = 2; } // Button.Attack: jab1
  },
  post(w, h) {
    const [a, b] = w.fighters;
    const ev = h.ev.find((e) => e.t === 'jabReset');
    if (ev) return { ok: true, victim: ev.id, bState: b.state, bDamage: b.damage, aMove: a.move ? a.move.id : null };
    if (this.n > 140) return { ok: false, why: 'no jabReset event', bState: b.state, bDamage: b.damage, events: h.ev.map((e) => e.t).join(',') };
  },
}`;

const SC_EDGECANCEL = `{
  n: 0, started: false, startMove: null, t: 0,
  setup(s) { s.fighters[0].spawn(60, -2, 1); s.fighters[1].spawn(-150, -2, 1); },
  pre(ins, w) {
    const a = w.fighters[0];
    this.n++;
    if (this.n === 40) a.invuln = 0;
    if (this.n < 40) return;
    if (!this.started) {
      ins[0].stickX = 1; // run right; at 16 units from the edge, attack (a dash attack, as M3's edgeAttack does)
      if (a.x >= 170 - 16) { ins[0].pressed = 2; ins[0].held = 2; this.started = true; }
    }
  },
  post(w) {
    const a = w.fighters[0];
    if (!this.started) { if (this.n > 400) return { ok: false, why: 'never reached the edge', x: a.x }; return; }
    if (!this.startMove && a.state === 'attack' && a.move) this.startMove = a.move.id;
    if (++this.t > 90) return { ok: false, why: 'never left the floor', state: a.state, x: a.x, startMove: this.startMove };
    if (!a.grounded) return { ok: true, state: a.state, move: a.move ? a.move.id : null, startMove: this.startMove, x: a.x };
  },
}`;

async function scenarioChecks() {
  let page = null;
  const ready = async () => {
    if (page) await closePage(page);
    // a small window renders much faster in software GL; the simulation is the same
    page = await openPage('?stage=classic&players=2&cpu=3&auto&vs=vex', false, { width: 640, height: 360 });
    await waitMatchRunning(page, 30);
    await page.evaluate(installHarness, true);
  };
  const fresh = async () => {
    if (!page) await ready();
    else await page.evaluate(installHarness, true);
  };
  try {
    await attempt('9 footstool: Jump on a rival\'s head fires a footstool event, rival in hitstun, no damage', async () => {
      await ready();
      const r = await runScenario(page, SC_FOOTSTOOL);
      if (!r.ok) throw new Fail(`${r.why}: ${JSON.stringify(r)}`);
      if (r.jumper !== 0 || r.rival !== 1) throw new Fail(`event ids wrong: ${JSON.stringify(r)}`);
      if (!(r.rivalState === 'hitstun' && r.hitstun > 0) && !r.stooled) throw new Fail(`rival is not in hitstun: ${JSON.stringify(r)}`);
      if (r.dmgRival !== 0 || r.dmgJumper !== 0) throw new Fail(`footstool dealt damage: ${JSON.stringify(r)}`);
      if (!(r.jumperVy < 0)) throw new Fail(`jumper did not bounce up (vy=${r.jumperVy})`);
      return `rival ${r.rivalState} (${r.hitstun} frames), damage ${r.dmgRival}/${r.dmgJumper}, jumper vy ${r.jumperVy.toFixed(1)}`;
    });
    await attempt('10 teeter: idle fighter at an open edge has anim teeter, mid-stage does not', async () => {
      await fresh();
      const edge = await runScenario(page, scTeeter(169));
      if (edge.anim !== 'teeter' || edge.state !== 'idle' || !edge.grounded) throw new Fail(`edge: ${JSON.stringify(edge)}`);
      const mid = await runScenario(page, scTeeter(0));
      if (mid.anim === 'teeter') throw new Fail(`mid-stage fighter teeters: ${JSON.stringify(mid)}`);
      return `edge x=${Math.round(edge.x)} anim=${edge.anim}; centre anim=${mid.anim}`;
    });
    await attempt('11 jab reset: a weak jab on a downed fighter emits jabReset', async () => {
      await fresh();
      const r = await runScenario(page, SC_JABRESET);
      if (!r.ok) throw new Fail(`${r.why}: ${JSON.stringify(r)}`);
      if (r.victim !== 1) throw new Fail(`jabReset on the wrong fighter: ${JSON.stringify(r)}`);
      if (r.bState === 'hitstun' || r.bState === 'downed') throw new Fail(`victim was not forced up: ${JSON.stringify(r)}`);
      return `victim now ${r.bState}, damage ${r.bDamage.toFixed(1)}`;
    });
    await attempt('12 edge cancel: a dash attack sliding off an edge ends in air with move null', async () => {
      await fresh();
      const r = await runScenario(page, SC_EDGECANCEL);
      if (!r.ok) throw new Fail(`${r.why}: ${JSON.stringify(r)}`);
      if (r.startMove !== 'dashAttack') throw new Fail(`the scripted attack was ${r.startMove}, not a dashAttack`);
      if (r.state !== 'air' || r.move !== null) throw new Fail(`after sliding off: state=${r.state} move=${r.move} (wanted air / null)`);
      await expectNoErrors(page);
      return `${r.startMove} slid off at x=${Math.round(r.x)} -> state ${r.state}, move null`;
    });
  } finally {
    if (page) await closePage(page);
  }
}

async function meridianChecks() {
  await attempt('8 Meridian appears in the character select roster', async () => {
    const page = await openPage('', false, { width: 640, height: 360 });
    try {
      await waitTitle(page);
      await page.evaluate(() => {
        window.__session.mode = 'versus';
        window.__session.playerCount = 2;
        window.__game.scene.getScene('Title').scene.start('CharacterSelect');
      });
      await page.waitForFunction(() => window.__game.scene.isActive('CharacterSelect'), null, { timeout: WAIT });
      // (the roster is built a moment after the scene starts)
      await page.waitForFunction(() => window.__game.scene.getScene('CharacterSelect').roster?.length > 3, null, { timeout: WAIT });
      const names = await page.evaluate(() => window.__game.scene.getScene('CharacterSelect').roster.map((r) => r.name.getData('full') ?? r.name.text));
      if (!names.some((n) => /meridian/i.test(String(n)))) throw new Fail(`Meridian is not in the roster: ${names.join(', ')}`);
      await expectNoErrors(page);
      return `${names.length} roster entries, Meridian present`;
    } finally {
      await closePage(page);
    }
  });
  await attempt('8b Meridian vs a CPU: 20 s of play, no errors, Meridian lands a hit', async () => {
    const page = await openPage('?char=meridian&stage=classic&players=2&cpu=3&auto&vs=brick', false, { width: 640, height: 360 });
    try {
      await waitMatchRunning(page, 0);
      await page.evaluate(installHarness, false);
      const who = await page.evaluate(() => window.__game.scene.getScene('Match').fighters.map((f) => f.data.id));
      if (who[0] !== 'meridian') throw new Fail(`slot 1 is ${who[0]}, not meridian`);
      await page.waitForFunction(() => window.__game.scene.getScene('Match').runner.world.tick >= 1200 || window.__game.scene.isActive('Results'), null, { timeout: WAIT * 3 });
      const hits = await page.evaluate(() => window.__h.ev.filter((e) => e.t === 'hit' && e.id === 1 && e.extra > 0).length);
      if (hits < 1) throw new Fail('Meridian (slot 1) did not land a hit in 20 s of play');
      await expectNoErrors(page);
      return `${who.join(' vs ')}: Meridian landed ${hits} hit(s) in 20 s`;
    } finally {
      await closePage(page);
    }
  });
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

/** The page around the game: resuming, fullscreen, a lost graphics context. */
async function pageChecks() {
  const paused = (page) => page.evaluate(() => window.__game.scene.getScene('Match').paused);
  const waitPaused = (page, want) => page.waitForFunction((w) => window.__game.scene.getScene('Match').paused === w, want, { timeout: 10000 });
  let page = null;
  try {
    await attempt('13 Esc pauses a match and Esc resumes it (it does not pause again), attack resumes without attacking', async () => {
      page = await openPage('?stage=classic&players=2&cpu=1', false, { width: 640, height: 360 });
      await waitMatchRunning(page, 30);
      for (const key of ['Escape', 'KeyJ']) {
        await page.keyboard.press('Escape', { delay: 60 });
        await waitPaused(page, true);
        await page.waitForTimeout(300);
        await page.evaluate(() => {
          window.__moves = [];
          const s = window.__game.scene.getScene('Match');
          s.runner.subscribe((type, f) => type === 'moveStart' && f?.id === 0 && window.__moves.push(f.move?.id));
        });
        // held well past the resume, as a finger does
        await page.keyboard.down(key);
        await waitPaused(page, false);
        await page.waitForTimeout(400);
        if (await paused(page)) throw new Fail(`${key}: paused again`);
        await page.keyboard.up(key);
        await page.waitForTimeout(200);
        const moves = await page.evaluate(() => window.__moves);
        if (moves.length) throw new Fail(`${key}: resumed into ${moves.join(', ')}`);
      }
      return 'Escape and KeyJ';
    });
    await closePage(page);
    page = null;
    await attempt('14 losing the graphics context pauses the match', async () => {
      page = await openPage('?stage=classic&players=2&cpu=1', false, { width: 640, height: 360 });
      await waitMatchRunning(page, 30);
      if (await paused(page)) throw new Fail('already paused');
      await page.evaluate(() => window.__game.canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext());
      await waitPaused(page, true);
      return 'paused';
    });
    await closePage(page);
    page = null;
    await attempt('15 fullscreen shows the whole page (touch controls and dialogs too), not only the canvas', async () => {
      page = await openPage('?char=vex', false, { width: 640, height: 360 });
      await waitMatchRunning(page, 30);
      await page.keyboard.press('Control+KeyF');
      await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 10000 });
      const what = await page.evaluate(() => document.fullscreenElement.tagName);
      if (what !== 'HTML') throw new Fail(`fullscreen shows only <${what.toLowerCase()}>`);
      await page.keyboard.press('Control+KeyF');
      await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 10000 });
      await expectNoErrors(page);
      return '<html>, on and off';
    });
  } finally {
    if (page) await closePage(page);
  }
}

const only = process.env.RELEASE_ONLY ? new Set(process.env.RELEASE_ONLY.split(',')) : null; // e.g. RELEASE_ONLY=new : just checks 8-15
const want = (g) => !only || only.has(g);
try {
  if (want('core')) {
    await bootCheck('', false);
    await matchChecks('', false);
    await bootCheck('r', true);
    await matchChecks('r', true); // 4 = checks 1-3 again with reduce motion + reduce flashes
    await replayCheck();
    await musicCheck();
  }
  if (want('new')) {
    await meridianChecks();
    await scenarioChecks();
    await pageChecks();
  }
  if (want('core')) await benchInfo();
} finally {
  await browser.close();
}
const bad = results.filter((r) => r.status === 'FAIL' || r.status === 'TIMEOUT');
console.log(`\n${results.filter((r) => r.status === 'PASS').length} passed, ${results.filter((r) => r.status === 'FAIL').length} failed, ${results.filter((r) => r.status === 'TIMEOUT').length} timed out`);
process.exit(bad.length ? 1 : 0);
