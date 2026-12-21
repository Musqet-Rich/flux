import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { describeEvent } from './describe-event.ts';

// Typed by event, so each payload here is one the daemon can emit (packages/protocol).
const ev = <T extends EventType>(type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq: 1,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});
const foreign = (type: string, payload: unknown): FluxEvent => ({
  ...ev('raw', { agent: 'x', data: null }),
  type,
  payload,
});

test('messages and tools keep their text, detail and tone', () => {
  expect(describeEvent(ev('msg.user', { text: 'hi', replyTo: 3 }))).toEqual({
    kind: 'user',
    text: 'hi',
    detail: undefined,
    tone: null,
    replyTo: 3,
  });
  expect(describeEvent(ev('msg.assistant', { text: 'yo' }))).toMatchObject({
    kind: 'assistant',
    text: 'yo',
  });
  const start = { toolId: 't1', name: 'Bash', input: { c: 'ls' }, summary: 'Bash: ls' };
  expect(describeEvent(ev('tool.start', start))).toEqual({
    kind: 'tool',
    text: 'Bash: ls',
    detail: { c: 'ls' },
    tone: null,
  });
  const end = { toolId: 't1', ok: false, summary: 'Bash ok', output: 'x' };
  expect(describeEvent(ev('tool.end', end))).toEqual({
    kind: 'tool',
    text: 'Bash ok',
    detail: 'x',
    tone: 'error',
  });
});

// ADR 0061 § 1: whether a notify rang the phone. An urgent one did, `push: true` did on any level,
// `notPushed` asked and did not, and a notify that asked nothing carries no mark at all.
const notifyView = (payload: Record<string, unknown>) =>
  describeEvent(ev('notify', { level: 'info', summary: 'x', ...payload }));
test('a notify says whether it was pushed', () => {
  expect(notifyView({ push: true }).push?.state).toBe('pushed');
  expect(notifyView({ notPushed: true }).push?.state).toBe('unsent');
  expect(notifyView({})).not.toHaveProperty('push');
  expect(notifyView({ level: 'blocked', urgent: true }).push?.state).toBe('pushed');
  expect(notifyView({ level: 'blocked', demoted: true, push: true })).toEqual({
    kind: 'note',
    text: 'x (demoted from urgent)',
    detail: undefined,
    tone: 'error',
    push: {
      state: 'pushed',
      title: 'Pushed to your phone, or held until quiet hours or a mute ends',
    },
  });
  expect(notifyView({ level: 'done', notPushed: true })).toEqual({
    kind: 'note',
    text: 'x',
    detail: undefined,
    tone: 'ok',
    push: {
      state: 'unsent',
      title: 'The agent asked for a push, but none was sent to your phone',
    },
  });
});

test('raw and unknown types show their name with the payload behind a tap', () => {
  expect(describeEvent(ev('raw', { agent: 'claude', data: { type: 'system' } }))).toEqual({
    kind: 'tool',
    text: 'raw event',
    detail: { agent: 'claude', data: { type: 'system' } },
    tone: null,
  });
  expect(describeEvent(foreign('future.thing', 1))).toEqual({
    kind: 'tool',
    text: 'future.thing event',
    detail: 1,
    tone: null,
  });
});

test('task rows carry the icon that marks them', () => {
  const task = { taskId: 't', toolUseId: 'u', description: 'Run tests', background: false };
  expect(describeEvent(ev('task.started', task))).toMatchObject({
    kind: 'task',
    text: 'Task: Run tests',
    task: 'u',
    icon: 'task',
  });
  const ended = { taskId: 't', status: 'completed', summary: 'done', tokens: 1500 };
  expect(describeEvent(ev('task.ended', ended))).toMatchObject({
    kind: 'report',
    text: 'Task completed · 1.5k tokens',
    detail: 'done',
    tone: null,
    icon: 'succeeded',
  });
  expect(
    describeEvent(ev('task.ended', { taskId: 't', status: 'failed', summary: '' })),
  ).toMatchObject({ kind: 'report', detail: undefined, tone: 'warn', icon: 'failed' });
});

test('a PR, a failed hook and a compaction are marked rows too', () => {
  const pr = {
    provider: 'github',
    url: 'https://x/1',
    repo: 'o/r',
    identifier: '1',
    action: 'created',
  };
  expect(describeEvent(ev('pr.published', pr))).toMatchObject({
    kind: 'link',
    text: 'Pull request #1 created · o/r',
    href: 'https://x/1',
    tone: 'ok',
    icon: 'pullRequest',
  });
  const hook = { hookName: 'Stop', hookEvent: 'Stop', exitCode: 2, stderr: 'boom' };
  expect(describeEvent(ev('hook.failed', hook))).toMatchObject({
    kind: 'warning',
    text: 'Hook Stop failed (exit 2)',
    detail: 'boom',
    icon: 'warning',
  });
  const compact = {
    trigger: 'auto',
    preTokens: 60065,
    postTokens: 6202,
    durationMs: 59400,
    result: 'success',
  };
  expect(describeEvent(ev('compact.boundary', compact))).toMatchObject({
    kind: 'divider',
    text: 'Context compacted · 60k → 6.2k tokens · 59s',
    icon: 'compact',
  });
  expect(describeEvent(ev('compact.boundary', { ...compact, result: 'failure' }))).toMatchObject({
    kind: 'divider',
    text: 'Compaction failed',
    tone: 'warn',
    icon: 'warning',
  });
});

// ADR 0060 § 4: an urgent blocked carries a mark the operator cannot miss (and rang the phone),
// and one the box took as plain says it was demoted.
test('an urgent notify is marked, and a demoted one says so', () => {
  const urgent = ev('notify', { level: 'blocked', summary: 'down', urgent: true });
  expect(describeEvent(urgent)).toEqual({
    kind: 'note',
    text: 'Urgent: down',
    detail: undefined,
    tone: 'error',
    icon: 'warning',
    push: {
      state: 'pushed',
      title: 'Pushed to your phone, or held until quiet hours or a mute ends',
    },
  });
  const demoted = ev('notify', { level: 'blocked', summary: 'stuck', demoted: true });
  expect(describeEvent(demoted)).toEqual({
    kind: 'note',
    text: 'stuck (demoted from urgent)',
    detail: undefined,
    tone: 'error',
  });
});

test('lifecycle and interaction rows are one-line notes without an icon', () => {
  const created = {
    repo: '/r',
    worktree: '/w',
    branch: 'b',
    base: 'c',
    harness: 'claude',
  } as const;
  const rows: [FluxEvent, string, 'ok' | 'warn' | 'error' | null][] = [
    [ev('session.created', created), 'Session started on b', null],
    [ev('session.state', { state: 'waiting_user' }), 'Agent waiting user', null],
    [ev('session.state', { state: 'ended', reason: 'x' }), 'Agent ended', 'warn'],
    [ev('session.head', { head: 'feat/x' }), 'Now on feat/x', null],
    [
      ev('session.preview', { url: 'https://box.tail1234.ts.net:5173' }),
      'Preview set to https://box.tail1234.ts.net:5173',
      null,
    ],
    [ev('session.preview', { url: null }), 'Preview cleared', null],
    [ev('turn.ended', { costUsd: 0.5 }), 'Turn ended · $0.500', null],
    [ev('agent.spec', { model: 'm', effort: 'high' }), 'Running m:high', null],
    [ev('ask', { askId: 'q', question: 'Go?', timeoutAt: 'x' }), 'Asked: Go?', 'warn'],
    [ev('notify', { level: 'blocked', summary: 'stuck' }), 'stuck', 'error'],
    [ev('notify', { level: 'done', summary: 'ok' }), 'ok', 'ok'],
    [ev('comment.sent', { commentIds: ['a', 'b'], msgSeq: 4 }), '2 comment(s) sent', null],
    [
      ev('manager.acted', { actor: 'm1', action: 'send', target: 's2', detail: 'hi' }),
      'Manager · sent to s2: hi',
      null,
    ],
    [
      ev('manager.acted', { actor: 'm1', action: 'open', target: 's2', detail: '' }),
      'Manager · opened session s2',
      null,
    ],
    [ev('task.progress', { taskId: 't', description: 'n' }), 'task.progress event', null],
  ];
  for (const [event, text, tone] of rows) {
    expect(describeEvent(event)).toEqual({ kind: 'note', text, detail: undefined, tone });
  }
  expect(describeEvent(ev('session.cleared', {}))).toEqual({
    kind: 'divider',
    text: 'Context cleared',
    detail: undefined,
    tone: null,
  });
});

// A file the agent offered (ADR 0036) is an `offered` row: the card carries the file, the note is
// its text, and no note is an empty one.
test('a file the agent offered is an offered row with its note as the text', () => {
  const file = { id: 'f1', name: 'report.pdf', mime: 'application/pdf', size: 9, image: false };
  expect(describeEvent(ev('file.offered', { attachment: file, note: 'Figures' }))).toEqual({
    kind: 'offered',
    text: 'Figures',
    detail: undefined,
    tone: null,
    file,
  });
  expect(describeEvent(ev('file.offered', { attachment: file })).text).toBe('');
});

// ADR 0042: a manager answering the session's question, and a held message the box dropped,
// each get a row of their own rather than the opaque one an older build shows.
test('a manager answer names the manager, and a dropped write says whose and why', () => {
  expect(
    describeEvent(
      ev('manager.answered', { actor: 'm1', target: 's1', askId: 'q1', detail: 'yes' }),
    ),
  ).toEqual({
    kind: 'note',
    text: 'Answered by manager session m1',
    detail: undefined,
    tone: null,
  });
  const dropped = (by: string, reason: string): string =>
    describeEvent(ev('write.dropped', { seq: 4, by, reason })).text;
  expect(dropped('operator', 'interrupt')).toBe(
    'Your message was not delivered: the agent was stopped',
  );
  expect(dropped('manager', 'daemon restarted')).toBe(
    "A manager's message was not delivered: the daemon restarted",
  );
  expect(dropped('robot', 'out of cheese')).toBe('A message was not delivered: out of cheese');
  expect(describeEvent(ev('write.dropped', { seq: 4, by: 'operator', reason: 'clear' })).tone).toBe(
    'warn',
  );
});

// A message the box sent the agent itself (ADR 0042 § 4) is a note, its whole text behind a tap;
// a nudge's own `Flux:` is not said twice.
test("the box's own message is a marked note with its first line, not the operator's bubble", () => {
  const line = `your context is 160k tokens. ${'x'.repeat(120)}`;
  const nudge = `Flux: ${line}\nsecond line`;
  expect(describeEvent(ev('msg.user', { text: nudge }), true)).toEqual({
    kind: 'report',
    text: `Flux · ${line.slice(0, 100)}…`,
    detail: nudge,
    tone: null,
    icon: 'compact',
  });
  expect(describeEvent(ev('msg.user', { text: '/compact' }), true).text).toBe('Flux · /compact');
  expect(describeEvent(ev('msg.user', { text: '/compact' })).kind).toBe('user');
});

// The operator's rename says only the title; a manager's (`flux_update` with a `title`) names it.
test('a rename names the manager that made it, and only then', () => {
  expect(describeEvent(ev('session.renamed', { title: 'Fix login' })).text).toBe(
    'Renamed to Fix login',
  );
  expect(describeEvent(ev('session.renamed', { title: 'Fix login', by: 'm1' }))).toEqual({
    kind: 'note',
    text: 'Renamed to Fix login by manager session m1',
    detail: undefined,
    tone: null,
  });
});
