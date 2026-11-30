import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { createMemoryStorage } from '../client/create-memory-storage.ts';
import type { Store } from './create-store.ts';
import { droppedDrafts } from './dropped-drafts.ts';
import type { DraftOffer } from './held-writes.ts';
import { heldWrites } from './held-writes.ts';
import { logFold } from './log-fold.ts';

// The operator's held message the box dropped (ADR 0042 § 20), offered back as a draft: Restore
// puts its text and files in the composer, and the send says which message it resends, with the
// comments the drop gave back. Dismiss takes the offer off this device for good; Restore does not,
// since the composer draft is memory only and a reload would lose it.

const ref = { path: 'a.ts', rev: 'worktree', range: { startLine: 1, endLine: 1 } };
const file = { id: 'att-1', name: 'shot.png', mime: 'image/png', size: 4, image: true };

const at = (seq: number, type: string, payload: unknown): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const log = [
  at(1, 'comment.added', { commentId: 'c1', ref, text: 'rename this' }),
  at(2, 'msg.user', { text: 'fix it', commentIds: ['c1'], attachments: [file], deferred: true }),
  at(3, 'comment.sent', { commentIds: ['c1'], msgSeq: 2 }),
  at(4, 'write.dropped', { seq: 2, by: 'operator', reason: 'interrupt' }),
];

// What the box's log offers back, read as the session screen reads it.
const offered = { seq: 2, text: 'fix it', attachments: [file], reason: 'interrupt' };
const offersOf = (store: Store): DraftOffer[] => [
  ...logFold.run(store.state.logs['s1']?.events ?? [], heldWrites.fold).offers.values(),
];
const firstChip = (store: Store): string => store.composer('s1').attachments[0]?.key ?? '';
const keyOf = (store: Store, seq: number): string =>
  `${store.state.activeDaemon ?? ''} s1 ${String(seq)}`;

const setup = async (storage = createMemoryStorage()) => {
  const box = await pairedStore(
    log,
    { 'agent.send': () => ({ seq: 5 }), 'attach.delete': () => ({}) },
    { storage },
  );
  await box.store.open('s1');
  await until(() => box.store.state.logs['s1']?.events.length === log.length);
  return box;
};

test('a restored draft carries its text and files, and its send names the dropped message', async () => {
  const { store, calls } = await setup();
  expect(offersOf(store)).toEqual([offered]);
  store.composer('s1').text = 'and the docs';
  expect(store.restoreDraft('s1', offered)).toBe(true);
  const draft = store.composer('s1');
  expect(draft.text).toBe('fix it\n\nand the docs');
  expect(draft.attachments.map((a) => [a.id, a.status, a.kept])).toEqual([
    ['att-1', 'ready', true],
  ]);
  expect(draft.draftOf).toBe(2);
  expect(store.draftDismissed('s1', 2)).toBe(false);
  // A second restore while the box holds one changes nothing.
  expect(store.restoreDraft('s1', { ...offered, seq: 9, text: 'other' })).toBe(false);
  expect(store.composer('s1').draftOf).toBe(2);
  expect(await store.send('s1', draft.text)).toBe(true);
  expect(calls('agent.send')).toEqual([
    {
      session: 's1',
      text: 'fix it\n\nand the docs',
      commentIds: ['c1'],
      attachments: ['att-1'],
      draftOf: 2,
    },
  ]);
  expect(store.composer('s1').draftOf).toBeUndefined();
  store.stop();
});

test('taking a restored file off the composer leaves it on the box', async () => {
  const { store, calls } = await setup();
  store.restoreDraft('s1', offered);
  store.removeAttachment('s1', firstChip(store));
  expect(store.composer('s1').attachments).toEqual([]);
  expect(calls('attach.delete')).toEqual([]);
  store.stop();
});

// The next store on the same storage reads the list back; pairing another box beside it, whose
// session ids may repeat, shows that box's offers all the same.
test('a dismissal is kept in device storage, and is for that daemon and session', async () => {
  const storage = createMemoryStorage();
  const first = await setup(storage);
  expect(first.store.draftDismissed('s1', 2)).toBe(false);
  expect(await first.store.dismissDraft('s1', 2)).toBe(true);
  expect(await first.store.dismissDraft('s1', 2)).toBe(true);
  expect(first.store.draftDismissed('s1', 2)).toBe(true);
  expect(first.store.draftDismissed('s2', 2)).toBe(false);
  const kept = [keyOf(first.store, 2)];
  expect(await storage.get(droppedDrafts.storageKey)).toEqual(kept);
  first.store.stop();
  const second = await setup(storage);
  expect(second.store.state.dismissedDrafts).toEqual(kept);
  expect(second.store.draftDismissed('s1', 2)).toBe(false);
  second.store.stop();
});

// The restored draft lives in memory: the next store on the same storage (a reload, iOS killing
// the page) has an empty composer and offers the message again.
test('a restore stores nothing, so a reload offers the message again', async () => {
  const storage = createMemoryStorage();
  const first = await setup(storage);
  first.store.restoreDraft('s1', offered);
  first.store.stop();
  expect(await storage.get(droppedDrafts.storageKey)).toBeUndefined();
  const second = await setup(storage);
  expect(offersOf(second.store)).toEqual([offered]);
  expect(second.store.composer('s1').draftOf).toBeUndefined();
  expect(second.store.draftDismissed('s1', 2)).toBe(false);
  second.store.stop();
});
