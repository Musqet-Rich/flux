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
    'raise it in your reply with the problem, your recommendation and the options, then end the turn with flux_notify level "blocked" and the question in needs:.',
  );
  expect(text.endsWith('\n\nROLE')).toBe(true);
});
