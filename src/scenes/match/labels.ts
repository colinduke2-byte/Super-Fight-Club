import { profileLabel } from '../../game/profiles';
import type { ReplayPlayer } from '../../game/replay';
import type { PlayerSlot } from '../../game/session';

/**
 * Tag / HUD name per slot: "P1" (or, when `named`, the profile name that player picked on character select), "CPU" (with its
 * port number when there are several, so stacked tags and HUDs can be told apart), "BOSS", and YOU / DUMMY in training.
 * `recorded`: the players of the replay being watched (its slots all count as CPUs).
 */
export function slotLabels(slots: readonly PlayerSlot[], opts: { training?: boolean; recorded?: readonly ReplayPlayer[]; named: boolean }): string[] {
  const cpu = (i: number): boolean => (opts.recorded ? opts.recorded[i]?.type !== 'human' : slots[i].type !== 'human');
  const cpus = slots.filter((s, i) => cpu(i) && !s.boss).length;
  return slots.map((s, i) => {
    if (s.boss) return 'BOSS';
    if (opts.training) return i === 0 ? 'YOU' : 'DUMMY';
    if (cpu(i)) return cpus > 1 ? `CPU${i + 1}` : 'CPU';
    return opts.named ? profileLabel(`P${i + 1}`) : `P${i + 1}`;
  });
}
