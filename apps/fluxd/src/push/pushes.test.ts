import type { ServerResponse } from 'node:http';
import { setImmediate } from 'node:timers/promises';
import { expect, onTestFinished, test, vi } from 'vitest';

import { deskIn, type DeskIn, TURN } from '../../test/desk-in.ts';
import { person } from '../../test/people.ts';
import { pretendBrowser, type PretendBrowser } from '../../test/pretend-browser.ts';
import { pushService, type PushService, toService } from '../../test/push-service.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { Patience } from '../team/patience.ts';
import { pushes, type Pushes } from './pushes.ts';

interface World extends Pick<DeskIn, 'begin' | 'state' | 'store' | 'box'> {
  service: PushService;
  browser: PretendBrowser;
  said: string[];
  // One more device, with an address at this service.
  another: (endpoint: string) => Promise<void>;
  start: () => Pushes;
}

const post = (): Promise<never> => Promise.reject(new TypeError('not this one'));

// The service of `/one` refuses, and every other takes what it gets.
const refusesOne = (answer: ServerResponse): void => {
  answer.writeHead(answer.req.url === '/one' ? 403 : 201).end();
};

// A clock that goes on by itself with each look at it, so that nothing has to be waited for.
const world = async (): Promise<World> => {
  let time = Date.UTC(2026, 0, 15, 12);
  const now = (): number => {
    time += 3000;
    return time;
  };
  const [service, folder] = [await pushService(), await tempFolder()];
  const [phone, browser, said] = [await person(), pretendBrowser(), new Array<string>()];
  const { box, store, targets, begin, state, close } = await deskIn(folder, { now, post });
  onTestFinished(close);
  await box.members.add({ key: phone.key, type: 'app', name: undefined });
  targets.makeKey();
  const { p256dh, auth } = browser;
  targets.set(phone.id, { endpoint: 'https://push.example.net/one', p256dh, auth });
  const another = async (endpoint: string): Promise<void> => {
    const { key, id } = await person();
    await box.members.add({ key, type: 'app', name: undefined });
    targets.set(id, { endpoint, p256dh, auth });
  };
  const start = (): Pushes =>
    pushes({
      folder,
      self: box.id,
      store,
      members: box.members,
      patience: new Patience(),
      now,
      warn: (sentence) => {
        said.push(sentence);
      },
      pushParts: toService(service.port),
    });
  return { service, browser, said, another, start, begin, state, store, box };
};

test('hears of a session from the log, and tells of it', async () => {
  const { service, browser, said, start, begin, state } = await world();
  const { close } = start();
  const session = begin('A title');
  state(session, { run: 'needs_you', why: 'question' });
  await service.until(1);
  await close();
  expect(service.got.map(({ body }) => browser.read(body).session)).toEqual([session]);
  expect(said).toEqual([]);
});

test('hears of what an agent says to the phone as well', async () => {
  const { service, browser, start, begin, state, store } = await world();
  const { close } = start();
  const session = begin('A title');
  state(session, { run: 'working' });
  await setImmediate();
  store.append([
    { kind: 'note', session, term: 1, body: { text: 'To the phone: Look here', push: TURN } },
  ]);
  await service.until(1);
  await close();
  expect(service.got.map(({ body }) => browser.read(body).text)).toEqual(['Look here']);
});

test('also of what came while it did not run', async () => {
  const { service, browser, start, begin, state } = await world();
  const session = begin('A title');
  state(session, { run: 'needs_you' });
  const { close } = start();
  await service.until(1);
  await close();
  expect(service.got.map(({ body }) => browser.read(body).session)).toEqual([session]);
});

test('ends soon though a push service does not answer, and nothing holds up the log', async () => {
  const { service, start, begin, state, store } = await world();
  service.answer(() => {});
  const { close } = start();
  const session = begin('A title');
  state(session, { run: 'needs_you' });
  await service.until(1);
  state(session, { run: 'working' });
  expect(store.values('session.state', session)[0]?.body.run).toBe('working');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const closed = close();
  await vi.advanceTimersByTimeAsync(2000);
  await closed;
  // What comes after the end is nothing to it.
  state(session, { run: 'needs_you' });
  expect(service.got).toHaveLength(1);
});

test('makes the key anew as soon as a full box is removed, with nothing else going on', async () => {
  const { start, store, box } = await world();
  const lost = await person();
  await box.members.add({ key: lost.key, type: 'full', name: undefined });
  const { close } = start();
  onTestFinished(close);
  const keyNow = (): string | undefined => store.values('push.key')[0]?.body.public;
  const before = keyNow();
  await setImmediate();
  box.members.remove(lost.id);
  await setImmediate();
  await setImmediate();
  expect(keyNow()).not.toBe(before);
});

test('says once that a push service refuses, without the address, and again after one got through', async () => {
  const { service, said, start, begin, state } = await world();
  const { close } = start();
  onTestFinished(close);
  const tell = async (count: number, code: number): Promise<void> => {
    service.answer((answer) => {
      answer.writeHead(code).end();
    });
    state(begin('A title'), { run: 'needs_you' });
    await service.until(count);
  };
  await tell(1, 403);
  await vi.waitFor(() => {
    expect(said).toHaveLength(1);
  });
  await tell(2, 403);
  await tell(3, 201);
  expect(said).toHaveLength(1);
  await tell(4, 403);
  await vi.waitFor(() => {
    expect(said).toHaveLength(2);
  });
  expect(said[0]).toContain('check its date and time');
  expect(said.join(' ')).not.toContain('push.example.net');
});

test('one push service that takes them does not have it said again of another that refuses', async () => {
  const { service, said, another, start, begin, state } = await world();
  await another('https://other.example.net/two');
  service.answer(refusesOne);
  const { close } = start();
  const tell = async (count: number): Promise<void> => {
    state(begin('A title'), { run: 'needs_you' });
    await service.until(count);
  };
  await tell(2);
  await tell(4);
  await tell(6);
  await close();
  expect(said).toHaveLength(1);
});
