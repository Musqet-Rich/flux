import { expect, test } from 'vitest';

import { attentionHarness } from '../../test/attention-harness.ts';
import { createAttention } from './create-attention.ts';

const report = (status: string, needs: string): string =>
  `status: ${status} / needs: ${needs} / next: wait`;

test('with the chain gate closed nothing is written and no summary or frame changes', () => {
  const t = attentionHarness(false);
  t.state('p', 'running');
  t.append('p', 'notify', { level: 'blocked', summary: report('stuck', 'a key') });
  expect(t.attention.live()).toBe(false);
  expect(t.chips()).toEqual({ m: undefined, c: undefined, p: undefined });
  expect(t.summary('p').lastStatus).toBeUndefined();
  expect(t.frames).toEqual([]);
  t.db.exec("UPDATE sessions SET needs_you = 1, last_status = 'old', unread_seq = 3");
  expect(t.chips()).toEqual({ m: undefined, c: undefined, p: undefined });
  expect(t.summary('p').lastStatus).toBeUndefined();
});

test('a flat session needs you on a blocked or an open ask, and an operator turn clears it', () => {
  const t = attentionHarness();
  expect(t.chips()).toEqual({ m: 'idle', c: 'idle', p: 'idle' });
  t.state('p', 'running');
  t.append('p', 'notify', { level: 'blocked', summary: report('stuck on CI', 'a key') });
  t.state('p', 'idle');
  expect(t.summary('p')).toMatchObject({ attention: 'needs_you', lastStatus: 'stuck on CI' });
  t.append('p', 'turn.started', { provenance: ['operator'] });
  t.state('p', 'running');
  expect(t.summary('p').attention).toBe('running');
  t.state('p', 'waiting_user');
  expect(t.summary('p').attention).toBe('needs_you');
  expect(t.frames.at(-1)).toMatchObject({ type: 'session.attention', session: 'p' });
});

test('a routed child goes to its manager: a blocked is with_manager while its entry is open', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.append('c', 'notify', { level: 'blocked', summary: 'no format here' });
  t.state('c', 'waiting_user');
  expect(t.summary('c').attention).toBe('running');
  t.state('c', 'idle');
  const entry = { id: 'e1', manager: 'm', child: 'c', kind: 'blocked', waking: true, text: 'x' };
  t.inbox.add(entry, () => {});
  t.append('c', 'routed', { target: 'm', entryId: 'e1', kind: 'blocked', waking: true });
  expect(t.summary('c').attention).toBe('with_manager');
  t.inbox.escalate('m', 'e1');
  t.append('c', 'escalated', { reason: 'stuck', entryId: 'e1', target: 'm' });
  expect(t.summary('c').attention).toBe('needs_you');
  t.append('c', 'turn.started', { provenance: ['manager:m'] });
  expect(t.summary('c').attention).toBe('idle');
  expect(t.counts()).toEqual({ unparseable: [{ manager: 'm', child: 'c' }] });
});

test('a crash needs a flat session’s operator, shows crashed on a routed one, clears on running', () => {
  const t = attentionHarness();
  t.state('p', 'running');
  t.state('p', 'ended');
  t.state('c', 'running');
  t.state('c', 'ended');
  expect(t.chips()).toMatchObject({ p: 'needs_you', c: 'crashed' });
  t.state('c', 'running');
  expect(t.summary('c').attention).toBe('running');
  t.attention.interrupted('c');
  t.state('c', 'ended');
  expect(t.summary('c').attention).toBe('idle');
});

test('the Director’s done needs you unless it asks for nothing', () => {
  const t = attentionHarness();
  t.append('m', 'notify', { level: 'done', summary: report('work over', 'a merge call') });
  expect(t.summary('m')).toMatchObject({ attention: 'needs_you', lastStatus: 'work over' });
  t.append('m', 'notify', { level: 'done', summary: report('all merged', 'none') });
  expect(t.summary('m')).toMatchObject({ attention: 'idle', lastStatus: 'all merged' });
  t.append('p', 'notify', { level: 'done', summary: 'unparseable but flat' });
  expect(t.summary('p').attention).toBe('idle');
});

test('the unread seq skips audit rows and everything inside a wake row', () => {
  const t = attentionHarness();
  const reply = t.append('m', 'msg.assistant', { text: 'hello' });
  t.append('m', 'turn.started', { provenance: [] });
  t.append('m', 'wake', { entries: [], superseded: [] });
  t.append('m', 'msg.user', { text: 'wake text' });
  t.append('m', 'turn.started', { provenance: ['wake'] });
  t.append('m', 'msg.assistant', { text: 'handled' });
  expect(t.summary('m').unreadSeq).toBe(reply);
  t.append('m', 'turn.started', { provenance: ['wake', 'operator'] });
  const mine = t.append('m', 'msg.assistant', { text: 'for you' });
  t.append('m', 'manager.acted', { actor: 'm', action: 'send', target: 'c', detail: 'go' });
  expect(t.summary('m').unreadSeq).toBe(mine);
});

test('a tree change sends session.parent for the sessions it moved, once', () => {
  const t = attentionHarness();
  t.sessions.clearParent('c');
  t.attention.treeChanged();
  t.attention.treeChanged();
  const trees = t.frames.filter((f) => f.type === 'session.parent');
  expect(trees).toEqual([{ type: 'session.parent', session: 'c' }]);
  // The "was under X" hint goes with the position (§ 15).
  t.sessions.clearParent('c', 'm');
  t.attention.treeChanged();
  expect(t.frames.at(-1)).toEqual({ type: 'session.parent', session: 'c', wasUnder: 'm' });
});

test('an archive or unarchive sends session.parent with the archived flag (ADR 0063 § 13)', () => {
  const t = attentionHarness();
  const trees = () => t.frames.filter((f) => f.type === 'session.parent');
  t.sessions.setArchived('c', true);
  t.attention.treeChanged();
  expect(trees()).toEqual([
    { type: 'session.parent', session: 'c', parent: 'm', tier: 'builder', archived: true },
  ]);
  t.sessions.setArchived('c', false);
  t.attention.treeChanged();
  expect(trees().at(-1)).toEqual({
    type: 'session.parent',
    session: 'c',
    parent: 'm',
    tier: 'builder',
  });
});

test('a digest delivery the manager then acted on is counted once', () => {
  const t = attentionHarness();
  const entry = { id: 'd1', manager: 'm', child: 'c', kind: 'done', waking: false, text: 'x' };
  t.inbox.add(entry, () => {});
  t.inbox.start('m', ['d1'], () => t.append('m', 'wake', { entries: ['d1'], superseded: [] }));
  t.state('m', 'running');
  const acted = { actor: 'm', action: 'read', target: 'c', detail: 'read' } as const;
  t.append('c', 'manager.acted', acted);
  t.append('c', 'manager.acted', acted);
  t.state('m', 'idle');
  expect(t.counts()).toEqual({ digest_acted: [{ manager: 'm', child: 'c' }] });
});

test('a stop tapped between turns never hides the next turn’s crash', () => {
  const t = attentionHarness();
  t.state('p', 'running');
  t.state('p', 'idle');
  t.attention.interrupted('p');
  t.state('p', 'running');
  t.state('p', 'ended');
  expect(t.summary('p').attention).toBe('needs_you');
});

test('an escalated ask stops needing the operator once answered', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.state('c', 'waiting_user');
  t.append('c', 'escalated', { reason: 'stuck' });
  expect(t.summary('c').attention).toBe('needs_you');
  t.state('c', 'running');
  expect(t.summary('c').attention).toBe('running');
});

test('leaving a crash clears only the needs you the crash set', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.append('c', 'escalated', { reason: 'stuck' });
  t.state('c', 'ended');
  t.state('c', 'running');
  expect(t.summary('c').attention).toBe('needs_you');
  t.state('p', 'running');
  t.state('p', 'ended');
  t.state('p', 'running');
  expect(t.summary('p').attention).toBe('running');
});

test('a wake that rides along a running turn leaves that turn unread', () => {
  const t = attentionHarness();
  t.append('m', 'turn.started', { provenance: ['operator'] });
  t.state('m', 'running');
  t.append('m', 'wake', { entries: [], superseded: [] });
  const reply = t.append('m', 'msg.assistant', { text: 'for you' });
  expect(t.summary('m').unreadSeq).toBe(reply);
});

test('a new session gets session.parent only when it has a parent', () => {
  const t = attentionHarness();
  const created = { repo: '/repos/app', worktree: '/w', branch: 'b', base: 'abc' } as const;
  const row = { ...created, title: 't', harness: 'claude' } as const;
  t.sessions.create({ ...row, session: 'n', parent: 'm' });
  t.sessions.create({ ...row, session: 'q' });
  t.append('q', 'session.created', { ...created, harness: 'claude' });
  t.append('n', 'session.created', { ...created, harness: 'claude' });
  const trees = t.frames.filter((f) => f.type === 'session.parent');
  expect(trees).toEqual([{ type: 'session.parent', session: 'n', parent: 'm' }]);
});

test('only reports count as unparseable: a plain info is a progress note', () => {
  const t = attentionHarness();
  t.append('c', 'notify', { level: 'info', summary: 'halfway there' });
  t.append('c', 'notify', { level: 'info', summary: 'needs: a key, soon' });
  t.append('c', 'notify', { level: 'info', summary: 'status: half / next: tests' });
  t.append('c', 'notify', { level: 'info', summary: report('fine', 'none') });
  const twice = [
    { manager: 'm', child: 'c' },
    { manager: 'm', child: 'c' },
  ];
  expect(t.counts()).toEqual({ unparseable: twice });
});

test('a digest that rode along a running turn is done with that turn', () => {
  const t = attentionHarness();
  const entry = { id: 'd1', manager: 'm', child: 'c', kind: 'done', waking: false, text: 'x' };
  t.inbox.add(entry, () => {});
  t.state('m', 'running');
  t.inbox.start('m', ['d1'], () => t.append('m', 'wake', { entries: ['d1'], superseded: [] }));
  t.state('m', 'idle');
  t.state('m', 'running');
  t.append('c', 'manager.acted', { actor: 'm', action: 'read', target: 'c', detail: 'read' });
  expect(t.counts()).toEqual({});
});

test('answering an ask clears only what its escalation set', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.append('c', 'escalated', { reason: 'rate_limited' });
  t.state('c', 'waiting_user');
  t.append('c', 'escalated', { reason: 'stuck' });
  t.state('c', 'running');
  expect(t.summary('c').attention).toBe('needs_you');
});

test('a report after a crash keeps needs you when the crash is left', () => {
  const t = attentionHarness();
  t.state('m', 'running');
  t.state('m', 'ended');
  t.append('m', 'notify', { level: 'done', summary: report('over', 'a merge call') });
  t.state('m', 'running');
  expect(t.summary('m').attention).toBe('needs_you');
});

const needsYouColumn = (t: ReturnType<typeof attentionHarness>, session: string): unknown =>
  t.db.prepare('SELECT needs_you FROM sessions WHERE session = ?').get(session)?.['needs_you'];

test('an escalation during an ask is stored as the ask’s and cleared by the answer', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.state('c', 'waiting_user');
  t.append('c', 'escalated', { reason: 'stuck' });
  expect(needsYouColumn(t, 'c')).toBe(2);
  t.state('c', 'running');
  expect(needsYouColumn(t, 'c')).toBe(0);
});

test('an ask that ends in a crash hands needs you to the crash', () => {
  const t = attentionHarness();
  t.state('p', 'running');
  t.state('p', 'waiting_user');
  t.append('p', 'escalated', { reason: 'stuck' });
  t.state('p', 'ended');
  expect(needsYouColumn(t, 'p')).toBe(1);
  expect(t.summary('p').attention).toBe('needs_you');
  t.state('p', 'running');
  expect(t.summary('p').attention).toBe('running');
});

test('after a restart an escalated ask’s needs you is gone', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.state('c', 'waiting_user');
  t.append('c', 'escalated', { reason: 'stuck' });
  const restarted = createAttention({ db: t.db, sessions: t.sessions });
  restarted.connect({ emitEphemeral: () => {}, chainGate: true });
  expect(needsYouColumn(t, 'c')).toBe(0);
});

test('digest riding along with the operator’s message is not counted', () => {
  const t = attentionHarness();
  const entry = { id: 'd1', manager: 'm', child: 'c', kind: 'done', waking: false, text: 'x' };
  t.inbox.add(entry, () => {});
  const wake = { entries: ['d1'], superseded: [], operator: true };
  t.inbox.start('m', ['d1'], () => t.append('m', 'wake', wake));
  t.state('m', 'running');
  t.append('c', 'manager.acted', { actor: 'm', action: 'read', target: 'c', detail: 'read' });
  t.state('m', 'idle');
  expect(t.counts()).toEqual({});
});

test('a manager whose breaker is tripped shows paused', () => {
  const t = attentionHarness();
  t.state('m', 'idle');
  t.db
    .prepare("UPDATE sessions SET breaker = '2026-12-05T10:00:00.000Z' WHERE session = 'm'")
    .run();
  expect(t.summary('m').attention).toBe('paused');
});

test('the operator writing mid-turn clears needs you, but not an open escalated ask (ADR 0057)', () => {
  const t = attentionHarness();
  t.state('p', 'running');
  t.append('p', 'notify', { level: 'blocked', summary: report('stuck', 'a key') });
  const before = t.frames.length;
  t.attention.operatorWrote('p');
  t.state('p', 'idle');
  expect(t.summary('p').attention).toBe('idle');
  expect(t.frames.slice(before, before + 1)).toEqual([
    expect.objectContaining({ type: 'session.attention', session: 'p' }),
  ]);
  t.state('c', 'running');
  t.state('c', 'waiting_user');
  t.append('c', 'escalated', { reason: 'stuck' });
  t.attention.operatorWrote('c');
  t.attention.operatorWrote('unknown');
  expect(t.summary('c').attention).toBe('needs_you');
});

test('the Director’s info with needs: none clears its needs you; other infos do not', () => {
  const t = attentionHarness();
  t.append('m', 'notify', { level: 'done', summary: report('work over', 'a merge call') });
  t.append('m', 'notify', { level: 'info', summary: report('still deciding', 'the call') });
  t.append('m', 'notify', { level: 'info', summary: 'a plain note' });
  expect(t.summary('m').attention).toBe('needs_you');
  t.append('m', 'notify', { level: 'info', summary: report('handled it', 'none') });
  expect(t.summary('m').attention).toBe('idle');
  t.state('p', 'running');
  t.append('p', 'notify', { level: 'blocked', summary: report('stuck', 'a key') });
  t.append('p', 'notify', { level: 'info', summary: report('waiting', 'none') });
  t.state('p', 'idle');
  expect(t.summary('p').attention).toBe('needs_you');
});

// Friction 5(iii): the chip frame the write sends carries the unread seq the turn kept in memory.
test("the operator write's frame carries the turn's latest unread seq", () => {
  const t = attentionHarness();
  t.state('p', 'running');
  t.append('p', 'notify', { level: 'blocked', summary: report('stuck', 'a key') });
  const said = t.append('p', 'msg.assistant', { text: 'still here' });
  const before = t.frames.length;
  t.attention.operatorWrote('p');
  expect(t.frames.slice(before)).toEqual([
    expect.objectContaining({ type: 'session.attention', session: 'p', unreadSeq: said }),
  ]);
});

test('with the chain gate closed an operator write changes nothing', () => {
  const t = attentionHarness(false);
  t.db.exec("UPDATE sessions SET needs_you = 1 WHERE session = 'p'");
  t.attention.operatorWrote('p');
  expect(t.db.prepare("SELECT needs_you FROM sessions WHERE session = 'p'").get()).toEqual({
    needs_you: 1,
  });
});

// ADR 0063 § 7: a session subscribed to a PR (a `pr_watch` row) shows below running and above
// idle, with the number of the PR it subscribed to last.
const subscribe = (t: ReturnType<typeof attentionHarness>, number: number): void => {
  t.db
    .prepare(
      "INSERT INTO pr_watch (session, pr, repo, number, baseline) VALUES ('c', ?, 'o/r', ?, '{}')",
    )
    .run(`o/r#${number}`, number);
};

test('a session idle with a PR subscription shows waiting_on_pr, the last one its PR', () => {
  const t = attentionHarness();
  t.state('c', 'idle');
  subscribe(t, 9);
  subscribe(t, 8);
  t.attention.treeChanged();
  expect(t.summary('c')).toMatchObject({ attention: 'waiting_on_pr', prWait: 8 });
  expect(t.frames).toContainEqual(
    expect.objectContaining({ session: 'c', attention: 'waiting_on_pr', prWait: 8 }),
  );
  t.state('c', 'running');
  expect(t.summary('c')).toMatchObject({ attention: 'running', prWait: 8 });
  t.state('c', 'idle');
  t.db.exec("DELETE FROM pr_watch WHERE session = 'c'");
  t.attention.treeChanged();
  expect(t.summary('c').attention).toBe('idle');
  expect(t.summary('c')).not.toHaveProperty('prWait');
  // The idle row's frame after the wait, with no PR on it.
  expect(t.frames).toContainEqual({
    type: 'session.attention',
    session: 'c',
    attention: 'idle',
    unreadSeq: 3,
  });
});

// ADR 0063 § 4: a routed child's flux_report sets its row's line from its status as it is, and
// its typed kind moves the chip as a notify at that level would.
test("a child's flux_report is its row's line, and a blocked one is with its manager", () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.append('c', 'report', {
    kind: 'blocked',
    status: 'needs: a key',
    needs: 'manager',
    next: '',
  });
  t.state('c', 'idle');
  expect(t.summary('c')).toMatchObject({ lastStatus: 'needs: a key' });
  expect(t.summary('c').attention).not.toBe('needs_you');
});

// A session with no parent has no flux_report, so its row says what it last wrote (§ 17).
test('a session with no parent shows its latest reply, once the turn ends', () => {
  const t = attentionHarness();
  t.append('p', 'notify', { level: 'info', summary: report('an old line', 'none') });
  for (const session of ['m', 'p']) {
    t.state(session, 'running');
    t.append(session, 'msg.assistant', { text: 'Looking.' });
    t.append(session, 'msg.assistant', { text: '## Status\n\n**Both** PRs merged.' });
    t.append(session, 'msg.assistant', { text: '  ' });
    t.append(session, 'msg.assistant', { text: 'a subagent’s words' }, 'task-1');
    t.state(session, 'idle');
    expect(t.summary(session).lastStatus).toBe('Both PRs merged.');
    expect(t.frames.at(-1)).toMatchObject({ session, lastStatus: 'Both PRs merged.' });
  }
});

test('a session with a parent keeps its report’s line whatever it writes after', () => {
  const t = attentionHarness();
  t.state('c', 'running');
  t.append('c', 'report', { kind: 'done', status: 'PR open', needs: 'none', next: '' });
  t.append('c', 'msg.assistant', { text: 'Finished.' });
  t.state('c', 'idle');
  expect(t.summary('c').lastStatus).toBe('PR open');
});

test('an operator write mid-turn sends the reply held in memory', () => {
  const t = attentionHarness();
  t.append('p', 'notify', { level: 'blocked', summary: report('stuck', 'a key') });
  t.state('p', 'running');
  t.append('p', 'msg.assistant', { text: 'Still stuck.' });
  t.attention.operatorWrote('p');
  expect(t.frames.at(-1)).toMatchObject({ session: 'p', lastStatus: 'Still stuck.' });
});

test('a session given a parent keeps its last line until it reports', () => {
  const t = attentionHarness();
  t.append('p', 'msg.assistant', { text: 'On my own.' });
  t.db.exec("UPDATE sessions SET parent = 'm' WHERE session = 'p'");
  t.append('p', 'msg.assistant', { text: 'Working.' });
  t.state('p', 'idle');
  expect(t.summary('p').lastStatus).toBe('On my own.');
  t.append('p', 'report', { kind: 'done', status: 'PR open', needs: 'none', next: '' });
  expect(t.summary('p').lastStatus).toBe('PR open');
});
