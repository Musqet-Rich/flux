import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { piFixture } from '../../test/pi-harness.ts';
import { fluxPrompt } from '../flux-prompt.ts';

// The captured runs (test/fixtures/pi) must have been given the prompt the daemon sends today:
// when src/flux-prompt.ts changes, this fails until the fixtures are re-captured (#227).

const scenarios = ['text-reply', 'tools', 'flux-tools', 'interrupt', 'resume', 'bad-model'];

const promptOf = (scenario: string): string | undefined => {
  const meta: { args: string[] } = JSON.parse(
    readFileSync(piFixture(scenario).replace(/\.jsonl$/u, '.meta.json'), 'utf8'),
  );
  return meta.args[meta.args.indexOf('--append-system-prompt') + 1];
};

test.each(scenarios)('%s was captured with the Flux prompt the daemon sends now', (scenario) => {
  expect(promptOf(scenario)).toBe(fluxPrompt.system());
});
