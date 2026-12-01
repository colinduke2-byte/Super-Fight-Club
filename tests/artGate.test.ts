/**
 * Boot no longer waits for every fighter sheet and shared texture before the title (see BootScene, artGate.ts,
 * bootTextures.ts). These checks fail if a screen can start before the art it draws is ready:
 * - a gated scene's create (and update) is held until each sheet it draws is registered, and the shared textures still
 *   pending are built before it creates;
 * - every scene in the game is gated except the ones that draw only what they ask for (Title, Home), and every scene that
 *   draws fighter sheets either waits for them here or is one of the few that handle a missing sheet themselves;
 * - a shared texture nobody built yet is built the moment anything asks the texture manager for it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Scenes: { Events: { SHUTDOWN: 'shutdown' } } } }));
vi.mock('../src/art/proceduralFighter', () => ({
  fighterTextureKey: (id: string) => `fighter:${id}`,
  ensureFightersReady: () => Promise.resolve(),
}));
vi.mock('../src/art/pixelFont', () => ({ PIXEL_FONT: 'pixfont' }));
vi.mock('../src/characters', () => ({
  CHARACTER_LIST: [{ id: 'a' }, { id: 'b' }],
  characterById: (id: string) => ({ id }),
}));
vi.mock('../src/game/session', () => ({ session: { players: [{ character: 'a' }] } }));
/** Menu events the next poll returns (a 'back' press, say). */
const menuEvents: { action: string }[] = [];
vi.mock('../src/input/menuInput', () => ({ menuInput: { reset: () => (menuEvents.length = 0), poll: () => menuEvents.splice(0) } }));
vi.mock('../src/input/inputManager', () => ({ inputManager: { init: () => {} } }));
vi.mock('../src/input/prompts', () => ({ wrapText: (s: string) => s }));
vi.mock('../src/audio/sfx', () => ({ sfx: { play: () => {} } }));
/** Three stage textures, built (and counted) per key, standing in for the real canvas builders. */
const built: string[] = [];
vi.mock('../src/art/stageTextures', () => ({
  stageTextureJobs: (scene: { textures: FakeTextures }) =>
    ['bg-one', 'bg-two', 'tile'].map((key) => [
      key,
      () => {
        built.push(key);
        scene.textures.keys.add(key);
      },
    ]),
}));

class FakeTextures {
  keys = new Set<string>(['pixfont']);
  exists(key: string): boolean {
    return this.keys.has(key);
  }
  get(key: string): string {
    return this.keys.has(key) ? key : '__MISSING';
  }
  getFrame(key: string): string | null {
    return this.keys.has(key) ? key : null;
  }
}

/** Just enough of a Phaser scene for the gate: textures, events, a display list, scale. */
function fakeScene(key: string, textures: FakeTextures) {
  const handlers = new Map<string, (() => void)[]>();
  const pointer: ((p: { x: number; y: number }) => void)[] = [];
  const texts: { text: string }[] = [];
  const obj = () => {
    const o = { scene: true as unknown, destroyed: false, text: '', width: 10, scaleX: 1 };
    const self = {
      ...o,
      setText: (t: string) => ((self.text = t), self),
      setCenterAlign: () => self,
      setAlpha: () => self,
      getBounds: () => ({ x: 0, y: 0, right: 40, bottom: 10 }),
      setScale: () => self,
      setPosition: () => self,
      setOrigin: () => self,
      setTint: () => self,
      setDepth: () => self,
      clear: () => self,
      fillStyle: () => self,
      fillRect: () => self,
      destroy: () => {
        self.destroyed = true;
        self.scene = undefined;
      },
    };
    return self;
  };
  const scene = {
    sys: { settings: { key } },
    textures,
    cache: { bitmapFont: { exists: () => true } },
    scale: { width: 640, height: 360 },
    add: {
      graphics: obj,
      bitmapText: (_x: number, _y: number, _f: string, t: string) => {
        const o = obj();
        o.text = t;
        texts.push(o);
        return o;
      },
    },
    texts,
    input: {
      on: (_ev: string, fn: (p: { x: number; y: number }) => void) => pointer.push(fn),
      off: (_ev: string, fn: (p: { x: number; y: number }) => void) => pointer.splice(pointer.indexOf(fn), 1),
      tap: (x: number, y: number) => [...pointer].forEach((f) => f({ x, y })),
    },
    started: [] as string[],
    scene: { start: (k: string) => scene.started.push(k) },
    events: {
      on: (ev: string, fn: () => void) => handlers.set(ev, [...(handlers.get(ev) ?? []), fn]),
      once: (ev: string, fn: () => void) => handlers.set(ev, [...(handlers.get(ev) ?? []), fn]),
      emit: (ev: string) => {
        const fns = handlers.get(ev) ?? [];
        handlers.delete(ev);
        fns.forEach((f) => f());
      },
    },
    created: [] as unknown[],
    updates: 0,
    create(data?: object): void {
      this.created.push(data);
    },
    update(_time?: number, _delta?: number): void {
      this.updates++;
    },
  };
  return scene;
}

let gate: typeof import('../src/scenes/artGate');
let boot: typeof import('../src/art/bootTextures');
beforeAll(async () => {
  gate = await import('../src/scenes/artGate');
  boot = await import('../src/art/bootTextures');
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('art gate', () => {
  it("holds a scene's create and update until every sheet it draws is registered", async () => {
    const tex = new FakeTextures();
    const sc = fakeScene('CharacterSelect', tex);
    let land!: () => void;
    const asked: string[][] = [];
    gate.gateScene(sc as never, () => [{ id: 'a' }, { id: 'b' }] as never, (_s, missing) => {
      asked.push(missing.map((c) => c.id));
      return new Promise<void>((r) => (land = r));
    });
    tex.keys.add('fighter:a');
    sc.create({ from: 'Home' });
    expect(asked).toEqual([['b']]); // it waits for exactly the missing one
    expect(sc.created).toEqual([]);
    sc.update(0, 16);
    expect(sc.updates).toBe(0); // the screen's own update does not run on a screen that is not built
    tex.keys.add('fighter:b');
    land();
    await flush();
    expect(sc.created).toEqual([]); // built from the next update, inside the scene's guarded step
    sc.update(0, 16);
    expect(sc.created).toEqual([{ from: 'Home' }]);
    expect(sc.updates).toBe(0);
    sc.update(0, 16);
    expect(sc.updates).toBe(1);
  });

  it('builds at once when the sheets are there, and never builds a visit that was left while it waited', async () => {
    const tex = new FakeTextures();
    const sc = fakeScene('Records', tex);
    const lands: (() => void)[] = [];
    gate.gateScene(sc as never, () => [{ id: 'a' }] as never, () => new Promise<void>((r) => lands.push(r)));
    sc.create();
    sc.events.emit('shutdown'); // left before the sheet landed
    tex.keys.add('fighter:a');
    lands[0]();
    await flush();
    sc.update(0, 16);
    expect(sc.created).toEqual([]);
    sc.create({ again: true }); // the next visit: ready now, built straight away
    expect(sc.created).toEqual([{ again: true }]);
    expect(lands.length).toBe(1);
  });

  it('BACK while waiting (a back press, or a tap on the BACK label) cancels the wait and returns where it came from', async () => {
    const tex = new FakeTextures();
    const home = fakeScene('Home', tex);
    gate.installArtGates({ scene: { scenes: [home] } } as never); // tracks which scene was left last
    const lands: (() => void)[] = [];
    const sc2 = fakeScene('Credits', tex);
    gate.gateScene(sc2 as never, () => [{ id: 'zz' }] as never, () => new Promise<void>((r) => lands.push(r)));
    home.events.emit('shutdown'); // Home was left for it
    sc2.create();
    expect(sc2.texts.some((t) => t.text.startsWith('TIP: '))).toBe(true); // a gameplay tip while it waits
    menuEvents.push({ action: 'back' });
    sc2.update(0, 16);
    expect(sc2.started).toEqual(['Home']);
    tex.keys.add('fighter:zz');
    lands[0]();
    await flush();
    sc2.update(0, 16);
    expect(sc2.created).toEqual([]); // the cancelled visit is never built
    // a tap on the BACK label does the same
    tex.keys.delete('fighter:zz');
    sc2.events.emit('shutdown');
    sc2.create();
    sc2.input.tap(300, 300); // not on the label
    expect(sc2.started).toEqual(['Home']);
    sc2.input.tap(5, 5);
    expect(sc2.started).toEqual(['Home', 'Home']);
    expect(sc2.created).toEqual([]);
  });

  it('shows one tip at a time, from the old boot screen tips', () => {
    expect(gate.TIPS.length).toBe(10);
    expect(gate.TIPS.every((t) => t === t.toUpperCase() && t.length > 20)).toBe(true);
  });

  it('gates every scene but Boot, Title and Home', () => {
    const tex = new FakeTextures();
    const sceneFiles = readdirSync(new URL('../src/scenes/', import.meta.url)).filter((f) => f.endsWith('Scene.ts'));
    const all = sceneFiles.map((f) => /super\('(\w+)'/.exec(readFileSync(new URL(`../src/scenes/${f}`, import.meta.url), 'utf8'))?.[1] ?? f);
    expect(all.length).toBeGreaterThan(15);
    // and boot installs the gates (and queues the shared textures) before it starts any scene
    const bootSrc = readFileSync(new URL('../src/scenes/BootScene.ts', import.meta.url), 'utf8');
    const create = bootSrc.slice(bootSrc.indexOf('  create(): void {'), bootSrc.indexOf('this.finish()'));
    expect(create).toMatch(/queueBootTextures\(this,/);
    expect(create).toMatch(/installArtGates\(this\.game\)/);
    const scenes = all.map((k) => fakeScene(k, tex));
    gate.installArtGates({ scene: { scenes } } as never);
    for (const sc of scenes) {
      const gated = Object.prototype.hasOwnProperty.call(sc, 'create') && (sc as { __artGated?: boolean }).__artGated === true;
      expect(gated, sc.sys.settings.key).toBe(!gate.UNGATED.includes(sc.sys.settings.key));
    }
  });

  it('every scene that draws fighter sheets waits for them, or handles a missing sheet itself', () => {
    // these draw only sheets that exist and pick up the rest as they arrive / behind their own LOADING card
    const selfHandling: Record<string, RegExp> = {
      Title: /ensureFightersReady\(this, missing/,
      Home: /ensureFightersReady\(this, \[c\]\)/,
      Match: /prepareSkins\(/,
      Story: /ensureFightersReady\(this, \[data\]\)/,
    };
    for (const f of readdirSync(new URL('../src/scenes/', import.meta.url)).filter((n) => n.endsWith('Scene.ts'))) {
      const src = readFileSync(new URL(`../src/scenes/${f}`, import.meta.url), 'utf8');
      const key = /super\('(\w+)'/.exec(src)?.[1] ?? f;
      if (key === 'Boot' || !/fighterTextureKey\(/.test(src)) continue;
      if (selfHandling[key]) expect(src, key).toMatch(selfHandling[key]);
      else expect(Object.keys(gate.ART_GATES), `${key} draws fighter sheets but is not in ART_GATES`).toContain(key);
    }
  });
});

describe('shared boot textures', () => {
  beforeEach(() => {
    built.length = 0;
  });

  it('builds a pending texture the moment it is asked for, the rest before any gated scene creates', () => {
    const tex = new FakeTextures();
    const group = vi.fn((scene: { textures: FakeTextures }) => scene.textures.keys.add('item-a'));
    boot.queueBootTextures({ textures: tex } as never, [group as never]);
    expect(built).toEqual([]); // nothing on the critical path
    expect(tex.exists('bg-two')).toBe(true); // asked for: built before the answer
    expect(tex.get('tile')).toBe('tile');
    expect(built).toEqual(['bg-two', 'tile']);
    expect(tex.exists('fighter:zz')).toBe(false); // other keys: answered as before, nothing built
    expect(boot.bootTexturesDone()).toBe(false);
    // a gated scene (anything but Title / Home) finishes the rest before it builds
    const sc = fakeScene('Settings', tex);
    gate.gateScene(sc as never, () => []);
    sc.create();
    expect(built).toEqual(['bg-two', 'tile', 'bg-one']);
    expect(group).toHaveBeenCalledTimes(1);
    expect(tex.exists('item-a')).toBe(true);
    expect(sc.created.length).toBe(1);
    expect(boot.bootTexturesDone()).toBe(true);
    // the manager is back to its own lookups
    expect(Object.prototype.hasOwnProperty.call(tex, 'get')).toBe(false);
  });
});
