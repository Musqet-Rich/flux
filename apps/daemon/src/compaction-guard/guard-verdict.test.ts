import { expect, test } from 'vitest';

import type { GuardFacts } from './guard-verdict.ts';
import { guardVerdict } from './guard-verdict.ts';

const { decide } = guardVerdict;

const facts = (over: Partial<GuardFacts> = {}): GuardFacts => ({
  tool: 'Bash',
  notesCall: false,
  managed: true,
  sinceWarning: null,
  overDeny: false,
  ...over,
});

test('the grace calls after the warning pass, and the next non-report call is denied', () => {
  const grace = Array.from({ length: guardVerdict.grace }, (_, i) =>
    decide(facts({ sinceWarning: i + 1 })),
  );
  expect(grace.every((v) => v.deny === undefined)).toBe(true);
  expect(decide(facts({ sinceWarning: guardVerdict.grace + 1 }))).toEqual({
    deny: 'compaction due: report and end your turn',
  });
});

test('over the deny threshold the first non-report call is denied', () => {
  expect(decide(facts({ overDeny: true })).deny).toBe(guardVerdict.managed);
});

test('flux_report always passes, and nothing else does', () => {
  const late = { overDeny: true, sinceWarning: 99 };
  expect(decide(facts({ tool: 'mcp__flux__flux_report', ...late }))).toEqual({});
  expect(decide(facts({ tool: 'mcp__flux__flux_push', ...late })).deny).toBe(guardVerdict.managed);
});

test('a top-level session is denied every tool, the Flux ones included', () => {
  for (const tool of ['Bash', 'mcp__flux__flux_push', 'mcp__flux__flux_report']) {
    expect(decide(facts({ tool, managed: false, overDeny: true }))).toEqual({
      deny: 'compaction due: end your turn with a reply',
    });
  }
});

test('the notes write always passes, and nothing is denied when nothing is due', () => {
  expect(decide(facts({ tool: 'Write', notesCall: true, overDeny: true }))).toEqual({});
  expect(decide(facts({ managed: false, notesCall: true, sinceWarning: 9 }))).toEqual({});
  expect(decide(facts())).toEqual({});
});
