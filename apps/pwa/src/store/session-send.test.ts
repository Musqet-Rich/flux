import type { RpcMethods } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { twoDaemons } from '../../test/two-daemons.ts';
import { until } from '../../test/until.ts';
import { ClientError } from '../client/client-error.ts';

// A message carries every comment still pending on the box, whatever this device has read so
// far: a send that did not wait for the log would leave them behind without a word.

const comment = {
  commentId: 'c1',
  ref: { path: 'a.ts', rev: 'worktree' },
  text: 'rename this',
};

const event = (seq: number, type: string, payload: unknown) => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const log = [event(1, 'msg.user', { text: 'go' }), event(2, 'comment.added', comment)];

const page = (since: number): RpcMethods['events.sync']['result'] => ({
  events: log.filter((e) => e.seq === since + 1),
  complete: since + 1 >= log.length,
});

test('a send while the first sync is still running waits for the comments it brings', async () => {
  const { store, calls } = await pairedStore([], {
    'events.sync': (p) => page(p.since),
    'agent.send': () => ({ seq: 3 }),
  });
  const opening = store.open('s1');
  await until(() => calls('events.sync').length === 1);
  expect(await store.send('s1', 'please')).toBe(true);
  expect(calls('agent.send')).toEqual([{ session: 's1', text: 'please', commentIds: ['c1'] }]);
  await opening;
  store.stop();
});

test('a send to a session not opened here reads its log first', async () => {
  const { store, calls } = await pairedStore([], {
    'events.sync': (p) => page(p.since),
    'agent.send': () => ({ seq: 3 }),
  });
  expect(await store.send('s1', 'please')).toBe(true);
  expect(calls('agent.send')).toEqual([{ session: 's1', text: 'please', commentIds: ['c1'] }]);
  store.stop();
});

test('a send whose log cannot be read is not made, and the draft stays', async () => {
  const { store, calls } = await pairedStore([], {
    'events.sync': () => {
      throw new ClientError('internal', 'no log');
    },
    'agent.send': () => ({ seq: 3 }),
  });
  store.composer('s1').text = 'please';
  expect(await store.send('s1', 'please')).toBe(false);
  expect(calls('agent.send')).toEqual([]);
  expect(store.composer('s1').text).toBe('please');
  expect(store.state.error?.message).toContain('no log');
  store.stop();
});

const txt = new File(['hello'], 'a.txt', { type: 'text/plain' });

// The wait can be long, and the message box and the clip stay usable through it: `during` runs while the
// send waits for its log.
const slowBox = (during: () => void) => {
  let ids = 0;
  return pairedStore([], {
    'events.sync': () => {
      during();
      return { events: log, complete: true };
    },
    'attach.begin': () => {
      ids += 1;
      return { attachmentId: `att-${ids}` };
    },
    'attach.chunk': () => ({}),
    'attach.end': (p) => ({ path: `/box/${p.attachmentId}`, size: 5 }),
    'attach.delete': () => ({}),
    'agent.send': () => ({ seq: 3 }),
  });
};

test('what is typed or attached while a send waits is not sent, and stays', async () => {
  const hooks = { during: (): void => {} };
  const { store, calls } = await slowBox(() => {
    hooks.during();
  });
  const draft = store.composer('s1');
  draft.text = ' please';
  store.attach('s1', [txt]);
  await until(() => draft.attachments[0]?.status === 'ready');
  hooks.during = () => {
    expect(draft.sending).toBe(true);
    draft.text += ' and this';
    store.attach('s1', [txt]);
  };
  expect(await store.send('s1', 'please')).toBe(true);
  expect(calls('agent.send')).toEqual([
    { session: 's1', text: 'please', commentIds: ['c1'], attachments: ['att-1'] },
  ]);
  expect(draft.text).toBe('and this');
  expect(draft.sending).toBeUndefined();
  await until(() => draft.attachments[0]?.status === 'ready');
  expect(draft.attachments.map((a) => a.id)).toEqual(['att-2']);
  store.stop();
});

// `draftOf` tells every device the dropped write was resent, so it goes with the message that
// was that resend and no other.
test('a dropped write restored while a send waits is not said to be resent by it', async () => {
  const hooks = { during: (): void => {} };
  const { store, calls } = await slowBox(() => {
    hooks.during();
  });
  const draft = store.composer('s1');
  draft.text = 'please';
  hooks.during = () => {
    store.restoreDraft('s1', { seq: 1, text: 'the dropped one', attachments: [], reason: '' });
  };
  expect(await store.send('s1', 'please')).toBe(true);
  expect(draft).toMatchObject({ text: 'the dropped one', draftOf: 1 });
  hooks.during = () => {
    Reflect.deleteProperty(draft, 'draftOf');
  };
  expect(await store.send('s1', 'the dropped one')).toBe(true);
  expect(calls('agent.send')).toEqual([
    { session: 's1', text: 'please', commentIds: ['c1'] },
    { session: 's1', text: 'the dropped one', commentIds: ['c1'], draftOf: 1 },
  ]);
  store.stop();
});

// The box is cleared of what was sent, not of whatever begins with the same letters.
test.each([
  ['no', 'not yet', 'not yet'],
  ['no', 'not ', 'not '],
  ['no', 'no, wait', ', wait'],
  ['no', 'no\nand this', 'and this'],
])('sending %j with %j in the box by then leaves %j', async (sent, typed, left) => {
  const hooks = { during: (): void => {} };
  const { store } = await slowBox(() => {
    hooks.during();
  });
  const draft = store.composer('s1');
  draft.text = sent;
  hooks.during = () => {
    draft.text = typed;
  };
  expect(await store.send('s1', sent)).toBe(true);
  expect(draft.text).toBe(left);
  store.stop();
});

test('a dropped write that begins as the message sent did is left whole', async () => {
  const hooks = { during: (): void => {} };
  const { store } = await slowBox(() => {
    hooks.during();
  });
  const draft = store.composer('s1');
  draft.text = 'go';
  hooks.during = () => {
    store.restoreDraft('s1', { seq: 1, text: 'go on then', attachments: [], reason: '' });
  };
  expect(await store.send('s1', 'go')).toBe(true);
  expect(draft.text).toBe('go on then');
  store.stop();
});

test('a file taken off while a send waits is not named in it', async () => {
  const hooks = { during: (): void => {} };
  const { store, calls } = await slowBox(() => {
    hooks.during();
  });
  const draft = store.composer('s1');
  store.attach('s1', [txt]);
  await until(() => draft.attachments[0]?.status === 'ready');
  hooks.during = () => {
    store.removeAttachment('s1', String(draft.attachments[0]?.key));
  };
  expect(await store.send('s1', 'please')).toBe(true);
  expect(calls('agent.send')).toEqual([{ session: 's1', text: 'please', commentIds: ['c1'] }]);
  store.stop();
});

// The slow part here is the device's own cache, so the other daemon is open and connected by the
// time the send goes on, and would take it.
test('a send waiting when another daemon opens goes to neither, and its draft stays', async () => {
  const { work, hobby, storage, make } = await twoDaemons.setup();
  const reading = Promise.withResolvers<null>();
  const store = make();
  await store.pair('https://relay.example', hobby.link);
  await store.pair('https://relay.example', work.link);
  store.composer('s1').text = 'for work';
  vi.spyOn(storage, 'get').mockReturnValueOnce(reading.promise);
  const sending = store.send('s1', 'for work');
  await store.switchDaemon(hobby.id);
  await until(() => store.state.status === 'connected');
  reading.resolve(null);
  expect(await sending).toBe(false);
  expect(work.called('agent.send')).toEqual([]);
  expect(hobby.called('agent.send')).toEqual([]);
  expect(store.composer('s1').text).toBe('');
  await store.switchDaemon(work.id);
  expect(store.composer('s1').text).toBe('for work');
  store.stop();
});
