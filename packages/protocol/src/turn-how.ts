import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// How a turn ended (4-session-life, 2.1). A new way falls under gate 2 (2-messages-versions, 2.6).
export type TurnHow = 'finished' | 'stopped' | 'failed' | 'cut' | 'out';

export const turnHow: Guard<TurnHow> = guards.isOneOf([
  'finished',
  'stopped',
  'failed',
  'cut',
  'out',
]);
