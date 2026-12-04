import { expect, test } from 'vitest';

import { attentionHarness } from '../../test/attention-harness.ts';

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

test('the field marshal’s done needs you unless it asks for nothing', () => {
  const t = attentionHarness();
  t.append('m', 'notify', { level: 'done', summary: report('campaign over', 'a merge call') });
  expect(t.summary('m')).toMatchObject({ attention: 'needs_you', lastStatus: 'campaign over' });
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
