import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { NotifyKind } from './create-notifier.ts';
import { createDeviceStore } from './create-device-store.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushStore } from './create-push-store.ts';
import { openDatabase } from './open-database.ts';
import type { PhoneRule } from './routing/phone-verdict.ts';

// ADR 0049 through the notifier: an operator turn's reply is its status. The stamp is the push
// decision (ADR 0042 § 13), so the alerts a turn's events get are the pushes it makes.

const event = (type: FluxEvent['type'], payload: unknown): FluxEvent =>
  // The notifier only reads type, session, parent and payload; the envelope is otherwise irrelevant.
  ({ seq: 1, ts: '2026-01-01T00:00:00Z', session: 's1', type, payload });

interface Setup {
  sources: string[];
  muted?: NotifyKind[];
  rule?: PhoneRule;
}

const setup = async ({ sources, muted = [], rule }: Setup) => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  return createNotifier({
    push: createPushStore(db),
    subject: 'mailto:ops@example.com',
    enabled: (kind) => !muted.includes(kind),
    sources: () => sources,
    ...(rule === undefined ? {} : { rule }),
  });
};

// One turn's events, in order, and the number of them that pushed.
const pushes = async (s: Setup, middle: FluxEvent[]): Promise<number> => {
  const notifier = await setup(s);
  const events = [
    event('session.state', { state: 'running' }),
    event('turn.started', { provenance: s.sources }),
    ...middle,
    event('turn.ended', {}),
    event('session.state', { state: 'idle' }),
  ];
  const judged = events.map((e) => notifier.notify(e));
  await Promise.all(judged.map(async (j) => j.sent));
  return judged.filter((j) => j.alert).length;
};

const said = (text: string) => event('msg.assistant', { text });
const done = event('notify', { level: 'done', summary: 'status: merged / needs: none / next: -' });

test('an operator turn with no notify pushes once, at its idle, under notifyOnDone', async () => {
  const operator = { sources: ['operator'], muted: ['idle' as const] };
  expect(await pushes(operator, [said('Merged #12; CI is green.')])).toBe(1);
  expect(await pushes({ ...operator, muted: ['idle', 'done'] }, [said('Merged.')])).toBe(0);
});

test("with notifyOnDone off, the idle push is today's, under notifyOnIdle", async () => {
  expect(await pushes({ sources: ['operator'], muted: ['done'] }, [said('Merged.')])).toBe(1);
});

test('an operator turn that pushed its own done pushes nothing more', async () => {
  expect(await pushes({ sources: ['operator'], muted: ['idle'] }, [done, said('Done.')])).toBe(1);
});

test('a reply ending on a question is raised exactly once, under notifyOnAsk too', async () => {
  const asking = [said('Two options.\nMerge now or wait for Ben?')];
  expect(await pushes({ sources: ['operator'], muted: ['idle'] }, asking)).toBe(1);
  expect(await pushes({ sources: ['operator'], muted: ['idle', 'done'] }, asking)).toBe(1);
  expect(await pushes({ sources: ['operator'], muted: ['idle'] }, [done, ...asking])).toBe(1);
});

test('a wake, manager or self-started turn gets no reply push', async () => {
  const counts = [['wake'], ['manager:m'], []].map(async (sources) =>
    pushes({ sources, muted: ['idle'] }, [said('Finished?')]),
  );
  expect(await Promise.all(counts)).toEqual([0, 0, 0]);
});

const mute: PhoneRule = () => ({ kind: 'mute' });

test("a routed child's muted idle stays muted: only its manager tells the operator (§ 22)", async () => {
  expect(await pushes({ sources: ['operator'], rule: mute }, [said('Merged.')])).toBe(0);
});
