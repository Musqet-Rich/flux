import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { chainPrompt } from './chain-prompt.ts';

// The appended lines by place in the tree: `fm` the field marshal, `gen` a general, `cap` its
// captain, `orph` a general whose marshal `old` is archived, `flat` outside the tree.
const row = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary =>
  ({ session, title: session, state: 'idle', ...extra }) as SessionSummary;

const sessions = {
  list: (): SessionSummary[] => [
    row('fm', { chain: true }),
    row('gen', { chain: true, parent: 'fm' }),
    row('cap', { parent: 'gen' }),
    row('old', { chain: true, archived: true }),
    row('orph', { chain: true, parent: 'old' }),
    row('flat'),
    row('dn', { chain: true, down: true }),
    row('stray', { parent: 'dn' }),
  ],
};

const prompt = (session: string): string => chainPrompt(sessions, session) ?? '';

test('a session outside the tree, or unknown, gets nothing appended', () => {
  expect(chainPrompt(sessions, 'flat')).toBeUndefined();
  expect(chainPrompt(sessions, 'gone')).toBeUndefined();
});

test('a captain gets its depth, the report format and the PR-wait line, not the manager lines', () => {
  const text = prompt('cap');
  expect(text).toContain('You are at depth 2 of the Flux command chain');
  expect(text).toContain('You report to manager session gen.');
  expect(text).toContain('`status: <what you did> / needs: <what you need, or exactly none>');
  // ADR 0049: a child cannot tell its manager's send from the operator's, so it always reports.
  expect(text).toContain(
    'Report through flux_notify on every turn, replies to the operator included',
  );
  expect(text).not.toContain('your reply is the status');
  expect(text).toContain('The notify is extra: your reply still carries the same status.');
  // § 22's line last, pointing at the PR tools rather than a gh poll, and nothing after it.
  expect(
    text.endsWith(
      "\n\nIf you're waiting on CI, a review or a merge, call flux_pr_wait with background: true (until checks, review, clean or merged; timeoutMinutes up to 1440 for a slow review), report it as info with `needs: none` (status: waiting on PR #<n>), and end your turn: the daemon messages you when the wait ends. Use flux_pr for a one-off read, never poll gh; it also subscribes you, so a review, finished checks, a conflict or a merge on a PR you opened or read wakes you. Don't end your turn with nothing running or pending, or you'll be reported idle.",
    ),
  ).toBe(true);
  expect(text).not.toContain('flux_ask');
  expect(text).not.toContain('How wakes work');
  expect(text).not.toContain('push: true');
});

test('a general reports to the marshal and gets no flux_ask, how wakes work and its role lines', () => {
  const text = prompt('gen');
  expect(text).toContain('depth 1');
  expect(text).toContain('You report to manager session fm.');
  expect(text).toContain('You have no flux_ask');
  // The off decision line above it says how to raise a question (ADR 0050); this does not repeat it.
  expect(text).not.toContain('whatever the text above says');
  expect(text).toContain('is answered by an ordinary message');
  expect(text).toContain('How wakes work');
  expect(text).toContain('exactly `none`');
  expect(text).toContain('a restart');
  expect(text).toContain('a captain from an `each` send going idle');
  expect(text).toContain('still running or holding an open ask');
  expect(text).toContain('60 minutes old');
  expect(text).toContain('flux_session_read with brief: true first');
  expect(text).toContain('report: "batch"');
  expect(text).toContain('Hand external waits (CI, review bots) to a captain');
  expect(text).not.toContain('flux_pr_wait');
  expect(text).not.toContain('never ages out');
});

test('the field marshal reports to nobody and notifies only on the turns nobody watches', () => {
  const text = prompt('fm');
  expect(text).toContain('depth 0');
  // ADR 0049: the chain line comes after the reply-is-status line, so it must not contradict it.
  expect(text).toContain(
    'on wakes and unattended work, where nobody is watching, reach the operator through ' +
      "flux_notify; when you answer the operator's own message, your reply is the status.",
  );
  expect(text).not.toContain('You report to');
  expect(text).toContain('You are the field marshal');
  expect(text).toContain('never ages out, and flushes when your whole subtree goes quiet');
  expect(text).toContain('always wakes its parent');
  expect(text).toContain('You have no flux_ask');
});

// ADR 0061 § 5, as the operator confirmed it: a manager with no live manager above it (the field
// marshal, an orphaned general) pushes what needs the operator; a routed general and a captain,
// whose pushes are never sent, are told nothing of the kind.
const ring =
  'Unlike other sessions, send every blocked notify, and any notify whose `needs:` is not ' +
  'exactly `none`, with push: true, not only a showstopper.';

test.each(['fm', 'orph'])(
  'top-level manager %s sends blocked and needs notifies with push',
  (s) => {
    expect(prompt(s)).toContain(ring);
  },
);

test.each(['gen', 'cap'])('routed session %s is not told to push', (s) => {
  expect(prompt(s)).not.toContain('push: true');
});

test('an orphaned general keeps the manager lines but reports to no archived marshal', () => {
  const text = prompt('orph');
  expect(text).not.toContain('You report to');
  expect(text).toContain('You are a general');
});

test('a captain whose manager is down is still routed: its lines all stay (§ 10)', () => {
  const text = prompt('stray');
  expect(text).toContain('depth 1');
  expect(text).toContain('You report to manager session dn.');
  expect(text).toContain('call flux_pr_wait with background: true');
});
