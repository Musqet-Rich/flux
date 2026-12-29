import { expect, test } from 'vitest';

import type { Connection } from '../../src/connection/connection.ts';
import type { SessionFeed } from '../../src/connection/live-session.ts';
import { newSession } from '../made-up.ts';
import { pairingAt } from '../pairing-world.ts';
import { reached } from '../reached.ts';
import { deafSockets } from './deaf-sockets.ts';
import { answersIn, saidIn } from './in-session.ts';
import { newAtFluxd } from './new-at-fluxd.ts';

// The app from its pairing link to an answer, with nothing pretended but the agent: the relay and
// fluxd are the real ones. The app has no screen for a new session yet, so the test opens it.

const patience = 30_000;

const isUp = (connection: Connection): Promise<void> =>
  reached(connection, ({ state }) => state === 'ready');

// Gives a session another message, and waits for its answer.
const asked = async (
  connection: Connection,
  session: string,
  feed: SessionFeed,
  text: string,
): Promise<void> => {
  connection.command('session.send', session, { message: { text }, mode: 'queue' });
  await reached(feed, (view) => answersIn(view).includes(`re: ${text}`));
};

test(
  'from the link to an answer, after a reload, and after fluxd was started again',
  async () => {
    const { digits, terminal, pairing, visit, stop, start, said } = await newAtFluxd();
    expect(digits.app).toBe(digits.box);
    terminal.type('yes');
    await pairingAt(pairing, 'joined');
    expect(await terminal.code).toBe(0);

    const first = await visit();
    await reached(first.boxes, ({ boxes }) => boxes.some(({ awake }) => awake));
    expect(first.sessions.now().sessions).toEqual([]);
    const idOf = newSession(first);
    await reached(first.commands, (all) => all.length === 0);
    const session = idOf();
    const feed = first.follow(session);
    await reached(feed, (view) => answersIn(view).includes('re: Hello there'));
    await asked(first, session, feed, 'And more');
    first.close();

    const second = await visit();
    await reached(second.sessions, ({ sessions }) => sessions.length === 1);
    const again = second.follow(session);
    await reached(again, ({ state }) => state === 'ready');
    expect(saidIn(again.now())).toEqual(['Hello there', 'And more']);
    expect(answersIn(again.now())).toEqual(['re: Hello there', 're: And more']);

    await stop();
    await reached(second, ({ state }) => state !== 'ready');
    await start();
    second.tryNow();
    await isUp(second);
    await asked(second, session, again, 'Still there?');
    expect(saidIn(again.now())).toEqual(['Hello there', 'And more', 'Still there?']);
    expect(said).toEqual([]);
  },
  patience,
);

test(
  'a yes that the app never heard of still lets it in',
  async () => {
    const network = deafSockets();
    const { terminal, pairing, visit } = await newAtFluxd();
    network.isDeaf = true;
    terminal.type('yes');
    expect(await terminal.code).toBe(0);
    expect(pairing.now().is).toBe('digits');
    network.isDeaf = false;
    pairing.returned(true);
    await pairingAt(pairing, 'joined');
    await isUp(await visit());
  },
  patience,
);

test(
  'a line lost before the yes is the end of it, and the box knows nobody',
  async () => {
    const { terminal, pairing, visit } = await newAtFluxd();
    pairing.returned(true);
    expect(await pairingAt(pairing, 'ended')).toEqual({ is: 'ended', why: 'not_let_in' });
    expect(await terminal.code).not.toBe(0);
    await expect(visit()).rejects.toThrow('nothing was kept');
  },
  patience,
);
