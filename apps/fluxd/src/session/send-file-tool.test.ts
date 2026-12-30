// @full-writes
import type { SentFile } from '@flux/protocol';
import { expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import { noRepos } from '../../test/no-repos.ts';
import { never, say } from '../../test/running-agent.ts';
import type { BoxOptions, RunningBox } from '../../test/start-box.ts';
import { worktreeWorld } from '../../test/worktree-world.ts';
import type { ToolAnswer } from '../agent/agent.ts';
import type { Files } from '../files/open-files.ts';
import { RepoError } from '../repos/repo-error.ts';

interface World {
  readonly box: RunningBox;
  readonly session: string;
  // Of the folder and path that each was asked for.
  readonly taken: string[][];
  readonly send: (input: object, isSubagent?: boolean) => Promise<ToolAnswer | undefined>;
  readonly sent: () => SentFile[];
  // What can be fetched of the one of this id, or of the first.
  readonly text: (id?: string) => string | undefined;
  readonly turn: () => string | undefined;
  readonly stop: () => void;
}

const world = async (
  options: BoxOptions = {},
  take: Files['take'] = () =>
    Promise.resolve({ name: 'report.md', bytes: Buffer.from('# Report') }),
): Promise<World> => {
  const taken: string[][] = [];
  const files: Files = {
    ...noRepos.files,
    take: (...asked) => {
      taken.push(asked);
      return take(...asked);
    },
  };
  const { box, starts } = await worktreeWorld([say('I begin.'), { do: 'wait', until: never }], {
    repos: { ...noRepos, files },
    ...options,
  });
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  return {
    box,
    session,
    taken,
    send: async (input, isSubagent = false) =>
      starts[0]?.tools?.call('flux_send_file', input, isSubagent),
    sent: () => box.bodies('msg.file', session),
    text: (id = box.bodies('msg.file', session)[0]?.id ?? '') => {
      const piece = box.attachments.piece(id, 0);
      return piece && Buffer.from(piece.data, 'base64url').toString();
    },
    turn: () => box.state(session)?.turn?.id,
    stop: () => {
      const turn = box.state(session)?.turn?.id ?? '';
      box.command('session.stop', { turn }, { to: session });
    },
  };
};

test('the person gets a file as it is now, and it stands in the chat', async () => {
  const { box, session, taken, send, sent, text, turn } = await world();
  const answer = await send({ path: 'out/report.md', note: ' What I found \nand more' });
  expect(answer).toMatchObject({ failed: false });
  const file = { name: 'report.md', size: 8, note: 'What I found', turn: turn() };
  expect(sent()).toMatchObject([file]);
  expect(text()).toBe('# Report');
  expect(taken).toEqual([[box.folder, 'out/report.md']]);
  // It is the session's, so it stays for as long as that does.
  box.attachments.sweep({ isHere: (one) => one === session, waiting: () => new Set() });
  expect(text()).toBe('# Report');
});

test('the same file twice is two files, also from an agent that the agent has started', async () => {
  const { send, sent } = await world();
  await send({ path: 'a', note: null });
  await send({ path: 'a' }, true);
  const ids = sent().map(({ id }) => id);
  expect(new Set(ids).size).toBe(2);
  expect(sent()).toMatchObject([{ note: null }, { note: null }]);
});

test.each([
  ['no path', {}, 'The path could not be read'],
  ['an empty path', { path: ' ' }, 'The path could not be read'],
  ['a list of paths', { path: ['hunter2'] }, 'The path could not be read'],
  ['a note that is no text', { path: 'a', note: 7 }, 'The note could not be read'],
])('it refuses %s', async (_, input, words) => {
  const { send, sent, taken } = await world();
  expect(await send(input)).toMatchObject({
    failed: true,
    text: expect.stringContaining(words) as unknown,
  });
  expect([sent(), taken]).toEqual([[], []]);
});

test('the agent hears why a file cannot be had, and nothing is sent', async () => {
  const { send, sent, box } = await world({}, () =>
    Promise.reject(new RepoError('This is a folder.')),
  );
  expect(await send({ path: 'a' })).toEqual({
    failed: true,
    text: 'This is a folder. Nothing was sent.',
  });
  expect([sent(), box.troubles]).toEqual([[], []]);
});

test('a name or a note that would spoil the line it stands in is made plain', async () => {
  const bytes = Buffer.from('a');
  const { send, sent } = await world({}, () =>
    Promise.resolve({ name: 'a\n\u{202E}b.txt', bytes }),
  );
  await send({ path: 'a', note: '\u{202E}What\tI \u{7}found\u{0}' });
  expect(sent()).toMatchObject([{ name: 'a\u{FFFD}\u{FFFD}b.txt', note: 'What I  found' }]);
});

test('if the disk is full the agent hears it, and nothing of the file stays', async () => {
  const disk = fullDisk((kinds) => kinds.includes('msg.file'));
  const ids: string[] = [];
  const newId = (): string => {
    const id = crypto.randomUUID();
    ids.push(id);
    return id;
  };
  const { send, sent, text } = await world({ around: disk.around, newId });
  expect(await send({ path: 'a' })).toMatchObject({
    failed: true,
    text: expect.stringContaining('The disk of this box is full') as unknown,
  });
  expect(sent()).toEqual([]);
  expect(ids.map((id) => text(id)).filter((one) => one !== undefined)).toEqual([]);
  disk.full = false;
  expect(await send({ path: 'a' })).toMatchObject({ failed: false });
});

test('one that is read when the turn is over is not sent', async () => {
  const reading = Promise.withResolvers<{ name: string; bytes: Buffer }>();
  const { box, session, send, sent, stop } = await world({}, () => reading.promise);
  const answer = send({ path: 'a' });
  stop();
  await box.until(() => box.bodies('turn.ended', session).length > 0);
  reading.resolve({ name: 'a', bytes: Buffer.from('a') });
  expect(await answer).toMatchObject({ failed: true, text: 'Not now: your turn is being ended.' });
  expect(sent()).toEqual([]);
});
