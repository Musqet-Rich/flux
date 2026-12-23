import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The record a self-update leaves for the daemon it restarts into (ADR 0042 §§ 12, 20; ADR
// 0048): written as the old daemon stops to swap itself, read and removed by the first start
// after it. Only a marker written in the 5 minutes before that start counts, so a crash-looping
// release followed by a manual start is not taken for a self-update. After a self-update, held
// writes are delivered; after any other start they are dropped. Since ADR 0048 the marker also
// carries the versions and each session whose agent process the restart stopped, with the tasks it
// had open, for the message each is sent after the start. A marker written by a daemon before that is a bare ISO
// time: still a self-update, with nobody to tell.

export interface StoppedTask {
  // Its `task.started` id; absent from an older build's record.
  id?: string;
  description: string;
  agentType?: string;
}

export interface StoppedSession {
  session: string;
  tasks: StoppedTask[];
  // It was waiting on a `flux_ask`, which the restart answered `aborted`. Only a daemon from before
  // ADR 0063 slice 9 writes it: the one this build updates from.
  asking?: true;
  // It was idle with nothing open: only a timer it had set may be lost.
  idle: boolean;
  // Its turn was running: a tool call it was in failed as the daemon stopped.
  running: boolean;
}

export interface SelfUpdate {
  from: string | null;
  to: string | null;
  sessions: StoppedSession[];
}

// Beside the marker, every clean stop leaves what it stopped (`last-stop`), for the managers'
// entries (delivery/restart-entries.ts). It is a file of its own so that an ordinary restart is
// never taken for a self-update, by this build or an older one. A crash leaves none.

const file = 'self-update';
const stopFile = 'last-stop';
const freshMs = 5 * 60_000;

// Written beside the file and renamed over it, so a start never reads half a record.
const replace = (path: string, body: string): void => {
  writeFileSync(`${path}.tmp`, body);
  renameSync(`${path}.tmp`, path);
};

const write = (dataDir: string, now: Date, record?: SelfUpdate): void => {
  const body = record === undefined ? now.toISOString() : JSON.stringify({ at: now, ...record });
  replace(join(dataDir, file), body);
};

const writeStop = (dataDir: string, now: Date, sessions: readonly StoppedSession[]): void => {
  replace(join(dataDir, stopFile), JSON.stringify({ at: now, sessions }));
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

const taskOf = (v: unknown): StoppedTask[] => {
  if (!isRecord(v) || typeof v['description'] !== 'string') return [];
  const type = text(v['agentType']);
  const id = text(v['id']);
  return [
    {
      ...(id === null ? {} : { id }),
      description: v['description'],
      ...(type === null ? {} : { agentType: type }),
    },
  ];
};

const sessionOf = (v: unknown): StoppedSession[] => {
  if (!isRecord(v) || typeof v['session'] !== 'string') return [];
  const tasks = Array.isArray(v['tasks']) ? v['tasks'].flatMap(taskOf) : [];
  const asking = v['asking'] === true ? { asking: true as const } : {};
  return [
    {
      session: v['session'],
      tasks,
      ...asking,
      idle: v['idle'] === true,
      running: v['running'] === true,
    },
  ];
};

// The time it was written and what it says; a bare time (a marker from before ADR 0048), or a
// record that is not one, says nothing beyond the time.
const parse = (body: string): { written: number; record: SelfUpdate } => {
  const bare = { from: null, to: null, sessions: [] };
  if (!body.startsWith('{')) return { written: Date.parse(body), record: bare };
  let v: unknown;
  try {
    v = JSON.parse(body);
  } catch {
    return { written: Number.NaN, record: bare };
  }
  if (!isRecord(v)) return { written: Number.NaN, record: bare };
  const sessions = Array.isArray(v['sessions']) ? v['sessions'].flatMap(sessionOf) : [];
  const record = { from: text(v['from']), to: text(v['to']), sessions };
  return { written: Date.parse(text(v['at']) ?? ''), record };
};

// The file's text, the file removed; null when there was none.
const take = (path: string): string | null => {
  let body: string;
  try {
    body = readFileSync(path, 'utf8').trim();
  } catch {
    return null;
  }
  rmSync(path, { force: true });
  return body;
};

// What the last clean stop stopped, however long ago; nothing after a crash, or when unreadable.
const consumeStop = (dataDir: string): StoppedSession[] => {
  const body = take(join(dataDir, stopFile));
  return body === null ? [] : parse(body).record.sessions;
};

// The record when a fresh marker was there; null when none was, or it was stale or unreadable.
// Removed either way.
const consume = (dataDir: string, now: Date): SelfUpdate | null => {
  const body = take(join(dataDir, file));
  if (body === null) return null;
  const { written, record } = parse(body);
  const age = now.getTime() - written;
  return Number.isFinite(age) && age >= 0 && age <= freshMs ? record : null;
};

export const selfUpdateMarker: {
  write: typeof write;
  consume: typeof consume;
  writeStop: typeof writeStop;
  consumeStop: typeof consumeStop;
} = { write, consume, writeStop, consumeStop };
