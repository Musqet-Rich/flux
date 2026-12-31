import type { EntryBodies, Notifications } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { ToolAnswer } from '../agent/agent.ts';
import type { Role } from '../../test/open-world.ts';
import { orderWorld } from '../../test/order-world.ts';
import { fluxTools } from './flux-tools.ts';

interface PushToolWorld {
  readonly push: (text: unknown, isSubagent?: boolean) => Promise<ToolAnswer>;
  readonly notes: () => EntryBodies['note'][];
  readonly turn: () => string | undefined;
  readonly set: (value: Notifications) => void;
  readonly pass: (ms: number) => void;
}

const minute = 60_000;
// Noon, in winter.
const noon = Date.UTC(2026, 0, 15, 12);
const night = { from: '11:00', to: '13:00', zone: 'UTC' };

// A session in the middle of a turn, with a clock that the test moves.
const pushToolWorld = async (role: Role = 'director'): Promise<PushToolWorld> => {
  let time = noon;
  const { box, manager, call } = await orderWorld(role, { now: () => time });
  return {
    push: (text, isSubagent) => call('flux_push', { text }, isSubagent),
    notes: () => box.bodies('note', manager).filter(({ push }) => push !== undefined),
    turn: () => box.state(manager)?.turn?.id,
    set: (value) => {
      box.store.append([{ kind: 'setting', body: { name: 'notifications', value } }]);
    },
    pass: (ms) => {
      time += ms;
    },
  };
};

test.each(['director', 'ordinary'] as const)(
  'for %s it goes out and stands in the chat',
  async (role) => {
    const { push, notes, turn } = await pushToolWorld(role);
    const answer = await push(' The build is red.\n\u202E Go on?\uD83D ');
    expect(answer).toEqual({
      text: 'It goes out now to each device that has notifications on. It stands in the chat too.',
      failed: false,
    });
    expect(notes()).toEqual([
      { text: 'To the phone: The build is red. Go on?\uFFFD', push: turn() },
    ]);
  },
);

test.each(['lead', 'builder'] as const)(
  'a %s has none, and is told so if it asks',
  async (role) => {
    const { push, notes } = await pushToolWorld(role);
    const { text, failed } = await push('Help');
    expect([failed, text]).toEqual([true, expect.stringContaining('Say it in your report')]);
    expect(notes()).toEqual([]);
    expect(fluxTools.list('/shared', role).map(({ name }) => name)).not.toContain('flux_push');
    expect(fluxTools.onCard(role).tools.join(' ')).not.toContain('flux_push');
  },
);

test('the Director knows of it from its card', () => {
  expect(fluxTools.onCard('director').tools.join(' ')).toContain('call `flux_push`');
});

test.each<[string, unknown, boolean, string]>([
  ['a subagent', 'Help', true, 'Only the agent of the session itself'],
  ['no text', undefined, false, 'has to be text'],
  ['an empty one', ' \n', false, 'has to be text'],
  ['one that shows nothing', '\u200B\u2060', false, 'has to be text'],
  ['a long one', 'x'.repeat(401), false, 'has 401 characters and may have 400 at most'],
])('%s is refused, and nothing is written', async (_, text, isSubagent, why) => {
  const { push, notes } = await pushToolWorld();
  expect(await push(text, isSubagent)).toEqual({
    text: expect.stringMatching(new RegExp(`^The phone was not rung\\. .*${why}`, 'u')) as unknown,
    failed: true,
  });
  expect(notes()).toEqual([]);
});

test('one of the full length goes', async () => {
  const { push } = await pushToolWorld();
  expect(await push('x'.repeat(400))).toMatchObject({ failed: false });
});

test('once in 5 minutes, and one that was refused does not count', async () => {
  const { push, notes, pass } = await pushToolWorld();
  await push('');
  expect(await push('one')).toMatchObject({ failed: false });
  pass(minute);
  expect((await push('two')).text).toContain('You can again in 4 minutes.');
  pass(3.5 * minute);
  expect((await push('three')).text).toContain('You can again in a minute.');
  pass(minute);
  expect(await push('four')).toMatchObject({ failed: false });
  expect(notes().map(({ text }) => text)).toEqual(['To the phone: one', 'To the phone: four']);
});

test('a clock that was set back holds nothing up, and then it is once in 5 minutes again', async () => {
  const { push, pass } = await pushToolWorld();
  await push('one');
  pass(-60 * minute);
  expect(await push('two')).toMatchObject({ failed: false });
  pass(minute);
  expect((await push('three')).text).toContain('You can again in 4 minutes.');
  pass(4 * minute);
  expect(await push('four')).toMatchObject({ failed: false });
});

test('with these notifications off it is refused, and in quiet hours it is held', async () => {
  const { push, notes, set } = await pushToolWorld();
  set({ 'needs-you': false });
  expect(await push('one')).toEqual({
    text: expect.stringContaining('switched off') as unknown,
    failed: true,
  });
  expect(notes()).toEqual([]);
  set({ 'needs-you': true, quiet: night });
  expect(await push('two')).toEqual({
    text: expect.stringContaining('it is held and goes out once that is over') as unknown,
    failed: false,
  });
  expect(notes()).toHaveLength(1);
});
