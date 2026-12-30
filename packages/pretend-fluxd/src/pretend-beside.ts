import type { CommandName, KnownEntry } from '@flux/protocol';
import { entry, entryKinds } from '@flux/protocol';

import type { PretendLog } from './pretend-log.ts';

// What the chat of a session needs and no page of it has (1-log, 3.3), as a real box gives it.

export interface PageGiven {
  session: string;
  entries: readonly KnownEntry[];
  // The commands with a stamp from the one on and below the other.
  from: number;
  below: number;
  seen: Readonly<Record<string, number>>;
}

type Queued = Extract<KnownEntry, { kind: 'queue' }>;

const names: ReadonlySet<string> = new Set<CommandName>([
  'session.stop',
  'session.continue',
  'queue.now',
]);

const textOf = ({ text }: KnownEntry): string => text;

const reportsOf = (log: PretendLog, items: readonly Queued[]): KnownEntry[] => {
  const named = new Set(
    items
      .filter(({ body }) => body.what !== 'reports_read')
      .flatMap(({ body }) => (body.reports ?? []).map(({ id }) => id)),
  );
  if (named.size === 0) return [];
  return log.all().filter((one) => one.kind === 'report' && named.has(one.body.id));
};

// A page that begins with a message lacks what the queue says of it, as that was written just before.
const itemsOf = (log: PretendLog, { session, entries }: PageGiven): Queued[] => {
  const here = new Set(entries.flatMap((one) => (one.kind === 'queue' ? [one.body.id] : [])));
  const lacking = new Set(
    entries.flatMap((one) =>
      one.kind === 'msg.user' && one.body.from !== 'operator' && !here.has(one.body.id)
        ? [one.body.id]
        : [],
    ),
  );
  return log.inForce('queue', session).filter(({ body }) => lacking.has(body.id));
};

const isResultOf = (one: KnownEntry, { body }: Extract<KnownEntry, { kind: 'command' }>): boolean =>
  one.kind === 'command.result' && one.body.id === body.id;

const commandsTo = (log: PretendLog, { session, from, below, seen }: PageGiven): KnownEntry[] => {
  const asked = log
    .all()
    .filter((one) => one.kind === 'command')
    .filter(({ body, stamp }) => body.to === session && names.has(body.name) && stamp >= from)
    .filter(({ stamp }) => stamp < below);
  return asked
    .map((one) => log.all().filter((other) => other === one || isResultOf(other, one)))
    .filter((all) => all.some(({ log: of, seq }) => seq > (seen[of] ?? 0)))
    .flat();
};

const ofPage = (log: PretendLog, page: PageGiven): string[] => {
  const items = itemsOf(log, page);
  const named = [...items, ...page.entries.filter((one) => one.kind === 'queue')];
  return [...items, ...commandsTo(log, page), ...reportsOf(log, named)].map((one) => textOf(one));
};

// Entries that go out live. The reports that one names go before it.
const live = (log: PretendLog, texts: readonly string[]): string[] =>
  texts.flatMap((text) => {
    const reading = entry.read(text);
    if (!reading.ok || reading.value.type !== 'entry') return [text];
    const one = reading.value;
    if (!entryKinds.understands(one) || one.kind !== 'queue') return [text];
    return [...reportsOf(log, [one]).map((report) => textOf(report)), text];
  });

export const pretendBeside: { ofPage: typeof ofPage; live: typeof live } = { ofPage, live };
