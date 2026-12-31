import type { EntryBodies, KnownEntry, QueueItem, TurnEnded } from '@flux/protocol';

const base = { type: 'entry', text: '', log: 'made-up', seq: 1, session: 'one' } as const;

const queue = (time: number, body: Partial<QueueItem> & Pick<QueueItem, 'id'>): KnownEntry => ({
  ...base,
  kind: 'queue',
  stamp: time,
  time,
  body: { from: 'flux', mode: 'queue', status: 'given', ...body },
});

const ended = (time: number, body: Partial<TurnEnded>): KnownEntry => ({
  ...base,
  kind: 'turn.ended',
  stamp: time,
  time,
  body: { turn: `until-${String(time)}`, how: 'finished', read: [], ...body },
});

const setting = (time: number, body: EntryBodies['setting']): KnownEntry => ({
  ...base,
  session: undefined,
  kind: 'setting',
  stamp: time,
  time,
  body,
});

// What a log of one session may hold, made up for a rule of the trial.
export const madeEntries = { queue, ended, setting };
