import type { InboxEntry } from '../routing/inbox-entry.ts';
import { upKinds } from '../routing/up-kinds.ts';

// What a child's storm counts were (ADR 0042 §§ 11–12, storm-child.ts), rebuilt at a start from the
// inbox rows, which keep every entry's state and times. Per child: its waking entries delivered
// within the window (one for each wake that carried any), and its last 3 entries routed within it
// (notes and the daemon's `restarted`, `stuck` and `paused` skipped), each counted once by id,
// since copies to several managers share one. A storm whose parent note (`storm: …`) went within
// the window is still on, and `stormAt` says when it began: its counts are empty, as live counting
// keeps none during a storm, and its demoted entries are taken to be the child's queued digest
// entries made from an hour before it on (not § 6's progress digests, which flush their own way),
// so its end flushes them.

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
  // A storm still on: the ids it is taken to have demoted.
  demoted: string[];
}

const stormWindowMs = 60 * 60_000;
const identical = 3;
const notes = new Set(['context-high', 'write.dropped', 'note', 'restarted', ...upKinds]);
const stormNote = 'storm: ';

const once = (list: readonly Seen[]): Seen[] =>
  list.filter((s, i) => list.findIndex((x) => x.id === s.id) === i);

const sameWake = (a: InboxEntry, b: InboxEntry): boolean =>
  a.manager === b.manager && a.wakeSeq === b.wakeSeq;

const stormOn = (child: string, entries: readonly InboxEntry[], stormAt: number): Rebuilt => {
  const demoted = entries.filter(
    (e) =>
      e.state === 'queued' &&
      !e.waking &&
      !notes.has(e.kind) &&
      e.progress === null &&
      Date.parse(e.createdAt) >= stormAt - stormWindowMs,
  );
  return { child, delivered: [], recent: [], stormAt, demoted: demoted.map((e) => e.id) };
};

const oneChild = (child: string, entries: readonly InboxEntry[], now: number): Rebuilt => {
  const since = now - stormWindowMs;
  const storms = entries
    .filter((e) => e.kind === 'note' && e.text.startsWith(stormNote))
    .map((e) => Date.parse(e.createdAt))
    .filter((at) => at > since);
  if (storms.length > 0) return stormOn(child, entries, Math.max(...storms));
  const delivered = entries
    .filter((e) => e.waking && e.state === 'delivered' && !notes.has(e.kind))
    .filter((e) => Date.parse(e.updatedAt) > since)
    .filter((e, i, l) => l.findIndex((x) => sameWake(x, e)) === i)
    .map((e) => ({ id: e.id, key: '', at: Date.parse(e.updatedAt) }));
  const recent = entries
    .filter((e) => e.waking && !notes.has(e.kind) && Date.parse(e.createdAt) > since)
    .map((e) => ({ id: e.id, key: `${e.kind}\n${e.text}`, at: Date.parse(e.createdAt) }))
    .toSorted((a, b) => a.at - b.at);
  const counts = { delivered: once(delivered), recent: once(recent).slice(-identical) };
  return { child, ...counts, stormAt: null, demoted: [] };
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
