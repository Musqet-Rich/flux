import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createDeviceStore } from './create-device-store.ts';
import type { NotifyKind, ScheduledPush } from './create-notifier.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushStore } from './create-push-store.ts';
import { openDatabase } from './open-database.ts';
import type { PhoneRule, PhoneVerdict } from './routing/phone-verdict.ts';

// ADR 0063 § 8: a top-level session that crashes outside a wake turn pages once (crash-page.ts),
// "needs you" under `notifyOnAsk`. A crash is the process ending mid-turn with nobody causing it.

let seq = 0;
const state = (to: string, reason?: string): FluxEvent => {
  seq += 1;
  const payload = reason === undefined ? { state: to } : { state: to, reason };
  return { seq, ts: '2026-01-01T00:00:00Z', session: 's1', type: 'session.state', payload };
};

const flat: PhoneVerdict = { kind: 'flat' };

interface Setup {
  verdict?: PhoneVerdict;
  muted?: NotifyKind[];
  pagesDown?: boolean;
  viewing?: boolean;
}

const setup = async ({
  verdict = flat,
  muted = [],
  pagesDown = false,
  viewing = false,
}: Setup = {}) => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const offered: ScheduledPush[] = [];
  const rule: PhoneRule = (e) =>
    e.type === 'session.state' && (e.payload as { state: string }).state === 'ended'
      ? verdict
      : { kind: 'flat' };
  const notifier = await createNotifier({
    push: createPushStore(db),
    subject: 'mailto:ops@example.com',
    enabled: (kind) => !muted.includes(kind),
    rule,
    pagesDown: () => pagesDown,
    viewing: () => viewing,
    timing: {
      offer: (push) => {
        offered.push(push);
        return Promise.resolve();
      },
    },
  });
  // Runs a turn that ends in an exit, `caused` or not.
  const exits = (caused: boolean, from = 'running') => {
    notifier.notify(state(from));
    notifier.exited('s1', caused);
    return notifier.notify(state('ended', 'agent exited with 1'));
  };
  return { notifier, offered, exits };
};

test('a crash mid-turn pages once, "needs you", with its reason', async () => {
  const { offered, exits } = await setup();
  expect(exits(false).alert).toBe(true);
  expect(offered).toMatchObject([
    {
      cls: 'needs',
      message: {
        session: 's1',
        type: 'session.state',
        summary: 'Agent crashed (agent exited with 1). Send to it to carry on.',
      },
    },
  ]);
});

test('a crash while asking pages too', async () => {
  const { offered, exits } = await setup();
  exits(false, 'waiting_user');
  expect(offered).toHaveLength(1);
});

test('an operator interrupt is no crash', async () => {
  const { offered, exits } = await setup();
  expect(exits(true).alert).toBe(false);
  expect(offered).toEqual([]);
});

test('an exit between turns is no crash, nor a second `ended` after one', async () => {
  const { notifier, offered } = await setup();
  notifier.notify(state('running'));
  notifier.notify(state('idle'));
  notifier.exited('s1', false);
  expect(notifier.notify(state('ended')).alert).toBe(false);
  expect(notifier.notify(state('ended')).alert).toBe(false);
  // Only the idle's own progress push.
  expect(offered.map((p) => p.cls)).toEqual(['progress']);
});

// A routed child's needs go to its manager; a paced wake's crash is delivery's down page; an
// operator watching the session sees it crash.
test('a routed child’s crash, a paced wake’s and one in view stay quiet', async () => {
  const child = await setup({ verdict: { kind: 'mute', child: true } });
  expect(child.exits(false).alert).toBe(false);
  const wake = await setup({ pagesDown: true });
  expect(wake.exits(false).alert).toBe(false);
  const seen = await setup({ viewing: true });
  expect(seen.exits(false).alert).toBe(false);
  expect([...child.offered, ...wake.offered, ...seen.offered]).toEqual([]);
});

// The Director's paced wake that crashes with its subtree quiet: the rule's "Everything has
// stopped" for the turn's end would ring beside delivery's down page, so only the down page does.
test('a paced wake’s crash rings no notice of the rule’s beside the down page', async () => {
  const stopped: PhoneVerdict = {
    kind: 'push',
    on: 'always',
    message: { type: 'notify', summary: 'Everything has stopped' },
  };
  const wake = await setup({ verdict: stopped, pagesDown: true });
  expect(wake.exits(false).alert).toBe(false);
  expect(wake.offered).toEqual([]);
  // Outside a paced wake the rule's notice still rings for a crash.
  const other = await setup({ verdict: stopped });
  expect(other.exits(false).alert).toBe(true);
  expect(other.offered).toMatchObject([{ message: { summary: 'Everything has stopped' } }]);
});

test('with notifyOnAsk off the crash pages nothing', async () => {
  const { offered, exits } = await setup({ muted: ['ask'] });
  expect(exits(false).alert).toBe(false);
  expect(offered).toEqual([]);
});
