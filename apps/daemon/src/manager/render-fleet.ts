import { guards } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import { renderAccountUsage } from './render-account-usage.ts';

// What `flux_sessions_list` prints (ADR 0025, 0046): one line per session, then an indented line
// for its last report and one per question it is waiting on, and a closing line counting what the
// default scope hid. Read from the control socket's reply, so every field is checked here.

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
  asks?: ListedAsk[];
  lastReport?: unknown;
  contextTokens?: unknown;
  contextLevel?: unknown;
  account?: unknown;
  usage?: unknown;
}

interface Report {
  kind: string;
  summary: string;
  at: string;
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

const isReport = (v: unknown): v is Report =>
  isRecord(v) && isString(v['kind']) && isString(v['summary']) && isString(v['at']);

// One line per ask: its id, the question and any options, each part clipped.
const renderAsk = (a: ListedAsk): string => {
  const options = a.options === undefined ? '' : ` [options: ${clipLine(a.options.join(' | '))}]`;
  return `    waiting on ask ${a.askId}: ${clipLine(a.question)}${options}`;
};

// How long ago, as format-renewal.ts says how long until: `12m`, `2h10m` (`3h` on the hour), `2d`.
const ago = (at: string, now: number): string => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  if (minutes < 60) return `${String(minutes)}m`;
  if (minutes >= 24 * 60) return `${String(Math.floor(minutes / (24 * 60)))}d`;
  const rest = minutes % 60;
  return `${String(Math.floor(minutes / 60))}h${rest === 0 ? '' : `${String(rest)}m`}`;
};

// `    last: done 12m ago: PR #210 merged`; nothing for a session that has never reported, or a
// report whose time does not parse.
const renderReport = (report: unknown, now: number): string[] => {
  if (!isReport(report) || Number.isNaN(Date.parse(report.at))) return [];
  return [`    last: ${report.kind} ${ago(report.at, now)} ago: ${clipLine(report.summary)}`];
};

// `ctx 160k high` when the box has a size (ADR 0042 § 20); nothing for a session without one.
const context = (s: ListedSession): string => {
  if (!isInteger(s.contextTokens)) return '';
  const level = isString(s.contextLevel) ? ` ${s.contextLevel}` : '';
  return `  ctx ${String(Math.round(s.contextTokens / 1000))}k${level}`;
};

const renderSession = (s: ListedSession, now: number): string => {
  const line = `${s.session}  ${s.state}  ${s.harness}  ${s.branch}  ${s.title}${context(s)}${renderAccountUsage(s, now)}`;
  const asks = (s.asks ?? []).map((a) => renderAsk(a));
  return [line, ...renderReport(s.lastReport, now), ...asks].join('\n');
};

const hiddenLine = (hidden: number): string[] => {
  if (hidden === 0) return [];
  const noun = hidden === 1 ? '1 session' : `${String(hidden)} sessions`;
  return [
    `(${noun} hidden: in other repositories, not opened by you and not asking. Pass all: true to list them.)`,
  ];
};

export const renderFleet = (result: unknown, now: number): string => {
  const list = isRecord(result) && Array.isArray(result['sessions']) ? result['sessions'] : [];
  const rows = list.filter((s): s is ListedSession => isListed(s));
  const hidden = isRecord(result) && isInteger(result['hidden'], 0) ? result['hidden'] : 0;
  const lines = rows.length === 0 ? ['No sessions.'] : rows.map((s) => renderSession(s, now));
  return [...lines, ...hiddenLine(hidden)].join('\n');
};
