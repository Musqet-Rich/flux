// @full-writes
import { expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import { type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { BoxOptions, RunningBox } from '../../test/start-box.ts';
import type { Agent, AgentEvent, AgentHistory } from '../agent/agent.ts';

// The turn of the first message went wrong, nobody knows whether that was read, and a second waits.
interface Closing {
  readonly box: RunningBox;
  readonly hand: HandAgent;
  readonly session: string;
  readonly first: string;
  readonly second: string;
  // Has the turn be closed.
  readonly close: () => void;
}

const begun: AgentEvent[] = [
  { kind: 'turn-opened', by: 'message' },
  { kind: 'text', text: 'I begin.' },
];
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };
const doubtful: AgentHistory = { read: new Set<string>(), doubtful: true };
const known = (): Promise<AgentHistory> => Promise.resolve(doubtful);

const both = async (
  box: RunningBox,
  hand: HandAgent,
): Promise<Pick<Closing, 'session' | 'first' | 'second'>> => {
  const { session, id: first } = box.open('first');
  await hand.gave(1);
  hand.tell(...begun);
  return { session, first, second: box.send(session, 'second') };
};

const whileHistoryIsRead = async (options: BoxOptions = {}): Promise<Closing> => {
  const hand = handAgent();
  const read = Promise.withResolvers<AgentHistory>();
  // Before the start there is none to wait for.
  const answers = [known()];
  const history = (): Promise<AgentHistory> => answers.shift() ?? read.promise;
  const box = await runningBox({ ...hand.agent, history }, options);
  const sent = await both(box, hand);
  hand.tell(died);
  const close = (): void => {
    read.resolve(doubtful);
  };
  return { box, hand, ...sent, close };
};

const afterFailedWrite = async (): Promise<Closing> => {
  const hand = handAgent();
  const disk = fullDisk((kinds) => kinds.includes('turn.ended'));
  const agent: Agent = { ...hand.agent, history: known };
  const box = await runningBox(agent, { around: disk.around });
  const sent = await both(box, hand);
  hand.tell(died);
  await box.until(() => box.troubles.length > 0);
  const close = (): void => {
    disk.full = false;
    box.sessions.look();
  };
  return { box, hand, ...sent, close };
};

const leftByOther = async (): Promise<{ in: string; sent: Awaited<ReturnType<typeof both>> }> => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const sent = await both(box, hand);
  await box.sessions.close();
  return { in: box.folder, sent };
};

const afterRestart = async (): Promise<Closing> => {
  const left = await leftByOther();
  const hand = handAgent();
  const read = Promise.withResolvers<AgentHistory>();
  const box = await runningBox({ ...hand.agent, history: () => read.promise }, { in: left.in });
  const close = (): void => {
    read.resolve(doubtful);
  };
  return { box, hand, ...left.sent, close };
};

// What was left open cannot be read until `mend`, which looks again.
const unreadable = async (
  folder: string,
): Promise<Pick<Closing, 'box' | 'hand'> & { mend: () => void }> => {
  const hand = handAgent();
  let isReadable = false;
  const agent: Agent = { ...hand.agent, history: known };
  const box = await runningBox(agent, {
    in: folder,
    around: (store) => ({
      ...store,
      values: (kind, session) => {
        if (kind === 'queue' && !isReadable) throw new Error('made up');
        return store.values(kind, session);
      },
    }),
  });
  const mend = (): void => {
    isReadable = true;
    box.sessions.look();
  };
  return { box, hand, mend };
};

const beforeItIsRead = async (): Promise<Closing> => {
  const left = await leftByOther();
  const { box, hand, mend } = await unreadable(left.in);
  return { box, hand, ...left.sent, close: mend };
};

// A session that cannot be read any more after the next write.
const unreadableOnceWritten = (): {
  state: 'readable' | 'readable until a write' | 'unreadable';
  around: NonNullable<BoxOptions['around']>;
} => {
  const reading: ReturnType<typeof unreadableOnceWritten> = {
    state: 'readable',
    around: (store) => ({
      ...store,
      append: (drafts) => {
        const written = store.append(drafts);
        if (reading.state === 'readable until a write') reading.state = 'unreadable';
        return written;
      },
      values: (kind, session) => {
        if (kind === 'session.created' && reading.state === 'unreadable') {
          throw new Error('made up');
        }
        return store.values(kind, session);
      },
    }),
  };
  return reading;
};

const moments = [
  ['while the history is read', () => whileHistoryIsRead()],
  ['after a write that failed', afterFailedWrite],
  ['after a restart', afterRestart],
  ['before what was left open can be read', beforeItIsRead],
] as const;

const sendNow = ({ box, session, second }: Closing): string =>
  box.command('queue.now', { message: second }, { to: session });
const goOn = ({ box, session }: Closing): string =>
  box.command('session.continue', {}, { to: session });

const all = moments.flatMap(([moment, arrange]) => [
  ['"send now"', moment, arrange, sendNow] as const,
  ['"go on"', moment, arrange, goOn] as const,
]);

test.each(all)(
  '%s counts for a turn that is not closed yet: %s',
  async (_, _moment, arrange, act) => {
    const closing = await arrange();
    const { box, hand, session, first, second, close } = closing;
    const before = hand.given.length;
    expect(box.result(act(closing))?.state).toBe('done');
    close();
    await hand.gave(before + 1);
    expect(hand.given.slice(before)).toMatchObject([{ id: second }]);
    expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [first] }]);
  },
);

test.each(all)('%s does not count if nothing waits any more: %s', async (...given) => {
  const [, , arrange, act] = given;
  const closing = await arrange();
  const { box, hand, session, first, second, close } = closing;
  const before = hand.given.length;
  act(closing);
  box.command('queue.remove', { message: second }, { to: session });
  close();
  await box.turns(session, 1);
  // Or nobody would hear of the first one.
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [first] }]);
  expect(hand.given).toHaveLength(before);
});

test.each(moments)('a new message holds all, as nobody was asked yet: %s', async (_, arrange) => {
  const { box, hand, session, close } = await arrange();
  const before = hand.given.length;
  box.send(session, 'third');
  close();
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(box.queue(session)).toMatchObject([{ status: 'held' }, { status: 'held' }]);
  expect(hand.given).toHaveLength(before);
});

test('a message that was surely not read is one that waits, so "go on" counts for it', async () => {
  const hand = handAgent();
  const unread: AgentHistory = { read: new Set(), doubtful: false };
  const slow = Promise.withResolvers<AgentHistory>();
  let answer = Promise.resolve(unread);
  const box = await runningBox({ ...hand.agent, history: () => answer });
  const { session, id } = box.open('first');
  await hand.gave(1);
  // It is tried once more by itself, and then no more.
  hand.tell(died);
  await hand.gave(2);
  answer = slow.promise;
  hand.tell(died);
  const second = box.send(session, 'second');
  const command = box.command('session.continue', {}, { to: session });
  box.command('queue.remove', { message: second }, { to: session });
  slow.resolve(unread);
  await hand.gave(3);
  expect(box.result(command)?.state).toBe('done');
  expect(hand.given.map((one) => one.id)).toEqual([id, id, id]);
});

test('it is tried again if the session cannot be read once the command is done', async () => {
  const reading = unreadableOnceWritten();
  const closing = await whileHistoryIsRead({ around: reading.around });
  const { box, hand, second, close } = closing;
  reading.state = 'readable until a write';
  expect(box.result(sendNow(closing))?.state).toBe('done');
  expect(box.troubles).not.toEqual([]);
  reading.state = 'readable';
  box.sessions.look();
  close();
  await hand.gave(2);
  expect(hand.given[1]).toMatchObject({ id: second });
});

test('a "send now" from before the turn went wrong does not count for it', async () => {
  const hand = handAgent();
  // One that reads nothing during a turn, so that it still waits.
  const features = { ...hand.agent.features, steer: false };
  const box = await runningBox({ ...hand.agent, features, history: known });
  const { session, second } = await both(box, hand);
  box.command('queue.now', { message: second }, { to: session });
  hand.tell(died);
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  expect(hand.given).toHaveLength(1);
});

test('one that counted for a turn does not count for the next', async () => {
  const closing = await afterFailedWrite();
  const { box, hand, session, close } = closing;
  sendNow(closing);
  close();
  await hand.gave(2);
  hand.tell(...begun);
  const third = box.send(session, 'third');
  hand.tell(died);
  await box.turns(session, 2);
  expect(box.queue(session)).toMatchObject([{ id: third, status: 'held' }]);
  expect(hand.given).toHaveLength(2);
});

test('nor for a later turn, if nothing was left to close', async () => {
  const before = await runningBox(handAgent().agent, { agents: new Map([['claude', undefined]]) });
  const { session, id: first } = before.open('first');
  await before.sessions.close();
  const { box, hand, mend } = await unreadable(before.folder);
  box.command('queue.now', { message: first }, { to: session });
  mend();
  await hand.gave(1);
  hand.tell(...begun);
  const second = box.send(session, 'second');
  hand.tell(died);
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  expect(hand.given).toHaveLength(1);
});
