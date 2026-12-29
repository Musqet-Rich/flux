import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';

test('a queue too long for a message is not told, and nothing else suffers', async () => {
  const { session, append, greeted, store, warnings } = await answersWorld();
  const [here, other] = [greeted(), greeted()];
  here.parts('session.page', { session, seen: {} });
  const { queue } = store;
  // Writing so many takes seconds, and only their number matters.
  let changes = 0;
  store.queue = (of) => {
    changes += 1;
    const [first] = queue(of);
    return Array.from({ length: 30_000 }, (_, at) => ({
      ...first,
      body: { ...first?.body, id: `${String(changes)}-${String(at).padStart(34, '0')}` },
    })) as ReturnType<typeof queue>;
  };
  append(drafts.queued(session, 'a'));
  append(drafts.queued(session, 'b'));
  here.parts('session.page', { session, seen: {} });
  store.queue = queue;
  append(drafts.titled(session, 'A new title'));
  expect([here.closed(), other.closed()]).toEqual([0, 0]);
  // Once for each app that has it open, and not at every change.
  expect(warnings).toEqual([expect.stringMatching(/^so many messages wait in one session/u)]);
  expect(here.live('session').at(-1)).toMatchObject({ title: 'A new title' });
  expect(other.live('session').at(-1)).toMatchObject({ title: 'A new title' });
  // As soon as it is short enough it is told again.
  expect(here.live('queue')).toEqual([{ session, ids: ['a', 'b'] }]);
});

test('anything else that goes wrong with a queue is not taken for a long one', async () => {
  const { session, append, greeted, store, warnings } = await answersWorld();
  const here = greeted();
  here.parts('session.page', { session, seen: {} });
  // No message can hold such an id.
  const broken: unknown = [{ body: { id: 1n } }];
  store.queue = () => broken as ReturnType<typeof store.queue>;
  append(drafts.queued(session, 'a'));
  expect(here.closed()).toBe(1);
  expect(warnings).toEqual([expect.stringMatching(/^the apps could not be told what is new/u)]);
});
