import { ids } from '@flux/protocol';

import { errorCode } from '../error-code.ts';
import { inBatches } from '../repos/in-batches.ts';
import { leftovers } from '../session/leftovers.ts';
import { LeftoversError } from '../session/leftovers-error.ts';
import { type ProcessRow, processTable } from '../session/process-table.ts';

export interface EndedAgents {
  // How many programs of these boxes ran before and do not any more.
  readonly ended: number;
  // A line for each that still runs, or that nobody can say it.
  readonly running: readonly string[];
  // A line for each of another box, which was left alone.
  readonly others: readonly string[];
}

const most = 20;

const read = (): Promise<ProcessRow[]> => processTable.read(leftovers.marker);

// Its number alone can be that of another one later.
const nameOf = ({ pid, born }: ProcessRow): string => `${String(pid)} ${born}`;

const marksIn = (rows: readonly ProcessRow[]): string[] => [
  ...new Set(rows.flatMap(({ mark }) => (mark === undefined ? [] : [mark]))),
];

// The name of a session begins with that of its box.
const isOf = (boxes: ReadonlySet<string>, mark: string): boolean =>
  ids.isSession(mark) && boxes.has(ids.boxOf(mark) ?? '');

// What the agents of these boxes have started, by the rule of fluxd itself.
const startedBy = (
  boxes: ReadonlySet<string>,
  rows: readonly ProcessRow[],
): (readonly [string, ProcessRow])[] =>
  marksIn(rows)
    .filter((mark) => isOf(boxes, mark))
    .flatMap((mark) => leftovers.of(mark, rows))
    .map((row) => [nameOf(row), row] as const);

// Nothing if it fails for a reason that is told of anyway.
const orNothing = async <T>(work: Promise<T>): Promise<T | undefined> => {
  try {
    return await work;
  } catch (error) {
    if (!(error instanceof LeftoversError)) throw error;
    return undefined;
  }
};

const called = async (pid: number): Promise<string> => {
  const program = await processTable.programOf(pid);
  return `process ${String(pid)}${program === undefined ? '' : ` (${program})`}`;
};

// One of another user, such as root, may not even be asked.
const mayEnd = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return errorCode(error) !== 'EPERM';
  }
};

const stillRuns = async ({ pid }: ProcessRow): Promise<string> =>
  `${await called(pid)} still runs. To end it: ${mayEnd(pid) ? '' : 'sudo '}kill ${String(pid)}`;

const leftAlone = async (rows: readonly ProcessRow[]): Promise<string[]> => {
  const named = await inBatches(
    rows.slice(0, most),
    4,
    async ({ pid }) => `${await called(pid)} is of an agent of another box, so it was left alone.`,
  );
  return rows.length > most ? [...named, `So are ${String(rows.length - most)} more.`] : named;
};

// Ends the fluxd of these boxes by what it is given, and then what their agents have left running. What has the
// mark of another box is not touched.
export const endAgents = async (
  boxes: ReadonlySet<string>,
  endFluxd: () => Promise<void>,
): Promise<EndedAgents> => {
  // fluxd ends most of it itself as it goes.
  const before = (await orNothing(read())) ?? [];
  await endFluxd();
  const rows = await orNothing(read());
  const [ours = [], others = []] = [true, false].map((is) =>
    marksIn(rows ?? []).filter((mark) => isOf(boxes, mark) === is),
  );
  // Whether each has gone is looked at below.
  await inBatches(ours, 4, (mark) => orNothing(leftovers.end(mark)));
  const after = await orNothing(read());
  if (rows === undefined || after === undefined) {
    const running = ['Whether something of it still runs could not be found out.'];
    return { ended: 0, running, others: [] };
  }
  const all = new Map([...startedBy(boxes, before), ...startedBy(boxes, rows)]);
  const now = new Set(after.map((row) => nameOf(row)));
  // One can have come only after that.
  const still = new Map([...all, ...startedBy(boxes, after)].filter(([name]) => now.has(name)));
  return {
    ended: [...all.keys()].filter((name) => !now.has(name)).length,
    running: await inBatches([...still.values()], 4, stillRuns),
    others: await leftAlone(others.flatMap((mark) => leftovers.of(mark, after))),
  };
};
