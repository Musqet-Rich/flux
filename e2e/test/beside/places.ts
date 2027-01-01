import type { World } from '../begin.ts';
import type { MadeUpBox } from '../made-up-box.ts';
import { leftOut } from './left-out.ts';
import type { Place } from './look-at.ts';
import type { V2 } from './start-v2.ts';

const ofV3 = (v3: Pick<World, 'box' | 'page' | 'address' | 'fluxd'>, repo: string): Place => ({
  root: v3.box.folder,
  env: v3.box.env,
  repo,
  leftOut: leftOut.v2Acts,
  others: { branches: /\/heads\/v2\//u, worktrees: /^home\/\.flux\/worktrees\//u },
  programs: [v3.fluxd()],
  relay: v3.address,
  asks: {
    sessions: () => v3.page.texts('.row b', 0),
    chat: () => v3.page.texts('.msgs', 0),
  },
});

const ofV2 = (
  box: MadeUpBox,
  repo: string,
  v2: Pick<V2, 'programs' | 'address' | 'device'>,
  left: readonly number[],
): Place => ({
  root: box.folder,
  env: box.env,
  repo,
  leftOut: leftOut.v3Acts,
  others: { branches: /\/heads\/flux-/u, worktrees: /^data\/worktrees\//u },
  programs: [...v2.programs(), ...left],
  relay: v2.address,
  asks: { sessions: () => v2.device().ask('sessions.list', {}) },
});

// All that belongs to one of the two while the other one acts.
export const places = { ofV3, ofV2 };
