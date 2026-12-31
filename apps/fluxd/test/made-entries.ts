import type { EntryBodies, KnownEntry, LatestTurn, QueueItem, TurnEnded } from '@flux/protocol';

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

// It works in this turn from then on.
const opens = (time: number, id: string, openedBy: LatestTurn['openedBy']): KnownEntry => ({
  ...base,
  kind: 'session.state',
  stamp: time,
  time,
  body: { run: 'working', doing: 'turn', turn: { id, openedBy, how: null, ended: null } },
});

const setting = (time: number, body: EntryBodies['setting']): KnownEntry => ({
  ...base,
  session: undefined,
  kind: 'setting',
  stamp: time,
  time,
  body,
});

// The operator has it go on.
const goesOn = (time: number): KnownEntry =>
  ({
    ...base,
    session: undefined,
    kind: 'command',
    stamp: time,
    time,
    body: { id: `go-${String(time)}`, to: 'one', name: 'session.continue', args: {}, by: 'app' },
  }) as unknown as KnownEntry;

// What a log of one session may hold, made up for a rule of the trial.
export const madeEntries = { queue, ended, opens, goesOn, setting };
