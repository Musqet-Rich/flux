// @full-writes
import { chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { DiskFullError } from '../log/disk-full-error.ts';

const agent = scriptedAgent(() => [say('Here.')]);
const opening = { agent: 'claude', title: 'A title', message: { text: 'hello' } };

test('a folder that cannot be looked at is refused, and the commands behind it are done', async () => {
  const box = await runningBox(agent);
  const locked = join(box.folder, 'locked');
  await mkdir(locked, { mode: 0 });
  const folders = [join(locked, 'in it'), `/${'x'.repeat(1000)}`, '/a\0b'];
  const asked = folders.map((folder) => box.open('hello', { repo: { box: BOX, folder } }).id);
  const { id } = box.open('hello');
  await chmod(locked, 0o700);
  expect(asked.map((one) => box.result(one)?.code)).toEqual(asked.map(() => 'not_possible'));
  expect(box.result(id)?.state).toBe('done');
});

test('a command that cannot be dealt with keeps none behind it waiting', async () => {
  const bad = 'bad'.padEnd(36, '0');
  const isFromMember = ({ body }: { body: { id: string } }): boolean => {
    expect(body.id).not.toBe(bad);
    return true;
  };
  const box = await runningBox(agent, { isFromMember });
  box.command('session.open', opening, { id: bad });
  const { id } = box.open('hello');
  expect(box.result(bad)).toBeUndefined();
  expect(box.result(id)?.state).toBe('done');
  expect(box.troubles).toHaveLength(2);
});

test('with a full disk a command is neither done nor refused, and done once it is free', async () => {
  const disk = fullDisk((kinds) => kinds.includes('session.created'));
  const box = await runningBox(agent, { around: disk.around });
  const ids = [box.open('one').id, box.open('two').id];
  expect(ids.map((id) => box.result(id))).toEqual([undefined, undefined]);
  // Of each look only the first was tried.
  expect(box.troubles).toHaveLength(2);
  expect(box.troubles[0]).toBeInstanceOf(DiskFullError);
  disk.full = false;
  box.sessions.look();
  expect(ids.map((id) => box.result(id)?.state)).toEqual(['done', 'done']);
});

test('a time is compared by the clock of the box that wrote it', async () => {
  const box = await runningBox(agent);
  const { store } = box;
  // The other clock is 500 ahead of this one, which stands at 1000.
  const ahead = { ...store, toOurs: (_: string, time: number): number => time - 500 };
  const other = await runningBox(agent, { around: () => ahead, in: box.folder });
  const late = other.command('session.open', opening, { until: 1499 });
  const good = other.command('session.open', opening, { until: 1500 });
  expect([other.result(late)?.code, other.result(good)?.state]).toEqual(['expired', 'done']);
});

test('a cancel that comes too late writes nothing about the other command', async () => {
  const box = await runningBox(agent);
  const { id } = box.open('hello');
  box.command('cancel', { command: id });
  expect(box.bodies('command.result').filter((one) => one.id === id)).toHaveLength(1);
});

test('a cancel is only for a command to the same box or session', async () => {
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  const id = 'open'.padEnd(36, '0');
  const body = { by: `app:${APP}`, until: 5000 };
  const cancel = { ...body, id: `${id}1`, to: session, name: 'cancel', args: { command: id } };
  box.store.append([
    { kind: 'command', body: { ...body, id, to: BOX, name: 'session.open', args: opening } },
    { kind: 'command', body: cancel },
  ]);
  box.sessions.look();
  expect(box.result(cancel.id)?.code).toBe('not_possible');
  expect(box.result(id)?.state).toBe('done');
});

test('what is sent to the wrong kind of thing is refused', async () => {
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  const message = { text: 'hello' };
  const asked = [
    box.command('session.open', opening, { to: session }),
    box.command('session.send', { message, mode: 'queue' }, { to: BOX }),
  ];
  expect(asked.map((id) => box.result(id)?.code)).toEqual(['not_possible', 'not_possible']);
});

test('a long message whose rest is elsewhere is not given in part', async () => {
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  const message = { text: 'The first part', whole: 'a'.repeat(64) };
  const id = box.command('session.send', { message, mode: 'queue' }, { to: session });
  expect(box.result(id)?.code).toBe('unsupported');
});

test('nothing is done after the end', async () => {
  const box = await runningBox(agent);
  await box.sessions.close();
  const { id } = box.open('hello');
  expect(box.result(id)).toBeUndefined();
});

test('a session that was deleted does not start when it is brought back', async () => {
  const box = await runningBox(agent);
  const { session, id } = box.open('one');
  await box.running(session);
  const second = box.send(session, 'two');
  const mark = (deleted: boolean): void => {
    box.store.append([{ kind: 'session.deleted', session, body: { deleted } }]);
    box.sessions.look();
  };
  mark(true);
  await box.turns(session, 1);
  mark(false);
  expect(box.bodies('msg.user', session).map((one) => one.id)).toEqual([id]);
  // The first too, if it was stopped before the agent read it.
  const held = box.queue(session);
  expect(held.map(({ status }) => status)).not.toContain('waiting');
  expect(held.at(-1)?.id).toBe(second);
});
