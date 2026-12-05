import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { fluxPrompt } from './flux-prompt.ts';
import { operatorPrompt } from './operator-prompt.ts';

// ADR 0049: only a session with no live parent is told its reply to the operator is the status.
// `fm` the field marshal, `gen` a general, `cap` its captain, `orph` a general whose marshal
// `old` is archived, `lost` a session whose parent is gone, `flat` outside the tree.
const row = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary =>
  ({ session, title: session, state: 'idle', ...extra }) as SessionSummary;

const sessions = {
  list: (): SessionSummary[] => [
    row('fm', { chain: true }),
    row('gen', { chain: true, parent: 'fm' }),
    row('cap', { parent: 'gen' }),
    row('old', { chain: true, archived: true }),
    row('orph', { chain: true, parent: 'old' }),
    row('lost', { parent: 'nowhere' }),
    row('flat'),
  ],
};

test('a flat session, the field marshal and an orphan get the line; a child never does', () => {
  const told = ['fm', 'orph', 'lost', 'flat'].map((s) => operatorPrompt(sessions, s));
  expect(told).toEqual(Array.from({ length: 4 }, () => fluxPrompt.operatorReply));
  expect(operatorPrompt(sessions, 'gen')).toBeUndefined();
  expect(operatorPrompt(sessions, 'cap')).toBeUndefined();
});

test('the Flux prompt keeps the flux_ask piece apart and appends after itself', () => {
  const base = fluxPrompt.system();
  expect(base).toMatch(/^You are running unattended under Flux\./u);
  expect(base).toContain(fluxPrompt.decisions.on);
  expect(fluxPrompt.system(undefined, { ask: true })).toBe(base);
  expect(fluxPrompt.system(undefined, { ask: false })).toContain(fluxPrompt.decisions.off);
  expect(base).not.toContain(fluxPrompt.operatorReply);
  expect(fluxPrompt.system('role')).toBe(`${base}\n\nrole`);
});
