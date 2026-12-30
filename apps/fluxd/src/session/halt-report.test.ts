import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { drafts } from '../../test/drafts.ts';
import { type TeamWorld, teamWorld } from '../../test/team-world.ts';
import type { Draft } from '../log/log-store.ts';
import { writeEntries } from './write-entries.ts';

interface World extends TeamWorld {
  readonly session: string;
  readonly lead: string;
  readonly state: (change: Partial<SessionState>) => Draft;
  readonly write: (...all: readonly Draft[]) => void;
  readonly reports: (session?: string) => object[];
}

const world = async (): Promise<World> => {
  const team = await teamWorld();
  const { log, add } = team;
  const lead = add('its lead', 'director');
  const session = add('mine', lead);
  return {
    ...team,
    lead,
    session,
    state: (body) => ({ kind: 'session.state', session, term: 1, body }),
    write: (...all) => {
      writeEntries({ log, live: () => {} }, all);
    },
    reports: (of = session) => log.values('report', of).map(({ body }) => body),
  };
};
const worktreeFailed = { run: 'needs_you', why: 'worktree_failed', doing: 'none' } as const;

test('a Builder that needs somebody is reported in the same write, once', async () => {
  const { log, session, state, write, reports } = await world();
  write(state(worktreeFailed));
  expect(reports()).toMatchObject([
    { code: 'worktree_failed', kind: 'stopped', needs: 'manager', turn: null },
  ]);
  // Found again, as after a restart.
  write(state(worktreeFailed));
  write(state({ doing: 'none' }));
  expect(reports()).toHaveLength(1);
  // Tried again, and it fails again.
  write(state({ run: 'working', why: null, doing: 'worktree' }));
  write(state(worktreeFailed));
  expect(reports()).toHaveLength(2);
  expect(log.values('session.state', session)[0]?.body).toMatchObject(worktreeFailed);
});

test('a Lead is told of too, and nobody else', async () => {
  const { add, direct, log, lead, reports, write } = await world();
  const boss = add('the director');
  direct(boss);
  const alone = add('alone');
  for (const session of [lead, boss, alone]) {
    write({ kind: 'session.state', session, term: 1, body: worktreeFailed });
  }
  expect([lead, boss, alone].map((one) => reports(one).length)).toEqual([1, 0, 0]);
  expect(log.values('session.state', alone)[0]?.body.why).toBe('worktree_failed');
});

test('not once it is settled or deleted, but also if its Lead is', async () => {
  const settled = await world();
  settled.write(settled.state({ run: 'finished', doing: 'none' }));
  settled.settle(settled.session);
  settled.write(settled.state(worktreeFailed));
  expect(settled.reports()).toEqual([]);
  const deleted = await world();
  deleted.erase(deleted.session);
  deleted.write(deleted.state(worktreeFailed));
  expect(deleted.reports()).toEqual([]);
  const orphan = await world();
  orphan.erase(orphan.lead);
  orphan.write(orphan.state(worktreeFailed));
  expect(orphan.reports()).toHaveLength(1);
});

test('what is held once it is written is in it, and what waits is not', async () => {
  const { log, session, state, write, reports } = await world();
  log.append([drafts.queued(session, 'a'), drafts.queued(session, 'b')]);
  const [first] = log.queue(session);
  const attachments = [{ id: 'file-1', name: 'a.png', size: 5 }];
  const held = { ...first?.body, status: 'held', message: { ...first?.body.message, attachments } };
  write(
    { kind: 'queue', session, term: 1, body: held },
    state({ run: 'needs_you', why: 'held', doing: 'none' }),
  );
  const status = String(log.values('report', session)[0]?.body.status);
  expect(status.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(1);
  expect(status).toContain(`(files: 1): ${String(first?.body.message?.text)}`);
  expect(reports()).toHaveLength(1);
});

test('what Flux itself still has for it is no message that is held', async () => {
  const { log, session, state, write } = await world();
  const own = { id: 'a', from: 'flux', what: 'carry_on', mode: 'queue', status: 'held' };
  log.append([{ kind: 'queue', session, term: 1, body: own }]);
  write(state(worktreeFailed));
  const status = String(log.values('report', session)[0]?.body.status);
  expect(status).not.toContain('- ');
});

test.each([
  ['the operator', () => ({ by: `app:${APP}` }), 'Stopped by the operator.'],
  [
    'its manager',
    ({ lead }: World) => ({ by: `session:${lead}`, term: 1 }),
    'Stopped by its manager.',
  ],
  [
    'the Director',
    () => ({ by: `session:${BOX}-the-director`, term: 1 }),
    'Stopped by the Director.',
  ],
])('a Stop by %s that had its result before the turn ended', async (_, sender, status) => {
  const all = await world();
  const { log, session, state, write, reports } = all;
  const args = { turn: 'turn-1' };
  const stop = { id: 'command-1', to: session, name: 'session.stop', args, until: 9000 };
  log.append([
    { kind: 'command', body: { ...stop, ...sender(all) } },
    { kind: 'command.result', body: { id: 'command-1', state: 'done', code: null } },
  ]);
  const ended = { turn: 'turn-1', how: 'stopped', read: [], account: null };
  write(
    { kind: 'turn.ended', session, term: 1, body: ended },
    state({ run: 'finished', doing: 'none' }),
  );
  expect(reports()).toMatchObject([{ code: 'stopped', needs: 'none', status }]);
});

test('one that has to be written again after it failed has the same id', async () => {
  const { log, session, state, reports } = await world();
  const tried: string[] = [];
  const append = (all: readonly Draft[]): never => {
    tried.push(JSON.stringify(all));
    throw new Error('full');
  };
  const failing = { log: { ...log, append }, live: (): void => {} };
  const write = (): void => {
    writeEntries(failing, [state(worktreeFailed)]);
  };
  expect(write).toThrow('full');
  expect(reports()).toEqual([]);
  writeEntries({ log, live: () => {} }, [state(worktreeFailed)]);
  const [report] = log.values('report', session);
  expect(tried).toEqual([expect.stringContaining(`"id":"${String(report?.body.id)}"`)]);
});

test('what is only to be known neither goes on nor was waited for', async () => {
  const { log, session, state, write, reports } = await world();
  const ended = { turn: 't1', how: 'failed', reason: 'other', read: [], account: null };
  log.append([
    { kind: 'turn.ended', session, term: 1, body: ended },
    state({ run: 'needs_you', why: 'failed', doing: 'none' }),
    drafts.queued(session, 'a'),
    drafts.queued(session, 'known', { onlyToKnow: true }),
  ]);
  const removed = { status: 'removed', message: null };
  // The agent holds what goes on, say, and nothing that waited for its turn is gone.
  write(drafts.queued(session, 'known', { onlyToKnow: true, ...removed }));
  expect(reports()).toEqual([]);
  write(
    drafts.queued(session, 'a', removed),
    drafts.queued(session, 'other', { onlyToKnow: true }),
  );
  expect(reports()).toMatchObject([{ code: 'failed' }]);
});

test('nor is it taken for the last that waited', async () => {
  const { log, session, state, write, reports } = await world();
  const ended = { turn: 't1', how: 'failed', reason: 'other', read: [], account: null };
  log.append([
    { kind: 'turn.ended', session, term: 1, body: ended },
    state({ run: 'needs_you', why: 'failed', doing: 'none' }),
  ]);
  write(drafts.queued(session, 'known', { onlyToKnow: true, status: 'removed', message: null }));
  expect(reports()).toEqual([]);
});
