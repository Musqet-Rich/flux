import { expect, test } from 'vitest';

import {
  ID,
  init,
  moved,
  pretendClaude,
  result,
  said,
  totals,
} from '../../../test/pretend-claude.ts';
import { kinds } from '../../../test/running-agent.ts';

test('a message opens a turn, a second one is read in it, and both are answered', () => {
  const claude = pretendClaude();
  expect(claude.session.send({ id: 'a', text: 'one' })).toBe('given');
  claude.say(moved('a', 'queued'), moved('a', 'started'));
  // It says that it read a message before it says that it began.
  expect(kinds(claude.events)).toEqual(['a waiting']);
  claude.say(init, said('hello'));
  claude.session.send({ id: 'b', text: 'two' });
  claude.say(moved('b', 'started'), result({ modelUsage: totals(100) }), moved('a', 'completed'));
  expect(kinds(claude.events)).toEqual([
    'a waiting',
    'turn-opened',
    'a read',
    'model',
    'answering',
    'text',
    'b waiting',
    'b read',
    'turn-ended',
  ]);
  expect(claude.events[1]).toMatchObject({ by: 'message' });
  expect(claude.events.at(-1)).toEqual({
    kind: 'turn-ended',
    answered: ['a', 'b'],
    usage: [{ model: 'large', input: 100, output: 1 }],
    files: 0,
    fast: false,
    how: 'finished',
  });
});

test('messages that waited together are all answered, also ones only the end names', () => {
  const claude = pretendClaude();
  claude.session.send({ id: 'a', text: '' });
  claude.session.send({ id: 'b', text: '' });
  claude.say(moved('b', 'started'), init, result({ user_message_uuids: ['a', 'b', 'strange', 7] }));
  expect(claude.events.at(-1)).toMatchObject({ answered: ['b', 'a'] });
  expect(kinds(claude.events)).toContain('a read');
});

test('a turn of its own answers nothing', () => {
  const claude = pretendClaude();
  claude.say(init, said('the build is done'), result());
  expect(claude.events[0]).toEqual({ kind: 'turn-opened', by: 'agent' });
  expect(claude.events.at(-1)).toMatchObject({ kind: 'turn-ended', answered: [] });
});

test('a compaction is no turn, and gives its sizes', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('the open orders');
  const { uuid, message: sent } = claude.got[0] as { uuid: string; message: object };
  expect(sent).toMatchObject({ content: '/compact the open orders' });
  await expect(claude.session.compact('')).resolves.toMatchObject({ ok: false });
  const sizes = { compact_metadata: { pre_tokens: 900, post_tokens: 90 } };
  claude.say(moved(uuid, 'started'), init);
  claude.say({ type: 'system', subtype: 'compact_boundary', ...sizes }, result());
  await expect(compacted).resolves.toEqual({ ok: true, before: 900, after: 90 });
  expect(kinds(claude.events)).toEqual(['model', 'compacted']);
});

test('a compaction that failed says why, though its result calls it a success', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('');
  const { uuid } = claude.got[0] as { uuid: string };
  const failed = { compact_result: 'failed', compact_error: 'overloaded' };
  claude.say(moved(uuid, 'started'), init, { type: 'system', subtype: 'status', ...failed });
  claude.say(said('Error', { local_command_source: 'x' }), result({ result: 'other' }));
  await expect(compacted).resolves.toEqual({ ok: false, reason: 'overloaded' });
  expect(kinds(claude.events)).toEqual(['model']);
});

test('a message read in the turn of a compaction makes it a turn', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('');
  const { uuid } = claude.got[0] as { uuid: string };
  claude.session.send({ id: 'a', text: '' });
  claude.say(moved(uuid, 'started'), init, moved('a', 'started'), result({ result: 'no' }));
  await expect(compacted).resolves.toEqual({ ok: false, reason: 'no' });
  expect(kinds(claude.events)).toEqual([
    'a waiting',
    'model',
    'turn-opened',
    'a read',
    'turn-ended',
  ]);
});

test('it tells of another model, and of background work as a full list', () => {
  const claude = pretendClaude();
  const tasks = [
    { task_id: 't1', task_type: 'local_bash', description: 'build' },
    { task_id: 't2' },
    { task_id: 't3', task_type: 'local_agent', description: 'look' },
    { task_id: 't4', task_type: 'of a later version', description: 'new' },
    'strange',
  ];
  claude.say(init, { type: 'system', subtype: 'model_fallback', fallback_model: 'small' });
  claude.say({ type: 'system', subtype: 'background_tasks_changed', tasks });
  expect(claude.events.slice(-2)).toEqual([
    { kind: 'model', model: 'small' },
    {
      kind: 'background',
      work: [
        { id: 't1', description: 'build', sort: 'command' },
        { id: 't2', description: 't2' },
        { id: 't3', description: 'look', sort: 'agent' },
        { id: 't4', description: 'new' },
      ],
    },
  ]);
});

const published = (action?: string, url: unknown = 'made up'): Record<string, unknown> => {
  const subtype = 'code_change_published';
  return { type: 'system', subtype, url, action };
};

test('only a pull request that it opened, or opened again, counts as published', () => {
  const claude = pretendClaude();
  const others = ['commented', 'edited', 'merged', 'closed', 'ready', undefined];
  claude.say(init, ...others.map((action) => published(action)));
  claude.say(published('created', 5));
  claude.say(published('created'), published('reopened'));
  expect(claude.events.filter(({ kind }) => kind === 'published')).toEqual([
    { kind: 'published', address: 'made up' },
    { kind: 'published', address: 'made up', again: true },
  ]);
});

test('one that goes on as another session is ended', async () => {
  const claude = pretendClaude();
  claude.say({ ...init, session_id: 'another' }, said('lost'));
  await claude.session.gone;
  expect(claude.events).toEqual([
    { kind: 'exited', how: 'died', reason: 'it went on as another session' },
  ]);
});

test('messages of a strange form or kind do no harm, and are logged once by name', () => {
  const claude = pretendClaude();
  const types = ['assistant', 'user', 'stream_event', 'system', 'command_lifecycle'];
  const bodies = [{}, { message: 7 }, { message: { content: [null, 7, {}] } }, { event: [] }];
  const requests = ['rate_limit_event', 'control_request', 'control_response', 'new kind\nsecret'];
  for (const type of [...types, ...requests]) {
    for (const body of bodies) claude.say({ type, ...body });
  }
  expect(claude.events).toEqual([]);
  expect(claude.logged).toEqual([
    'a message of a kind not known: system:undefined',
    'a message of a kind not known: newkindsecret',
  ]);
});

test('hooks and a guess at the thinking are known and left out, and a new kind is not', () => {
  const claude = pretendClaude();
  const subtypes = ['hook_started', 'hook_response', 'thinking_tokens', 'hook_new'];
  claude.say(...subtypes.map((subtype) => ({ type: 'system', subtype })));
  expect(claude.events).toEqual([]);
  expect(claude.logged).toEqual(['a message of a kind not known: system:hook_new']);
});

test('each turn is opened and ended for itself, and a model is told once', () => {
  const claude = pretendClaude();
  claude.say(init, result(), init, result());
  const turn = ['turn-opened', 'turn-ended'];
  expect(kinds(claude.events)).toEqual(['turn-opened', 'model', 'turn-ended', ...turn]);
});

test('an end without a beginning still makes a whole turn', () => {
  const claude = pretendClaude();
  claude.say(result());
  claude.say({ type: 'system', subtype: 'init', session_id: ID });
  expect(kinds(claude.events)).toEqual(['turn-opened', 'turn-ended', 'turn-opened']);
});

test('a message Claude drops by itself is dropped', () => {
  const claude = pretendClaude();
  claude.session.send({ id: 'a', text: '' });
  claude.say(moved('a', 'cancelled'));
  expect(kinds(claude.events)).toEqual(['a waiting', 'a dropped']);
});

const limit = (status: string): object => ({ status, resetsAt: 1_900_000_000 });

test('a limit told between two turns is no reason for how the next one ends', () => {
  const claude = pretendClaude();
  const reached = { type: 'rate_limit_event', rate_limit_info: limit('rejected') };
  claude.say(reached, init, result(), reached, init, result({ is_error: true }));
  const ends = claude.events.filter(({ kind }) => kind === 'turn-ended');
  expect(ends).toMatchObject([{ how: 'finished' }, { how: 'failed' }]);
});

test('only a limit that was reached is the reason of an end', () => {
  const claude = pretendClaude();
  const broken = result({ is_error: true, api_error_status: 529 });
  claude.say(init, { type: 'rate_limit_event', rate_limit_info: limit('allowed') }, broken);
  expect(claude.events.at(-1)).toMatchObject({ how: 'out', why: 'service' });
  claude.say(init, { type: 'rate_limit_event', rate_limit_info: limit('rejected') }, broken);
  expect(claude.events.at(-1)).toMatchObject({ how: 'out', why: 'limit' });
});

test.each([
  ['allowed', 'service'],
  ['allowed_warning', 'service'],
  ['rejected', 'limit'],
])('a limit with extra usage %s makes an overloaded turn out for %s', (extra, why) => {
  const claude = pretendClaude();
  const passed = { type: 'rate_limit_event', rate_limit_info: limit('rejected') };
  const paid = { ...limit('rejected'), isUsingOverage: true, overageStatus: extra };
  claude.say(init, passed, { type: 'rate_limit_event', rate_limit_info: paid });
  claude.say(result({ is_error: true, api_error_status: 529 }));
  expect(claude.events.at(-1)).toMatchObject({ how: 'out', why });
});

test('a compaction that has begun ends with its result, whatever is said of it before', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('');
  const { uuid } = claude.got[0] as { uuid: string };
  claude.say(moved(uuid, 'started'), init, moved(uuid, 'cancelled'), result({ result: 'no' }));
  await expect(compacted).resolves.toEqual({ ok: false, reason: 'no' });
  const other = claude.session.compact('');
  const { uuid: named } = claude.got[1] as { uuid: string };
  claude.say(init, result({ result: 'only named', user_message_uuids: [named] }));
  await expect(other).resolves.toEqual({ ok: false, reason: 'only named' });
});

test('during a compaction, subagents and messages that are read are told at once', () => {
  const claude = pretendClaude();
  void claude.session.compact('');
  const { uuid } = claude.got[0] as { uuid: string };
  claude.session.send({ id: 'a', text: '' });
  claude.say(moved(uuid, 'started'), init, said('summary'));
  claude.say(said('from below', { parent_tool_use_id: 'p' }));
  expect(claude.events.at(-1)).toEqual({ kind: 'text', text: 'from below', within: 'p' });
  claude.say(moved('a', 'started'));
  expect(kinds(claude.events)).toEqual(['a waiting', 'model', 'text', 'turn-opened', 'a read']);
});

test('kinds that are known and of no use are not logged', () => {
  const claude = pretendClaude();
  claude.say({ type: 'keep_alive' }, { type: 'system', subtype: 'task_started' });
  expect(claude.logged).toEqual([]);
});

test('a resumed session that got no totals does not count the earlier ones as used', async () => {
  const claude = pretendClaude({ read: ['old'] });
  claude.answers['get_usage'] = () => ({ session: { model_usage: null } });
  await claude.session.ready(() => Promise.resolve());
  claude.say(init, result({ modelUsage: totals(1200) }));
  expect(claude.events.at(-1)).toMatchObject({ usage: [] });
  claude.say(init, result({ modelUsage: totals(1300) }));
  expect(claude.events.at(-1)).toMatchObject({ usage: [{ input: 100 }] });
});
