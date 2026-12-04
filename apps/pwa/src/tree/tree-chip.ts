import type { ChipCount, TreeSession } from './tree-types.ts';

// A row's one state chip (ADR 0042 § 17). The box computes it and sends it as `attention`; the
// tree only picks, by the chip precedence, between that, `down` and the session's own state, so
// it never re-derives routing. A box that cannot send `attention` (the caller says, from its
// hello) has the state alone: an open ask then reached the operator, so `waiting_user` reads as
// "needs you". A box that can, and sends none, means no routing chip applies. An `attention` value
// the tree doesn't know is shown as itself, ranked with the routing chips, above the session's
// activity, so it is never hidden behind `running` or `idle`.

// The chips in precedence order, the first that applies winning.
const precedence = [
  'needs-you',
  'down',
  'crashed',
  'paused',
  'held',
  'with-manager',
  'running',
  'idle',
] as const;

const unknownRank = precedence.indexOf('running') - 0.5;

const rank = (chip: string): number => {
  const at = precedence.findIndex((known) => known === chip);
  return at < 0 ? unknownRank : at;
};

// The wire spelling is not fixed yet; `needs_you` and `needs-you` are the same chip.
const normal = (value: string): string => value.replaceAll('_', '-');

const label = (chip: string): string => chip.replaceAll('-', ' ');

const candidates = (session: TreeSession, attentionCapable: boolean): string[] => {
  const list = [session.state === 'running' ? 'running' : 'idle'];
  if (session.down === true) list.push('down');
  if (session.attention !== undefined) list.push(normal(session.attention));
  else if (!attentionCapable && session.state === 'waiting_user') list.push('needs-you');
  return list;
};

const of = (session: TreeSession, attentionCapable = false): string =>
  candidates(session, attentionCapable).reduce((best, chip) =>
    rank(chip) < rank(best) ? chip : best,
  );

// How many of each chip, in precedence order.
const count = (chips: readonly string[]): ChipCount[] => {
  const tally = new Map<string, number>();
  for (const chip of chips) tally.set(chip, (tally.get(chip) ?? 0) + 1);
  return [...tally]
    .map(([chip, n]) => ({ chip, count: n }))
    .toSorted((a, b) => rank(a.chip) - rank(b.chip));
};

// "1 needs you · 3 running".
const summary = (counts: readonly ChipCount[]): string =>
  counts.map((c) => `${c.count} ${label(c.chip)}`).join(' · ');

export const treeChip = { needsYou: 'needs-you', of, count, summary, label };
