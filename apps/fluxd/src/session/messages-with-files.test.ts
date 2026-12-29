import type { Message } from '@flux/protocol';
import { chmodSync, rmSync } from 'node:fs';
import { expect, test } from 'vitest';

import { type AFile, aFile, partOf, pathOf, putFile } from '../../test/a-file.ts';
import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { pictures } from '../../test/pictures.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentEvent } from '../agent/agent.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };
const minute = 60_000;

interface World extends HandAgent {
  readonly box: RunningBox;
  readonly session: string;
  readonly send: (message: Message, mode?: 'steer' | 'queue') => string;
  // It has come, whole.
  readonly comes: (file: AFile) => void;
  readonly pass: (time: number) => void;
  // What the agent was given, by the first line of each.
  readonly firstLines: () => string[];
  // The turn that runs is over, all of it read.
  readonly over: () => void;
  readonly notes: () => string[];
}

const withPictures = (): HandAgent => {
  const hand = handAgent();
  const taken = { kinds: ['png'], bytes: 5000, together: 5000, side: 100 };
  const features = { ...hand.agent.features, pictures: taken };
  return { ...hand, agent: { ...hand.agent, features } };
};

// A session that is opened with this message. No turn of it has ended.
const world = async (message: Message): Promise<World> => {
  let time = 1000;
  const hand = withPictures();
  const box = await runningBox(hand.agent, { now: () => time });
  const { session } = box.open('', { message });
  return {
    ...hand,
    box,
    session,
    send: (sent, mode = 'queue') =>
      box.command('session.send', { message: sent, mode }, { to: session }),
    comes: (file) => {
      putFile(box.attachments, file);
      box.sessions.look();
    },
    pass: (more) => {
      time += more;
      box.sessions.look();
    },
    firstLines: () => hand.given.map(({ text }) => text.split('\n')[0] ?? ''),
    over: () => {
      const ids = hand.given.map(({ id }) => id);
      const read = ids.map((id): AgentEvent => ({ kind: 'message', id, state: 'read' }));
      hand.tell(opened, ...read, ended(ids));
    },
    notes: () => box.bodies('note', session).map(({ text }) => text),
  };
};

const withFile = (text: string, ...files: AFile[]): Message => ({
  text,
  attachments: files.map(({ named }) => named),
});

test('a first message waits until its files are here, and then is given with them', async () => {
  const picture = aFile(pictures.png(10, 10), 'a.png');
  const notes = aFile('abc');
  const { box, session, comes, gave, given } = await world(withFile('Look.', picture, notes));
  comes(picture);
  expect(box.queue(session)).toMatchObject([{ status: 'waiting' }]);
  expect(box.bodies('msg.user', session)).toEqual([]);
  comes(notes);
  await gave(1);
  const [one] = given;
  expect(one?.text).toContain(box.attachments.path(notes.named));
  expect(one?.pictures).toEqual([{ kind: 'png', bytes: picture.bytes }]);
  // The chat has the message as it was written.
  expect(box.bodies('msg.user', session)).toMatchObject([
    { text: 'Look.', attachments: [picture.named, notes.named] },
  ]);
});

test('files that came before the message are given at once', async () => {
  const { box, send, comes, gave, over, firstLines } = await world({ text: 'one' });
  await gave(1);
  over();
  const file = aFile('abc');
  comes(file);
  const id = send(withFile('two', file));
  await gave(2);
  expect(firstLines()).toEqual(['one', 'two']);
  expect(box.result(id)?.state).toBe('done');
});

test('what is behind a message that waits for a file waits too', async () => {
  const { send, comes, gave, over, firstLines } = await world({ text: 'one' });
  await gave(1);
  const file = aFile('abc');
  send(withFile('two', file));
  send({ text: 'three' });
  over();
  comes(aFile('of something else'));
  expect(firstLines()).toEqual(['one']);
  comes(file);
  await gave(2);
  over();
  await gave(3);
  expect(firstLines()).toEqual(['one', 'two', 'three']);
});

test('a steer with a file is given once that is here, and steers behind it wait', async () => {
  const { send, comes, gave, tell, firstLines, given } = await world({ text: 'one' });
  await gave(1);
  tell(opened);
  const file = aFile(pictures.png(10, 10));
  send(withFile('two', file), 'steer');
  send({ text: 'three' }, 'steer');
  expect(firstLines()).toEqual(['one']);
  comes(file);
  expect(firstLines()).toEqual(['one', 'two', 'three']);
  expect(given[1]?.pictures).toHaveLength(1);
});

test('if nothing more comes of a file for 10 minutes, the chat says so once and the rest goes', async () => {
  const { box, send, comes, pass, gave, over, firstLines, notes } = await world({ text: 'one' });
  await gave(1);
  over();
  const file = aFile('abc', 'private name');
  send(withFile('two', file));
  send({ text: 'three' });
  pass(9 * minute);
  box.attachments.put('app', partOf(file, 0, 1));
  pass(9 * minute);
  expect(notes()).toEqual([]);
  expect(firstLines()).toEqual(['one']);
  pass(minute);
  await gave(2);
  pass(minute);
  expect(notes()).toHaveLength(1);
  expect(notes()[0]).toMatch(/^No more has come of a file of your message for 10 minutes\./u);
  expect(firstLines()).toEqual(['one', 'three']);
  over();
  // Late, but not lost.
  comes(file);
  await gave(3);
  expect(firstLines()).toEqual(['one', 'three', 'two']);
});

test('the chat says of each message whose files are late that others go ahead of it', async () => {
  const { send, pass, gave, over, notes } = await world({ text: 'one' });
  await gave(1);
  over();
  send(withFile('two', aFile('abc')));
  pass(5 * minute);
  send(withFile('three', aFile('abc')));
  pass(5 * minute);
  expect(notes()).toHaveLength(1);
  pass(5 * minute);
  expect(notes()).toHaveLength(2);
  pass(60 * minute);
  expect(notes()).toHaveLength(2);
});

test.each(['queue', 'steer'] as const)(
  'a file that cannot be read holds up nothing for ever: %s',
  async (mode) => {
    const { box, send, comes, pass, gave, over, tell, firstLines, notes } = await world({
      text: 'one',
    });
    await gave(1);
    tell(opened);
    const file = aFile('abc');
    comes(file);
    const path = pathOf(box.attachments, file);
    chmodSync(path, 0);
    send(withFile('two', file), mode);
    send({ text: 'three' }, mode);
    pass(9 * minute);
    expect(firstLines()).toEqual(['one']);
    pass(minute);
    over();
    await gave(2);
    expect(notes()).toHaveLength(1);
    // It goes as soon as it can be read.
    chmodSync(path, 0o400);
    pass(minute);
    over();
    await gave(3);
    expect(firstLines()).toEqual(['one', 'three', 'two']);
  },
);

test('an edit can take a file away, or change it for another', async () => {
  const [never, other] = [aFile('abc'), aFile('def')];
  const { box, session, send, comes, gave, over, firstLines, given } = await world({ text: 'one' });
  await gave(1);
  const two = send(withFile('two', never));
  const three = send(withFile('three', never));
  const edit = (message: string, edited: Message): string =>
    box.command('queue.edit', { message, edited }, { to: session });
  edit(two, { text: 'two' });
  edit(three, withFile('three', other));
  over();
  await gave(2);
  over();
  comes(other);
  await gave(3);
  expect(firstLines()).toEqual(['one', 'two', 'three']);
  expect(given[1]?.text).toBe('two');
  expect(given[2]?.text).toContain(box.attachments.path(other.named));
});

test('one that waits for a file can be sent now, and goes as soon as that is here', async () => {
  const { box, session, send, comes, gave, tell, firstLines } = await world({ text: 'one' });
  await gave(1);
  tell(opened);
  const file = aFile('abc');
  send({ text: 'two' });
  const message = send(withFile('three', file));
  box.command('queue.now', { message }, { to: session });
  expect(firstLines()).toEqual(['one']);
  comes(file);
  expect(firstLines()).toEqual(['one', 'three']);
});

test('a message that waits for a file can be removed, and holds up nothing then', async () => {
  const { box, session, send, gave, over, firstLines } = await world({ text: 'one' });
  await gave(1);
  over();
  const message = send(withFile('two', aFile('abc')));
  send({ text: 'three' });
  box.command('queue.remove', { message }, { to: session });
  await gave(2);
  expect(firstLines()).toEqual(['one', 'three']);
});

test('the person hears why the agent was not shown a picture', async () => {
  const picture = aFile(pictures.png(200, 10));
  const { comes, gave, given, notes } = await world(withFile('Look.', picture));
  comes(picture);
  await gave(1);
  expect(given[0]?.pictures).toEqual([]);
  expect(notes()).toEqual([expect.stringContaining('at most 100 pixels a side')]);
});

test('and hears it of a steer too', async () => {
  const { send, comes, gave, tell, notes } = await world({ text: 'one' });
  await gave(1);
  tell(opened);
  const picture = aFile(pictures.png(200, 10));
  comes(picture);
  send(withFile('Look.', picture), 'steer');
  await gave(2);
  expect(notes()).toEqual([expect.stringContaining('at most 100 pixels a side')]);
});

test('given again after the agent died it has its files again', async () => {
  const picture = aFile(pictures.png(10, 10));
  const { comes, gave, tell, given } = await world(withFile('Look.', picture));
  comes(picture);
  await gave(1);
  tell(died);
  await gave(2);
  expect(given[1]).toEqual(given[0]);
});

test('a file that is gone when its message is due is waited for again, and nothing is lost', async () => {
  const file = aFile('abc');
  const { box, session, send, comes, gave, over, firstLines } = await world({ text: 'one' });
  await gave(1);
  comes(file);
  send(withFile('two', file));
  rmSync(pathOf(box.attachments, file));
  over();
  box.sessions.look();
  expect(box.queue(session)).toMatchObject([{ status: 'waiting' }]);
  comes(file);
  await gave(2);
  expect(firstLines()).toEqual(['one', 'two']);
});

test('after a restart it still waits, and goes once the file is here', async () => {
  const file = aFile('0123456789');
  const { box, session } = await world(withFile('Look.', file));
  box.attachments.put('app', partOf(file, 0, 4));
  await box.sessions.close();
  const hand = withPictures();
  const again = await runningBox(hand.agent, { in: box.folder });
  again.sessions.look();
  expect(again.queue(session)).toMatchObject([{ status: 'waiting' }]);
  expect(again.attachments.put('app', partOf(file, 0, 0))).toEqual({ has: 4 });
  putFile(again.attachments, file);
  again.sessions.look();
  await hand.gave(1);
  expect(hand.given[0]?.text).toContain(again.attachments.path(file.named));
});

test('ended before the agent read it, a message goes to the next one with its files', async () => {
  const picture = aFile(pictures.png(10, 10));
  const { box, comes, gave, given } = await world(withFile('Look.', picture));
  comes(picture);
  await gave(1);
  await box.sessions.close();
  const hand = withPictures();
  const again = await runningBox(hand.agent, { in: box.folder });
  again.sessions.look();
  await hand.gave(1);
  expect(hand.given[0]?.id).toBe(given[0]?.id);
  expect(hand.given[0]?.pictures).toEqual([{ kind: 'png', bytes: picture.bytes }]);
});
