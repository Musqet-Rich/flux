import type { Command, QueueItem, Report, SessionState } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import type { LogStore } from '../src/log/log-store.ts';
import { Patience } from '../src/team/patience.ts';
import { wakeOf } from '../src/team/wake-of.ts';
import type { WhichWake } from '../src/team/which-wake.ts';
import { APP, boxLog } from './box-log.ts';
import { teamIn, type TeamWorld } from './team-world.ts';
import { tempFolder } from './temp-folder.ts';

type Item = Partial<QueueItem> & { readonly id: string };
type Said = Partial<Report>;

export interface WakeWorld extends TeamWorld {
  readonly now: () => number;
  readonly pass: (time: number) => void;
  // The files that are here whole, by their ids.
  readonly files: Set<string>;
  // Which managers get nothing. Nobody counts for it here.
  readonly patience: Patience;
  // The log written by hand, all of this session.
  readonly report: (session: string, id: string | readonly string[], said?: Said) => void;
  readonly state: (session: string, state?: Partial<SessionState>) => void;
  readonly item: (session: string, item: Item) => void;
  // Somebody writes to it, the operator unless a session is named, and its agent has it at once.
  readonly write: (session: string, id: string, manager?: string) => void;
  readonly command: (command: Partial<Command> & Pick<Command, 'id' | 'to' | 'name'>) => void;
  readonly result: (id: string, state: 'done' | 'refused' | 'failed', code?: string) => void;
  // A Stop of this turn, by the operator unless a session is named.
  readonly stop: (session: string, turn: string, by?: string) => void;
  readonly ended: (session: string, turn: string, how: string, reason?: string) => void;
  readonly asks: (manager: string) => WhichWake;
  // The same, once the manager was given what it says. Gives back the text, or what it said instead.
  readonly wakes: (manager: string) => string;
}

const start = 1_800_000_000_000;

type Writes = Omit<
  WakeWorld,
  keyof TeamWorld | 'now' | 'pass' | 'files' | 'patience' | 'asks' | 'wakes'
>;

const writesIn = (log: LogStore, now: () => number): Writes => {
  const item: Writes['item'] = (session, one) => {
    const body = { from: 'flux', mode: 'queue', status: 'given', message: null, ...one };
    log.append([{ kind: 'queue', session, term: 1, body }]);
  };
  const command: Writes['command'] = (one) => {
    const body = { args: {}, by: `app:${APP}`, until: now() + 1000, ...one };
    log.append([{ kind: 'command', body }]);
  };
  return {
    item,
    command,
    report: (session, id, said = {}) => {
      const bodyOf = (one: string): Report => {
        const its = { id: one, status: `says ${one}` };
        return { kind: 'done', needs: 'none', ...its, ...said };
      };
      const all = [id].flat().map((one) => bodyOf(one));
      log.append(all.map((body) => ({ kind: 'report', session, term: 1, body }) as const));
    },
    state: (session, state = {}) => {
      const body = { run: 'finished', doing: 'none', ...state };
      log.append([{ kind: 'session.state', session, term: 1, body }]);
    },
    write: (session, id, manager) => {
      const from = manager === undefined ? 'operator' : `session:${manager}`;
      const who = from === 'operator' ? {} : { by: from, term: 1 };
      const args = { message: { text: 'a word' }, mode: 'queue' };
      command({ id, to: session, name: 'session.send', args, ...who });
      item(session, { id, from });
      const body = { id, from, turn: `turn-${id}`, text: 'a word' };
      log.append([{ kind: 'msg.user', session, term: 1, body }]);
    },
    result: (id, state, code) => {
      log.append([{ kind: 'command.result', body: { id, state, code: code ?? null } }]);
    },
    stop: (session, turn, by) => {
      const id = `stop-${turn}-${by === undefined ? 'operator' : 'session'}`;
      const who = by === undefined ? {} : { by: `session:${by}`, term: 1 };
      command({ id, to: session, name: 'session.stop', args: { turn }, ...who });
    },
    ended: (session, turn, how, reason) => {
      const usage = [{ name: 'a-model', input: 1, output: 1 }];
      const body = { turn, how, reason: reason ?? null, read: [], usage };
      log.append([{ kind: 'turn.ended', session, term: 1, body }]);
    },
  };
};

const named = (ids: readonly string[]): { id: string }[] => ids.map((id) => ({ id }));

// A log with a clock of its own, in which a test writes what became of a team.
export const wakeWorld = async (): Promise<WakeWorld> => {
  let time = start;
  const now = (): number => time;
  const { store: log } = boxLog(await tempFolder(), now);
  onTestFinished(log.close);
  const writes = writesIn(log, now);
  let wakes = 0;
  const files = new Set<string>();
  const patience = new Patience();
  const attachments = {
    path: ({ id }: { readonly id: string }) => (files.has(id) ? `/files/${id}` : undefined),
  };
  const asks = (manager: string): WhichWake =>
    wakeOf.now({ log, attachments, patience }, manager, time);
  return {
    log,
    ...teamIn(log),
    ...writes,
    now,
    files,
    patience,
    pass: (more) => {
      time += more;
    },
    asks,
    wakes: (manager) => {
      const what = asks(manager);
      if (what.do !== 'wake') return what.do;
      wakes += 1;
      const { text, reports, orders, stuck } = what.holds;
      const holds = { reports: named(reports), orders: named(orders), stuck: named(stuck) };
      writes.item(manager, { id: `wake-${String(wakes)}`, what: 'wake', ...holds });
      return text;
    },
  };
};
