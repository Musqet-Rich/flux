import { expect, test } from 'vitest';

import { pretendPi, queue } from '../../../test/pretend-pi.ts';
import { type QueueingPi, queueingPi } from '../../../test/queueing-pi.ts';
import { kinds } from '../../../test/running-agent.ts';

const texts = { a: 'work', b: 'same words', c: 'same words', d: 'the last' };

// At each request that is made for it: four messages, the look at the queue, and the ones after it.
const moments = [0, 1, 2, 3, 4, 5, 6, 7];
const cases = moments.flatMap((moment) =>
  [[1], [1, 1], [1, 1, 1], [1, 1, 1, 1]].flatMap((steps) =>
    (['b', 'c', 'd'] as const).map((id) => ({ moment, steps, id })),
  ),
);

// Each step is over within some microtasks.
const soon = (look: () => unknown): ReturnType<typeof expect.poll> =>
  expect.poll(look, { interval: 1 });

test.each(cases)(
  'none is lost or read twice when $id is taken back and Pi goes on by $steps.length at request $moment',
  async ({ moment, steps, id }) => {
    const pi = await pretendPi();
    const real: QueueingPi = queueingPi(pi, (request) => {
      for (const _ of steps.filter(() => request === moment)) real.goOn();
    });
    for (const [one, text] of Object.entries(texts)) pi.session.send({ id: one, text });
    await soon(() => real.read.length).toBeGreaterThan(0);
    await soon(() => pi.got.length).toBe(4);
    const isBack = await pi.session.cancel(id);
    for (const _ of Object.keys(texts)) real.goOn();
    const back = [id].filter(() => isBack);
    const left = Object.entries(texts).filter(([one]) => !back.some((other) => other === one));
    expect(real.read).toEqual(left.map(([, text]) => text));
    // What is told of each is what became of it.
    const told = kinds(pi.events).filter((kind) => /read|dropped/u.test(kind));
    const wanted = [...left.map(([one]) => `${one} read`), ...back.map((one) => `${one} dropped`)];
    expect(told.toSorted()).toEqual(wanted.toSorted());
  },
);

test('one that Pi does not have yet is taken back without asking', async () => {
  const pi = await pretendPi();
  pi.answers['prompt'] = undefined;
  pi.session.send({ id: 'a', text: 'work' });
  pi.session.send({ id: 'b', text: 'more' });
  await expect(pi.session.cancel('b')).resolves.toBe(true);
  expect(pi.got).toMatchObject([{ type: 'prompt', message: 'work' }]);
  await expect(pi.session.cancel('nobody knows it')).resolves.toBe(false);
});

test('what an extension of the person has put into the queue stays there', async () => {
  const pi = await pretendPi();
  pi.session.send({ id: 'a', text: 'work' });
  await soon(() => kinds(pi.events)).toContain('turn-opened');
  pi.answers['prompt'] = ({ message }) => {
    pi.say(queue(String(message)));
    return { disposition: 'queued' };
  };
  pi.session.send({ id: 'b', text: 'mine' });
  await soon(() => pi.got.length).toBe(2);
  pi.answers['clear_queue'] = () => ({ steering: ['theirs', 'mine'], followUp: ['later'] });
  await expect(pi.session.cancel('b')).resolves.toBe(true);
  expect(pi.got.slice(-2)).toMatchObject([
    { type: 'prompt', message: 'theirs', streamingBehavior: 'steer' },
    { type: 'prompt', message: 'later', streamingBehavior: 'followUp' },
  ]);
});

test('one is known in the queue by what Pi made of it', async () => {
  const pi = await pretendPi();
  pi.session.send({ id: 'a', text: 'work' });
  await soon(() => kinds(pi.events)).toContain('turn-opened');
  pi.answers['prompt'] = () => {
    pi.say(queue('Say plum twice.'));
    return { disposition: 'queued' };
  };
  pi.session.send({ id: 'b', text: '/fruit plum' });
  await soon(() => pi.got.length).toBe(2);
  pi.answers['clear_queue'] = () => ({ steering: ['Say plum twice.'], followUp: [] });
  await expect(pi.session.cancel('b')).resolves.toBe(true);
});
