import { expect, test } from 'vitest';

import { managerAsksHarness } from '../test/manager-asks-harness.ts';
import { emittingLog } from './emitting-log.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// `flux_update` through the real control handler and the real rename op, as
// create-manager-ops.ts wires it: a manager renames only its own children, by parent or by
// opener, and the `session.renamed` it logs names the manager as `by`; a rename and an archive go
// in one call, and a refused archive leaves the title as it was. On top of the harness's
// plain managers (`mgr` opened `kid`; `own` is the operator's): `fm` is a field marshal, `gen` a
// general under it, `gen2` its sibling, `cap` a captain under `gen`.

const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
const chain = { manager: true, chain: true };

const setup = () => {
  const h = managerAsksHarness({
    rename: (sessions, log, emit) => (session, title, by) => {
      sessionLifecycle.rename({ sessions, log: emittingLog(log, emit) }, session, title, by);
      return sessions.get(session).title;
    },
  });
  const add = (session: string, extra: object): void => {
    h.sessions.create({ ...row, session, worktree: `/w/${session}`, ...extra });
  };
  add('fm', chain);
  add('gen', { ...chain, parent: 'fm', opener: 'fm' });
  add('gen2', { ...chain, parent: 'fm', opener: 'fm' });
  add('cap', { parent: 'gen', opener: 'gen' });
  return h;
};

const rename = (h: ReturnType<typeof setup>, session: string, target: string, title: string) =>
  h.handle({ type: 'session.update', session, target, title });

const renamed = (h: ReturnType<typeof setup>) =>
  h.emitted
    .filter((e) => e.type === 'session.renamed')
    .map((e) => ({ session: e.session, payload: e.payload }));

const notChild = (target: string): RegExp =>
  new RegExp(
    `^session ${target} is not your child: you may rename only sessions directly under you`,
    'u',
  );

test('a chain parent renames its child, and the logged event names it as by', async () => {
  const h = setup();
  expect(await rename(h, 'gen', 'cap', '  Fix login ')).toEqual({
    session: 'cap',
    title: 'Fix login',
  });
  expect(h.sessions.get('cap').title).toBe('Fix login');
  expect(renamed(h)).toEqual([{ session: 'cap', payload: { title: 'Fix login', by: 'gen' } }]);
  // The audit is the `by`, not a `manager.acted` row an older device could refuse.
  expect(h.emitted.filter((e) => e.type === 'manager.acted')).toEqual([]);
});

test('a plain manager renames a session it opened', async () => {
  const h = setup();
  await rename(h, 'mgr', 'kid', 'Worker');
  expect(renamed(h)).toEqual([{ session: 'kid', payload: { title: 'Worker', by: 'mgr' } }]);
});

test('a grandchild is refused, and nothing is renamed', async () => {
  const h = setup();
  await expect(rename(h, 'fm', 'cap', 'x')).rejects.toThrow(notChild('cap'));
  expect(h.sessions.get('cap').title).toBe('t');
  expect(renamed(h)).toEqual([]);
});

test('a sibling or an unrelated session is refused', async () => {
  const h = setup();
  await expect(rename(h, 'gen', 'gen2', 'x')).rejects.toThrow(notChild('gen2'));
  await expect(rename(h, 'mgr', 'own', 'x')).rejects.toThrow(notChild('own'));
  await expect(rename(h, 'other', 'kid', 'x')).rejects.toThrow(notChild('kid'));
  expect(renamed(h)).toEqual([]);
});

test('a non-manager is refused, even renaming a session under it', async () => {
  const h = setup();
  await expect(rename(h, 'cap', 'gen', 'x')).rejects.toThrow('session cap is not a manager');
  await expect(rename(h, 'kid', 'own', 'x')).rejects.toThrow('session kid is not a manager');
  expect(renamed(h)).toEqual([]);
});

test('a blank title is refused, and nothing is renamed', async () => {
  const h = setup();
  await expect(rename(h, 'mgr', 'kid', '   ')).rejects.toThrow('title is empty');
  expect(h.sessions.get('kid').title).toBe('t');
  expect(renamed(h)).toEqual([]);
});

test('an archived child can be renamed, as the operator can', async () => {
  const h = setup();
  h.sessions.setArchived('kid', true);
  await rename(h, 'mgr', 'kid', 'Done');
  expect(h.sessions.get('kid').title).toBe('Done');
  expect(renamed(h)).toEqual([{ session: 'kid', payload: { title: 'Done', by: 'mgr' } }]);
});

test("a session moved away from its opener is no longer the opener's to rename", async () => {
  const h = setup();
  h.sessions.setParent('kid', 'gen2');
  h.sessions.clearParent('cap', 'gen');
  await expect(rename(h, 'mgr', 'kid', 'x')).rejects.toThrow(notChild('kid'));
  await expect(rename(h, 'gen', 'cap', 'x')).rejects.toThrow(notChild('cap'));
  await rename(h, 'gen2', 'kid', 'Moved');
  expect(renamed(h)).toEqual([{ session: 'kid', payload: { title: 'Moved', by: 'gen2' } }]);
});

test('a manager cannot rename itself', async () => {
  const h = setup();
  await expect(rename(h, 'mgr', 'mgr', 'x')).rejects.toThrow(
    'a manager cannot target its own session',
  );
});

test('one call renames and archives, and the archive audit names the new title', async () => {
  const h = setup();
  expect(
    await h.handle({
      type: 'session.update',
      session: 'gen',
      target: 'cap',
      title: 'Done',
      archive: true,
    }),
  ).toEqual({ session: 'cap', title: 'Done', archived: true });
  expect(renamed(h)).toEqual([{ session: 'cap', payload: { title: 'Done', by: 'gen' } }]);
  expect(h.emitted.filter((e) => e.type === 'manager.acted').map((e) => e.payload)).toEqual([
    expect.objectContaining({ action: 'close', detail: 'archived Done' }),
  ]);
});

test('a refused archive leaves the title unchanged', async () => {
  const h = setup();
  h.sessions.setArchived('kid', true);
  await expect(
    h.handle({ type: 'session.update', session: 'mgr', target: 'kid', title: 'x', archive: true }),
  ).rejects.toThrow('session kid is already archived');
  expect(h.sessions.get('kid').title).toBe('t');
  expect(renamed(h)).toEqual([]);
});

test('a refused rename leaves the session unarchived', async () => {
  const h = setup();
  await expect(
    h.handle({ type: 'session.update', session: 'fm', target: 'cap', title: 'x', archive: true }),
  ).rejects.toThrow(notChild('cap'));
  expect(h.emitted.filter((e) => e.type === 'manager.acted')).toEqual([]);
});
