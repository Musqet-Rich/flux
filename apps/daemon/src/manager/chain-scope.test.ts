import { expect, test } from 'vitest';

import { managerAsksHarness } from '../../test/manager-asks-harness.ts';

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

const listed = async (h: ReturnType<typeof setup>, session: string): Promise<string[]> => {
  const result = (await h.handle({ type: 'sessions.list', session })) as {
    sessions: { session: string }[];
  };
  return result.sessions.map((s) => s.session).toSorted();
};

const acted = (h: ReturnType<typeof setup>): number =>
  h.emitted.filter((e) => e.type === 'manager.acted').length;

test('a general lists only its subtree; the field marshal and a plain manager list everything', async () => {
  const h = setup();
  expect(await listed(h, 'gen')).toEqual(['cap']);
  const all = ['cap', 'fm', 'gen', 'kid', 'mgr', 'old', 'orph', 'other', 'own'];
  expect(await listed(h, 'fm')).toEqual(all);
  expect(await listed(h, 'mgr')).toEqual(all);
});

test('a general may not read, send to, close or answer outside its subtree', async () => {
  const h = setup();
  const outside = /outside your reach: you may \w+ only your subtree$/u;
  await expect(h.handle({ type: 'session.read', session: 'gen', target: 'own' })).rejects.toThrow(
    outside,
  );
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
