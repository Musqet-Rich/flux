import { afterEach, expect, test, vi } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { failingLog } from '../../test/failing-log.ts';
import { openWorld, type Role } from '../../test/open-world.ts';
import { openedBy } from '../../test/opened-by.ts';
import { quickRepos } from '../../test/quick-repos.ts';
import type { Draft } from '../log/log-store.ts';
import { RepoError } from '../repos/repo-error.ts';

afterEach(() => {
  vi.useRealTimers();
});

const isAnswer = (drafts: readonly Draft[]): boolean => {
  const text = JSON.stringify(drafts);
  return text.includes('command.result') && text.includes('Do this');
};
const refused = (text: string): object => ({
  failed: true,
  text: expect.stringContaining(`Nothing was opened. ${text}`) as unknown,
});

test.each([
  ['director', 'Lead', () => 'director'],
  ['lead', 'Builder', (manager: string) => manager],
] as const)('a %s opens a %s that reports to it', async (role, name, reportsTo) => {
  const { box, manager, ask, opened, newest } = await openWorld(role);
  const answer = await ask({ message: 'Do this.\nAnd that.' });
  expect(opened()).toEqual([
    {
      agent: 'claude',
      title: 'Do this',
      message: { text: 'Do this.\nAnd that.' },
      repo: null,
      reportsTo: reportsTo(manager),
    },
  ]);
  const session = newest();
  expect(answer).toEqual({
    failed: false,
    text: `Opened the ${name} "Do this". Its id is ${session}. It works in the folder that holds all repos of this box. Open ${name}s under you: 1 of at most 8.`,
  });
  // It goes the way of every other, and is judged there.
  expect(box.bodies('command').at(-1)).toMatchObject({
    to: BOX,
    name: 'session.open',
    by: `session:${manager}`,
    term: 1,
    until: 1000 + 24 * 60 * 60_000,
  });
  await box.turns(session, 1);
  expect(box.bodies('msg.user', session)).toMatchObject([
    { text: 'Do this.\nAnd that.', from: `session:${manager}` },
  ]);
});

test.each<Role>(['builder', 'ordinary'])('one that is %s opens nothing', async (role) => {
  const { ask, orders } = await openWorld(role);
  expect(await ask({ message: 'Do this.' })).toMatchObject(refused('Only the Director'));
  expect(orders()).toEqual([]);
});

test('a subagent opens nothing', async () => {
  const { ask, orders } = await openWorld();
  const answer = await ask({ message: 'Do this.' }, 'a', true);
  expect(answer).toMatchObject(refused('Only the main agent can open a session'));
  expect(orders()).toEqual([]);
});

test('only an agent of a manager is told of it when it starts, and it is told anew when that changes', async () => {
  const { box, team, starts } = await openWorld('ordinary', { repos: quickRepos('/a') });
  // The list is that of now, so only what the newest one has says what it was started with.
  const has = (): boolean =>
    starts.at(-1)?.tools?.list.some(({ name }) => name === 'flux_open') === true;
  const { session } = box.open('one');
  await box.turns(session, 1);
  expect(has()).toBe(false);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(starts).toHaveLength(2);
  team.direct(session);
  box.send(session, 'three');
  await box.turns(session, 3);
  expect(starts).toHaveLength(3);
  expect(has()).toBe(true);
  team.direct(null);
  box.send(session, 'four');
  await box.turns(session, 4);
  expect(starts).toHaveLength(4);
  expect(has()).toBe(false);
  expect(starts.slice(1).map(({ resume }) => resume)).toEqual([false, true, true]);
});

test('eight are open at most, and of two that come at once for the last place one gets it', async () => {
  const { ask, team, manager, opened } = await openWorld();
  for (const name of 'abcdefg') team.add(name, manager);
  const both = await Promise.all([ask({ message: 'Do one.' }), ask({ message: 'Do two.' })]);
  expect(both).toMatchObject([
    { failed: false, text: expect.stringContaining('Open Builders under you: 8 of') as unknown },
    refused('Open Builders under you: 8 of at most 8. Give the work to one of them'),
  ]);
  expect(await ask({ message: 'Do three.' })).toMatchObject({ failed: true });
  expect(opened().map(({ title }) => title)).toEqual(['Do one']);
});

test('the same call twice opens one, and two calls open two', async () => {
  const { ask, opened, orders } = await openWorld();
  const [one, same] = await Promise.all([
    ask({ message: 'Do one.' }, 'a'),
    ask({ message: 'Do one.' }, 'a'),
  ]);
  expect(same).toEqual(one);
  expect(await ask({ message: 'Do one.' }, 'a')).toEqual(one);
  expect(opened()).toHaveLength(1);
  expect(orders()).toHaveLength(1);
  await ask({ message: 'Do one.' }, 'b');
  await ask({ message: 'Do one.' });
  expect(opened()).toHaveLength(3);
});

test('a Director that was replaced while it looks at the repo opens nothing', async () => {
  const { ask, team, answerCheck, checked, box, opened } = await openWorld('director');
  const looked = Promise.withResolvers<void>();
  answerCheck(() => looked.promise);
  const answer = ask({ message: 'Do this.', repo: 'example.com/team/web' });
  await expect.poll(() => checked.length).toBe(1);
  team.direct(team.add('other'));
  looked.resolve();
  expect(await answer).toMatchObject(refused('Only the Director'));
  expect(box.bodies('command.result').at(-1)?.code).toBe('not_allowed');
  expect(opened()).toEqual([]);
});

test('a turn that is stopped while it looks opens nothing', async () => {
  const { ask, answerCheck, checked, box, manager, orders } = await openWorld();
  const looked = Promise.withResolvers<void>();
  answerCheck(() => looked.promise);
  const answer = ask({ message: 'Do this.', repo: 'example.com/team/web' });
  await expect.poll(() => checked.length).toBe(1);
  box.command('session.stop', { turn: await box.running(manager) }, { to: manager });
  looked.resolve();
  expect(await answer).toMatchObject({ failed: true, text: expect.stringContaining('Not now') });
  expect(orders()).toEqual([]);
});

test('a Lead that was settled in the middle of its turn hears why nothing can report to it', async () => {
  const { ask, team, manager } = await openWorld();
  team.settle(manager);
  expect(await ask({ message: 'Do this.' })).toMatchObject(refused('This session is settled'));
});

test('a worktree that cannot be made after all is seen in the new session', async () => {
  const { ask, box, manager, failed, asked, opened, newest } = await openWorld();
  const answer = await ask({ message: 'Do this.', repo: 'example.com/team/web' });
  expect(answer.text).toContain('it is cloned first');
  expect(opened()).toMatchObject([{ reportsTo: manager }]);
  const session = newest();
  await box.until(() => asked.length === 1);
  failed(new RepoError('The remote did not answer.'));
  await box.until(() => box.state(session)?.run === 'needs_you');
  expect(box.state(session)?.why).toBe('worktree_failed');
  expect(box.bodies('note', session).at(-1)?.text).toContain('The remote did not answer.');
});

test('a message that no entry can hold is refused, and what to do is said', async () => {
  const { ask, orders } = await openWorld();
  const answer = await ask({ message: `Do ${'x'.repeat(300_000)}` });
  expect(answer).toMatchObject(refused('The message is too long. Put the long part into a file'));
  expect(orders()).toEqual([]);
});

test('what this box could not do is said to be so', async () => {
  const { ask } = await openWorld('lead', { features: [] });
  const answer = await ask({ message: 'Do this.', repo: 'example.com/team/web' });
  expect(answer).toMatchObject(refused('This box could not do it. Try it once more'));
});

test('one that cannot be written down now is opened later, and is not to be asked for again', async () => {
  const around = failingLog.without(isAnswer, new TypeError('not now'));
  const { box, ask } = await openWorld('lead', { around });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const asking = ask({ message: 'Do this.' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(await asking).toEqual({
    failed: false,
    text: '"Do this" is asked for, and this box opens it as soon as it can. Do not ask for it again.',
  });
  expect(box.troubles).toContainEqual(new TypeError('not now'));
});

test('above 200 within 24 hours it says why, from when on it works again, and that this is not to be tried', async () => {
  const { box, manager, ask, opened } = await openWorld();
  openedBy(box.store, manager, 200);
  const answer = await ask({ message: 'Do this.' });
  expect(answer).toMatchObject(
    refused(
      'The sessions of this box have opened 200 new ones within 24 hours, which is as many as they may. One more can be opened in 24 h 0 min, from 1970-01-02T00:00Z on.',
    ),
  );
  expect(answer.text).toContain('do not try again before');
  expect(opened()).toEqual([]);
});
