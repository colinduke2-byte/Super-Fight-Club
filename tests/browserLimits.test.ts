import { afterEach, describe, expect, it, vi } from 'vitest';
import { announcer } from '../src/audio/announcer';
import { Sfx, sfx } from '../src/audio/sfx';
import { toggleFullscreen } from '../src/display';
import { DEFAULT_KEY_SCHEMES } from '../src/input/actions';
import { BindingStore } from '../src/input/bindings';
import { makeRaw } from '../src/input/device';
import { GamepadDevice, GamepadHub, safeGetGamepads } from '../src/input/gamepad';
import { KeyboardHub } from '../src/input/keyboard';
import { lastInput } from '../src/input/lastDevice';
import { copyByHand } from '../src/input/prompts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

describe('fullscreen', () => {
  const page = (enabled: boolean, request: () => Promise<void>): void => void vi.stubGlobal('document', { fullscreenEnabled: enabled, documentElement: { requestFullscreen: request } });
  const scale = (on = false) => ({ isFullscreen: on, stopFullscreen: vi.fn() });

  it('says so where it is not allowed, instead of failing', async () => {
    const refused = vi.fn();
    const ask = vi.fn(() => Promise.reject(new TypeError('Permissions check failed')));
    page(false, ask);
    toggleFullscreen(scale(), refused);
    expect(ask).not.toHaveBeenCalled();
    expect(refused).toHaveBeenCalledTimes(1);
    page(true, ask);
    toggleFullscreen(scale(), refused);
    await flush();
    expect(refused).toHaveBeenCalledTimes(2);
  });

  it('turns on, and off again', async () => {
    const refused = vi.fn();
    const ask = vi.fn(() => Promise.resolve());
    page(true, ask);
    toggleFullscreen(scale(), refused);
    const on = scale(true);
    toggleFullscreen(on, refused);
    await flush();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(on.stopFullscreen).toHaveBeenCalledTimes(1);
    expect(refused).not.toHaveBeenCalled();
  });
});

describe('a page that may not read gamepads', () => {
  it('has none, and nothing throws', () => {
    vi.stubGlobal('navigator', {
      getGamepads: () => {
        throw new DOMException('Access to the feature "gamepad" is disallowed', 'SecurityError');
      },
    });
    expect(safeGetGamepads()).toEqual([]);
    const hub = new GamepadHub();
    hub.attach({ addEventListener: () => undefined } as unknown as Window);
    hub.latchPoll();
    const pad = new GamepadDevice(0, 'pad');
    expect(pad.connected).toBe(false);
    const raw = makeRaw();
    pad.sample(raw);
    pad.rumble(1, 1, 10);
    expect(raw.held).toBe(0);
  });
});

describe('sound on a phone', () => {
  it('is unlocked when the finger lifts, whoever handles the touch', () => {
    vi.stubGlobal('document', { addEventListener: () => undefined });
    const seen: Record<string, boolean> = {};
    new Sfx().arm({ addEventListener: (type: string, _f: unknown, o?: { capture?: boolean }) => (seen[type] = !!o?.capture) } as unknown as Window);
    expect(seen).toMatchObject({ pointerup: true, touchend: true });
    expect(Object.keys(seen)).toEqual(expect.arrayContaining(['keydown', 'pointerdown']));
  });
});

describe('the keyboard', () => {
  function hub() {
    vi.stubGlobal('document', { addEventListener: () => undefined });
    const on: Record<string, (e: unknown) => void> = {};
    const capture: Record<string, boolean> = {};
    const h = new KeyboardHub();
    h.attach({
      addEventListener: (type: string, f: (e: unknown) => void, o?: { capture?: boolean }) => {
        on[type] = f;
        capture[type] = !!o?.capture;
      },
    } as unknown as Window);
    const ev = (code: string) => ({ code, repeat: false, preventDefault: () => undefined });
    return { h, capture, down: (c: string) => on.keydown(ev(c)), up: (c: string) => on.keyup(ev(c)) };
  }

  it('keys let go while Cmd is down (macOS sends no keyup for them) are let go with it', () => {
    for (const cmd of ['MetaLeft', 'MetaRight']) {
      const k = hub();
      k.down('KeyD');
      k.down(cmd);
      k.up(cmd);
      expect(k.h.isHeld('KeyD')).toBe(false);
    }
    const k = hub();
    k.down('KeyD');
    k.down('ShiftLeft');
    k.up('ShiftLeft');
    expect(k.h.isHeld('KeyD')).toBe(true);
  });

  it('hears a key let go inside a dialog that keeps its events to itself', () => {
    expect(hub().capture.keyup).toBe(true);
  });
});

describe('rebinding', () => {
  it("never takes another action's only key or button without one to give back", () => {
    const s = new BindingStore(null);
    // the alternate slot is empty: there is nothing to swap
    expect(s.rebindKey('kb1', 'attack', 'KeyI', 1)).toEqual({ ok: false, reason: 'ONLY KEY FOR JUMP' });
    expect(s.keys.kb1).toEqual(DEFAULT_KEY_SCHEMES.kb1);
    const only = s.pads.standard.special[0];
    expect(s.pads.standard.special).toHaveLength(1);
    const r = s.rebindPadButton('standard', 'attack', only, s.pads.standard.attack.length);
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/^ONLY BUTTON FOR /) });
    expect(s.pads.standard.special).toEqual([only]);
    // with a second key it may lose one
    s.rebindKey('kb1', 'jump', 'KeyP', 1);
    expect(s.rebindKey('kb1', 'attack', 'KeyI', 1)).toMatchObject({ ok: true });
    expect(s.keys.kb1.jump).toEqual(['KeyP']);
  });
});

describe('announcer', () => {
  it('a voice the page is not allowed to use falls back to the synth, for that call only', () => {
    const play = vi.spyOn(sfx, 'play').mockImplementation(() => undefined as never);
    let spoken = 0;
    const synth = {
      getVoices: () => [{ name: 'Daniel', lang: 'en-GB', localService: true }],
      addEventListener: () => undefined,
      cancel: () => undefined,
      speak: (u: { onerror: (e: unknown) => void }) => {
        spoken++;
        u.onerror({ error: 'not-allowed' });
      },
    };
    vi.stubGlobal('window', { speechSynthesis: synth, setTimeout: () => 0, clearTimeout: () => undefined });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    announcer.say('Go!', { priority: 3 });
    expect(play).toHaveBeenCalledWith('callGo', 1, 0);
    announcer.say('Game!', { priority: 3 });
    expect(spoken).toBe(2);
    expect(play).toHaveBeenCalledWith('callGame', 1, 0);
  });
});

describe('text the page could not copy', () => {
  it('tells a phone player how to do it by hand', () => {
    const was = lastInput.kind;
    lastInput.kind = 'touch';
    expect(copyByHand('Save')).toBe('TEXT SELECTED: HOLD IT AND CHOOSE COPY');
    lastInput.kind = 'keyboard';
    expect(copyByHand('Save')).toContain('Ctrl+C');
    lastInput.kind = was;
  });
});
