import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { chainPrompt } from './chain-prompt.ts';

// The appended lines by place in the tree: `fm` the Director, `gen` a Lead, `cap` its
// Builder, `orph` a Lead whose Director `old` is archived, `flat` outside the tree.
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

// The report rule itself is on the role card (role-card.test.ts, ADR 0063 § 10.2).
test('a Builder gets its depth, its manager and the PR-wait line, not the manager lines', () => {
  const text = prompt('cap');
  expect(text).toContain('You are at depth 2 of the Flux session tree');
  expect(text).toContain('You report to manager session gen.');
  expect(text).not.toContain('flux_notify');
  expect(text).not.toContain('your reply is the status');
  // § 22's line last, pointing at the PR subscription rather than a gh poll, and nothing after it.
  expect(
    text.endsWith(
      "\n\nIf you're waiting on CI, a review or a merge, report it as progress with needs none (status: waiting on PR #<n>) and end your turn: a PR you opened, or read with flux_pr, subscribes you, and a review, finished checks, a conflict or a merge on it wakes you. Use flux_pr for a one-off read, never poll gh. Your report decides whether your manager is woken, and a turn that ends with no report always wakes it.",
    ),
  ).toBe(true);
  expect(text).not.toContain('flux_ask');
  expect(text).not.toContain('How wakes work');
  expect(text).not.toContain('flux_push');
});

test('a Lead reports to the Director, and learns how wakes work and its role lines', () => {
  const text = prompt('gen');
  expect(text).toContain('depth 1');
  expect(text).toContain('You report to manager session fm.');
  expect(text).not.toMatch(/flux_ask|flux_notify/u);
  expect(text).toContain("Answer a child's question with flux_send.");
  // The broadcast rule is on the Lead's role card (role-card.test.ts).
  expect(text).not.toContain('Broadcast from');
  expect(text).toContain('How wakes work');
  expect(text).toContain('any needs other than none');
  expect(text).toContain('a restart');
  expect(text).toContain('60 minutes old');
  expect(text).toContain('A report that needs the operator is for you to carry up.');
  expect(text).toContain('flux_read with no target first');
  expect(text).not.toContain('batch');
  expect(text).toContain('Hand external waits (CI, review bots) to a Builder');
  expect(text).not.toContain('flux_pr_wait');
  expect(text).not.toContain('never ages out');
});

test('the Director reports to nobody, and its reply is its status on every turn', () => {
  const text = prompt('fm');
  expect(text).toContain('depth 0');
  expect(text).toContain(
    'your reply is your status to the operator, on wakes and unattended work as on their own ' +
      'messages',
  );
  expect(text).not.toContain('You report to');
  expect(text).toContain('You are the Director');
  expect(text).toContain('it flushes when your whole subtree goes quiet, or after 60 minutes');
  expect(text).not.toMatch(/flux_ask|flux_notify/u);
});

// ADR 0061 § 5, as the operator confirmed it: a manager with no live manager above it (the field
// Director, an orphaned Lead) pushes what needs the operator; a routed Lead and a Builder,
// whose pushes are never sent, are told nothing of the kind.
const ring =
  'Unlike other sessions, call flux_push whenever you are blocked or need the operator to ' +
  'decide, not only for a showstopper.';

test.each(['fm', 'orph'])(
  'top-level manager %s pushes whenever it is blocked or needs the operator',
  (s) => {
    expect(prompt(s)).toContain(ring);
  },
);

test.each(['gen', 'cap'])('routed session %s is not told to push', (s) => {
  expect(prompt(s)).not.toContain('flux_push');
});

test('an orphaned Lead keeps the manager lines but reports to no archived Director', () => {
  const text = prompt('orph');
  expect(text).not.toContain('You report to');
  expect(text).toContain('You are a Lead');
});

test('a Builder whose manager is down is still routed: its lines all stay (§ 10)', () => {
  const text = prompt('stray');
  expect(text).toContain('depth 1');
  expect(text).toContain('You report to manager session dn.');
  expect(text).toContain('a PR you opened, or read with flux_pr, subscribes you');
});

// ADR 0063 slice 27: the appended lines name only tools the session has (the role card,
// role-card.test.ts, lists them): a manager's ring and wake lines its own, a Builder's only flux_pr.
const manager = ['flux_read', 'flux_open', 'flux_send', 'flux_update', 'flux_pr'];
test.each([
  ['fm', [...manager, 'flux_choices', 'flux_push']],
  ['gen', [...manager, 'flux_report']],
  ['orph', [...manager, 'flux_choices', 'flux_push']],
  ['cap', ['flux_pr', 'flux_report']],
])('the lines for %s name only its own tools', (session, tools) => {
  const named = new Set(prompt(session).match(/\bflux_[a-z_]+/gu));
  expect(named.size).toBeGreaterThan(0);
  expect([...named].filter((tool) => !tools.includes(tool))).toEqual([]);
});
