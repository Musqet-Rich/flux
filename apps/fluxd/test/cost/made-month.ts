import type { KnownEntry } from '@flux/protocol';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { type Draft, logStore } from '../../src/log/log-store.ts';
import { version } from '../../src/version.ts';
import { APP, BOX } from '../box-log.ts';
import type { WholeBox } from '../whole-box.ts';
import { writes } from '../writes.ts';
import { playedDays } from './played-days.ts';

export interface MonthSizes {
  readonly days: number;
  // How often in a day all 13 have work.
  readonly times: number;
  // Of ten sessions each, spread over all days.
  readonly closed: number;
}

export interface Month {
  // The newest of each title, so also of those that were closed.
  readonly sessions: ReadonlyMap<string, string>;
  // The 13 that are open.
  readonly open: readonly string[];
  readonly entries: number;
  // From the first stamp to the last, in days.
  readonly span: number;
}

const minute = 60_000;
const day = 24 * 60 * minute;
const uuid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu;
// A time of the made-up clock that they were played with.
const played = /\b170\d{10}\b/gu;

const isFull = (): boolean => true;

type Ids = Map<string, string>;

interface Writer {
  // The newest of each title so far.
  readonly sessions: Ids;
  // Writes a part as if it had begun at this time. Those of `lasting` keep their ids.
  readonly write: (part: readonly KnownEntry[], at: number, lasting?: Ids) => void;
  readonly written: () => Pick<Month, 'entries' | 'span'>;
}

const writer = ({ folder, box, app }: WholeBox, end: number): Writer => {
  let time = 0;
  const now = (): number => time;
  const store = logStore({ file: join(folder, 'log.db'), box: box.id, version, isFull, now });
  const [sessions, lasts]: [Ids, Ids] = [new Map(), new Map()];
  const stamps: number[] = [];
  // The same with ids and times of its own.
  const anew = (part: readonly KnownEntry[], shift: number, ids: Ids): Draft[] => {
    const text = JSON.stringify(
      part.map(({ kind, session, term, body }) => ({ kind, session, term, body })),
    )
      .replaceAll(uuid, (id) => {
        const known = lasts.get(id) ?? ids.get(id) ?? crypto.randomUUID();
        ids.set(id, known);
        return known;
      })
      .replaceAll(BOX, box.id)
      .replaceAll(APP, app.id)
      .replaceAll(played, (one) => String(Number(one) + shift));
    return JSON.parse(text) as Draft[];
  };
  const write: Writer['write'] = (part, at, lasting) => {
    const [from = 0, to = 0] = [part[0]?.time, part.at(-1)?.time];
    const shift = Math.round(Math.min(at, end - (to - from)) - from);
    for (const [index, draft] of anew(part, shift, lasting ?? new Map()).entries()) {
      const { kind, session = '', body } = draft;
      if (kind === 'session.created') sessions.set((body as { title: string }).title, session);
      time = (part[index]?.time ?? 0) + shift;
      for (const { stamp } of store.append([draft])) stamps.push(stamp);
    }
    for (const [old, its] of lasting ?? []) lasts.set(old, its);
  };
  const written: Writer['written'] = () => {
    store.close();
    const span = ((stamps.at(-1) ?? 0) - (stamps[0] ?? 0)) / day;
    return { entries: stamps.length, span };
  };
  return { sessions, write, written };
};

// Writes a month into the log of this box, which must not run, with the store of fluxd itself: what a real box
// wrote once is written many times, each time with ids and times of its own. The last of it is a minute ago.
export const madeMonth = async (
  whole: WholeBox,
  { days, times, closed }: MonthSizes,
): Promise<Month> => {
  // Only the month is written without waiting for the drive. The program that is measured writes as always.
  writes.quick();
  const parts = await playedDays();
  // It has a few entries of today. No stamp is ever lower than one before it, so with them all of the month would
  // count as just now.
  for (const end of ['', '-wal', '-shm'])
    rmSync(join(whole.folder, `log.db${end}`), { force: true });
  const end = performance.timeOrigin + performance.now() - minute;
  const start = end - days * day;
  const { sessions, write, written } = writer(whole, end);
  write(parts.opened, start - day / times, new Map());
  const open = [...sessions.values()];
  const rounds = days * times;
  let over = 0;
  for (let at = 0; at < rounds; at += 1) {
    const when = start + (at * day) / times;
    write(parts.worked, when);
    if (at % times === 0) write(parts.large, when);
    for (; over < Math.round(((at + 1) * closed) / rounds); over += 1) write(parts.closed, when);
  }
  return { sessions, open, ...written() };
};
