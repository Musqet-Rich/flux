import { expect, test } from 'vitest';

import { fluxPrompt } from './flux-prompt.ts';

// The prompt's lines follow the session's place in the tree (ADR 0063 §§ 3, 4): a top-level
// session asks in its reply and rings the phone only with flux_push; a managed one reports with
// flux_report. Neither names a removed tool.

const removed = /flux_ask|flux_notify|push: true|urgent/u;

test('a top-level prompt asks in the reply and keeps flux_push for emergencies', () => {
  const text = fluxPrompt.system('ROLE');
  expect(text).toMatch(/^You are running unattended under Flux\./u);
  expect(text).toContain(
    'ask in your reply with the problem, your recommendation and the options, then end your turn',
  );
  expect(text).toContain('Call flux_push only when you need the operator now');
  expect(text).not.toContain('flux_report');
  expect(text).not.toMatch(removed);
  expect(text.endsWith('\n\nROLE')).toBe(true);
});

test('a managed prompt names flux_report for its question, done and blocked, and no push', () => {
  const text = fluxPrompt.system(undefined, { managed: true });
  expect(text).toContain('flux_report kind "question" and needs "manager"');
  expect(text).toContain('kind "done"');
  expect(text).toContain('kind "blocked"');
  expect(text).not.toContain('flux_push');
  expect(text).not.toMatch(removed);
});

test('the reply-is-status line names no tool to end a turn with', () => {
  expect(fluxPrompt.operatorReply).toContain('Your reply is your status');
  expect(fluxPrompt.operatorReply).not.toMatch(removed);
  expect(fluxPrompt.system()).not.toContain(fluxPrompt.operatorReply);
});
