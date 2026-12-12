import { expect, test } from 'vitest';

import { sessionWaitParts } from '../test/session-wait-parts.ts';
import { scriptSessions } from './script-sessions.ts';

// `flux sessions` (script-sessions.ts): the app's list, archived sessions only when asked for.

test('lists live sessions, and archived ones too only when asked', () => {
  const { sessions } = sessionWaitParts.stores();
  sessions.setArchived('mgr', true);
  const ids = (request: { type: 'script.sessions'; archived?: boolean }) =>
    scriptSessions
      .list({ sessions }, request)
      .sessions.map((summary) => summary.session)
      .toSorted();
  expect(ids({ type: 'script.sessions' })).toEqual(['kid']);
  expect(ids({ type: 'script.sessions', archived: false })).toEqual(['kid']);
  expect(ids({ type: 'script.sessions', archived: true })).toEqual(['kid', 'mgr']);
});
