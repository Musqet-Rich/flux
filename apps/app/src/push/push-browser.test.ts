import { afterEach, expect, test, vi } from 'vitest';

import { handPushPage } from '../../test/hand-push-page.ts';
import { pushBrowser } from './push-browser.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const [first, second] = ['BAEC-_8', 'BAED-_8'];

test('asks the person only if they were not asked before', async () => {
  const { page, permission } = handPushPage();
  const browser = pushBrowser(page);
  expect(browser.may()).toBe('not-asked');
  permission.says = 'denied';
  await browser.request();
  await browser.request();
  expect([browser.may(), permission.asked]).toEqual(['refused', 1]);
  permission.is = 'granted';
  expect(browser.may()).toBe('allowed');
});

const iPhone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' };
const iPad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 };
const mac = { ...iPad, maxTouchPoints: 0 };
const onScreen = { matchMedia: () => ({ matches: true }) };

test.each([
  ['a page without https', { isSecureContext: false }, {}, 'insecure'],
  ['an iPhone in its browser', {}, iPhone, 'home-screen'],
  ['an iPad in its browser', {}, iPad, 'home-screen'],
  ['an iPhone from the home screen that still cannot', onScreen, iPhone, 'impossible'],
  ['a Mac that cannot', {}, mac, 'impossible'],
])('%s', (_what, more, agent, may) => {
  const { page } = handPushPage(more, agent);
  Reflect.deleteProperty(page, 'PushManager');
  expect(pushBrowser(page).may()).toBe(may);
});

test('signs up for a key, and for another one in its place', async () => {
  const { page, registered, held } = handPushPage();
  const browser = pushBrowser(page);
  expect(await browser.has()).toBeUndefined();
  const made = await browser.signUp(first);
  // Base64 for addresses, without its padding.
  expect(made).toEqual({
    key: first,
    endpoint: 'https://push.example.net/1',
    p256dh: 'BPv_',
    auth: 'Pj8',
  });
  expect(registered).toEqual(['/service-worker.js']);
  expect(await browser.has()).toEqual(made);
  expect(await browser.signUp(first)).toEqual(made);
  expect(await browser.signUp(second)).toMatchObject({
    key: second,
    endpoint: 'https://push.example.net/2',
  });
  await browser.signOff();
  expect(held()).toBeUndefined();
});

test('a worker that does not start is not waited for without end', async () => {
  vi.useFakeTimers();
  const one = handPushPage();
  one.hangs();
  const failed = pushBrowser(one.page).signUp(first).catch(String);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await failed).toContain('did not start');
});

test('signing off is nothing where there was never anything', async () => {
  const { page } = handPushPage({ isSecureContext: false }, { serviceWorker: undefined });
  await expect(pushBrowser(page).signOff()).resolves.toBeUndefined();
});
