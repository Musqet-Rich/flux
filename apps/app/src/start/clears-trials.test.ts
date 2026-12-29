// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { indexedTrial } from '../line/indexed-trial.ts';
import { startPage } from './start-page.ts';

const none = async (): Promise<undefined> => {
  await Promise.resolve();
};
const now = 1_800_000_000_000;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const left = (kept: ReadonlyMap<string, ReadonlyMap<string, unknown>>): readonly unknown[] => [
  ...(kept.get('flux.trial')?.values() ?? []),
];

test('each start clears what closed pages left, and not what another tab is at', async () => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  const { factory, kept } = new HandIndexedDb();
  vi.stubGlobal('indexedDB', factory);
  vi.stubGlobal('visualViewport', null);
  await indexedTrial(factory)('one');
  const places = kept.get('flux.trial');
  places?.set(`${now - 61_000} a`, 'a key that was left');
  places?.set(`${now} b`, 'a try that runs');
  await startPage(window, none);
  await vi.waitFor(() => {
    expect(left(kept)).toEqual(['a try that runs']);
  });
});
