import { expect, onTestFinished, test, vi } from 'vitest';

import { handWorker } from '../../test/hand-worker.ts';
import { idOf, noon } from '../../test/made-row.ts';
import { showNotices } from './show-notices.ts';

const [one, two] = [idOf('one'), idOf('two')];
const about = (session: string, turn: string): object => ({
  title: `Title of ${turn}`,
  text: 'It needs you.',
  tag: `${session}/${turn}`,
  session,
});

test('a notification is shown as it came, with its tag', async () => {
  const worker = handWorker(showNotices);
  await worker.push(about(one, 't1'));
  expect(worker.shown).toMatchObject([
    { title: 'Title of t1', body: 'It needs you.', tag: `${one}/t1` },
  ]);
});

test('a time that it speaks of is said by the clock of this device', async () => {
  vi.useFakeTimers({ now: noon });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const worker = handWorker(showNotices);
  const say = (tag: string, at?: number): Promise<void> =>
    worker.push({ title: 'Account used up', text: 'It goes on by itself.', tag, at });
  await say('soon', noon + 3_600_000);
  await say('over', noon);
  await say('none');
  expect(worker.shown).toMatchObject([
    { tag: 'soon', body: 'It goes on by itself. That is at 13:00.' },
    { tag: 'over', body: 'It goes on by itself.' },
    { tag: 'none', body: 'It goes on by itself.' },
  ]);
});

test('one session shows one, the later, and no other session loses its own', async () => {
  const worker = handWorker(showNotices);
  await worker.push(about(one, 't1'));
  await worker.push(about(two, 't1'));
  await worker.push(about(one, 't2'));
  expect(worker.shown.map(({ tag }) => tag)).toEqual([`${two}/t1`, `${one}/t2`]);
});

test('of two about one session at the same moment, the later stays', async () => {
  const worker = handWorker(showNotices);
  await Promise.all([worker.push(about(one, 't1')), worker.push(about(one, 't2'))]);
  expect(worker.shown.map(({ tag }) => tag)).toEqual([`${one}/t2`]);
});

test.each([[undefined], ['no JSON'], [{ title: 'x' }], [{ ...about(one, 't'), session: '../x' }]])(
  'what cannot be read shows a plain line and nothing of itself',
  async (data) => {
    const worker = handWorker(showNotices);
    await worker.push(data);
    expect(worker.shown).toMatchObject([
      { title: 'Flux', body: 'Something needs a look.', tag: 'flux' },
    ]);
    await worker.tap('flux');
    expect(worker.opened).toEqual(['/']);
  },
);

test('a tap opens its session in the window that is seen', async () => {
  const worker = handWorker(showNotices);
  const [hidden, seen] = [worker.window('hidden'), worker.window('visible')];
  await worker.push(about(one, 't1'));
  await worker.tap(`${one}/t1`);
  expect(seen).toMatchObject({ focused: 1, told: [{ type: 'flux.open', session: one }] });
  expect(hidden).toMatchObject({ focused: 0, told: [] });
  expect(worker.opened).toEqual([]);
  expect(worker.shown).toEqual([]);
});

test('with no window, or one that does not come to the front, a new one is opened', async () => {
  const worker = handWorker(showNotices);
  await worker.push(about(one, 't1'));
  await worker.tap(`${one}/t1`);
  const window = worker.window('hidden');
  window.refuses = true;
  await worker.push(about(two, 't1'));
  await worker.tap(`${two}/t1`);
  expect(worker.opened).toEqual([`/#/session/${one}`, `/#/session/${two}`]);
  expect(window.told).toEqual([]);
});

test('a new version takes over at once, and it hears no request of the page', async () => {
  const worker = handWorker(showNotices);
  await worker.start();
  expect(worker.took).toEqual(['skipWaiting', 'claim']);
  expect(worker.hears).toEqual(['install', 'activate', 'push', 'notificationclick']);
});
