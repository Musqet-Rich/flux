import { clocks, pretendFluxd } from '@flux/pretend-fluxd';
import { afterEach, expect, test, vi } from 'vitest';

import type { Connection } from '../../src/connection/connection.ts';
import { reached } from '../reached.ts';
import type { AppAtRelay } from './app-at-relay.ts';
import { appAtRelay } from './app-at-relay.ts';
import { connect } from './connect.ts';
import { host } from './host.ts';
import { inSession, saidIn } from './in-session.ts';
import { answerWith } from './pretend-box.ts';

// The app's real way to a box, through the relay itself (2-messages-versions, 2.2 to 2.4).

const isReady = ({ state }: { state: string }): boolean => state === 'ready';
const isDone = ({ state }: { state: string }): boolean => state === 'done';

interface Breaks {
  connection: Connection;
  made: AppAtRelay;
}
const breaks: [string, (parts: Breaks) => Promise<void> | void][] = [
  [
    'the network of the phone changes',
    ({ connection }) => {
      connection.returned({ hasNewNetwork: true });
    },
  ],
  [
    'the box takes its room anew',
    async ({ made }) => {
      await host(made.relay.port, made.box);
    },
  ],
  [
    'the relay starts again',
    async ({ made }) => {
      await made.relay.restart();
      await host(made.relay.port, made.box);
    },
  ],
];

afterEach(() => {
  vi.restoreAllMocks();
});

test.each(breaks)('nothing is lost and nothing is done twice when %s', async (_, happen) => {
  const made = await appAtRelay();
  const { connection, session } = await inSession(made);
  const texts = Array.from({ length: 12 }, (__, at) => `Message ${at}`);
  const say = (some: string[]) =>
    some.map((text) =>
      connection.command('session.send', session, { message: { text }, mode: 'queue' }),
    );
  const sent = say(texts.slice(0, 4));
  await happen({ connection, made });
  await reached(connection, isReady);
  sent.push(...say(texts.slice(4, 8)));
  const search = connection.ask('search', { text: 'x' }).catch((error: unknown) => error);
  await happen({ connection, made });
  sent.push(...say(texts.slice(8)));
  await Promise.all(sent.map((one) => reached<{ state: string }>(one, isDone)));
  await search;

  const feed = connection.follow(session);
  await reached(feed, (view) => saidIn(view).length > texts.length);
  expect(saidIn(feed.now()).toSorted()).toEqual(['Hello there', ...texts].toSorted());
  expect(made.box.calls.all.length).toBeGreaterThan(2);
});

test('two tabs with one key both work, and each hears what the other does', async () => {
  const made = await appAtRelay();
  const { connection, session } = await inSession(made);
  const other = connect(await made.tab());
  await reached(other, isReady);
  const feed = other.follow(session);
  const message = { text: 'From the first tab' };
  connection.command('session.send', session, { message, mode: 'queue' });
  await reached(feed, (view) => saidIn(view).includes(message.text));
  expect(new Set(made.box.calls.all.map(({ caller }) => caller)).size).toBe(1);
  expect(connection.now().state).toBe('ready');
});

test('the relay says at once that the box is away, and the app is there when it is back', async () => {
  const made = await appAtRelay();
  const connection = connect(await made.tab());
  answerWith(made.box, pretendFluxd({ clock: clocks.real }));
  await reached(connection, isReady);
  made.leave();
  await reached(connection, ({ state }) => state === 'away');
  await host(made.relay.port, made.box);
  connection.tryNow();
  await reached(connection, isReady);
  expect(made.box.calls.all).toHaveLength(2);
});

test('no key, session or word of it is in a log or in what the relay carries', async () => {
  const said: unknown[] = [];
  for (const way of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, way).mockImplementation((...all: unknown[]) => {
      said.push(all);
    });
  }
  const send = vi.spyOn(WebSocket.prototype, 'send');
  const made = await appAtRelay();
  const { connection, session } = await inSession(made);
  const message = { text: 'A word that is nobody else to read' };
  const sent = connection.command('session.send', session, { message, mode: 'queue' });
  await reached<{ state: string }>(sent, isDone);
  connection.returned({ hasNewNetwork: true });
  expect(said).toEqual([]);
  // By every end, as text.
  const all = send.mock.calls.map(([data]) => new Blob([data as string]));
  expect(all.length).toBeGreaterThan(5);
  const carried = await new Blob(all).text();
  for (const secret of [message.text, session, 'session.send', 'members']) {
    expect(carried).not.toContain(secret);
  }
});
