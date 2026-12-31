// @full-writes
import type { PushSignUp } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { HandApp } from '../test/hand-app.ts';
import { pretendBrowser } from '../test/pretend-browser.ts';
import { worldThatPushes } from '../test/world-that-pushes.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { LogStore } from './log/log-store.ts';

const keyIn = (store: Pick<LogStore, 'values'>): string =>
  String(store.values('push.key')[0]?.body.private);

const signUp = (key: string, more: Partial<PushSignUp> = {}): { target: PushSignUp } => {
  const { p256dh, auth } = pretendBrowser();
  return { target: { key, endpoint: 'https://push.example.net/one', p256dh, auth, ...more } };
};
const keyOf = (app: HandApp): { key: string; endpoint: string | null } => {
  const [answer] = app.parts('push.key', {});
  if (answer === undefined) throw new TypeError('no answer');
  return answer;
};

test('an app signs up with the key of the box, and off again', async () => {
  const { phone, store } = await worldThatPushes();
  const [app, other] = [await phone(), await phone()];
  const { key, endpoint } = keyOf(app);
  expect(endpoint).toBeNull();
  // There is one key for all.
  expect(keyOf(other).key).toBe(key);
  const params = signUp(key);
  expect(app.parts('push.target', params)).toEqual([{}]);
  const [target] = store.values('push.target');
  // As it does at each start.
  app.parts('push.target', params);
  expect(store.values('push.target')).toEqual([target]);
  expect(keyOf(app)).toEqual({ key, endpoint: 'https://push.example.net/one' });
  expect(keyOf(other).endpoint).toBeNull();
  expect(app.parts('push.target', { target: null })).toEqual([{}]);
  expect(keyOf(app).endpoint).toBeNull();
});

test('no app gets the private key, or the address of another', async () => {
  const { phone, store } = await worldThatPushes();
  const [app, other] = [await phone(), await phone()];
  other.parts('sessions.list', {});
  app.parts('push.target', signUp(keyOf(app).key));
  const secret = keyIn(store);
  expect(secret).toHaveLength(43);
  const heard = JSON.stringify([app.frames, other.frames]);
  expect(heard).not.toContain(secret);
  expect(JSON.stringify(other.frames)).not.toContain('push.example.net');
});

test('refuses an old key, and what nothing can be sent to', async () => {
  const { phone, store } = await worldThatPushes();
  const app = await phone();
  expect(app.refusal('push.target', signUp('none yet'))).toBe('not_found');
  const { key } = keyOf(app);
  expect(app.refusal('push.target', signUp('another'))).toBe('not_found');
  const wrong = [
    { endpoint: 'https://127.0.0.1/one' },
    { endpoint: 'https://localhost/one' },
    { endpoint: 'http://push.example.net/one' },
    { auth: 'short' },
    { p256dh: Buffer.alloc(65, 4).toString('base64url') },
  ];
  for (const more of wrong) {
    expect(app.refusal('push.target', signUp(key, more))).toBe('bad_request');
  }
  expect(store.values('push.target')).toEqual([]);
});

test('says so if the disk is full', async () => {
  const { phone } = await worldThatPushes((store) => ({
    ...store,
    append: () => {
      throw new DiskFullError(new Error('full'));
    },
  }));
  expect((await phone()).refusal('push.key', {})).toBe('disk_full');
});
