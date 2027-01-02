import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';

test('an app hears when the box has looked who is signed in, and holds up nothing until then', async () => {
  const { greeted, accountWishes } = await answersWorld();
  const app = greeted();
  const answered = (id: string): unknown[] =>
    app.frames.filter((one) => one.type === 'res').filter((one) => one.id === id);
  // Before the agents are there, nobody looks.
  const early = app.request('account.look', {});
  await expect.poll(() => answered(early)).toMatchObject([{ ok: true, result: {} }]);
  const look = Promise.withResolvers<{ at: number }>();
  accountWishes.toldTo(() => look.promise);
  const asked = app.request('account.look', {});
  expect(app.parts('values.list', {})).toHaveLength(1);
  expect(answered(asked)).toEqual([]);
  look.resolve({ at: 1000 });
  await expect.poll(() => answered(asked)).toMatchObject([{ ok: true, result: { at: 1000 } }]);
});

test('only an app that said hello counts as one that is there', async () => {
  const { app, answers } = await answersWorld();
  const one = app();
  expect(answers.hasApp()).toBe(false);
  one.hello();
  expect(answers.hasApp()).toBe(true);
  one.gone();
  expect(answers.hasApp()).toBe(false);
});
