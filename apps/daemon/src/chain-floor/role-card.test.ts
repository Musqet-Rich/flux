import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { managerTools } from '../manager-tools.ts';
import { prTools } from '../pr-tools.ts';
import { tierTools } from '../tier-tools.ts';
import { roleCard } from './role-card.ts';

// ADR 0063 § 10.2: `dir` the Director, `lead` a Lead under it, `bld` a Builder under the Lead,
// `solo` a top-level session, `mgr` a plain 0025 manager outside the tiers, `orph` a Builder whose
// Lead `gone` is archived.
const row = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary =>
  ({ session, title: session, state: 'idle', ...extra }) as SessionSummary;

const sessions = {
  list: (): SessionSummary[] => [
    row('dir', { chain: true, manager: true }),
    row('lead', { chain: true, manager: true, parent: 'dir' }),
    row('bld', { parent: 'lead' }),
    row('solo'),
    row('mgr', { manager: true }),
    row('gone', { chain: true, manager: true, parent: 'dir', archived: true }),
    row('orph', { parent: 'gone' }),
    // A manager under a Lead, placed before 2.0 (ADR 0063 § 1): its depth opens nothing.
    row('deep', { chain: true, manager: true, parent: 'lead' }),
  ],
};

// As long as a real one is likely to be, since it counts against the card's budget.
const manual = '/home/a-long-user-name/.flux/manual.md';
const card = (session: string): string => String(roleCard(sessions, session, manual));

// Every tool the MCP servers could serve, so a card is checked against the whole set.
const allTools = [
  ...managerTools.tools.map((t) => t.name),
  ...prTools.names,
  ...tierTools.listed(true).map((t) => t.name),
  ...tierTools.listed(false).map((t) => t.name),
];
const removed = [
  'flux_help',
  'flux_ask',
  'flux_notify',
  'flux_compact',
  'flux_file_send',
  'flux_pr_wait',
  'flux_pr_status',
  'flux_session_',
  'flux_sessions_list',
  'flux_events_read',
];
const named = (text: string): string[] => allTools.filter((name) => text.includes(name));
const listed = (text: string): string[] =>
  String(/^Your tools: (.*)\.$/mu.exec(text)?.[1]).split(', ');

// A conservative token count: English runs near 4 characters a token; 3.5 overcounts.
const tokens = (text: string): number => Math.ceil(text.length / 3.5);

const expected: Record<string, string[]> = {
  dir: [
    'flux_read',
    'flux_open',
    'flux_send',
    'flux_update',
    'flux_pr',
    'flux_choices',
    'flux_push',
  ],
  lead: ['flux_read', 'flux_open', 'flux_send', 'flux_update', 'flux_pr', 'flux_report'],
  bld: ['flux_pr', 'flux_report'],
  solo: ['flux_pr', 'flux_choices', 'flux_push'],
  mgr: [
    'flux_read',
    'flux_open',
    'flux_send',
    'flux_update',
    'flux_pr',
    'flux_choices',
    'flux_push',
  ],
  orph: ['flux_pr', 'flux_choices', 'flux_push'],
};

test.each(Object.entries(expected))(
  'the %s card names exactly its tools, fits 250 tokens, and names the manual',
  (session, tools) => {
    const text = card(session);
    expect(listed(text)).toEqual(tools);
    expect(named(text).toSorted()).toEqual(tools.toSorted());
    expect(tokens(text)).toBeLessThanOrEqual(250);
    expect(text.endsWith(`The Flux manual has the detail: ${manual}`)).toBe(true);
    expect(removed.filter((name) => text.includes(name))).toEqual([]);
  },
);

test('each card names its role and what it opens', () => {
  expect(card('dir')).toMatch(/^Your role: Director, .* You open Leads only, at most 8 live/u);
  expect(card('lead')).toMatch(/^Your role: Lead, .* You open Builders only, at most 8 live/u);
  expect(card('bld')).toMatch(/^Your role: Builder, .* You open nothing\./u);
  expect(card('solo')).toMatch(/^Your role: a top-level session: .* You open nothing\./u);
  expect(card('mgr')).toMatch(/^Your role: a manager outside the tiers\. You open plain sessions/u);
  // Its Lead archived, it is top-level until re-parented, so it has no report tool.
  expect(card('orph')).toMatch(/^Your role: a top-level session/u);
  expect(card('deep')).toMatch(/^Your role: a manager below a Lead, .* You open nothing\./u);
  expect(card('deep')).not.toContain('Builders');
});

test('a managed card carries the report rule; a top-level one says its reply is its status', () => {
  for (const session of ['lead', 'bld']) {
    expect(card(session)).toContain('End every turn with one flux_report');
    expect(card(session)).toContain('its text is never read for that');
  }
  for (const session of ['dir', 'solo', 'mgr', 'orph']) {
    expect(card(session)).toContain('You have no report tool: your reply is your status');
  }
});

test("only the Lead's card carries the reuse, fresh, revive and broadcast rules (§§ 5.5, 13)", () => {
  const lead = card('lead');
  expect(lead).toContain('Reuse a Builder first; open one only for parallel work.');
  expect(lead).toContain('A plain flux_send keeps its context and revives one that exited');
  expect(lead).toContain(
    'fresh: true clears it first, keeping its worktree, and is refused while it is busy, has ' +
      'uncommitted changes or has a PR it published still open.',
  );
  expect(lead).toContain('act on it, do not relay it');
  for (const session of ['dir', 'bld', 'solo', 'mgr']) {
    expect(card(session)).not.toContain('Reuse a Builder');
    expect(card(session)).not.toContain('Broadcast');
  }
});

test('no manual path gives no manual line, and an unknown session no card', () => {
  expect(roleCard(sessions, 'bld')).not.toContain('manual');
  expect(roleCard(sessions, 'nobody', manual)).toBeUndefined();
});

// With the chain gate closed a Director or Lead opens plain sessions (tree/place-session.ts), so
// its card is a plain manager's: no tier, no reuse rule, the same tools.
test.each(['dir', 'lead'])('with the chain gate closed, %s gets the plain manager card', (id) => {
  const closed = String(roleCard(sessions, id, manual, false));
  expect(closed).toMatch(/^Your role: a manager outside the tiers\. You open plain sessions/u);
  expect(closed).not.toContain('Reuse a Builder');
  expect(listed(closed)).toEqual(listed(card(id)));
});

test('with the chain gate closed, a Builder keeps its card', () => {
  expect(roleCard(sessions, 'bld', manual, false)).toBe(card('bld'));
});
