import type { KnownEntry } from '@flux/protocol';
import { join } from 'node:path';

import { entriesIn } from '../entries-in.ts';
import { lookAlways } from '../look-always.ts';
import { rounds } from '../rounds.ts';
import { runningBox } from '../running-box.ts';
import type { RunningBox } from '../start-box.ts';
import { busyAgent } from './busy-agent.ts';
import { inTurn } from './in-turn.ts';

// What a real box wrote while its team did this once. A month is many of each.
export interface PlayedDays {
  // 13 sessions are opened: a Director, three Leads, eight Builders and one without a manager.
  readonly opened: readonly KnownEntry[];
  // Each of them has work, and its manager hears of it.
  readonly worked: readonly KnownEntry[];
  // A Lead with eight Builders and a session without a manager: opened, busy, and closed. Ten in all.
  readonly closed: readonly KnownEntry[];
  // One turn with 2 MB of text.
  readonly large: readonly KnownEntry[];
}

const first = 1_700_000_000_000;
const operators = 'The operator wants this to be looked at again, and to hear what came of it. ';

type Opens = (title: string, by?: string, reportsTo?: string) => string;

const opening =
  (box: RunningBox): Opens =>
  (title, by, reportsTo) => {
    const args = { agent: 'claude', title, message: { text: operators }, reportsTo };
    const id = box.command(
      'session.open',
      args,
      by === undefined ? {} : { by: `session:${by}`, term: 1 },
    );
    return (box.result(id)?.answer as { session: string } | undefined)?.session ?? '';
  };

const orderBy =
  (box: RunningBox) =>
  (by: string, to: string): string =>
    box.command(
      'session.send',
      { message: { text: operators.repeat(3) }, mode: 'queue' },
      { to, by: `session:${by}`, term: 1 },
    );

interface Playing {
  readonly box: RunningBox;
  readonly open: Opens;
  readonly now: () => number;
  // Until nothing more comes of what was done, not even a wake that waited for its time.
  readonly pass: (times?: number) => Promise<void>;
  // What was written since it was asked the last time.
  readonly since: () => KnownEntry[];
}

// One real box with a made-up clock.
const playing = async (): Promise<Playing> => {
  let time = first;
  const now = (): number => time;
  const box = await runningBox(busyAgent.make(), { now });
  lookAlways(box);
  const pass = async (times = 90): Promise<void> => {
    if (times === 0) return;
    time += 10_000;
    box.sessions.retry();
    await rounds(6);
    await pass(times - 1);
  };
  let seen = 0;
  const since = (): KnownEntry[] => {
    const all = entriesIn(join(box.folder, 'log.db'));
    const its = all.slice(seen);
    seen = all.length;
    return its;
  };
  since();
  return { box, open: opening(box), now, pass, since };
};

interface Led {
  readonly id: string;
  readonly builders: readonly string[];
}

const leadBy =
  ({ open }: Playing, boss: string) =>
  (name: string, count: number): Led => {
    const id = open(`The Lead of ${name}`, boss, 'director');
    const numbers = Array.from({ length: count }, (_, at) => String(at + 1));
    return { id, builders: numbers.map((at) => open(`Builder ${at} of ${name}`, id, id)) };
  };

// A Lead with eight Builders, and one without a manager. All work twice, and are closed.
const overAndDone = async (its: Playing, boss: string): Promise<void> => {
  const { box, open, now, pass } = its;
  const order = orderBy(box);
  const [other, old] = [open('Another without a manager'), leadBy(its, boss)('what is over', 8)];
  await pass();
  await inTurn([1, 2], async () => {
    box.send(other, operators);
    for (const one of old.builders) order(old.id, one);
    await pass();
  });
  const turn = box.state(other)?.turn?.id ?? null;
  const place = { name: 'place', value: { place: 'settled', turn, at: now() } };
  box.store.append([{ kind: 'session.mark', session: other, body: place }]);
  const close = (by: string, to: string): string =>
    box.command('session.update', { closed: true }, { to, by: `session:${by}`, term: 1 });
  for (const one of old.builders) close(old.id, one);
  await pass(30);
  close(boss, old.id);
  await pass();
};

// It takes a second or two.
export const playedDays = async (): Promise<PlayedDays> => {
  const its = await playing();
  const { box, open, pass, since } = its;
  const alone = open('The session without a manager');
  const boss = open('The Director');
  box.store.append([{ kind: 'setting', body: { name: 'director', value: boss } }]);
  const [lead, order] = [leadBy(its, boss), orderBy(box)];
  const leads = [lead('the app', 3), lead('the relay', 3), lead('the documents', 2)];
  await pass();
  const opened = since();
  box.send(alone, operators);
  box.send(boss, operators);
  for (const one of leads) order(boss, one.id);
  await pass(30);
  for (const { id, builders } of leads) for (const one of builders) order(id, one);
  await pass();
  const worked = since();
  await overAndDone(its, boss);
  const closed = since();
  box.send(alone, busyAgent.large);
  await pass(6);
  return { opened, worked, closed, large: since() };
};
