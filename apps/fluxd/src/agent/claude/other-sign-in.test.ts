import { expect, test } from 'vitest';

import {
  aborted,
  init,
  moved,
  openTurn,
  pretendClaude,
  result,
  said,
} from '../../../test/pretend-claude.ts';
import { kinds } from '../../../test/running-agent.ts';
import { record } from '../record.ts';

const other = { ...init, apiKeySource: 'ANTHROPIC_API_KEY' }; // secrets-allow: a name
const told = { how: 'failed', why: 'other-sign-in' };
const asked = (got: readonly Readonly<Record<string, unknown>>[]): readonly unknown[] =>
  got.flatMap((sent) => record(sent['request'])['subtype'] ?? []);

test('a turn that begins with another sign-in is stopped, and what is unread is dropped', async () => {
  const claude = pretendClaude();
  claude.session.send({ id: 'a', text: '' });
  claude.session.send({ id: 'b', text: '' });
  claude.say(moved('a', 'started'), other);
  await expect.poll(() => asked(claude.got)).toEqual(['cancel_async_message', 'interrupt']);
  claude.say(aborted);
  expect(claude.events.at(-1)).toMatchObject({ kind: 'turn-ended', answered: ['a'], ...told });
  expect(kinds(claude.events)).toContain('b dropped');
  expect(claude.endings()).toBe(0);
});

test('a later turn that is as agreed is not touched by that', async () => {
  const claude = pretendClaude();
  claude.say(other);
  await expect.poll(() => asked(claude.got)).toEqual(['interrupt']);
  claude.say(aborted);
  openTurn(claude);
  claude.say(result());
  expect(claude.events.at(-1)).toMatchObject({ how: 'finished' });
  expect(asked(claude.got)).toEqual(['interrupt']);
});

test('one that does not stop is ended', async () => {
  const claude = pretendClaude({ stopWithinMs: 1 });
  claude.say(other);
  await expect.poll(() => claude.events.at(-1)).toMatchObject({ kind: 'exited', how: 'died' });
});

test('a key that was agreed to is no other sign-in, and the account then is', () => {
  const pays = { kind: 'key', name: 'ANTHROPIC_API_KEY', from: 'repo' } as const;
  const claude = pretendClaude({ agreed: { pays, beside: [] } });
  claude.say(other, said('hello'), result());
  expect(claude.events.at(-1)).toMatchObject({ how: 'finished' });
  claude.say(init, result());
  expect(claude.events.at(-1)).toMatchObject(told);
});

test('a compaction with another sign-in fails, and is told as a turn', async () => {
  const claude = pretendClaude();
  const compacted = claude.session.compact('');
  const id = String(claude.got[0]?.['uuid']);
  claude.say(moved(id, 'started'), other);
  await expect.poll(() => asked(claude.got)).toContain('interrupt');
  claude.say(aborted);
  const reason = 'Claude would have used a different account.';
  await expect(compacted).resolves.toEqual({ ok: false, reason });
  expect(kinds(claude.events)).toEqual(['turn-opened', 'model', 'turn-ended']);
  expect(claude.events.at(-1)).toMatchObject({ ...told, answered: [] });
});
