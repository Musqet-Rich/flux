import { expect, test } from 'vitest';

import { managerAsksHarness } from '../../test/manager-asks-harness.ts';

// The chain floor through the real control handler (ADR 0042 §§ 3, 6, 8): `fm` is the field
// marshal and `cap` a captain under it; `mgr` (the harness's) is a plain 0025 manager.
const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
// `gen` is a general under `fm`, with nothing under it.
const setup = (holds = false) => {
  const h = managerAsksHarness({ holds });
  h.sessions.create({ ...row, session: 'fm', worktree: '/w/fm', manager: true, chain: true });
  h.sessions.create({ ...row, session: 'cap', worktree: '/w/cap', parent: 'fm', opener: 'fm' });
  h.sessions.create({
    ...row,
    session: 'gen',
    worktree: '/w/gen',
    manager: true,
    chain: true,
    parent: 'fm',
  });
  return h;
};

const read = (h: ReturnType<typeof setup>, session: string, target: string) =>
  h.handle({ type: 'session.read', session, target });

test('a chain manager gets no flux_ask: the box refuses it before logging any question', async () => {
  const h = setup();
  await expect(h.handle({ type: 'ask', session: 'fm', question: 'Ship?' })).rejects.toThrow(
    /no flux_ask: put the question in your reply, then end the turn with flux_notify level blocked/u,
  );
  expect(h.emitted.filter((e) => e.type === 'ask')).toEqual([]);
});

test('a chain send records its sender; a plain manager’s records nothing', async () => {
  const h = setup();
  await h.handle({
    type: 'session.send',
    session: 'fm',
    target: 'cap',
    text: 'go',
  });
  expect(h.reports.sendOf('cap', 1)).toEqual({ manager: 'fm' });
  await h.handle({
    type: 'session.send',
    session: 'mgr',
    target: 'kid',
    text: 'go',
  });
  expect(h.reports.sendOf('kid', 1)).toBeUndefined();
  expect(h.sends).toEqual(['cap: go', 'kid: go']);
});

test('a broadcast records its sender on every copy', async () => {
  const h = setup();
  await h.handle({
    type: 'session.broadcast',
    session: 'fm',
    text: 'status?',
    targets: ['cap', 'own'],
  });
  expect([h.reports.sendOf('cap', 1), h.reports.sendOf('own', 1)]).toEqual([
    { manager: 'fm' },
    { manager: 'fm' },
  ]);
});

test('a captain under a chain manager keeps flux_ask: its question is logged and answerable', async () => {
  const h = setup();
  const { askId, answered } = h.ask('cap', 'Which base?');
  expect(h.emitted.filter((e) => e.type === 'ask')).toHaveLength(1);
  await h.handle({ type: 'session.answer', session: 'fm', target: 'cap', askId, answer: 'main' });
  await expect(answered).resolves.toMatchObject({ answer: 'main' });
});

test('a read outside a general’s reach is refused; the field marshal reads its general', async () => {
  const h = setup();
  await expect(read(h, 'gen', 'cap')).rejects.toThrow(/outside your reach/u);
  await expect(read(h, 'fm', 'gen')).resolves.toMatchObject({ count: 0 });
});

test('a send held while its target compacts still records its sender row', async () => {
  const h = setup(true);
  await expect(
    h.handle({
      type: 'session.send',
      session: 'fm',
      target: 'cap',
      text: 'go',
    }),
  ).resolves.toMatchObject({ deferred: 'context' });
  expect(h.reports.sendOf('cap', 1)).toEqual({ manager: 'fm' });
});
