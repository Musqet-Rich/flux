import { expect, test } from 'vitest';

import { fluxToolSummary } from './flux-tool-summary.ts';

test('flux_choices and flux_push get their own summary; a malformed input reads as empty', () => {
  expect(fluxToolSummary.start('flux_choices', { options: ['A', 'B', 'C'] })).toBe(
    'choices: A / B / C',
  );
  expect(fluxToolSummary.start('flux_choices', { options: 'A' })).toBe('choices: ');
  expect(fluxToolSummary.start('flux_push', { text: 'ring' })).toBe('push: ring');
  expect(fluxToolSummary.start('flux_flux_push', { text: 'ring' })).toBe('push: ring');
  expect(fluxToolSummary.start('flux_push', null)).toBe('push: ');
  expect(fluxToolSummary.start('bash', { command: 'ls' })).toBeNull();
});
