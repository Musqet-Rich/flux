import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { shallowReactive } from 'vue';

// The few events of a session's log that what the screen derives from the whole log needs:
// pending comments, held writes, tasks, turns, message quotes, the PR, the diff base. Most of a
// long log is tool output, which none of them reads, so a screen can hold these for the whole
// session without holding the session (architecture.md § PWA).
//
// Kept by exclusion: the types named here are left out and every other one is kept, one this app
// does not know included, so a type added later reaches the folds without a change here. A fold
// over `list` must therefore not read a type left out.

export interface SessionFacts {
  // In seq order, and only ever appended to, so a fold can be kept up over it (log-fold.ts).
  list: FluxEvent[];
  // Readings of which only the newest counts, by `latestKey`: they repeat too often to list.
  latest: Map<string, FluxEvent>;
  // The last event taken in, kept or not.
  lastSeq: number;
  // How many of `list` this device's storage holds (facts-cache.ts).
  saved: number;
}

const leftOut = new Set(['tool.start', 'tool.end', 'raw', 'rate_limit']);
const newestOnly = new Set(['files.changed', 'task.progress']);

const mergeSize = 1024;

const progressKey = (taskId: string): string => `task.progress:${taskId}`;

// A subagent's messages show in its own chat alone; its tasks and changed files are the session's.
const isSubagentMessage = (event: FluxEvent): boolean =>
  event.parent !== undefined && (event.type === 'msg.user' || event.type === 'msg.assistant');

// `lastSeq` is where the log they will be gathered from is up to.
const empty = (lastSeq = 0): SessionFacts =>
  shallowReactive({
    list: shallowReactive<FluxEvent[]>([]),
    latest: shallowReactive(new Map<string, FluxEvent>()),
    lastSeq,
    saved: 0,
  });

const takeNewest = (facts: SessionFacts, event: FluxEvent): void => {
  if (!fluxEvent.isKnown(event)) return;
  if (event.type === 'files.changed') facts.latest.set(event.type, event);
  if (event.type !== 'task.progress') return;
  const key = progressKey(event.payload.taskId);
  // A note without a token count leaves the last one standing.
  const tokens = event.payload.tokens ?? tokensOf(facts.latest.get(key));
  const payload = tokens === undefined ? event.payload : { ...event.payload, tokens };
  facts.latest.set(key, { ...event, payload });
};

const tokensOf = (event: FluxEvent | undefined): number | undefined =>
  event !== undefined && fluxEvent.isKnown(event) && event.type === 'task.progress'
    ? event.payload.tokens
    : undefined;

// Takes the log's next events, in seq order; any already taken are skipped.
const take = (facts: SessionFacts, events: readonly FluxEvent[]): void => {
  const kept: FluxEvent[] = [];
  for (const event of events) {
    if (event.seq <= facts.lastSeq) continue;
    facts.lastSeq = event.seq;
    if (newestOnly.has(event.type)) takeNewest(facts, event);
    else if (!leftOut.has(event.type) && !isSubagentMessage(event)) kept.push(event);
  }
  if (kept.length > 0) facts.list.push(...kept);
};

// Takes in what `later` gathered from the events straight after these. A long log's worth goes in
// a step at a time: it can be more than one spread can pass.
const merge = (facts: SessionFacts, later: SessionFacts): void => {
  for (let n = 0; n < later.list.length; n += mergeSize)
    facts.list.push(...later.list.slice(n, n + mergeSize));
  for (const event of later.latest.values()) takeNewest(facts, event);
  facts.lastSeq = Math.max(facts.lastSeq, later.lastSeq);
};

// The session's changed files as its log last had them, null before any.
const changedFiles = (facts: SessionFacts | undefined) => {
  const event = facts?.latest.get('files.changed');
  return event !== undefined && fluxEvent.isKnown(event) && event.type === 'files.changed'
    ? event.payload.files
    : null;
};

// What a task last said it was doing, null before it has.
const progressOf = (facts: SessionFacts | undefined, taskId: string) => {
  const event = facts?.latest.get(progressKey(taskId));
  return event !== undefined && fluxEvent.isKnown(event) && event.type === 'task.progress'
    ? event.payload
    : null;
};

export const sessionFacts: {
  empty: typeof empty;
  take: typeof take;
  merge: typeof merge;
  changedFiles: typeof changedFiles;
  progressOf: typeof progressOf;
} = { empty, take, merge, changedFiles, progressOf };
