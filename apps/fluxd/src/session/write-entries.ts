import type { Draft } from '../log/log-store.ts';
import type { SessionParts } from './session-parts.ts';

// The only way entries are written here: all of them or none, and only then is anybody told.
export const writeEntries = (
  { log, live }: Pick<SessionParts, 'log' | 'live'>,
  drafts: readonly Draft[],
): void => {
  const entries = log.append(drafts).map(({ text }) => text);
  live({ topic: 'entries', data: { entries } });
};
