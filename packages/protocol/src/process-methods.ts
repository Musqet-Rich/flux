import { guards } from './guards.ts';

// The process registry's calls (ADR 0063 § 14, protocol.md § 7), merged into `RpcMethods`, and the
// shape of one row, which the `process` ephemeral (§ 6) also carries. The registry only tracks:
// nothing here limits a process, and only an archive, a delete or `process.stop` signals one.

// A live process a session's agent started: `command` is its command line as `ps` shows it,
// `started` its start time (ISO 8601, to the second), which with `pid` names it.
export interface ProcessEntry {
  pid: number;
  command: string;
  started: string;
}

export interface ProcessMethods {
  // The session's live processes as last sampled, oldest first. A daemon before this answers
  // `not_found`, which the device reads as no list.
  'process.list': { params: { session: string }; result: { processes: ProcessEntry[] } };
  // SIGTERM, then SIGKILL after the close grace, to a process recorded under the session.
  // `not_found` for a pid not recorded under it; a process already gone is not an error.
  'process.stop': { params: { session: string; pid: number }; result: Record<string, never> };
}

const { isRecord, isString, isInteger, isArrayOf } = guards;

const isEmpty = (v: unknown): v is Record<string, never> =>
  isRecord(v) && Object.keys(v).length === 0;

const isEntry = (v: unknown): v is ProcessEntry =>
  isRecord(v) && isInteger(v['pid'], 1) && isString(v['command']) && isString(v['started']);

type Params = { [M in keyof ProcessMethods]: (v: unknown) => v is ProcessMethods[M]['params'] };

const params: Params = {
  'process.list': (v): v is ProcessMethods['process.list']['params'] =>
    isRecord(v) && isString(v['session']),
  'process.stop': (v): v is ProcessMethods['process.stop']['params'] =>
    isRecord(v) && isString(v['session']) && isInteger(v['pid'], 1),
};

type Results = { [M in keyof ProcessMethods]: (v: unknown) => v is ProcessMethods[M]['result'] };

// Results' guards, spread into rpc-results.ts's.
const results: Results = {
  'process.list': (v): v is ProcessMethods['process.list']['result'] =>
    isRecord(v) && isArrayOf(v['processes'], isEntry),
  'process.stop': isEmpty,
};

export const processMethods: { params: Params; results: Results; isEntry: typeof isEntry } = {
  params,
  results,
  isEntry,
};
