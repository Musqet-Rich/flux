import type { ReportFields } from '@flux/protocol';

import { entryText } from './entry-text.ts';

// ADR 0063 § 5.1's typed wake rule, pure: a `flux_report` wakes the manager if and only if its
// `kind` is `question`, `blocked` or `done`, or its `needs` is not `none`; anything else is
// digest. Only the two typed fields are read: `status` and `next` are carried, never parsed.
//
// A turn with several reports is decided by its most severe one (a `blocked` or a `question`,
// then a `progress` that needs someone, then a `done`, then plain progress), the latest within a
// rank, so a question raised early is never hidden by a quieter report after it. That ranking puts
// every waking report above the one digest shape, so the turn wakes if any of its reports would.
// `needs: operator` wakes the manager like `needs: manager`, with the need marked as the
// operator's in its line (§ 4.3): only a top-level session reaches the operator.

type Report = Pick<ReportFields, 'kind' | 'status' | 'needs' | 'next'>;

const wakes = (r: Pick<Report, 'kind' | 'needs'>): boolean =>
  r.kind !== 'progress' || r.needs !== 'none';

const rank = (r: Report): number => {
  if (r.kind === 'blocked' || r.kind === 'question') return 3;
  if (r.needs !== 'none') return r.kind === 'done' ? 3 : 2;
  return r.kind === 'done' ? 1 : 0;
};

// The deciding report of a turn that made at least one.
const top = <T extends Report>(reports: readonly [T, ...T[]]): T =>
  reports.reduce((best, r) => (rank(r) >= rank(best) ? r : best));

// The inbox entry's kind, in the words the wake already uses: a question, or progress that needs
// someone, is `needs`; plain progress is `info`.
const entryKind = (r: Report): string => {
  if (r.kind === 'question') return 'needs';
  if (r.kind === 'progress') return r.needs === 'none' ? 'info' : 'needs';
  return r.kind;
};

const needsWords: Record<Report['needs'], string> = {
  none: 'none',
  manager: 'you',
  operator: 'the operator (pass it up)',
};

// One report as a line: `kind (needs: …): status / next: …`, the operator's need spelled out. The
// need comes before the status, which has no cap, so the entry's clip never cuts it off.
const line = (r: Report): string => {
  const next = r.next.trim() === '' ? '' : ` / next: ${r.next}`;
  return `${r.kind} (needs: ${needsWords[r.needs]}): ${r.status}${next}`;
};

// The entry's text: the deciding report first, then the others that would wake, each with an
// entry's cap to itself, then plain progress and the reply's tail.
const text = (reports: readonly [Report, ...Report[]], after: string): string => {
  const first = top(reports);
  const others = reports.filter((r) => r !== first);
  const needs = [first, ...others.filter((r) => wakes(r))].map((r) => line(r));
  return entryText.report(
    needs,
    others.filter((r) => !wakes(r)).map((r) => line(r)),
    after,
  );
};

export const wakeRule: {
  wakes: typeof wakes;
  top: typeof top;
  entryKind: typeof entryKind;
  line: typeof line;
  text: typeof text;
} = { wakes, top, entryKind, line, text };
