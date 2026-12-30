// @full-writes
import { expect, test } from 'vitest';

import { detailsAs, saysOf } from '../test/hand-github.ts';
import { waitedFor, waitingBox } from '../test/waiting-box.ts';
import type { Draft, LogStore } from './log/log-store.ts';

// A session that waits for a pull request, in a whole box: from the tool to the turn that the news begins.

const passed = saysOf(waitedFor, { checks: 'passed' }, detailsAs({ build: 'passed' }));
const merged = saysOf(waitedFor, { state: 'merged' });
const news = (words: string): unknown => expect.stringContaining(words);

test('it ends its turn, and what became of the pull request begins the next', async () => {
  const box = await waitingBox();
  expect(box.mine()).toMatchObject({ id: waitedFor, waits: true, wait: { since: 1000 } });
  expect(box.store.values('session.state')[0]?.body.run).toBe('finished');
  box.hub.answers = passed;
  await box.pass(1);
  expect(box.given).toEqual(['begin']);
  await box.pass(1);
  await box.until(() => box.given.length === 2);
  expect(box.given).toEqual(['begin', news('Its checks have passed')]);
  await box.until(() => box.queue().every(({ status }) => status === 'given'));
  expect(box.store.values('session.state')[0]?.body.turn?.openedBy).toBe('message');
  await box.pass(5);
  expect(box.given).toHaveLength(2);
});

test('also by the next fluxd, in which the session has done nothing yet', async () => {
  const box = await waitingBox();
  await box.end();
  box.hub.answers = passed;
  box.again();
  await box.pass(2);
  await box.until(() => box.given.length === 2);
  expect(box.given[1]).toEqual(news('Its checks have passed'));
});

const isNews = (drafts: readonly Draft[]): boolean =>
  drafts.some(({ kind, body }) => kind === 'queue' && JSON.stringify(body).includes('was merged'));

// A log that this fluxd can write to no more from that write on, as if it had been killed.
const deadAt =
  (when: 'before' | 'after') =>
  (store: LogStore): LogStore => {
    let isDead = false;
    return {
      ...store,
      append: (drafts) => {
        const isIt = isNews(drafts);
        if (isIt && !isDead && when === 'after') store.append(drafts);
        isDead ||= isIt;
        if (isDead) throw new TypeError('killed');
        return store.append(drafts);
      },
    };
  };

test.each(['before', 'after'] as const)(
  'killed right %s that is written, it is told once',
  async (when) => {
    const box = await waitingBox();
    await box.end();
    box.hub.answers = merged;
    box.again(deadAt(when));
    await box.pass(1);
    expect(box.mine()?.waits).toBe(when === 'before');
    expect(box.given).toEqual(['begin']);
    await box.end();
    box.again();
    await box.until(() => box.given.length === 2);
    await box.pass(3);
    expect(box.given).toEqual(['begin', news('It was merged.')]);
  },
);

test('after a Stop of the operator it is held, until the operator writes', async () => {
  const box = await waitingBox();
  box.command('session.send', { message: { text: 'work' }, mode: 'queue' });
  const turnNow = () => box.store.values('session.state')[0]?.body.turn;
  await box.until(() => box.given.length === 2);
  box.command('session.stop', { turn: turnNow()?.id });
  await box.until(() => turnNow()?.how === 'stopped');
  box.hub.answers = merged;
  await box.pass(1);
  await box.pass(3);
  expect(box.news()).toMatchObject([{ status: 'held' }]);
  expect(box.given).toEqual(['begin', 'work']);
  box.command('session.send', { message: { text: 'Go on.' }, mode: 'queue' });
  await box.until(() => box.given.length === 4);
  expect(box.given).toEqual(['begin', 'work', 'Go on.', news('It was merged.')]);
});

test('while a turn runs it waits for its end, and does not get into it', async () => {
  const box = await waitingBox();
  box.command('session.send', { message: { text: 'work' }, mode: 'queue' });
  await box.until(() => box.given.length === 2);
  box.hub.answers = merged;
  await box.pass(3);
  expect(box.news()).toMatchObject([{ mode: 'queue', status: 'waiting' }]);
  expect(box.given).toEqual(['begin', 'work']);
  box.endWork();
  await box.until(() => box.given.length === 3);
  expect(box.given[2]).toEqual(news('It was merged.'));
});
