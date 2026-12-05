import { effectScope, nextTick, ref } from 'vue';
import { expect, test, vi } from 'vitest';

import { useBackCloses } from './useBackCloses.ts';

// Back and the drawer's own history entry (ADR 0042 § 17): one entry per opening, popped once
// however many closes race it, and a move elsewhere that drops it never loses a choice.

const popped = (): Promise<void> =>
  new Promise((resolve) => {
    addEventListener(
      'popstate',
      () => {
        resolve();
      },
      { once: true },
    );
  });

// A browser lands a pop after the task that asked for it; happy-dom lands it at once.
const lateBack = () => {
  const real = history.back.bind(history);
  return vi.spyOn(history, 'back').mockImplementation(() => {
    queueMicrotask(real);
  });
};

const tell = (told: string[], what: string) => (): void => {
  told.push(what);
};

const opened = async () => {
  const scope = effectScope();
  const open = ref(false);
  const back = scope.run(() => useBackCloses(open));
  if (back === undefined) throw new TypeError('no scope');
  open.value = true;
  await nextTick();
  return { scope, open, back };
};

test('a second close before the pop lands pops nothing more, and its choice wins', async () => {
  const before: unknown = history.state;
  const depth = history.length;
  const { scope, open, back } = await opened();
  const told: string[] = [];
  const asked = lateBack();
  const pop = popped();
  back.close(tell(told, 'first'));
  back.close(tell(told, 'second'));
  back.close();
  await pop;
  expect([open.value, told, history.state, history.length]).toEqual([
    false,
    ['second'],
    before,
    depth + 1,
  ]);
  expect(asked).toHaveBeenCalledTimes(1);
  asked.mockRestore();
  scope.stop();
});

test('a drop while the pop is on its way runs the choice at once, and the late pop is ignored', async () => {
  const { scope, open, back } = await opened();
  const told: string[] = [];
  const asked = lateBack();
  const pop = popped();
  back.close(tell(told, 'select'));
  back.drop();
  expect([open.value, told]).toEqual([false, ['select']]);
  await pop;
  expect(told).toEqual(['select']);
  asked.mockRestore();
  scope.stop();
});

test('a drop with nothing on its way leaves the entry where it is', async () => {
  const { scope, open, back } = await opened();
  back.drop();
  expect([open.value, history.state]).toEqual([false, { drawer: true }]);
  scope.stop();
});
