// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { keyOn } from '../../test/paired.ts';
import { pairingAt } from '../../test/pairing-world.ts';
import { pairedStart, startAt, startWorld } from '../../test/start-world.ts';

// Whoever is paired already is asked before a link changes it, whatever the page knew when it was
// opened. Or whoever gets a person to open their link would have what is typed next.

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a page that was opened before another tab was paired', async () => {
  const made = await startWorld();
  const { page, start } = made.visit();
  await startAt(start, 'no_key');
  const other = made.visit(made.newLink()).start;
  const first = await startAt(other, 'pairing');
  await pairingAt(first.pairing, 'digits');
  await made.approve();
  await startAt(other, 'ready');
  const [key, calls] = [await keyOn(made.shelf), made.relay.sockets.all.length];

  page.goTo(made.newLink());
  const { pairing, isMember } = await startAt(start, 'pairing');
  expect([pairing.now().is, isMember]).toEqual(['asking', true]);
  expect(made.relay.sockets.all).toHaveLength(calls);
  start.back();
  await startAt(start, 'ready');
  expect(await keyOn(made.shelf)).toBe(key);
});

test('a link that comes while the key is still read', async () => {
  const { visit, newLink } = await pairedStart();
  const { page, start } = visit();
  page.goTo(newLink());
  const { pairing, isMember } = await startAt(start, 'pairing');
  expect([pairing.now().is, isMember]).toEqual(['asking', true]);
});

test('a link after a read that failed, and one whose own read fails', async () => {
  const { visit, newLink, shelf } = await pairedStart();
  shelf.isBroken = true;
  const { page, start } = visit(newLink());
  expect((await startAt(start, 'cannot')).error.code).toBe('no_storage');
  const seen: string[] = [];
  start.watch(() => {
    seen.push(start.now().is);
  });
  page.goTo(newLink());
  await vi.waitFor(() => {
    expect(seen).toEqual(['cannot']);
  });
  shelf.isBroken = false;
  page.goTo(newLink());
  const { pairing } = await startAt(start, 'pairing');
  expect(pairing.now().is).toBe('asking');
});

test('a member whose key cannot be read at the moment is asked, and keeps its app', async () => {
  const { page, start, newLink, shelf, connections } = await pairedStart();
  shelf.isBroken = true;
  page.goTo(newLink());
  const { pairing } = await startAt(start, 'pairing');
  expect(pairing.now().is).toBe('asking');
  start.back();
  const { parts } = await startAt(start, 'ready');
  expect(parts.connection).toBe(connections[0]);
});

test('of two links that come at one moment the last one counts', async () => {
  const { visit, newLink, relay } = await startWorld();
  const { page, start } = visit();
  await startAt(start, 'no_key');
  const last = newLink();
  page.goTo(newLink());
  page.goTo(last);
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  expect(relay.sockets.all).toHaveLength(1);
  page.goTo(last);
  const again = await startAt(start, 'pairing');
  expect(again.pairing.now()).toEqual({ is: 'ended', why: 'used_link' });
});

test('the app of a key that another tab has replaced is closed', async () => {
  const { page, start, newLink, approve, connections, visit } = await pairedStart();
  const other = visit(newLink()).start;
  const { pairing } = await startAt(other, 'pairing');
  pairing.start();
  await pairingAt(pairing, 'digits');
  await approve();
  await startAt(other, 'ready');
  page.goTo(newLink());
  await startAt(start, 'pairing');
  expect(connections[0]?.now().state).toBe('closed');
  start.back();
  const { parts } = await startAt(start, 'ready');
  expect(parts.connection).toBe(connections.at(-1));
  expect(connections).toHaveLength(3);
});

test('a link in the field of a page that was opened before another tab was paired', async () => {
  const made = await startWorld();
  const { start } = made.visit();
  await startAt(start, 'no_key');
  const other = made.visit(made.newLink()).start;
  const first = await startAt(other, 'pairing');
  await pairingAt(first.pairing, 'digits');
  await made.approve();
  await startAt(other, 'ready');
  expect(start.take(made.newLink())).toBe(true);
  const { pairing, isMember } = await startAt(start, 'pairing');
  expect([pairing.now().is, isMember]).toEqual(['asking', true]);
});
