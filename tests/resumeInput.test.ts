import { describe, expect, it } from 'vitest';
import { Button, makeInput, SPRINT_DIRS } from '../src/engine/buttons';
import type { DeviceKind, InputDevice, RawInput } from '../src/input/device';
import { PlayerInput, TAP_JUMP_WINDOW } from '../src/input/playerInput';

class Dev implements InputDevice {
  readonly id = 'dev';
  readonly label = 'dev';
  readonly connected = true;
  now: RawInput = { stickX: 0, stickY: 0, held: 0 };
  constructor(readonly kind: DeviceKind) {}
  sample(out: RawInput): void {
    Object.assign(out, this.now);
  }
}

describe('resuming a paused match', () => {
  for (const kind of ['keyboard', 'gamepad', 'touch'] as const) {
    it(`${kind}: what is still held from the menu is not a new press`, () => {
      const d = new Dev(kind);
      const pin = new PlayerInput(d);
      const out = makeInput();
      pin.sample(out);
      // the button that resumed (Esc / Start / confirm), a direction and up are down as the pause ends
      d.now = { stickX: 1, stickY: -1, held: Button.Pause | Button.Attack | Button.Special };
      pin.reset();
      for (let t = 0; t < TAP_JUMP_WINDOW + 3; t++) {
        pin.sample(out);
        expect(out.pressed & (Button.Pause | Button.Attack | Button.Special | Button.Jump), `tick ${t}`).toBe(0);
        expect(out.held & SPRINT_DIRS).toBe(0);
      }
      // let go and pressed again: a press as ever
      d.now = { stickX: 0, stickY: 0, held: 0 };
      pin.sample(out);
      d.now = { stickX: 0, stickY: 0, held: Button.Pause };
      pin.sample(out);
      expect(out.pressed & Button.Pause).toBe(Button.Pause);
    });
  }
});
