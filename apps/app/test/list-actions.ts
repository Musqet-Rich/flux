// What a list does with its rows, watched. Not a test itself.
import { vi } from 'vitest';

import type { ListActions } from '../src/ui/SessionItem.tsx';
import { plainDevice } from './plain-device.ts';

export const listActions = (): ListActions => ({
  open: vi.fn<ListActions['open']>(),
  menu: vi.fn<ListActions['menu']>(),
  canRename: () => false,
  move: vi.fn<ListActions['move']>(),
  teams: plainDevice().teams,
});
