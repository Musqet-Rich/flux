import type { InboxEntry } from '../routing/inbox-entry.ts';

// The text of a wake (ADR 0042 § 8), pure: a header, then one line per entry. Each line is
// `[flux] <entry id> <child id> "<title>" <kind>: <text>`, the entry's text as the router stored
// that text (already flattened, escaped and capped), then what §§ 5, 7 and 22 add: its history,
// the other managers a copy went to, `idle` when the turn left the child quiet, and the
// operator's message when the operator was involved.
// Under it, indented, the turn's final reply (§ 22 R2): flattened, `[flux` escaped, capped at
// 4,000 characters with `… (N more characters)`. Every outcome kind renders (§ 22 R3): one whose
// text is empty says what happened in words.

export interface WakeEntry {
  entry: InboxEntry;
  // The child's title; its id when the store no longer knows it.
  title: string;
  // The text of the reply at `entry.replySeq`; null when there is none.
  reply: string | null;
}

const replyCap = 4000;

const flatten = (text: string): string => text.replaceAll(/\s+/gu, ' ').trim();

const escape = (text: string): string => text.replaceAll(/\[(flux)/giu, '\\[$1');

// A cut never splits a surrogate pair: a cut ending on a pair's first half drops it too.
const reply = (text: string): string => {
  const flat = escape(flatten(text));
  if (flat.length <= replyCap) return flat;
  const end = (flat.codePointAt(replyCap - 1) ?? 0) > 0xff_ff ? replyCap - 1 : replyCap;
  return `${flat.slice(0, end)}… (${String(flat.length - end)} more characters)`;
};

// What an outcome with no text of its own says.
const plain: Record<string, string> = {
  stopped: 'stopped without a report',
  crashed: 'the agent process exited mid-turn',
  restarted: 'the daemon restarted during its turn',
  idle: 'idle, nothing queued',
};

const body = (e: InboxEntry): string => {
  const extras = [
    e.history === '' ? '' : ` (was: ${e.history})`,
    e.also.length === 0 ? '' : ` (also sent to ${e.also.join(', ')})`,
    e.idle ? ` (${plain['idle'] ?? ''})` : '',
    e.operator === null ? '' : ` (operator involved: "${e.operator}")`,
  ];
  const text = e.text === '' ? (plain[e.kind] ?? e.kind) : e.text;
  return `${text}${extras.join('')}`;
};

const line = ({ entry, title, reply: text }: WakeEntry): string => {
  const head = `[flux] ${entry.id} ${entry.child} "${escape(flatten(title))}" ${entry.kind}: `;
  const under = text === null || flatten(text) === '' ? '' : `\n    ${reply(text)}`;
  return `${head}${body(entry)}${under}`;
};

// `tokens`: the manager's context size, null when unknown.
const render = (entries: readonly WakeEntry[], tokens: number | null): string => {
  const size = tokens === null ? 'unknown' : `${String(tokens)} tokens`;
  const header = `[flux wake] ${String(entries.length)} entries; context ${size}`;
  return [header, ...entries.map((e) => line(e))].join('\n');
};

export const wakeText: { render: typeof render; reply: typeof reply; replyCap: number } = {
  render,
  reply,
  replyCap,
};
