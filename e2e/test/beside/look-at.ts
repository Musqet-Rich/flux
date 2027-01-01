import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import { join, relative } from 'node:path';

// Far longer than any of it takes.
const longest = 30_000;

const run = (
  program: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<string> =>
  new Promise((resolve, reject) => {
    const how = { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: longest } as const;
    execFile(program, args, how, (error, said) => {
      if (error)
        reject(
          new Error(`${program} failed, or took longer than ${String(longest / 1000)} seconds`, {
            cause: error,
          }),
        );
      else resolve(said);
    });
  });

export interface LeftOut {
  readonly path: RegExp;
  readonly why: string;
  // It is written at any time, but it may not go.
  readonly isThere?: true;
}

export interface Place {
  // All that is in it is compared: names, rights and bytes.
  readonly root: string;
  // But for these, by their path in it. A file that is new and not among them is a difference.
  readonly leftOut: readonly LeftOut[];
  readonly env: Readonly<Record<string, string>>;
  // A repo that both use.
  readonly repo: string;
  // The branches of whoever acts, which may come and go, and the folder of its worktrees by its path in
  // the root.
  readonly others: { readonly branches: RegExp; readonly worktrees: RegExp };
  // The programs, with all that they have started.
  readonly programs: readonly number[];
  readonly relay: string;
  // What the program itself says, by a name for it: what it keeps in files that are left out.
  readonly asks: Readonly<Record<string, () => Promise<unknown>>>;
}

// Each thing by its kind and name, with all that is compared of it.
export type Seen = ReadonlyMap<string, string>;
type Row = readonly [string, string];

const inFile = async (path: string, found: Stats): Promise<string> => {
  const rights = (found.mode % 0o1000).toString(8);
  if (found.isSymbolicLink()) return `link to ${await readlink(path)}`;
  if (found.isDirectory()) return `folder ${rights}`;
  // Such as a socket.
  if (!found.isFile()) return `other ${rights}`;
  const hash = createHash('sha256').update(await readFile(path));
  return `file ${rights} ${String(found.size)} ${hash.digest('hex')}`;
};

const filesOf = async (
  place: Pick<Place, 'root' | 'leftOut'>,
  folder = place.root,
): Promise<Row[]> => {
  const all = await Promise.all(
    (await readdir(folder)).map(async (name): Promise<Row[]> => {
      const path = join(folder, name);
      const here = relative(place.root, path);
      const out = place.leftOut.filter((one) => one.path.test(here));
      if (out.some(({ isThere }) => isThere)) return [[`file ${here}`, 'is there']];
      if (out.length > 0) return [];
      const found = await lstat(path);
      const row: Row = [`file ${here}`, await inFile(path, found)];
      const within = found.isDirectory() ? await filesOf(place, path) : [];
      return [row].concat(within);
    }),
  );
  return all.flat();
};

const lines = (text: string): string[] => text.split('\n').filter((one) => one !== '');

const gitOf = async ({ root, env, repo, others }: Place): Promise<Row[]> => {
  // Without the second, a mere look could write.
  const how = { ...env, GIT_OPTIONAL_LOCKS: '0' };
  const git = (folder: string, ...args: readonly string[]): Promise<string> =>
    run('git', ['-C', folder, ...args], how);
  const [refs, trees, config] = await Promise.all([
    git(repo, 'for-each-ref', '--format=%(refname) %(objectname)'),
    git(repo, 'worktree', 'list', '--porcelain'),
    git(repo, 'config', '--local', '--list'),
  ]);
  const own = trees
    .split('\n\n')
    .filter((one) => one !== '')
    .map((one) => ({ one, folder: /^worktree (.*)$/mu.exec(one)?.[1] ?? '' }))
    .filter(({ folder }) => !others.worktrees.test(relative(root, folder)));
  const states = await Promise.all(
    own.map(async ({ one, folder }): Promise<Row> => {
      const status = await git(folder, 'status', '--porcelain', '--branch').catch(String);
      return [`worktree ${folder}`, `${one}\n${status}`];
    }),
  );
  return [
    ...states,
    ...lines(refs)
      .map((one): Row => [`branch ${one.split(' ')[0] ?? ''}`, one])
      .filter(([name]) => !others.branches.test(name)),
    ...lines(config).map((one): Row => [`config ${one}`, '']),
  ];
};

const listed = /^\s*(?<pid>\d+)\s+(?<parent>\d+)\s+(?<born>(?:\S+\s+){4}\S+)\s+(?<command>.*)$/u;

interface Process {
  readonly pid: string;
  readonly parent: string;
  readonly born: string;
  readonly command: string;
}

// By number and start, as a number is given again.
const processesOf = async ({ programs }: Place): Promise<Row[]> => {
  const table = await run('ps', ['-A', '-ww', '-o', 'pid=,ppid=,lstart=,command='], {
    ...process.env,
    LC_ALL: 'C',
  });
  const all = lines(table).flatMap((line): Process[] => {
    const { pid = '', parent = '', born = '', command = '' } = listed.exec(line)?.groups ?? {};
    return pid === '' ? [] : [{ pid, parent, born, command }];
  });
  const under = (pid: string): Process[] =>
    all.filter(({ parent }) => parent === pid).flatMap((one) => [one].concat(under(one.pid)));
  return programs
    .map(String)
    .flatMap((number) => all.filter(({ pid }) => pid === number).concat(under(number)))
    .map(({ pid, born, command }) => [`process ${pid} of ${born}`, command]);
};

// One that hangs is no answer to compare: it would be the same before and after.
const relayOf = async ({ relay }: Place, limit: number): Promise<Row> => {
  try {
    const answer = await fetch(`${relay}/healthz`, { signal: AbortSignal.timeout(limit) });
    return [`relay ${relay}`, `${String(answer.status)} ${await answer.text()}`];
  } catch (error) {
    if (!(error instanceof DOMException)) return [`relay ${relay}`, 'nobody answers'];
    const why = `the relay at ${relay} takes longer than ${String(limit / 1000)} seconds to answer`;
    throw new TypeError(why, { cause: error });
  }
};

// All that belongs to one of the two, and what neither may touch, as it is now.
const now = async (place: Place, limit = longest): Promise<Seen> => {
  const first = await processesOf(place);
  const rows = await Promise.all([filesOf(place), gitOf(place)]);
  const relay = await relayOf(place, limit);
  const said = await Promise.all(
    Object.entries(place.asks).map(async ([name, ask]): Promise<Row> => [
      `answer ${name}`,
      JSON.stringify(await ask()),
    ]),
  );
  // One that is gone at the second look was started for a moment, as `ps` and `git` are.
  const still = new Set((await processesOf(place)).map(([name]) => name));
  const lasting = first.filter(([name, command]) => still.has(name) && !/^\S*ps /u.test(command));
  return new Map([...rows.flat(), relay, ...said, ...lasting]);
};

// What is another one, new or gone, in words. Empty if all is the same.
const differences = (before: Seen, after: Seen): string[] =>
  [...new Set([...before.keys(), ...after.keys()])].toSorted().flatMap((name) => {
    if (!after.has(name)) return [`gone: ${name}`];
    if (!before.has(name)) return [`new: ${name}`];
    return before.get(name) === after.get(name) ? [] : [`changed: ${name}`];
  });

export const lookAt = { now, differences };
