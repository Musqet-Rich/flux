import { chmodSync, mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { expect, test, vi } from 'vitest';

import { aFile, partOf, pathOf } from '../../test/a-file.ts';
import { filesWorld } from '../../test/files-world.ts';
import { withFile } from '../../test/with-file.ts';
import type { AgentEvent } from '../agent/agent.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const minute = 60_000;

test('if nothing more comes of a file for 10 minutes, the chat says so once and the rest goes', async () => {
  const { box, send, comes, pass, gave, over, firstLines, notes } = await filesWorld({
    text: 'one',
  });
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
  expect(notes()[0]).toMatch(/^A file of your message is still missing or cannot be read, /u);
  expect(firstLines()).toEqual(['one', 'three']);
  over();
  // Late, but not lost.
  comes(file);
  await gave(3);
  expect(firstLines()).toEqual(['one', 'three', 'two']);
});

test('the chat says of each message whose files are late that others go ahead of it', async () => {
  const { send, pass, gave, over, notes } = await filesWorld({ text: 'one' });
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
    const { box, send, comes, pass, gave, over, tell, firstLines, notes } = await filesWorld({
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

test.each(['queue', 'steer'] as const)(
  'a file that opens and then fails while it is read holds up nothing for ever: %s',
  async (mode) => {
    const { box, send, comes, pass, gave, over, tell, firstLines, notes } = await filesWorld({
      text: 'one',
    });
    await gave(1);
    tell(opened);
    const file = aFile('abc');
    comes(file);
    const path = pathOf(box.attachments, file);
    // A folder in its place opens as well, and fails at the first read.
    renameSync(path, `${path}.away`);
    mkdirSync(path);
    send(withFile('two', file), mode);
    send({ text: 'three' }, mode);
    pass(9 * minute);
    expect(firstLines()).toEqual(['one']);
    pass(minute);
    over();
    // It was tried first, and once that has failed it counts as not here.
    await vi.waitFor(() => {
      pass(minute);
      expect(firstLines()).toHaveLength(2);
    });
    expect(notes()).toHaveLength(1);
    rmdirSync(path);
    renameSync(`${path}.away`, path);
    pass(minute);
    over();
    await gave(3);
    expect(firstLines()).toEqual(['one', 'three', 'two']);
  },
);
