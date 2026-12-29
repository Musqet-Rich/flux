import type { Message } from '@flux/protocol';
import { rmSync } from 'node:fs';
import { expect, test } from 'vitest';

import { aFile, partOf, pathOf, putFile } from '../../test/a-file.ts';
import { filesWorld } from '../../test/files-world.ts';
import { pictureAgent } from '../../test/picture-agent.ts';
import { pictures } from '../../test/pictures.ts';
import { runningBox } from '../../test/running-box.ts';
import { withFile } from '../../test/with-file.ts';
import type { AgentEvent } from '../agent/agent.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };

test('a first message waits until its files are here, and then is given with them', async () => {
  const picture = aFile(pictures.png(10, 10), 'a.png');
  const notes = aFile('abc');
  const { box, session, comes, gave, given } = await filesWorld(withFile('Look.', picture, notes));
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
  const { box, send, comes, gave, over, firstLines } = await filesWorld({ text: 'one' });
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
  const { send, comes, gave, over, firstLines } = await filesWorld({ text: 'one' });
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
  const { send, comes, gave, tell, firstLines, given } = await filesWorld({ text: 'one' });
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

test('an edit can take a file away, or change it for another', async () => {
  const [never, other] = [aFile('abc'), aFile('def')];
  const { box, session, send, comes, gave, over, firstLines, given } = await filesWorld({
    text: 'one',
  });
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
  const { box, session, send, comes, gave, tell, firstLines } = await filesWorld({ text: 'one' });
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
  const { box, session, send, gave, over, firstLines } = await filesWorld({ text: 'one' });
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
  const { comes, gave, given, notes } = await filesWorld(withFile('Look.', picture));
  comes(picture);
  await gave(1);
  expect(given[0]?.pictures).toEqual([]);
  expect(notes()).toEqual([expect.stringContaining('up to 100 pixels a side')]);
});

test('and hears it of a steer too', async () => {
  const { send, comes, gave, tell, notes } = await filesWorld({ text: 'one' });
  await gave(1);
  tell(opened);
  const picture = aFile(pictures.png(200, 10));
  comes(picture);
  send(withFile('Look.', picture), 'steer');
  await gave(2);
  expect(notes()).toEqual([expect.stringContaining('up to 100 pixels a side')]);
});

test('given again after the agent died it has its files again', async () => {
  const picture = aFile(pictures.png(10, 10));
  const { comes, gave, tell, given } = await filesWorld(withFile('Look.', picture));
  comes(picture);
  await gave(1);
  tell(died);
  await gave(2);
  expect(given[1]).toEqual(given[0]);
});

test('a file that is gone when its message is due is waited for again, and nothing is lost', async () => {
  const file = aFile('abc');
  const { box, session, send, comes, gave, over, firstLines } = await filesWorld({ text: 'one' });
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
  const { box, session } = await filesWorld(withFile('Look.', file));
  box.attachments.put('app', partOf(file, 0, 4));
  await box.sessions.close();
  const hand = pictureAgent();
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
  const { box, comes, gave, given } = await filesWorld(withFile('Look.', picture));
  comes(picture);
  await gave(1);
  await box.sessions.close();
  const hand = pictureAgent();
  const again = await runningBox(hand.agent, { in: box.folder });
  again.sessions.look();
  await hand.gave(1);
  expect(hand.given[0]?.id).toBe(given[0]?.id);
  expect(hand.given[0]?.pictures).toEqual([{ kind: 'png', bytes: picture.bytes }]);
});
