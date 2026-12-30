import { expect, test, vi } from 'vitest';

import { HandPush } from '../../test/hand-push.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import { PushSignUps } from './push-sign-ups.ts';

interface World {
  seam: HandSeam;
  browser: HandPush;
  signUps: PushSignUps;
  kept: { text: string | null };
  isVisible: ReturnType<typeof watched<boolean>>;
  // Waits for this question and answers it.
  answers: (method: string, result: object) => Promise<void>;
  refuses: (method: string, code: string) => Promise<void>;
}

// `before`: what the device has kept.
const world = (before: string | null = null): World => {
  const [seam, browser, kept] = [new HandSeam(), new HandPush(), { text: before }];
  const [isVisible, answered] = [watched(true), new Set<string>()];
  const wish = {
    now: (): string | null => kept.text,
    set: (text: string): void => {
      kept.text = text;
    },
  };
  if (before === 'on') browser.is = 'allowed';
  const connection = new Connection(seam, { version: '3.0.0' });
  const signUps = new PushSignUps({ connection, browser, wish, isVisible });
  seam.line.hello();
  const next = (method: string): Promise<Parameters<typeof seam.line.answer>[0]> =>
    vi.waitFor(() => {
      const found = seam.line.asked(method).find(({ id }) => !answered.has(id));
      if (found === undefined) throw new Error(`nobody asked ${method}`);
      answered.add(found.id);
      return found;
    });
  return {
    seam,
    browser,
    signUps,
    kept,
    isVisible,
    answers: async (method, result) => {
      seam.line.answer(await next(method), result);
    },
    refuses: async (method, code) => {
      seam.line.refuse(await next(method), code);
    },
  };
};

const first = 'https://push.example.net/1';

test('a device that never wanted any asks neither the person nor a box', () => {
  const { seam, browser, signUps, isVisible } = world();
  isVisible.set(false);
  isVisible.set(true);
  expect(signUps.view.now()).toEqual({ may: 'not-asked', is: 'off' });
  expect(browser.asked).toBe(0);
  expect(seam.line.asked('push.key')).toHaveLength(0);
});

test('turning on asks the person, signs up and tells the box', async () => {
  const { seam, signUps, kept, answers } = world();
  const done = signUps.turnOn();
  await answers('push.key', { key: 'k1', endpoint: null });
  await answers('push.target', {});
  await done;
  expect(signUps.view.now()).toEqual({ may: 'allowed', is: 'on' });
  expect(kept.text).toBe('on');
  const target = { key: 'k1', endpoint: first, p256dh: 'p', auth: 'a' };
  expect(seam.line.last('push.target').params).toEqual({ target });
});

test('a no of the person is kept to, and nothing is asked of a box', async () => {
  const { seam, browser, signUps, kept } = world();
  browser.says = 'refused';
  await signUps.turnOn();
  expect(signUps.view.now()).toEqual({ may: 'refused', is: 'off' });
  expect(kept.text).toBeNull();
  expect(seam.line.asked('push.key')).toHaveLength(0);
});

test('at the next start nothing is sent if all is as it was', async () => {
  const { seam, browser, signUps, answers } = world('on');
  browser.signedUp = { key: 'k1', endpoint: first, p256dh: 'p', auth: 'a' };
  await answers('push.key', { key: 'k1', endpoint: first });
  await vi.waitFor(() => {
    expect(signUps.view.now().is).toBe('on');
  });
  expect(seam.line.asked('push.target')).toHaveLength(0);
  expect(browser.asked).toBe(0);
});

test.each([
  ['another key', 'k0', first],
  ['a box that knows no address', 'k1', null],
])('with %s it signs up again by itself', async (_why, had, endpoint) => {
  const { seam, browser, signUps, answers } = world('on');
  browser.signedUp = { key: had, endpoint: 'https://push.example.net/0', p256dh: 'p', auth: 'a' };
  await answers('push.key', { key: 'k1', endpoint });
  await answers('push.target', {});
  await vi.waitFor(() => {
    expect(signUps.view.now().is).toBe('on');
  });
  // Never the address it had.
  expect(seam.line.last('push.target').params).toMatchObject({
    target: { key: 'k1', endpoint: first },
  });
  expect(browser.asked).toBe(0);
});

test('a key that is made anew meanwhile is asked for once more', async () => {
  const { browser, signUps, answers, refuses } = world('on');
  await answers('push.key', { key: 'k1', endpoint: null });
  await refuses('push.target', 'not_found');
  await answers('push.key', { key: 'k2', endpoint: null });
  await answers('push.target', {});
  await vi.waitFor(() => {
    expect(signUps.view.now().is).toBe('on');
  });
  expect(browser.signedUp?.key).toBe('k2');
});

test('off is off in the browser at once, and at the box when one can be reached', async () => {
  const { seam, browser, signUps, kept, answers } = world('on');
  await answers('push.key', { key: 'k1', endpoint: null });
  await answers('push.target', {});
  await vi.waitFor(() => {
    expect(signUps.view.now().is).toBe('on');
  });
  seam.line.events.closed();
  const done = signUps.turnOff();
  await vi.waitFor(() => {
    expect(browser.signedUp).toBeUndefined();
  });
  expect([signUps.view.now().is, kept.text]).toEqual(['ending', 'ending']);
  await vi.waitFor(() => {
    expect(seam.lines).toHaveLength(2);
  });
  seam.line.hello();
  await answers('push.target', {});
  expect(seam.line.last('push.target').params).toEqual({ target: null });
  await vi.waitFor(() => {
    seam.line.asked('push.target').forEach((one) => {
      seam.line.answer(one, {});
    });
    expect([signUps.view.now().is, kept.text]).toEqual(['off', '']);
  });
  await done;
});

test('a browser that cannot, and a box that is too old, are told apart', async () => {
  const { browser, signUps, answers, refuses, isVisible } = world('on');
  browser.fault = new DOMException('https://push.example.net/secret', 'AbortError');
  await answers('push.key', { key: 'k1', endpoint: null });
  await vi.waitFor(() => {
    expect(signUps.view.now()).toEqual({ may: 'allowed', is: 'failed', code: 'browser' });
  });
  isVisible.set(false);
  isVisible.set(true);
  await refuses('push.key', 'unsupported');
  await vi.waitFor(() => {
    expect(signUps.view.now().code).toBe('unsupported');
  });
});
