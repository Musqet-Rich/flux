import { guards } from '@flux/protocol';

import { renderAccountUsage } from './render-account-usage.ts';
import type { ShownReport } from './report-line.ts';
import { reportLine } from './report-line.ts';

// What `flux_read` with no target prints (ADR 0025, 0046, 0063 § 2): one line per session (an
// archived one marked so), then an indented line for its last report in full, and a closing line counting what the scope hid. Read from the
// control socket's reply, so every field is checked here.

const { isString, isRecord, isInteger } = guards;

interface ListedSession {
  session: string;
  title: string;
  harness: string;
  state: string;
  repo: string;
  branch: string;
  archived?: unknown;
  lastReport?: unknown;
  contextTokens?: unknown;
  contextLevel?: unknown;
  account?: unknown;
  usage?: unknown;
}

const isListed = (v: unknown): v is ListedSession =>
  isRecord(v) &&
  isString(v['session']) &&
  isString(v['title']) &&
  isString(v['harness']) &&
  isString(v['state']) &&
  isString(v['repo']) &&
  isString(v['branch']);

const isReport = (v: unknown): v is ShownReport =>
  isRecord(v) && isString(v['kind']) && isString(v['summary']) && isString(v['at']);

// `    last: done 12m ago: PR #210 merged` (report-line.ts); nothing for a session that has never
// reported, or a report whose time does not parse.
const renderReport = (s: ListedSession, now: number): string[] => {
  const report = s.lastReport;
  const line = isReport(report) ? reportLine(report, now) : null;
  return line === null ? [] : [`    ${line}`];
};

// `ctx 160k high` when the box has a size (ADR 0042 § 20); nothing for a session without one.
const context = (s: ListedSession): string => {
  if (!isInteger(s.contextTokens)) return '';
  const level = isString(s.contextLevel) ? ` ${s.contextLevel}` : '';
  return `  ctx ${String(Math.round(s.contextTokens / 1000))}k${level}`;
};

const renderSession = (s: ListedSession, now: number): string => {
  const state = s.archived === true ? `${s.state} archived` : s.state;
  const line = `${s.session}  ${state}  ${s.harness}  ${s.branch}  ${s.title}${context(s)}${renderAccountUsage(s, now)}`;
  return [line, ...renderReport(s, now)].join('\n');
};

// `(3 not under you and 41 archived hidden.)`, a zero part left out.
const hiddenLine = (hidden: number, archived: number): string[] => {
  const parts = [
    ...(hidden === 0 ? [] : [`${String(hidden)} not under you`]),
    ...(archived === 0 ? [] : [`${String(archived)} archived`]),
  ];
  if (parts.length === 0) return [];
  return [`(${parts.join(' and ')} hidden.)`];
};

const countOf = (result: unknown, key: string): number => {
  const n = isRecord(result) ? result[key] : undefined;
  return isInteger(n, 0) ? n : 0;
};

export const renderFleet = (result: unknown, now: number): string => {
  const list = isRecord(result) && Array.isArray(result['sessions']) ? result['sessions'] : [];
  const rows = list.filter((s): s is ListedSession => isListed(s));
  const lines = rows.length === 0 ? ['No sessions.'] : rows.map((s) => renderSession(s, now));
  const hidden = hiddenLine(countOf(result, 'hidden'), countOf(result, 'hiddenArchived'));
  return [...lines, ...hidden].join('\n');
};
