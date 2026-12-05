import type { InboxEntry } from '../routing/inbox-entry.ts';

// What a child's storm counts were (ADR 0042 §§ 11–12, storm-child.ts), rebuilt at a start from
// the inbox rows, which keep every entry's state and times. Per child: its waking entries delivered
// within the window, and its last 3 entries routed within it (notes skipped), each counted once by
// id, since copies to several managers share one. A storm whose parent note (`storm: …`) went
// within the window is still on: its counts start over from that note, as its trip cleared them,
// and `stormAt` says when it began. The entries it demoted are not known again, so its end
// flushes nothing.

export interface Seen {
  id: string;
  key: string;
  at: number;
}

export interface Rebuilt {
  child: string;
  delivered: Seen[];
  recent: Seen[];
  stormAt: number | null;
}

const stormWindowMs = 60 * 60_000;
const identical = 3;
const notes = new Set(['context-high', 'write.dropped', 'note']);
const stormNote = 'storm: ';

const once = (list: readonly Seen[]): Seen[] =>
  list.filter((s, i) => list.findIndex((x) => x.id === s.id) === i);

const oneChild = (child: string, entries: readonly InboxEntry[], now: number): Rebuilt => {
  const since = now - stormWindowMs;
  const storms = entries
    .filter((e) => e.kind === 'note' && e.text.startsWith(stormNote))
    .map((e) => Date.parse(e.createdAt))
    .filter((at) => at > since);
  const stormAt = storms.length === 0 ? null : Math.max(...storms);
  const from = Math.max(since, stormAt ?? -Infinity);
  const delivered = entries
    .filter((e) => e.waking && e.state === 'delivered' && Date.parse(e.updatedAt) > from)
    .map((e) => ({ id: e.id, key: '', at: Date.parse(e.updatedAt) }));
  const recent = entries
    .filter((e) => !notes.has(e.kind) && Date.parse(e.createdAt) > from)
    .map((e) => ({ id: e.id, key: `${e.kind}\n${e.text}`, at: Date.parse(e.createdAt) }))
    .toSorted((a, b) => a.at - b.at);
  return { child, delivered: once(delivered), recent: once(recent).slice(-identical), stormAt };
};

const rebuild = (entries: readonly InboxEntry[], now: number): Rebuilt[] => {
  const children = [...new Set(entries.map((e) => e.child))];
  return children.map((child) =>
    oneChild(
      child,
      entries.filter((e) => e.child === child),
      now,
    ),
  );
};

export const stormRebuild: { rebuild: typeof rebuild } = { rebuild };
