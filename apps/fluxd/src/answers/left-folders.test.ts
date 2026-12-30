import type { LeftFolder } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { HandApp } from '../../test/hand-app.ts';
import type { Standing } from '../repos/own-worktrees.ts';

const at = (session: string, term = 1): Standing => ({
  folder: `/data/worktrees/${session}-${String(term)}`,
  session,
  changed: 500.5,
});
const state = { run: 'finished', doing: 'none', folder: null, branch: null } as const;

const world = async (
  ...standing: Standing[]
): Promise<Awaited<ReturnType<typeof answersWorld>> & { left: () => Promise<LeftFolder[]> }> => {
  const given = await answersWorld({ standing: () => Promise.resolve(standing) });
  const app: HandApp = given.greeted();
  const left = async (): Promise<LeftFolder[]> => {
    const id = app.request('box.left', {});
    await round();
    const frame = app.frames.find((one) => one.type === 'res' && one.id === id);
    return (frame as { result: { folders: LeftFolder[] } } | undefined)?.result.folders ?? [];
  };
  return { ...given, left };
};

test('what a session still has is not left, wherever the data folder is by now', async () => {
  const { append, session, left } = await world(at('one'), at('one', 2));
  const body = { ...state, folder: '/old/worktrees/one-1' };
  append({ kind: 'session.state', session, term: 1, body });
  // Of the same session, but not the one it has.
  expect(await left()).toEqual([{ path: '/data/worktrees/one-2', since: 500 }]);
  append({ kind: 'session.state', session, term: 1, body: { ...body, doing: 'worktree' } });
  expect(await left()).toEqual([]);
});

test('one that another session was opened inside is not left', async () => {
  const { append, session, left } = await world(at('gone'), at('two'));
  const body = { ...state, folder: `${at('gone').folder}/apps/web` };
  append({ kind: 'session.state', session, term: 1, body });
  expect(await left()).toEqual([{ path: at('two').folder, since: 500 }]);
});

test('that of a deleted session is its own as long as it can be brought back', async () => {
  const { append, session, left } = await world(at('one'));
  const body = { ...state, folder: at('one').folder };
  append({ kind: 'session.state', session, term: 1, body });
  append({ kind: 'session.deleted', session, body: { deleted: true } });
  expect(await left()).toEqual([]);
});

test('that of one that was erased is left since it was deleted', async () => {
  const { box, append, left } = await world(at('two'), at('three'));
  // All that the log keeps of it.
  append({ kind: 'session.deleted', session: `${box.id}-two`, body: { deleted: true } });
  expect(await left()).toEqual([
    { path: at('three').folder, since: 500 },
    { path: at('two').folder, since: 1_000_000 },
  ]);
});

test('that of one that another box has now is left since it went there', async () => {
  const { store, append, session, left, setTime } = await world(at('one'));
  const body = { ...state, folder: at('one').folder };
  append({ kind: 'session.state', session, term: 1, body });
  setTime(1_000_700);
  const position = { log: store.log, seq: 1000 };
  const owner = { box: 'another'.padEnd(22, '_'), how: 'taken', position };
  append({ kind: 'session.owner', session, term: 2, body: owner });
  expect(await left()).toEqual([{ path: at('one').folder, since: 1_000_700 }]);
});
