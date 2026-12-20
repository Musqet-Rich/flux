import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { piFixture } from '../../test/pi-harness.ts';
import { fluxPrompt } from '../flux-prompt.ts';

// The captured runs (test/fixtures/pi) must have been given the prompt the daemon sends a flat
// session today (the Flux prompt with the shared-folder line for a default `flux` user's box and
// operator-prompt.ts's line, as for-agent.ts passes them): when
// src/flux-prompt.ts changes, this fails until the fixtures are re-captured (#227).

const dir = dirname(piFixture('text-reply'));
const metas = readdirSync(dir).filter((f) => f.endsWith('.meta.json'));

const promptOf = (meta: string): string | undefined => {
  const { args }: { args: string[] } = JSON.parse(readFileSync(join(dir, meta), 'utf8'));
  return args[args.indexOf('--append-system-prompt') + 1];
};

test('every pi fixture has a meta file', () => {
  expect(metas).toHaveLength(6);
});

test.each(metas)('%s was captured with the Flux prompt a flat session gets now', (meta) => {
  const appended = `${fluxPrompt.files('/home/user/.flux/files')}\n\n${fluxPrompt.operatorReply}`;
  expect(promptOf(meta)).toBe(fluxPrompt.system(appended));
});
