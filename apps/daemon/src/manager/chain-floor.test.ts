import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { managerAsksHarness } from '../../test/manager-asks-harness.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { openTarget } from './open-target.ts';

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

const brief = (h: ReturnType<typeof setup>, session: string, target: string) =>
  h.handle({ type: 'session.read', session, target, brief: true });

test('a chain manager gets no flux_ask: the box refuses it before logging any question', async () => {
  const h = setup();
  await expect(h.handle({ type: 'ask', session: 'fm', question: 'Ship?' })).rejects.toThrow(
    /no flux_ask: put the question in your reply, then end the turn with flux_notify level blocked/u,
  );
  expect(h.emitted.filter((e) => e.type === 'ask')).toEqual([]);
});

test('a chain send records its report mode, else the child’s default, else each', async () => {
  const h = setup();
  await h.handle({
    type: 'session.send',
    session: 'fm',
    target: 'cap',
    text: 'go',
    report: 'batch',
  });
  expect(h.reports.sendOf('cap', 1)).toEqual({ manager: 'fm', report: 'batch' });
  await h.handle({ type: 'session.send', session: 'fm', target: 'own', text: 'go' });
  expect(h.reports.sendOf('own', 1)).toEqual({ manager: 'fm', report: 'each' });
  h.reports.setDefault('fm', 'own', 'batch');
  await h.handle({ type: 'session.send', session: 'fm', target: 'own', text: 'again' });
  expect(h.reports.sendOf('own', 1)).toEqual({ manager: 'fm', report: 'batch' });
});

test('a plain manager’s send records nothing, and naming report is refused', async () => {
  const h = setup();
  await h.handle({ type: 'session.send', session: 'mgr', target: 'kid', text: 'go' });
  expect(h.reports.sendOf('kid', 1)).toBeUndefined();
  await expect(
    h.handle({ type: 'session.send', session: 'mgr', target: 'kid', text: 'go', report: 'each' }),
  ).rejects.toThrow(/report is only for chain managers/u);
  expect(h.sends).toEqual(['kid: go']);
});

test('a broadcast’s report applies to every copy', async () => {
  const h = setup();
  await h.handle({
    type: 'session.broadcast',
    session: 'fm',
    text: 'status?',
    targets: ['cap', 'own'],
    report: 'batch',
  });
  expect([h.reports.sendOf('cap', 1), h.reports.sendOf('own', 1)]).toEqual([
    { manager: 'fm', report: 'batch' },
    { manager: 'fm', report: 'batch' },
  ]);
});

test('a brief read returns the state and the last report only, cut at 600 characters', async () => {
  const h = setup();
  const read = async (): Promise<string> => {
    const result = (await h.handle({
      type: 'session.read',
      session: 'fm',
      target: 'cap',
      brief: true,
    })) as { digest: string };
    return result.digest;
  };
  await expect(read()).resolves.toBe('cap is idle; no report yet');
  h.log.append('cap', { type: 'notify', payload: { level: 'info', summary: 'early' } });
  const summary = `status: done\nneeds: none / next: ${'x'.repeat(700)}`;
  const { seq } = h.log.append('cap', { type: 'notify', payload: { level: 'done', summary } });
  const digest = await read();
  expect(digest).toMatch(
    new RegExp(`^cap is idle; last report \\(done, seq ${String(seq)}\\): status: done needs`, 'u'),
  );
  expect(digest).toMatch(/x… \(\d+ more characters\)$/u);
  expect(digest.length).toBeLessThanOrEqual(600);
  expect(digest).not.toContain('early');
});

// The open verb alone, with the create op faked: it returns the child it made.
const opener = (h: ReturnType<typeof setup>, caller: string) => {
  const options = {
    sessions: h.sessions,
    reports: h.reports,
    chainOpen: () => true,
    getAgents: () => [],
    openSession: () =>
      Promise.resolve({ session: 'new', title: 'n', repo: '/r' } as SessionSummary),
  } as unknown as ManagerControlOptions;
  const request = { type: 'session.open', session: caller, repo: '/r', branch: 'b' } as const;
  return (report?: 'each' | 'batch') =>
    openTarget(
      options,
      { ...request, harness: 'claude', ...(report === undefined ? {} : { report }) },
      () => {},
    );
};

test('a chain open sets the child’s default report; a plain manager may not name one', async () => {
  const h = setup();
  await opener(h, 'fm')('batch');
  expect(h.reports.defaultOf('fm', 'new')).toBe('batch');
  // The default is the opener's: another manager sending to the child does not inherit it.
  expect(h.reports.defaultOf('gen', 'new')).toBeUndefined();
  await expect(opener(h, 'mgr')('batch')).rejects.toThrow(/only for chain managers/u);
});

test('a captain under a chain manager keeps flux_ask: its question is logged and answerable', async () => {
  const h = setup();
  const { askId, answered } = h.ask('cap', 'Which base?');
  expect(h.emitted.filter((e) => e.type === 'ask')).toHaveLength(1);
  await h.handle({ type: 'session.answer', session: 'fm', target: 'cap', askId, answer: 'main' });
  await expect(answered).resolves.toMatchObject({ answer: 'main' });
});

test('brief is refused for a plain manager and outside a general’s reach', async () => {
  const h = setup();
  await expect(brief(h, 'mgr', 'kid')).rejects.toThrow(/brief is only for chain managers/u);
  await expect(brief(h, 'gen', 'cap')).rejects.toThrow(/outside your reach/u);
  await expect(brief(h, 'fm', 'gen')).resolves.toMatchObject({
    digest: 'gen is idle; no report yet',
    count: 0,
  });
});

test('a send held while its target compacts still records its report row', async () => {
  const h = setup(true);
  await expect(
    h.handle({ type: 'session.send', session: 'fm', target: 'cap', text: 'go', report: 'batch' }),
  ).resolves.toMatchObject({ deferred: 'context' });
  expect(h.reports.sendOf('cap', 1)).toEqual({ manager: 'fm', report: 'batch' });
});

test('a plain manager’s broadcast naming report is refused once, before any copy is sent', async () => {
  const h = setup();
  await expect(
    h.handle({
      type: 'session.broadcast',
      session: 'mgr',
      text: 'go',
      targets: ['kid', 'own'],
      report: 'batch',
    }),
  ).rejects.toThrow(/report is only for chain managers/u);
  expect(h.sends).toEqual([]);
});

// A brief of a report that is all four-byte emoji after `lead`.
const emojiBrief = async (lead: string): Promise<string> => {
  const h = setup();
  const summary = `${lead}${'🚀'.repeat(400)}`;
  h.log.append('cap', { type: 'notify', payload: { level: 'info', summary } });
  return ((await brief(h, 'fm', 'cap')) as { digest: string }).digest;
};

test('a brief cut never splits a surrogate pair', async () => {
  // One of the two lands its cut between the halves of a pair, whatever the prefix's length.
  const digests = [await emojiBrief(''), await emojiBrief('x')];
  expect(digests.map((d) => d.isWellFormed())).toEqual([true, true]);
  expect(Math.max(...digests.map((d) => d.length))).toBeLessThanOrEqual(600);
});

test('with the chain gate shut, even a chain session may not name report or brief', async () => {
  const h = managerAsksHarness({ gate: false });
  h.sessions.create({ ...row, session: 'fm', worktree: '/w/fm', manager: true, chain: true });
  await expect(
    h.handle({ type: 'session.send', session: 'fm', target: 'own', text: 'go', report: 'each' }),
  ).rejects.toThrow(/report is only for chain managers/u);
  await expect(brief(h, 'fm', 'own')).rejects.toThrow(/brief is only for chain managers/u);
});
