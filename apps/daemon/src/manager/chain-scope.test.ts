import { expect, test } from 'vitest';

import { managerAsksHarness } from '../../test/manager-asks-harness.ts';
import type { FleetFilter } from './fleet-filter.ts';

// A `chain` manager's reach (ADR 0042 § 2), through the real control handler. On top of the
// harness's plain managers: `fm` is the field marshal, `gen` a general under it, `cap` a captain
// `gen` opened, `old` an archived marshal whose general `orph` is orphaned; `own` is parentless.

const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
const chain = { manager: true, chain: true };

const setup = () => {
  const h = managerAsksHarness();
  const add = (session: string, extra: object): void => {
    h.sessions.create({ ...row, session, worktree: `/w/${session}`, ...extra });
  };
  add('fm', chain);
  add('gen', { ...chain, parent: 'fm', opener: 'fm' });
  add('cap', { parent: 'gen', opener: 'gen' });
  add('old', chain);
  h.sessions.setArchived('old', true);
  add('orph', { ...chain, parent: 'old' });
  return h;
};

// The list in a scope (ADR 0046 § 4): the caller's children, or with `all` the whole fleet.
const listed = async (
  h: ReturnType<typeof setup>,
  session: string,
  scope: FleetFilter,
): Promise<string[]> => {
  const result = (await h.handle({ type: 'sessions.list', session, ...scope })) as {
    sessions: { session: string }[];
  };
  return result.sessions.map((s) => s.session).toSorted();
};

const acted = (h: ReturnType<typeof setup>): number =>
  h.emitted.filter((e) => e.type === 'manager.acted').length;

test('a general lists only its subtree; the field marshal and a plain manager list everything', async () => {
  const h = setup();
  // `all: true` widens the scope, never the reach.
  expect(await listed(h, 'gen', { all: true })).toEqual(['cap']);
  // The whole fleet takes in archived sessions, `old` among them.
  const all = ['cap', 'fm', 'gen', 'kid', 'mgr', 'old', 'orph', 'other', 'own'];
  expect(await listed(h, 'fm', { all: true })).toEqual(all);
  expect(await listed(h, 'mgr', { all: true })).toEqual(all);
});

test("a manager's default scope is its children, by parent or by opener", async () => {
  const h = setup();
  // Moved under `fm` by the operator: its child by parent, though `fm` never opened it.
  h.sessions.create({ ...row, session: 'moved', worktree: '/w/moved', parent: 'fm' });
  // A captain `fm` opened, re-parented to `gen` (an archive cascade, or a new general put over
  // it): the heir sees it, though its opener is still `fm`.
  h.sessions.create({ ...row, session: 'heir', worktree: '/w/heir', parent: 'gen', opener: 'fm' });
  expect(await listed(h, 'fm', {})).toEqual(['gen', 'heir', 'moved']);
  expect(await listed(h, 'gen', {})).toEqual(['cap', 'heir']);
  expect(await listed(h, 'mgr', {})).toEqual(['kid']);
});

test("a general's reach bounds every scope and filter, not only all: true", async () => {
  const h = setup();
  // `gen` opened `stray`, but it sits outside `gen`'s subtree, in another repository.
  const stray = { ...row, repo: '/elsewhere', session: 'stray', worktree: '/w/stray' };
  h.sessions.create({ ...stray, opener: 'gen' });
  expect(await listed(h, 'gen', {})).toEqual(['cap']);
  expect(await listed(h, 'gen', { children: true })).toEqual(['cap']);
  expect(await listed(h, 'gen', { all: true, repo: '/elsewhere' })).toEqual([]);
  expect(await listed(h, 'gen', { repo: '/elsewhere' })).toEqual([]);
  expect(await listed(h, 'gen', { all: true, state: ['idle'] })).toEqual(['cap']);
  expect(await listed(h, 'gen', { state: ['idle'] })).toEqual(['cap']);
});

test('a general may not read, wait on, send to, close or answer outside its subtree', async () => {
  const h = setup();
  const outside = /outside your reach: you may \w+ only your subtree$/u;
  await expect(h.handle({ type: 'session.read', session: 'gen', target: 'own' })).rejects.toThrow(
    outside,
  );
  // A wait (ADR 0046 § 1) reaches exactly as far as a read.
  await expect(
    h.handle({ type: 'session.wait', session: 'gen', target: 'own', until: 'idle' }),
  ).rejects.toThrow('you may read only your subtree');
  await expect(
    h.handle({ type: 'session.wait', session: 'gen', target: 'cap', until: 'idle' }),
  ).resolves.toMatchObject({ outcome: 'met' });
  await expect(
    h.handle({ type: 'session.send', session: 'gen', target: 'kid', text: 'hi' }),
  ).rejects.toThrow(outside);
  await expect(h.handle({ type: 'session.close', session: 'gen', target: 'fm' })).rejects.toThrow(
    outside,
  );
  await expect(
    h.handle({ type: 'session.answer', session: 'gen', target: 'orph', askId: 'a', answer: 'y' }),
  ).rejects.toThrow(outside);
  expect(acted(h)).toBe(0);
  expect(h.sends).toEqual([]);
});

test('the field marshal reads anything, but sends only in its subtree and to parentless sessions', async () => {
  const h = setup();
  await expect(
    h.handle({ type: 'session.read', session: 'fm', target: 'orph' }),
  ).resolves.toMatchObject({ count: 0 });
  await expect(
    h.handle({ type: 'session.wait', session: 'fm', target: 'orph', until: 'idle' }),
  ).resolves.toMatchObject({ outcome: 'met' });
  await h.handle({ type: 'session.send', session: 'fm', target: 'cap', text: 'go' });
  await h.handle({ type: 'session.send', session: 'fm', target: 'own', text: 'go' });
  expect(h.sends).toEqual(['cap: go', 'own: go']);
  await expect(
    h.handle({ type: 'session.send', session: 'fm', target: 'orph', text: 'go' }),
  ).rejects.toThrow(/only your subtree and parentless sessions$/u);
  await expect(h.handle({ type: 'session.close', session: 'fm', target: 'orph' })).rejects.toThrow(
    /outside your reach/u,
  );
});

test('a chain manager answers the asks in its reach, not only those it opened', async () => {
  const h = setup();
  const first = h.ask('cap', 'Which base?');
  const read = (await h.handle({ type: 'session.read', session: 'fm', target: 'cap' })) as {
    digest: string;
  };
  expect(read.digest).toContain('this session is in your reach, so answer with');
  await expect(
    h.handle({ type: 'session.send', session: 'fm', target: 'cap', text: 'hi' }),
  ).rejects.toThrow(/It is in your reach, so answer it/u);
  // A plain manager still answers only what it opened.
  await expect(
    h.handle({
      type: 'session.answer',
      session: 'mgr',
      target: 'cap',
      askId: first.askId,
      answer: 'x',
    }),
  ).rejects.toThrow(/you did not open/u);
  await h.handle({
    type: 'session.answer',
    session: 'fm',
    target: 'cap',
    askId: first.askId,
    answer: 'main',
  });
  await expect(first.answered).resolves.toMatchObject({ answer: 'main' });
  const second = h.ask('cap', 'Merge?');
  await h.handle({
    type: 'session.answer',
    session: 'gen',
    target: 'cap',
    askId: second.askId,
    answer: 'yes',
  });
  await expect(second.answered).resolves.toMatchObject({ answer: 'yes' });
});

test('a general’s broadcast is refused for a sibling and sent inside its subtree', async () => {
  const h = setup();
  h.sessions.create({ ...row, session: 'gen2', worktree: '/w/gen2', ...chain, parent: 'fm' });
  const result = await h.handle({
    type: 'session.broadcast',
    session: 'gen',
    text: 'status?',
    targets: ['cap', 'gen2'],
  });
  expect(result).toMatchObject({
    results: [
      { target: 'cap', outcome: 'sent' },
      { target: 'gen2', outcome: 'refused', reason: expect.stringMatching(/outside your reach/u) },
    ],
  });
  expect(h.sends).toEqual(['cap: status?']);
});

// One notify from each session named, in order, with a second captain `cap2` under `gen` and an
// empty general `gen2` under `fm`; `read` reads as the given manager.
const notified = () => {
  const h = setup();
  h.sessions.create({ ...row, session: 'cap2', worktree: '/w/cap2', parent: 'gen' });
  h.sessions.create({ ...row, session: 'gen2', worktree: '/w/gen2', ...chain, parent: 'fm' });
  for (const session of ['cap', 'own', 'orph', 'cap2', 'fm', 'gen']) {
    h.log.append(session, {
      type: 'notify',
      payload: { level: 'info', summary: `from ${session}` },
    });
  }
  const read = async (session: string, target?: string, limit?: number): Promise<string> => {
    const result = (await h.handle({
      type: 'events.read',
      session,
      ...(target === undefined ? {} : { target }),
      ...(limit === undefined ? {} : { limit }),
    })) as { text: string };
    return result.text;
  };
  return { h, read };
};

test('a general’s events read covers only itself and its subtree', async () => {
  const { read } = notified();
  const text = await read('gen');
  expect(text).toContain('your subtree');
  // Both captains and itself, oldest first, and nothing from outside, its marshal included.
  expect(text).toMatch(/from cap\n[^]*from cap2[^]*from gen/u);
  expect(text).not.toContain('from own');
  expect(text).not.toContain('from fm');
  await expect(read('gen', 'cap')).resolves.toContain('from cap');
  await expect(read('gen', 'gen')).resolves.toContain('from gen');
  await expect(read('gen', 'own')).rejects.toThrow(/outside your reach: you may read only/u);
  await expect(read('gen', 'fm')).rejects.toThrow(/outside your reach/u);
});

test('a general’s merged read keeps the newest under its limit and says older ones match', async () => {
  const { read } = notified();
  const text = await read('gen', undefined, 2);
  expect(text).toMatch(/from cap2[^]*from gen/u);
  expect(text).not.toContain('from cap\n');
  expect(text).toContain('Older events match too');
});

test('a general with an empty subtree gets no events, not the fleet’s', async () => {
  const { read } = notified();
  await expect(read('gen2')).resolves.toContain('No matching events.');
});

test('the field marshal and a plain manager read every session’s events', async () => {
  const { read } = notified();
  const texts = await Promise.all([read('fm'), read('mgr')]);
  for (const text of texts) {
    expect(text).toContain('every session');
    expect(text).toContain('from own');
    expect(text).toContain('from orph');
  }
  await expect(read('fm', 'orph')).resolves.toContain('from orph');
});
