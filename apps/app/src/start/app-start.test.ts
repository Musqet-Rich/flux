// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { pairingAt } from '../../test/pairing-world.ts';
import { pairedStart, startAt, startWorld } from '../../test/start-world.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('without a key and without a link it says how to get one', async () => {
  const { visit, relay } = await startWorld();
  const { start } = visit();
  expect(start.now()).toEqual({ is: 'opening' });
  await startAt(start, 'no_key');
  expect(relay.sockets.all).toEqual([]);
});

test('a link pairs at once, and then the app is there, also after a reload', async () => {
  const { page, start, connections, visit, box } = await pairedStart();
  expect(page.location.href).toBe('https://relay.invalid/');
  const { parts } = await startAt(start, 'ready');
  expect(connections).toEqual([parts.connection]);
  const [, line] = await box.calls.count(2);
  await line?.got.wait(({ type }) => type === 'hello');

  await startAt(visit().start, 'ready');
  expect(connections).toHaveLength(2);
});

test('what is kept and cannot be read is said, and a link still helps', async () => {
  const { visit, shelf, newLink } = await startWorld();
  shelf.value = 'something else';
  const { error } = await startAt(visit().start, 'cannot');
  expect(error.code).toBe('damaged');
  const { pairing } = await startAt(visit(newLink()).start, 'pairing');
  await pairingAt(pairing, 'digits');

  shelf.isBroken = true;
  expect((await startAt(visit().start, 'cannot')).error.code).toBe('no_storage');
});

test('who is paired already is asked first, and can leave it as it was', async () => {
  const { visit, newLink, relay, shelf, connections } = await pairedStart();
  const [before, dials] = [JSON.stringify(shelf.value), relay.sockets.all.length];
  const { start } = visit(newLink());
  const { pairing, isMember } = await startAt(start, 'pairing');
  expect(isMember).toBe(true);
  expect(pairing.now()).toEqual({ is: 'asking' });
  // Neither the app nor the pairing has called anybody.
  expect(relay.sockets.all).toHaveLength(dials);

  start.back();
  await startAt(start, 'ready');
  expect(connections).toHaveLength(2);
  expect(JSON.stringify(shelf.value)).toBe(before);
  pairing.start();
  expect(pairing.now()).toEqual({ is: 'asking' });
});

test('a link that is opened in the page that is there pairs anew', async () => {
  const { page, start, newLink, approve, connections, shelf } = await pairedStart();
  const [first] = connections;
  const before = JSON.stringify(shelf.value);
  page.goTo(newLink());
  expect(page.location.href).toBe('https://relay.invalid/');
  const { pairing } = await startAt(start, 'pairing');
  // The app goes on below until it is decided.
  expect(first?.now().state).not.toBe('closed');
  pairing.start();
  await pairingAt(pairing, 'digits');
  await approve();
  const { parts } = await startAt(start, 'ready');
  expect(first?.now().state).toBe('closed');
  expect(parts.connection).toBe(connections[1]);
  expect(JSON.stringify(shelf.value)).not.toBe(before);
});

test('back to the app that was there, and not to another', async () => {
  const { page, start, newLink, connections } = await pairedStart();
  page.goTo('https://relay.invalid/#/session/x');
  expect(start.now().is).toBe('ready');
  page.goTo(newLink());
  await startAt(start, 'pairing');
  start.back();
  const { parts } = await startAt(start, 'ready');
  expect(parts.connection).toBe(connections[0]);
  expect(connections).toHaveLength(1);
});

test('one link shows digits once, and a newer link ends the older pairing', async () => {
  const { visit, newLink, box, relay } = await startWorld();
  const link = newLink();
  const { page, start } = visit(link);
  const first = await startAt(start, 'pairing');
  await pairingAt(first.pairing, 'digits');
  const { end } = box;
  page.goTo(link);
  expect(end.isOver).toBe(true);
  const again = await startAt(start, 'pairing');
  expect(again.pairing.now()).toEqual({ is: 'ended', why: 'used_link' });
  expect(relay.sockets.all).toHaveLength(1);

  page.goTo(newLink());
  const next = await startAt(start, 'pairing');
  await pairingAt(next.pairing, 'digits');
  start.back();
  await startAt(start, 'no_key');
});

test('a link that comes while the key is read is the one that counts', async () => {
  const { visit, newLink } = await startWorld();
  const { page, start } = visit();
  page.goTo(newLink());
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  expect(start.now()).toMatchObject({ pairing });
});

test('a new network reaches the pairing and the app', async () => {
  const { visit, newLink } = await startWorld();
  const { start } = visit(newLink());
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  start.returned(true);
  expect(pairing.now().is).toBe('ended');

  const paired = await pairedStart();
  const line = await paired.box.calls.count(2);
  await line[1]?.got.wait(({ type }) => type === 'hello');
  paired.start.returned(true);
  expect(line[1]?.isOver).toBe(true);
});

test('a tab that is looked at again reads what another one was answered', async () => {
  const { shelf, visit } = await pairedStart();
  const { start } = visit();
  await startAt(start, 'ready');
  const read = vi.spyOn(shelf, 'read');
  start.returned(false);
  expect(read).toHaveBeenCalledTimes(1);
});
