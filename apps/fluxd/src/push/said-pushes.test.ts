import type { Notifications } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { TURN } from '../../test/desk-in.ts';
import { type TeamThatRings, teamThatRings } from '../../test/team-that-rings.ts';
import { pushNote } from '../session/push-note.ts';

// What an agent says to the phone by itself (6-director, 2).

const minute = 60_000;
const night = { from: '11:00', to: '13:00', zone: 'UTC' };
const all: Notifications = { 'needs-you': true, idle: true, done: true };
const other = '6d0f1c2e-7a4b-4c3d-8e9f-0a1b2c3d4e5f';

interface World extends TeamThatRings {
  readonly one: string;
  // The agent of that one says it to the phone, in this turn.
  readonly says: (words: string, turn?: string) => void;
  readonly writes: (from: 'operator' | 'flux') => void;
  // The operator writes to it while it works. It has that once `gets` is called.
  readonly sends: () => { readonly gets: () => void };
}

// A session in the middle of a turn, or one of a team.
const world = async (reportsTo?: string): Promise<World> => {
  const team = await teamThatRings();
  const one = team.open('one', reportsTo);
  team.set(all);
  team.state(one, { run: 'working', turn: { id: TURN, openedBy: 'message' } });
  const gives = (id: string, from: string): void => {
    const body = { id, from, turn: TURN, text: 'Hi' };
    team.at().store.append([{ kind: 'msg.user', session: one, term: 1, body }]);
  };
  return {
    ...team,
    one,
    says: (words, turn = TURN) => {
      const body = pushNote.of(words, turn);
      team.at().store.append([{ kind: 'note', session: one, term: 1, body }]);
    },
    writes: (from) => {
      gives(crypto.randomUUID(), from);
    },
    sends: () => {
      const id = crypto.randomUUID();
      const args = { message: { text: 'Hi' }, mode: 'queue' };
      const who = { by: `app:${BOX}`, until: team.now() + minute };
      const body = { id, to: one, name: 'session.send', args, ...who };
      team.at().store.append([{ kind: 'command', body }]);
      return {
        gets: () => {
          gives(id, 'operator');
        },
      };
    },
  };
};

test('it rings once with the words of the agent, at once, and opens the session', async () => {
  const { says, round, shown, posts, restart } = await world();
  says('The build is red.');
  await round(0);
  expect(shown()).toEqual(['one: The build is red.']);
  await round();
  await restart();
  await round();
  expect(posts).toHaveLength(1);
});

test('two are two matters, and each has a tag of its own', async () => {
  const { says, round, phone, got, one, pass } = await world();
  const mine = await phone();
  says('one');
  await round();
  pass(6 * minute);
  says('two');
  await round();
  const tags = got(mine).map(({ tag }) => tag);
  expect(new Set(tags).size).toBe(2);
  expect(tags.every((tag) => tag.startsWith(`${one}/push/`))).toBe(true);
  expect(got(mine).map(({ session }) => session)).toEqual([one, one]);
});

test('in quiet hours it is held, over a restart too, and only the last one goes', async () => {
  const { set, says, round, shown, pass, restart } = await world();
  set({ ...all, quiet: night });
  says('one');
  await round();
  pass(20 * minute);
  says('two');
  await round();
  await restart();
  await round();
  expect(shown()).toEqual([]);
  pass(60 * minute);
  await round();
  await round();
  expect(shown()).toEqual(['one: two']);
});

test.each<[string, (now: World) => void]>([
  [
    'the operator wrote to it',
    ({ writes }) => {
      writes('operator');
    },
  ],
  [
    'the operator had it on screen',
    ({ at, one }) => {
      const body = { name: 'seen', value: TURN } as const;
      at().store.append([{ kind: 'session.mark', session: one, body }]);
    },
  ],
  [
    'it was deleted',
    ({ at, one }) => {
      at().store.append([{ kind: 'session.deleted', session: one, body: { deleted: true } }]);
    },
  ],
  [
    'these were switched off',
    ({ set }) => {
      set({ 'needs-you': false });
    },
  ],
])('one that was held does not go if %s by then', async (_, happens) => {
  const now = await world();
  now.set({ ...all, quiet: night });
  now.says('one');
  await now.round();
  now.set({ quiet: null });
  happens(now);
  await now.round();
  await now.round();
  expect(now.shown()).toEqual([]);
});

test('one of a session that another box has by now is not sent from here', async () => {
  const { says, round, shown, at, one } = await world();
  says('one');
  const body = { box: BOX, how: 'taken', position: { log: at().store.log, seq: 1000 } } as const;
  at().store.append([{ kind: 'session.owner', session: one, term: 2, body }]);
  await round();
  expect(shown()).toEqual([]);
});

test('what others wrote to it since, and what the operator wrote before, holds nothing back', async () => {
  const { writes, says, round, shown, pass } = await world();
  writes('operator');
  pass(1000);
  says('one');
  writes('flux');
  await round();
  expect(shown()).toEqual(['one: one']);
});

test('a session that reports to somebody by then does not ring', async () => {
  const { open, direct, says, round, shown } = await world('director');
  direct(open('boss'));
  says('one');
  await round();
  await round();
  expect(shown()).toEqual([]);
});

test('what is older than 10 minutes when it is found is no news', async () => {
  const { says, pass, round, shown } = await world();
  says('one');
  pass(11 * minute);
  await round();
  expect(shown()).toEqual([]);
});

test.each<[string, Parameters<TeamThatRings['state']>[1], string[]]>([
  ['is finished', { run: 'finished' }, []],
  ['ends with a question', { run: 'needs_you', why: 'question' }, []],
  ['fails', { run: 'needs_you', why: 'failed' }, ['one: Its last turn failed.']],
])('the phone does not ring twice for a turn that %s, unless it failed', async (_, state, more) => {
  const { says, state: stands, one, round, shown } = await world();
  says('one');
  await round();
  stands(one, state);
  await round();
  await round();
  expect(shown()).toEqual(['one: one', ...more]);
});

test('for the turn after that one it rings again', async () => {
  const { says, state, one, round, shown } = await world();
  says('one', other);
  await round();
  state(one, { run: 'needs_you', why: 'question' });
  await round();
  await round();
  expect(shown()).toEqual(['one: one', 'one: It asks you something.']);
});

test('what the operator wrote before it rang does not drop it, though the agent has it only later', async () => {
  const { set, sends, pass, says, round, shown } = await world();
  set({ ...all, quiet: night });
  const { gets } = sends();
  pass(minute);
  says('one');
  await round();
  gets();
  set({ quiet: null, 'needs-you': true });
  await round();
  await round();
  expect(shown()).toEqual(['one: one']);
});

test('if the operator wrote since, the question at the end of that turn is a new one', async () => {
  const { says, sends, pass, state, one, round, shown } = await world();
  says('one');
  await round();
  sends().gets();
  pass(60 * minute);
  state(one, { run: 'needs_you', why: 'question' });
  await round();
  await round();
  expect(shown()).toEqual(['one: one', 'one: It asks you something.']);
});
