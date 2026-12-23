import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { nudgeHarness } from '../test/nudge-harness.ts';
import { nudgeTexts } from './nudge-texts.ts';

// ADR 0042 § 20, end to end through the real supervisor, Claude adapter and spawn, against the
// fake agent replaying real captures: a `/compact` turn and its post-compaction reading
// (compact-manual.jsonl), and a `/compact` with nothing to compact (compact-no-op.jsonl).

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const states = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'session.state' ? [e.payload.state] : [],
  );

const ofType = (emitted: FluxEvent[], type: string): FluxEvent[] =>
  emitted.filter((e) => e.type === type);

const provenance = (emitted: FluxEvent[]): (string[] | undefined)[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance] : [],
  );

// `interruptGraceMs`: how long an interrupt of a turn the fake hangs before its first line waits.
const setup = async (name: string, env: NodeJS.ProcessEnv = {}, interruptGraceMs?: number) => {
  const times = interruptGraceMs === undefined ? {} : { interruptGraceMs };
  const h = await nudgeHarness(name, env, undefined, times);
  const idles = (): number => states(h.emitted).filter((s) => s === 'idle').length;
  return { ...h, idles };
};

const lineOf = (path: string, n: number) => ({
  path,
  rev: 'worktree',
  range: { startLine: n, endLine: n },
});

test('an operator write over a threshold waits for a notes turn and a compaction, then goes', async () => {
  const h = await setup('compact-manual');
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], 'operator');
  await until(() => h.idles() === 1);
  expect(h.sessions.context('s1')).toMatchObject({ tokens: 19_535, level: 'high', nudged: 'ok' });
  const seq = await h.supervisor.send('carry on', [], [], null, [], 'operator');
  expect(h.supervisor.holds(seq)).toBe(true);
  expect(h.supervisor.holdsOperator()).toBe(true);
  expect(h.log.read('s1', seq - 1, 1).events[0]?.payload).toEqual({
    text: 'carry on',
    deferred: true,
    from: 'operator',
  });
  await until(() => h.idles() === 2);
  // The notes turn, the daemon's own compaction (the notes were not written, so the focus says
  // so), then the held write: one idle for the whole exchange.
  expect(h.sent()).toEqual([
    'Reply with the single word ok.',
    nudgeTexts.nudge(19_535),
    `/compact ${nudgeTexts.staleFocus}`,
    'carry on',
  ]);
  expect(states(h.emitted)).toEqual(['running', 'idle', 'running', 'idle']);
  expect(h.supervisor.holds(seq)).toBe(false);
  expect(h.held.sequence('s1')).toBeNull();
  // The first reading after the compaction, less the held write's own input, is the baseline.
  expect(h.sessions.context('s1')).toMatchObject({
    tokens: 19_535,
    held: null,
    nudged: 'high',
    baseline: 19_535 - nudgeTexts.estimate('carry on', []),
    rearm: { notified: true, nudged: true },
  });
  expect(h.sessions.context('s1').compactedAt).not.toBeNull();
  // Only the nudge turn and the compact turn are skipped by a read; the held write's own row and
  // its reply are not.
  const [nudge, compact] = ofType(h.emitted, 'msg.user').filter((e) => e.seq > seq);
  const ended = ofType(h.emitted, 'turn.ended').filter((e) => e.seq > seq);
  expect(h.held.skips('s1')).toEqual([
    [nudge?.seq, ended[0]?.seq],
    [compact?.seq, ended[1]?.seq],
  ]);
  // The first reading's rise is offered to the router; the compaction that followed adds nothing.
  expect(h.routed).toEqual([['s1', 'high', 19_535, false]]);
  const exclude = await readFile(join(h.worktree, '.git', 'info', 'exclude'), 'utf8');
  expect(exclude.split('\n')).toContain('/.flux/');
  await h.supervisor.close();
});

test('a turn the session started itself ends over a threshold, so the sequence runs at once', async () => {
  const h = await setup('compact-manual', { FLUX_FAKE_SELF_TURNS: '1' });
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await until(() => h.idles() === 2);
  // The operator's own turn is not checked; the background turn after it is. Nothing was held, so
  // the session is told to resume (#135), and the operator hears one idle once that turn ends.
  expect(h.sent()).toEqual([
    'go',
    nudgeTexts.nudge(19_996),
    `/compact ${nudgeTexts.staleFocus}`,
    nudgeTexts.resume,
  ]);
  expect(states(h.emitted)).toEqual(['running', 'idle', 'running', 'idle']);
  // The resume turn makes its own reading (the fake replays the capture's), which replaces the
  // compaction boundary's figure.
  expect(h.sessions.context('s1')).toMatchObject({ nudged: 'high', tokens: 19_996, held: null });
  await h.supervisor.close();
});

test("a compaction that does nothing fails: a manager's held write still goes, and the router hears", async () => {
  const h = await setup('compact-no-op');
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await until(() => h.idles() === 1);
  const seq = await h.supervisor.send('carry on', [], [], null, [], { manager: 'm1' });
  expect(h.supervisor.holdsOperator()).toBe(false);
  await until(() => h.idles() === 2);
  expect(h.sent().at(-1)).toBe('carry on');
  // Nothing is pushed (ADR 0060 § 1): a routed session's manager would get a waking entry.
  expect(h.routed).toEqual([
    ['s1', 'high', 19_645, false],
    ['s1', 'high', 19_645, true],
  ]);
  // Growth of 50k from where it failed nudges again, once.
  expect(h.sessions.context('s1')).toMatchObject({
    nudged: 'high',
    baseline: 19_645,
    notified: 'high',
  });
  expect(h.supervisor.holds(seq)).toBe(false);
  await h.supervisor.close();
});

test('a held write is delivered with the words of its comments, each by its own code', async () => {
  const h = await setup('compact-manual');
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await until(() => h.idles() === 1);
  await writeFile(join(h.worktree, 'two.txt'), 'one\ntwo\n');
  const comments = [
    h.comments.add('s1', lineOf('two.txt', 2), 'second line first'),
    h.comments.add('s1', lineOf('two.txt', 1), 'then this'),
  ];
  const ids = comments.map((c) => c.commentId);
  const seq = await h.supervisor.send('carry on', comments, ids, null, [], 'operator');
  expect(h.supervisor.holds(seq)).toBe(true);
  await until(() => h.idles() === 2);
  expect(h.sent().at(-1)).toBe(
    [
      'carry on',
      'My comment on two.txt:2-2:',
      '> second line first',
      '```two.txt:2-2\ntwo\n```',
      'My comment on two.txt:1-1:',
      '> then this',
      '```two.txt:1-1\none\n```',
    ].join('\n\n'),
  );
  await h.supervisor.close();
});

test("with the operator's write held, a failed compaction pushes nothing and goes to the router", async () => {
  const h = await setup('compact-no-op');
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await until(() => h.idles() === 1);
  await h.supervisor.send('carry on', [], [], null, [], 'operator');
  await until(() => h.idles() === 2);
  expect(h.routed).toEqual([
    ['s1', 'high', 19_645, false],
    ['s1', 'high', 19_645, true],
  ]);
  await h.supervisor.close();
});

test('an interrupt drops the held writes, takes back their comments and skips the next nudge', async () => {
  const h = await setup('compact-manual', { FLUX_FAKE_HANG_PREFIX: 'Flux:' }, 50);
  await h.supervisor.send('go', [], [], null, [], 'operator');
  await until(() => h.idles() === 1);
  const ref = { path: 'notes.txt', rev: 'worktree' };
  const { commentId } = h.comments.add('s1', ref, 'tidy this');
  const comments = h.comments.get('s1', [commentId]);
  const seq = await h.supervisor.send('carry on', comments, [commentId], null, [], 'operator');
  h.comments.markSent([commentId], seq);
  await until(() => h.sent().length === 2);
  // The notes turn: the agent may not report or push.
  expect(h.supervisor.refusal('report')).toBe(nudgeTexts.notNow);
  expect(h.supervisor.refusal('push')).toBe(nudgeTexts.notNow);
  h.supervisor.interrupt();
  await until(() => states(h.emitted).at(-1) === 'ended');
  const dropped = ofType(h.emitted, 'write.dropped');
  expect(dropped.map((e) => e.payload)).toEqual([{ seq, by: 'operator', reason: 'interrupt' }]);
  expect(h.comments.pending('s1').map((c) => c.commentId)).toEqual([commentId]);
  expect(h.held.held('s1')).toEqual([]);
  expect(h.held.skipNudge('s1')).toBe(true);
  expect(h.supervisor.refusal('report')).toBeNull();
  // "Send my message now, compact later": the operator's next send goes straight through, once,
  // here the dropped write resent from its draft, with the comment that went back to pending.
  const pending = h.comments.pending('s1');
  const ids = pending.map((c) => c.commentId);
  const again = await h.supervisor.send('carry on', pending, ids, null, [], 'operator', seq);
  expect(h.log.read('s1', again - 1, 1).events[0]?.payload).toEqual({
    text: 'carry on',
    refs: [ref],
    commentIds: [commentId],
    draftOf: seq,
    from: 'operator',
  });
  expect(h.held.skipNudge('s1')).toBe(false);
  await until(() => h.sent().length === 3);
  expect(h.sent()).toEqual([
    'go',
    nudgeTexts.nudge(19_535),
    expect.stringMatching(
      /^carry on\n\nMy comment on notes\.txt:\n\n> tidy this\n\n```notes\.txt\n/u,
    ),
  ]);
  await h.supervisor.close();
});

// ADR 0063 § 6 end to end: the warning reaches the agent in the turn that crossed the threshold,
// the compaction follows that turn's end with no notes turn of the daemon's own, and the resume
// turn after it is for the manager the warned turn was for.
test("a manager's turn over the threshold is warned, compacted at its end, then resumed", async () => {
  const limits = { stepMs: 600_000, commandMs: 30_000, warns: true };
  const h = await nudgeHarness('compact-manual', {}, undefined, { limits });
  await h.supervisor.send('Reply with the single word ok.', [], [], null, [], {
    manager: 'm1',
  });
  await until(() => h.sent().includes(nudgeTexts.resume));
  await until(() => h.supervisor.state() === 'idle');
  const sent = h.sent();
  expect(sent[0]).toBe('Reply with the single word ok.');
  expect(sent[1]).toBe(nudgeTexts.warning(19_535));
  expect(sent.slice(2)).toEqual([`/compact ${nudgeTexts.staleFocus}`, nudgeTexts.resume]);
  // The capture's reading is its turn's last, so the warning missed that turn and ran as one of
  // its own, the daemon's (`self`, so the gate passes it); then the compaction, then the resume
  // turn, the manager's again.
  expect(provenance(h.emitted)).toEqual([
    ['manager:m1'],
    ['self'],
    ['self'],
    ['manager:m1', 'self'],
  ]);
  expect(states(h.emitted)).toEqual(['running', 'idle', 'running', 'idle']);
  await h.supervisor.close();
});
