// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { mount } from '../../test/mount.ts';
import { person } from '../../test/scripted-box.ts';
import { Home } from '../line/home.ts';
import { indexedShelf } from '../line/indexed-shelf.ts';
import { indexedTrial } from '../line/indexed-trial.ts';
import { makeKey } from '../line/make-key.ts';
import { startPage } from './start-page.ts';

const secret = 'B'.repeat(21) + 'A';
const link = `#${'A'.repeat(43)}.${secret}`;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new HandIndexedDb().factory);
  // happy-dom has none.
  vi.stubGlobal('visualViewport', null);
});
const none = async (): Promise<undefined> => {
  await Promise.resolve();
};

afterEach(() => {
  window.location.hash = '';
  vi.unstubAllGlobals();
});

test('a link is out of the address before anything else is done', async () => {
  window.location.hash = link;
  const addresses: string[] = [];
  const choose = async (): Promise<undefined> => {
    addresses.push(window.location.href);
    await Promise.resolve();
  };
  const shown = startPage(window, choose);
  expect(window.location.href).not.toContain(secret);
  await shown;
  expect(addresses).toHaveLength(1);
  expect(addresses[0]).not.toContain(secret);
});

test('a release starts with its key, and a build that pretends with the app', async () => {
  const release = mount(await startPage(window, none));
  await vi.waitFor(() => {
    expect(release.textContent).toContain('fluxd pair');
  });
  const seam = new HandSeam();
  const demo = mount(await startPage(window, () => Promise.resolve(seam)));
  expect(demo.textContent).toContain('Connecting to your boxes.');
});

test('a wrapped key is kept as it is once the browser can', async () => {
  const database = new HandIndexedDb();
  database.trouble = 'loses keys';
  const shelf = indexedShelf(database.factory);
  const [box, made] = await Promise.all([person(), makeKey(indexedTrial(database.factory))]);
  const at = { id: box.id, key: box.pair.publicKey };
  await Home.keep(shelf, { ...made, relay: 'https://relay.invalid', box: at });
  database.trouble = 'none';
  vi.stubGlobal('indexedDB', database.factory);
  await startPage(window, none);
  await vi.waitFor(async () => {
    const { pair } = (await shelf.read()) as { pair: object };
    expect(Object.keys(pair)).toEqual(['publicKey', 'privateKey']);
  });
  expect((await Home.open(shelf))?.own.pair.publicKey).toBe(made.pair.publicKey);
});
