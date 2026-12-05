import { guards } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import { renderAccountUsage } from './render-account-usage.ts';
import type { ShownReport } from './report-line.ts';
import { reportLine } from './report-line.ts';

// What `flux_sessions_list` prints (ADR 0025, 0046): one line per session (an archived one marked
// so), then an indented line for its last report and one per question it is waiting on, and a
// closing line counting what the scope hid. Read from the control socket's reply, so every field is checked here.

const { isString, isRecord, isInteger, isOptional, isArrayOf } = guards;

interface ListedAsk {
  askId: string;
  question: string;
  options?: string[];
}

interface ListedSession {
  session: string;
  title: string;
  harness: string;
  state: string;
  repo: string;
  branch: string;
  archived?: unknown;
  asks?: ListedAsk[];
  lastReport?: unknown;
  contextTokens?: unknown;
  contextLevel?: unknown;
  account?: unknown;
  usage?: unknown;
}

const isAsk = (v: unknown): v is ListedAsk =>
  isRecord(v) &&
  isString(v['askId']) &&
  isString(v['question']) &&
  isOptional(v['options'], (o): o is string[] => isArrayOf(o, isString));

const isListed = (v: unknown): v is ListedSession =>
  isRecord(v) &&
  isString(v['session']) &&
  isString(v['title']) &&
  isString(v['harness']) &&
  isString(v['state']) &&
  isString(v['repo']) &&
  isString(v['branch']) &&
  isOptional(v['asks'], (a): a is ListedAsk[] => isArrayOf(a, isAsk));

const isReport = (v: unknown): v is ShownReport =>
  isRecord(v) && isString(v['kind']) && isString(v['summary']) && isString(v['at']);

// One line per ask: its id, the question and any options, each part clipped.
const renderAsk = (a: ListedAsk): string => {
  const options = a.options === undefined ? '' : ` [options: ${clipLine(a.options.join(' | '))}]`;
  return `    waiting on ask ${a.askId}: ${clipLine(a.question)}${options}`;
};

// `    last: done 12m ago: PR #210 merged` (report-line.ts); nothing for a session that has never
// reported, or a report whose time does not parse.
const renderReport = (s: ListedSession, now: number): string[] => {
  const report = s.lastReport;
  const line = isReport(report) ? reportLine(report, (s.asks ?? []).length > 0, now) : null;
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
  const asks = (s.asks ?? []).map((a) => renderAsk(a));
  return [line, ...renderReport(s, now), ...asks].join('\n');
};

// `(3 not under you and 41 archived hidden. Pass all: true to list them.)`, a zero part left out.
const hiddenLine = (hidden: number, archived: number): string[] => {
  const parts = [
    ...(hidden === 0 ? [] : [`${String(hidden)} not under you`]),
    ...(archived === 0 ? [] : [`${String(archived)} archived`]),
  ];
  if (parts.length === 0) return [];
  return [`(${parts.join(' and ')} hidden. Pass all: true to list them.)`];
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
