import { expect, test } from 'vitest';

import type { GateFacts, GateNotify } from './gate-verdict.ts';
import { gateVerdict } from './gate-verdict.ts';

// What passes the report gate (ADR 0042 § 19), per role, and when a trailing question blocks.

const report = (needs: string): string => `status: s / needs: ${needs} / next: n`;

const at = (seq: number, level: GateNotify['level'], summary: string): GateNotify => ({
  seq,
  level,
  summary,
});

const facts = (over: Partial<GateFacts>): GateFacts => ({
  role: 'captain',
  notifies: [],
  asks: [],
  tail: 'all done.',
  background: false,
  ask: true,
  ...over,
});

// The first words of what the agent is told, or `pass`.
const told = (over: Partial<GateFacts>): string =>
  ({ block: 'pass', ...gateVerdict(facts(over)) }).block.split(':', 1).join('');

const quiet = at(2, 'info', report('none'));
const asking = at(2, 'info', report('approve the deploy'));
const garbled = at(2, 'info', 'still working');

test.each<[string, Partial<GateFacts>, string]>([
  ['a captain with no report', {}, 'Before you stop'],
  ['a captain that is done', { notifies: [at(2, 'done', 'merged')] }, 'pass'],
  ['a captain that is blocked', { notifies: [at(2, 'blocked', 'stuck')] }, 'pass'],
  ['a captain that asked', { asks: [3] }, 'pass'],
  ['a captain whose info asks something', { notifies: [asking] }, 'pass'],
  ['a captain whose info asks nothing', { notifies: [quiet] }, 'Before you stop'],
  ['a captain watching a task, quiet info', { notifies: [quiet], background: true }, 'pass'],
  [
    'a captain watching a task, garbled',
    { notifies: [garbled], background: true },
    'Before you stop',
  ],
  ['a manager with a quiet info', { role: 'manager', notifies: [quiet] }, 'pass'],
  ['a manager with a garbled info', { role: 'manager', notifies: [garbled] }, 'Before you stop'],
  ['an early passing notify', { notifies: [at(2, 'done', 'merged'), garbled] }, 'pass'],
  [
    'a manager reporting, then ending on a question',
    { notifies: [quiet], role: 'manager', tail: 'Merge it?' },
    'You ended on a question. Put it in needs',
  ],
  ['a question already in needs:', { notifies: [asking], tail: 'Merge it?' }, 'pass'],
  [
    'an ask after the last notify',
    { notifies: [at(2, 'done', 'x')], asks: [3], tail: 'ok?' },
    'pass',
  ],
  ['a `?` mid-text', { notifies: [at(2, 'done', 'x')], tail: 'see /a?b=1 for it' }, 'pass'],
])('%s', (_name, over, expected) => {
  expect(told(over)).toBe(expected);
});

test('a captain ending on a question is told to prefer flux_ask', () => {
  const verdict = gateVerdict(facts({ notifies: [at(2, 'done', 'x')], tail: 'Ship it?' }));
  expect(verdict.block).toContain('Prefer flux_ask');
});

test('a turn with no report that ends on a question is told both, since it is blocked once', () => {
  const verdict = gateVerdict(facts({ role: 'manager', tail: 'Which one?' }));
  expect(verdict.block).toMatch(/^Before you stop: end with flux_notify info.*in needs:\.$/u);
});

// ADR 0050: a captain spawned without flux_ask is never pointed at it; a manager's texts are its own.
test('a captain without flux_ask is told to report blocked with the question in needs:', () => {
  expect(gateVerdict(facts({ ask: false })).block).toBe(
    'Before you stop: end with flux_notify done, or blocked with the question in needs: if you need an answer, as status / needs / next.',
  );
  expect(
    gateVerdict(facts({ ask: false, notifies: [at(2, 'done', 'x')], tail: 'Ship it?' })).block,
  ).toBe(
    'You ended on a question. Put it in needs: of a flux_notify level blocked (status / needs / next), or drop it if it needs no answer.',
  );
  expect(gateVerdict(facts({ ask: true })).block).toContain('use flux_ask');
  expect(gateVerdict(facts({ ask: false, role: 'manager', notifies: [garbled] })).block).toBe(
    gateVerdict(facts({ ask: true, role: 'manager', notifies: [garbled] })).block,
  );
});

test('a captain without flux_ask that follows its prompt passes the gate', () => {
  const raised = at(2, 'blocked', report('approve the deploy?'));
  const tail = 'I need a decision: deploy now or wait for review?';
  expect(gateVerdict(facts({ ask: false, notifies: [raised], tail }))).toEqual({});
});
