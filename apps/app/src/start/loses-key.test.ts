// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { mount } from '../../test/mount.ts';
import { startPage } from './start-page.ts';

const none = async (): Promise<undefined> => {
  await Promise.resolve();
};

// In a file of its own: a page that another test has left goes on pairing, and would dial here.
test('a browser that loses keys gets the warning for a link, and keeps nothing', async () => {
  // happy-dom has none.
  vi.stubGlobal('visualViewport', null);
  const database = new HandIndexedDb();
  database.trouble = 'loses keys';
  vi.stubGlobal('indexedDB', database.factory);
  const dial = vi.fn<() => void>();
  vi.stubGlobal('WebSocket', dial);
  window.history.replaceState(null, '', `#${'A'.repeat(43)}.${'B'.repeat(21)}A`);
  const page = mount(await startPage(window, none));
  await vi.waitFor(() => {
    expect(page.querySelector('h2')?.textContent).toContain("Flux can't pair");
  });
  expect(dial).not.toHaveBeenCalled();
  expect([...database.kept.values()].map(({ size }) => size)).toEqual([0, 0]);
});
