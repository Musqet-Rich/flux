import type { KnownEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { attentionFold } from './attention-fold.ts';

// The fold keys an answered ask on the stored marker: a tracker that never saw the ask open (a
// restart) still clears it when the settle logs `idle`.
test('leaving waiting_user clears a stored ask marker the tracker never saw open', () => {
  const idle: KnownEvent = {
    seq: 9,
    ts: '2026-12-04T10:00:00.000Z',
    session: 'c',
    type: 'session.state',
    payload: { state: 'idle', reason: 'daemon restarted' },
  };
  const stored = { needsYou: true, crashed: false, crashNeeds: false, askNeeds: true };
  const context = {
    routed: true,
    marshal: false,
    parent: 'm',
    inTurn: false,
    interrupted: false,
    asking: false,
  };
  expect(attentionFold(stored, idle, context)).toEqual({
    needsYou: false,
    crashed: false,
    crashNeeds: false,
    askNeeds: false,
  });
});
