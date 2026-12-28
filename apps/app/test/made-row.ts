// A row of the session list, finished and seen unless said otherwise. Not a test itself.
import type { SessionRow, SessionState } from '@flux/protocol';

import { box } from './hand-line.ts';

export const idOf = (name: string): string => `${box}-${name}`;

// The time in the tests.
export const noon = new Date(2026, 11, 28, 12).getTime();

export const madeState = (more: Partial<SessionState> = {}): SessionState => ({
  run: 'finished',
  doing: 'none',
  turn: { id: 'turn-1', openedBy: 'message' },
  ...more,
});

export const madeRow = (name: string, more: Partial<SessionRow> = {}): SessionRow => ({
  session: idOf(name),
  agent: 'claude',
  title: name,
  owner: box,
  term: 1,
  queued: 0,
  active: noon,
  seen: 'turn-1',
  state: madeState(),
  ...more,
});
