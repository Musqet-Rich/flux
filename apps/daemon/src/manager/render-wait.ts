import type { SessionState } from '@flux/protocol';

import type { LastReport } from '../attention/last-report.ts';
import { clipLine } from '../clip-line.ts';
import type { OpenAsk } from '../create-ask-registry.ts';
import { reportLine } from './report-line.ts';
import type { WaitEnd, WaitUntil } from './wait-met.ts';

// What `flux_session_wait` returns (ADR 0046 § 1): how the wait ended, then the target's state,
// the writes it has not yet run, the questions it is waiting on and its last report, so the
// manager can act on it without a `flux_session_read`.

export type WaitOutcome = WaitEnd | 'timeout' | 'cancelled';

export interface WaitShown {
  outcome: WaitOutcome;
  until: WaitUntil;
  target: string;
  waitedMs: number;
  state: SessionState;
  archived: boolean;
  pending: string[];
  asks: OpenAsk[];
  report: LastReport | null;
  now: number;
}

const what: Record<WaitEnd, string> = {
  met: '',
  archived: 'was archived',
  ended: 'ended (its agent is gone)',
  asked: 'asked a question',
  idle: 'is idle with nothing pending',
  done: 'reported done',
  blocked: 'reported blocked',
};

const metText: Record<WaitUntil, string> = {
  idle: what.idle,
  question: what.asked,
  done: what.done,
  blocked: what.blocked,
};

const minutes = (ms: number): string => `${String(Math.round(ms / 60_000))}m`;

const headline = (w: WaitShown): string => {
  if (w.outcome === 'met') return `met: ${w.target} ${metText[w.until]}`;
  if (w.outcome === 'cancelled') return `cancelled while waiting for ${w.until}`;
  if (w.outcome === 'timeout') {
    return `timed out after ${minutes(w.waitedMs)} waiting for ${w.until}`;
  }
  return `ended early: ${w.target} ${what[w.outcome]} (you waited for ${w.until})`;
};

const askLine = (a: OpenAsk): string => {
  const options = a.options === undefined ? '' : ` [options: ${clipLine(a.options.join(' | '))}]`;
  return `waiting on ask ${a.askId}: ${clipLine(a.question)}${options}`;
};

export const renderWait = (w: WaitShown): string => {
  const state = `state: ${w.state}${w.archived ? ' (archived)' : ''}`;
  const pending = w.pending.map((line) => `pending: ${line}`);
  const last = w.report === null ? null : reportLine(w.report, w.asks.length > 0, w.now);
  const tail = last === null ? [] : [last];
  return [headline(w), state, ...pending, ...w.asks.map((a) => askLine(a)), ...tail].join('\n');
};
