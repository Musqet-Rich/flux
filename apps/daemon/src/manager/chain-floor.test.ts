import { expect, test } from 'vitest';

import { managerAsksHarness } from '../../test/manager-asks-harness.ts';

// The chain floor through the real control handler (ADR 0042 § 3): `fm` is the field
// marshal and `cap` a captain under it; `mgr` (the harness's) is a plain 0025 manager.
const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
const setup = () => {
  const h = managerAsksHarness();
  h.sessions.create({ ...row, session: 'fm', worktree: '/w/fm', manager: true, chain: true });
  h.sessions.create({ ...row, session: 'cap', worktree: '/w/cap', parent: 'fm', opener: 'fm' });
  return h;
};

test('a chain manager gets no flux_ask: the box refuses it before logging any question', async () => {
  const h = setup();
  await expect(h.handle({ type: 'ask', session: 'fm', question: 'Ship?' })).rejects.toThrow(
    /no flux_ask: put the question in flux_notify with level blocked/u,
  );
  expect(h.emitted.filter((e) => e.type === 'ask')).toEqual([]);
});

test('a captain under a chain manager keeps flux_ask: its question is logged and answerable', async () => {
  const h = setup();
  const { askId, answered } = h.ask('cap', 'Which base?');
  expect(h.emitted.filter((e) => e.type === 'ask')).toHaveLength(1);
  await h.handle({ type: 'session.answer', session: 'fm', target: 'cap', askId, answer: 'main' });
  await expect(answered).resolves.toMatchObject({ answer: 'main' });
});
