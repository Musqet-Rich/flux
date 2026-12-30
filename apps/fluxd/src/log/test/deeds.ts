import { ids } from '@flux/protocol';

import { logs } from './logs.ts';
import type { Machine } from './machine.ts';
import type { Random } from './random.ts';

// What a box of the model writes. A box writes in a session only as far as it knows itself to be
// the owner, and may be wrong.

export interface Story {
  dice: Random;
  // All sessions there are.
  sessions: string[];
  // A new name each time.
  next: (name: string) => string;
}

const day = 24 * 60 * 60 * 1000;

const setting = ({ dice }: Story, one: Machine): void => {
  const body = dice.pick([
    { name: 'send', value: dice.pick(['queue', 'steer']) },
    { name: 'compact-at', value: 100_000 + dice.below(9) },
  ]);
  one.write({ kind: 'setting', body });
};

const create = ({ sessions, next }: Story, one: Machine): void => {
  const session = `${one.id}-${next('s')}`;
  const by = `app:${logs.boxId('app')}`;
  const [id, title] = [next('open'), next('title')];
  const args = { title };
  const until = one.clock() + 7 * day;
  one.write(
    { kind: 'command', body: { id, to: one.id, name: 'session.open', args, by, until } },
    {
      kind: 'session.created',
      session,
      body: { agent: 'x', title, message: { text: title } },
    },
    { kind: 'command.result', body: { id, state: 'done', answer: { session } } },
  );
  sessions.push(session);
};

const ownerOf = (one: Machine, session: string): { box: string; term: number } => {
  const [owner] = one.store.values('session.owner', session);
  return owner?.term === undefined
    ? { box: ids.boxOf(session), term: 1 }
    : { box: owner.body.box, term: owner.term };
};

const pickOwn = (
  { dice, sessions }: Story,
  one: Machine,
): { session: string; term: number } | undefined => {
  const own = sessions.filter((session) => ownerOf(one, session).box === one.id);
  if (own.length === 0) return undefined;
  const session = dice.pick(own);
  return { session, term: ownerOf(one, session).term };
};

const speak = (story: Story, one: Machine): void => {
  const { next } = story;
  const at = pickOwn(story, one);
  if (at === undefined) return;
  const state = { run: 'finished', doing: 'none', folder: next('/') };
  one.write(
    { kind: 'msg.agent', ...at, body: { turn: 't', text: next('text') } },
    { kind: 'turn.ended', ...at, body: { turn: 't', how: 'finished', read: [] } },
    { kind: 'session.state', ...at, body: state },
  );
};

const takeOver = ({ dice, sessions }: Story, one: Machine): void => {
  const held = Object.entries(one.store.held());
  const theirs = sessions.flatMap((session) => {
    const { box, term } = ownerOf(one, session);
    const logsOfBox = held.filter(([log]) => box !== one.id && ids.boxOf(log) === box);
    return logsOfBox.map(([log, last]) => ({ session, term, log, last }));
  });
  if (theirs.length === 0) return;
  const { session, term, log, last } = dice.pick(theirs);
  const position = { log, seq: Math.max(1, last - dice.below(3)) };
  const body = { box: one.id, how: 'taken', position };
  one.write({ kind: 'session.owner', session, term: term + 1, body });
};

const command = ({ next }: Story, one: Machine, session: string): void => {
  const id = next('sent');
  const by = `app:${logs.boxId('app')}`;
  const args = { message: { text: next('text') }, mode: 'queue' };
  const until = one.clock() + 7 * day;
  one.write(
    { kind: 'command', body: { id, to: session, name: 'session.send', args, by, until } },
    { kind: 'command.result', body: { id, state: 'done' } },
  );
};

// One that is not done yet, and the answer of whoever knows of such a one.
const ask = ({ dice, next }: Story, one: Machine, session: string): void => {
  const by = `app:${logs.boxId('app')}`;
  const until = one.clock() + 7 * day;
  const to = dice.pick([session, ids.boxOf(session)]);
  one.write({ kind: 'command', body: { id: next('open'), to, name: 'x', args: {}, by, until } });
};

const answer = ({ dice }: Story, one: Machine): void => {
  const open = one.store.openCommands();
  if (open.length === 0) return;
  const state = dice.pick(['started', 'done', 'failed']);
  one.write({ kind: 'command.result', body: { id: dice.pick(open).body.id, state } });
};

// A new message in the queue, or what became of one that waits there.
const queue = (story: Story, one: Machine): void => {
  const { dice, next } = story;
  const at = pickOwn(story, one);
  if (at === undefined) return;
  const [id, status] = dice.pick([
    [next('message'), dice.pick(['waiting', 'held'])],
    ...one.store.queue(at.session).map(({ body }) => [body.id, dice.pick(['held', 'given'])]),
  ] as [string, string][]);
  const mode = dice.pick(['queue', 'steer']);
  // No dice for these: other seeds would then tell of other troubles.
  const reports = status === 'given' ? [{ id: `report-${id}`, upTo: mode === 'steer' }] : null;
  one.write({ kind: 'queue', ...at, body: { id, from: 'operator', mode, status, reports } });
};

const mark = ({ next }: Story, one: Machine, session: string): void => {
  one.write({ kind: 'session.mark', session, body: { name: 'title', value: next('title') } });
};

const remove = (_story: Story, one: Machine, session: string): void => {
  one.write({ kind: 'session.deleted', session, body: { deleted: true } });
};

export const deeds = {
  setting,
  create,
  speak,
  takeOver,
  command,
  ask,
  answer,
  queue,
  mark,
  remove,
};
