// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';

import { askBeforeLeaving } from './ask-before-leaving.ts';
import { Uploads } from './uploads.ts';

const isAsked = (): boolean =>
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

test('the browser asks before the page goes only while a file is on its way', async () => {
  const { promise, resolve } = Promise.withResolvers<{ has: number }>();
  const uploads = new Uploads(() => promise);
  askBeforeLeaving(window, [uploads]);
  expect(isAsked()).toBe(false);
  uploads.send([{ id: 'a', blob: new Blob(['abc']) }]);
  expect(isAsked()).toBe(true);
  resolve({ has: 3 });
  await vi.waitFor(() => {
    expect(uploads.isBusy).toBe(false);
  });
  expect(isAsked()).toBe(false);
});
