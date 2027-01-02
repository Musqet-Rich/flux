import type {
  EntryBodies,
  KnownEntry,
  LatestTurn,
  QueueItem,
  SessionState,
  TurnEnded,
} from '@flux/protocol';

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

// It is between two turns from then on, and needs nobody.
const rests = (time: number, more: Partial<SessionState> = {}): KnownEntry => ({
  ...base,
  kind: 'session.state',
  stamp: time,
  time,
  body: { run: 'finished', why: null, doing: 'none', ...more },
});

const setting = (time: number, body: EntryBodies['setting']): KnownEntry => ({
  ...base,
  session: undefined,
  kind: 'setting',
  stamp: time,
  time,
  body,
});

// The account that pays is used up until then.
const account = (time: number, outUntil: number): KnownEntry => ({
  ...base,
  session: undefined,
  kind: 'account.state',
  stamp: time,
  time,
  body: { account: 'a', signedIn: true, outUntil, readAt: time },
});

// This session reports that it is done.
const report = (time: number, session: string, id: string): KnownEntry => ({
  ...base,
  session,
  kind: 'report',
  stamp: time,
  time,
  body: { id, kind: 'done', needs: 'none', status: 'Done.', next: null, turn: `of-${id}` },
});

// The operator settles this session.
const settles = (time: number, session: string): KnownEntry => ({
  ...base,
  session,
  kind: 'session.mark',
  stamp: time,
  time,
  body: { name: 'place', value: { place: 'settled', turn: null, at: time } },
});

// Its context was cleared.
const cleared = (time: number): KnownEntry => ({
  ...base,
  kind: 'note',
  stamp: time,
  time,
  body: { text: 'The context was cleared.', history: `from-${String(time)}` },
});

// Somebody sends it this.
const orders = (time: number, { id, by, text }: Record<'id' | 'by' | 'text', string>): KnownEntry =>
  ({
    ...base,
    session: undefined,
    kind: 'command',
    stamp: time,
    time,
    body: { id, to: 'one', name: 'session.send', args: { message: { text }, mode: 'queue' }, by },
  }) as unknown as KnownEntry;

// Somebody stops the turn that this session is in.
const stops = (time: number, to: string, by: string): KnownEntry =>
  ({
    ...base,
    session: undefined,
    kind: 'command',
    stamp: time,
    time,
    body: { id: `stop-${String(time)}`, to, name: 'session.stop', args: { turn: 'it' }, by },
  }) as unknown as KnownEntry;

// The command with this id came to nothing.
const refuses = (time: number, id: string): KnownEntry => ({
  ...base,
  session: undefined,
  kind: 'command.result',
  stamp: time,
  time,
  body: { id, state: 'refused', code: 'not_possible' },
});

// So an update of this box goes from then on.
const updates = (time: number, state: EntryBodies['box.update']['state']): KnownEntry => ({
  ...base,
  session: undefined,
  kind: 'box.update',
  stamp: time,
  time,
  body: { state },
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
export const madeEntries = {
  queue,
  ended,
  opens,
  rests,
  goesOn,
  setting,
  account,
  report,
  settles,
  cleared,
  orders,
  stops,
  refuses,
  updates,
};
