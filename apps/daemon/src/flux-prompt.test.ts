import { expect, test } from 'vitest';

import { fluxPrompt } from './flux-prompt.ts';

// The decision line follows `ask` (ADR 0050): on, it points at flux_ask; off, it has the decision
// raised in the reply and the turn ended blocked with the question in needs:.

test('with ask on, or unset, the prompt sends decisions through flux_ask', () => {
  expect(fluxPrompt.system()).toContain(fluxPrompt.decisions.on);
  expect(fluxPrompt.system(undefined, { ask: true })).toContain(
    'call flux_ask instead of guessing',
  );
});

test('with ask off the prompt never names flux_ask and ends a decision blocked', () => {
  const text = fluxPrompt.system('ROLE', { ask: false });
  expect(text).not.toContain('flux_ask');
  expect(text).toContain(
    'raise it in your reply with the problem, your recommendation and the options, then end the turn with flux_notify level "blocked"',
  );
  expect(text.endsWith('\n\nROLE')).toBe(true);
});

// ADR 0049 § 4: `blocked` stays the path for a real decision on any turn, so the off line holds
// even where the reply-is-status line (appended for a flat session or the field marshal) says no
// notify is needed.
test("with ask off, the field marshal's prompt keeps the blocked notify on the operator's turn", () => {
  const text = fluxPrompt.system(fluxPrompt.operatorReply, { ask: false });
  const decision = text.indexOf(fluxPrompt.decisions.off);
  expect(decision).toBeGreaterThan(-1);
  expect(text.indexOf(fluxPrompt.operatorReply)).toBeGreaterThan(decision);
  expect(fluxPrompt.decisions.off).toContain(
    'flux_notify level "blocked" and the question in needs: (status / needs / next), even when you are answering the operator\'s own message.',
  );
});

// ADR 0061 § 5: every agent, ask on or off, is told a blocked report does not ring by itself,
// when to ask for a push, what urgent is for and who decides.
test.each([true, false])('with ask %s the prompt carries the push guidance', (ask) => {
  const text = fluxPrompt.system(undefined, { ask });
  expect(text).toContain(fluxPrompt.pushes);
  expect(fluxPrompt.pushes).toContain('notify again with push: true');
  expect(fluxPrompt.pushes).toContain('such as a production outage');
  expect(fluxPrompt.pushes).toContain(
    'While a manager above you is running, it decides: your push: true is not sent and only an urgent blocked notify rings. Otherwise, you decide.',
  );
});

// ADR 0063 § 4: a managed session ends its turns with flux_report, so nothing tells it to end one
// with flux_notify; a top-level session keeps its flux_notify lines.
test('a managed prompt names flux_report for its question, done and blocked', () => {
  const endsWithNotify = /end[^.]*with flux_notify|Call flux_notify/u;
  for (const ask of [true, false]) {
    const managed = fluxPrompt.system(undefined, { ask, managed: true });
    expect(managed).not.toMatch(endsWithNotify);
    expect(managed).toContain('kind "done"');
  }
  expect(fluxPrompt.system(undefined, { ask: false, managed: true })).toContain(
    'flux_report kind "question" and needs "manager"',
  );
  expect(fluxPrompt.system(undefined, { ask: false })).toMatch(endsWithNotify);
});
