import { expect, test } from 'vitest';

import { aborted, moved, openTurn, pretendClaude, result } from '../../../test/pretend-claude.ts';
import { kinds } from '../../../test/running-agent.ts';

test.each(['stop', 'cancel'] as const)(
  'after a %s a dropped message is not sent to the same process again',
  async (how) => {
    const claude = pretendClaude();
    openTurn(claude, 'a');
    claude.session.send({ id: 'late', text: 'steer' });
    claude.answers['interrupt'] = () => {
      claude.say(aborted);
      return {};
    };
    await claude.session[how]('late');
    const [sent, told] = [claude.got.length, claude.events.length];
    expect(claude.session.send({ id: 'late', text: 'steer' })).toBe('resume-first');
    expect(claude.got).toHaveLength(sent);
    expect(claude.events).toHaveLength(told);
  },
);

test('a dropped message does not hold up the next stop', async () => {
  const claude = pretendClaude();
  claude.session.send({ id: 'late', text: '' });
  await claude.session.cancel('late');
  claude.session.send({ id: 'late', text: '' });
  const sent = claude.got.length;
  await claude.session.stop();
  expect(claude.got).toHaveLength(sent);
  expect(claude.endings()).toBe(0);
});

test('a message is read when Claude says only that it is done with it', async () => {
  const claude = pretendClaude();
  openTurn(claude, 'a');
  claude.session.send({ id: 'b', text: '' });
  claude.say(moved('b', 'completed'), result());
  expect(claude.events.at(-1)).toMatchObject({ kind: 'turn-ended', answered: ['a', 'b'] });
  claude.session.send({ id: 'c', text: '' });
  claude.say(moved('c', 'completed'), moved('c', 'completed'), moved('a', 'completed'));
  expect(kinds(claude.events).slice(-2)).toEqual(['c waiting', 'c read']);
  const sent = claude.got.length;
  await claude.session.stop();
  expect(claude.got).toHaveLength(sent);
});
