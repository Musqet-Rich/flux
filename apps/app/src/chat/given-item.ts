import type { KnownEntry, QueueItem, UserMessage } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { Brings, ChatItem, FluxWhat, NamedReport } from './chat-item.ts';
import type { Fate } from './message-fates.ts';
import { needsSomebody } from './needs-somebody.ts';
import { senderOf } from './sender-of.ts';

type ReportEntry = Extract<KnownEntry, { kind: 'report' }>;

export interface GivenFacts {
  fate: Exclude<Fate, 'queued'>;
  // What the queue says of it, if that is here.
  item: QueueItem | undefined;
  // Those it names that are here.
  reports: readonly ReportEntry[];
}

const alone: ReadonlySet<string> = new Set([
  'carry_on',
  'worktree',
  'pull_request',
  'update',
] satisfies FluxWhat[]);
const isAlone = (what: string | null | undefined): what is FluxWhat => alone.has(what ?? '');

const bringsOf = ({ item, reports }: GivenFacts): Brings => {
  const named = item?.reports ?? [];
  const byId = new Map(reports.map((one) => [one.body.id, one]));
  const here = named.flatMap(({ id, upTo }): NamedReport[] => {
    const { session, body } = byId.get(id) ?? {};
    return session === undefined || body === undefined
      ? []
      : [{ id, session, report: body, isUpTo: upTo === true }];
  });
  return {
    reports: here,
    lacking: named.length - here.length,
    orders: (item?.orders ?? []).length,
    stuck: (item?.stuck ?? []).length,
  };
};

// One that names no order, no Lead that gets nothing and no report that wakes a manager (6-director, 3.3). With a report that is not
// here nobody can tell.
const isAtRest = ({ reports, lacking, orders, stuck }: Brings): boolean =>
  orders + stuck + lacking === 0 &&
  reports.every(({ report }) => report.kind === 'progress' && !needsSomebody(report));

// What a chat shows of a message that the agent was given.
export const givenItem = (key: string, body: UserMessage, facts: GivenFacts): ChatItem => {
  const { id, from, text, whole, attachments } = body;
  const { fate, item } = facts;
  const given = {
    key,
    id,
    words: { text, whole: whole ?? undefined },
    files: attachments ?? [],
    isUnsure: fate === 'unsure',
  };
  if (from === 'flux' && item !== undefined) {
    const { what } = item;
    if (what === 'wake') {
      const brings = bringsOf(facts);
      return { ...given, kind: 'wake', brings, isAtRest: isAtRest(brings) };
    }
    if (isAlone(what)) return { ...given, kind: 'flux', what };
    if (fluxItem.isOfItsWork(item)) return { ...given, kind: 'flux', what: 'work' };
  }
  const brings = bringsOf(facts);
  const hasMore = brings.reports.length + brings.lacking > 0;
  return {
    ...given,
    kind: 'said',
    from: senderOf(from),
    stands: fate === 'unsure' ? undefined : fate,
    reply: body.reply ?? undefined,
    isToKnow: item?.onlyToKnow === true,
    brings: hasMore ? brings : undefined,
  };
};
