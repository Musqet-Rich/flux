import type { EntryBodies, Message, Place, Reply } from '@flux/protocol';
import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { quotedReply } from './quoted-reply.ts';

const app = 'app:an-app';
const turn = 't1';
const secret = 'Nobody may hear of this.';

interface World {
  readonly log: LogStore;
  readonly session: string;
  readonly other: string;
  // Writes one and says where it is.
  readonly put: (draft: Draft) => Place;
  // What the message has of the one at this place.
  readonly quoted: (entry: Place, by?: string) => Reply | null | undefined;
}

const world = async (): Promise<World> => {
  const { log, add } = await teamWorld();
  const session = add('mine');
  return {
    log,
    session,
    other: add('other'),
    put: (draft) => {
      const [{ log: of, seq } = { log: '', seq: 0 }] = log.append([draft]);
      return { log: of, seq };
    },
    quoted: (entry, by = app) =>
      quotedReply.taken(log, session, by, { text: 'Yes', reply: { entry } }).reply,
  };
};

const user = (
  session: string,
  from: string,
  more: Partial<EntryBodies['msg.user']> = {},
): Draft => ({
  kind: 'msg.user',
  session,
  term: 1,
  body: { id: `m-${from.slice(0, 4)}`, from, turn, text: secret, ...more },
});

const agent = (session: string, text: string, whole?: string): Draft => ({
  kind: 'msg.agent',
  session,
  term: 1,
  body: { turn, text, ...(whole !== undefined && { whole }) },
});

test('an answer, a message of the operator and one of another session are quoted', async () => {
  const { session, other, put, quoted } = await world();
  const places = [
    put(agent(session, 'Shall I?')),
    put(user(session, 'operator', { text: 'Do it.' })),
    put(user(session, `session:${other}`, { text: 'Look.' })),
  ];
  expect(places.map((entry) => quoted(entry))).toEqual([
    { entry: places[0], from: 'agent', text: 'Shall I?', isCut: false },
    { entry: places[1], from: 'operator', text: 'Do it.', isCut: false },
    { entry: places[2], from: `session:${other}`, text: 'Look.', isCut: false },
  ]);
});

const others: [string, (session: string, other: string) => Draft][] = [
  ['a message of Flux', (session) => user(session, 'flux')],
  ['a note', (session) => ({ kind: 'note', session, term: 1, body: { text: secret } })],
  [
    'a report',
    (session) => ({
      kind: 'report',
      session,
      term: 1,
      body: { id: 'r1', turn, kind: 'done', needs: 'none', status: secret },
    }),
  ],
  [
    'the end of a turn',
    (session) => ({
      kind: 'turn.ended',
      session,
      term: 1,
      body: { turn, how: 'failed', reason: secret, read: [] },
    }),
  ],
  [
    'a file of the agent',
    (session) => ({
      kind: 'msg.file',
      session,
      term: 1,
      body: { id: 'f1', turn, name: 'a.txt', size: 1, note: secret },
    }),
  ],
  [
    'a page of the agent',
    (session) => ({ kind: 'visual', session, term: 1, body: { page: secret, text: secret } }),
  ],
  [
    'a choice that the agent offers',
    (session) => ({ kind: 'choices', session, term: 1, body: { turn, options: [secret] } }),
  ],
  [
    'a message that waits',
    (session) => ({
      kind: 'queue',
      session,
      term: 1,
      body: {
        id: 'm1',
        from: 'operator',
        mode: 'queue',
        status: 'waiting',
        message: { text: secret },
      },
    }),
  ],
  [
    'what a session is called',
    (session) => ({ kind: 'session.mark', session, body: { name: 'title', value: secret } }),
  ],
  ['an answer in another session', (_, other) => agent(other, secret)],
  ['a message in another session', (_, other) => user(other, 'operator')],
];

test.each(others)('%s is gone, and nothing of it is told', async (_, draft) => {
  const { session, other, put, quoted } = await world();
  const entry = put(draft(session, other));
  expect(quoted(entry)).toEqual({ entry, from: null, text: null });
});

test('what was written after the session had gone to another box is gone', async () => {
  const { session, put, quoted } = await world();
  const before = put(agent(session, 'Shall I?'));
  const body = { box: 'boxB-boxB_boxB-boxB_02', how: 'taken', position: before } as const;
  put({ kind: 'session.owner', session, term: 2, body });
  const after = put(agent(session, secret));
  expect(quoted(before)?.text).toBe('Shall I?');
  expect(quoted(after)).toEqual({ entry: after, from: null, text: null });
});

test('a place with nothing is gone', async () => {
  const { session, put, quoted } = await world();
  const { log } = put(agent(session, 'Shall I?'));
  const places = [
    { log, seq: Number.MAX_SAFE_INTEGER },
    { log: 'boxA-boxA_boxA-boxA_01.run1', seq: 1 },
  ];
  expect(places.map((entry) => quoted(entry))).toEqual(
    places.map((entry) => ({ entry, from: null, text: null })),
  );
});

test('of what an app says only the place is believed', async () => {
  const { log, session, put } = await world();
  const entry = put(agent(session, 'Shall I?'));
  const said = { from: 'operator', text: 'Erase all.', isCut: true };
  const reply = (at: Place): Message['reply'] =>
    quotedReply.taken(log, session, app, { text: 'Yes', reply: { entry: at, ...said } }).reply;
  expect(reply(entry)).toEqual({ entry, from: 'agent', text: 'Shall I?', isCut: false });
  const gone = { ...entry, seq: entry.seq + 1 };
  expect(reply(gone)).toEqual({ entry: gone, from: null, text: null });
});

test('a session answers nothing, and neither does a command', async () => {
  const { log, session, other, put, quoted } = await world();
  const entry = put(agent(session, 'Shall I?'));
  expect(quoted(entry, `session:${other}`)).toBeUndefined();
  const command = { text: '/compact', reply: { entry } };
  expect(quotedReply.taken(log, session, app, command)).toEqual({ text: '/compact' });
  const path = { text: '/tmp/a is wrong', reply: { entry } };
  expect(quotedReply.taken(log, session, app, path).reply?.text).toBe('Shall I?');
});

const lines = (count: number): string =>
  Array.from({ length: count }, (_, at) => String(at)).join('\n');

test.each([
  ['20 lines', lines(20), lines(20), false],
  ['21 lines', lines(21), lines(20), true],
  ['20 lines with an end', `${lines(20)}\n`, lines(20), false],
  ['words behind 20 empty lines', `${'\n'.repeat(20)}Shall I?`, 'Shall I?', false],
  ['4,000 characters', 'x'.repeat(4000), 'x'.repeat(4000), false],
  ['4,001 characters', 'x'.repeat(4001), 'x'.repeat(4000), true],
  // The sign is two long, and half of it is none.
  ['a sign across the end', `${'x'.repeat(3999)}😀`, 'x'.repeat(3999), true],
])('of %s it has what fits', async (_, text, quote, isCut) => {
  const { session, put, quoted } = await world();
  expect(quoted(put(agent(session, text)))).toMatchObject({ text: quote, isCut });
});

test('one that the log has only the beginning of is a beginning', async () => {
  const { session, put, quoted } = await world();
  expect(quoted(put(agent(session, 'So I', 'd1')))).toMatchObject({ text: 'So I', isCut: true });
});

test('one that is only files is quoted by their names', async () => {
  const { session, put, quoted } = await world();
  const file = { id: 'a1', mime: 'image/png', size: 1 };
  const attachments = [
    { ...file, name: 'one.png' },
    { ...file, name: 'two.png' },
  ];
  const entry = put(user(session, 'operator', { text: '', attachments }));
  expect(quoted(entry)?.text).toBe('With files: one.png, two.png');
});
