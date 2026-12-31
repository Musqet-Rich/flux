import { execFile } from 'node:child_process';

import { leftovers } from '../session/leftovers.ts';
import { type ProcessRow, processTable } from '../session/process-table.ts';
import { StartError } from '../start-error.ts';

// The processes that were started with something in this folder.
const startedFrom = (versions: string): Promise<number[]> =>
  new Promise((resolve, reject) => {
    execFile(
      '/bin/ps',
      ['-axww', '-o', 'pid=,args='],
      { encoding: 'utf8', maxBuffer: 67_108_864, timeout: 10_000 },
      (error, stdout) => {
        if (error !== null) {
          reject(
            new StartError(
              'The program "ps" does not work here, and fluxd needs it. Nothing was changed.',
            ),
          );
          return;
        }
        const lines = stdout.split('\n').filter((line) => line.includes(`${versions}/`));
        resolve(lines.map((line) => Number(line.trim().split(' ', 1)[0])));
      },
    );
  });

// The process and all that it started.
const treeOf = (top: number | undefined, rows: readonly ProcessRow[]): ReadonlySet<number> => {
  const children = Map.groupBy(rows, ({ parent }) => parent);
  const tree = new Set<number>();
  const add = (pid: number): void => {
    if (tree.has(pid)) return;
    tree.add(pid);
    for (const child of children.get(pid) ?? []) add(child.pid);
  };
  if (top !== undefined) add(top);
  return tree;
};

// The processes that were started with a file of this very program and are neither of the service nor of an
// agent, such as a fluxd that somebody started at a terminal, on whichever data folder, or an editor.
export const runsBeside = async (
  versions: string,
  service: number | undefined,
): Promise<number[]> => {
  const [found, rows] = await Promise.all([
    startedFrom(versions),
    processTable.read(leftovers.marker),
  ]);
  const marks = new Set(rows.flatMap(({ mark }) => (mark === undefined ? [] : [mark])));
  const ofAgents = [...marks].flatMap((mark) => leftovers.of(mark, rows)).map(({ pid }) => pid);
  const spared = new Set([process.pid, ...treeOf(service, rows), ...ofAgents]);
  return found.filter((pid) => !spared.has(pid));
};
