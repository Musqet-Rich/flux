import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { LeftoversError } from './leftovers-error.ts';

export interface ProcessRow {
  readonly pid: number;
  readonly parent: number;
  // When it began, as the system tells it. With its number it names a process for good, as
  // another one can have the number later.
  readonly born: string;
  // The value of the variable that was asked for, in the environment it was started with.
  readonly mark?: string;
  // Of an app that somebody opened on a Mac, or a program that it started: which one it is.
  readonly app?: string;
}

// macOS gives each app that is opened a value of its own for this, whatever it was opened from.
const serviceName = 'XPC_SERVICE_NAME';

// Every process with its whole environment, on a machine that runs many.
const most = 64 * 1024 * 1024;

const ps = (args: readonly string[]): Promise<string[]> =>
  new Promise((resolve, reject) => {
    // So that dates always look the same.
    const options = { env: { LC_ALL: 'C' }, maxBuffer: most, timeout: 10_000 };
    execFile('/bin/ps', args, options, (error, output) => {
      if (error) reject(new LeftoversError(`ps gave ${String(error.code)}`));
      else resolve(output.split('\n'));
    });
  });

// `Z` is one that has ended and that nobody has asked about yet.
const listed = /^\s*(?<pid>\d+)\s+(?<parent>\d+)\s+(?<state>\S+)\s+(?<born>(?:\S+\s+){4}\S+)\s*/u;
const numbered = /^\s*(?<pid>\d+) (?<rest>.*)$/u;

const valueOf = (environment: readonly string[], name: string): string | undefined =>
  environment.find((one) => one.startsWith(`${name}=`))?.slice(name.length + 1);

// `ps -E` puts the environment behind the command. The command as it is without that is cut off
// first, so that one that only names the variable is not taken for one that has it.
const parseMac = (
  list: readonly string[],
  environments: readonly string[],
  name: string,
): ProcessRow[] => {
  const behind = new Map(
    environments.flatMap((line) => {
      const { pid, rest } = numbered.exec(line)?.groups ?? {};
      return pid === undefined || rest === undefined ? [] : [[Number(pid), rest] as const];
    }),
  );
  return list.flatMap((line) => {
    const found = listed.exec(line);
    const { pid, parent, state = '', born = '' } = found?.groups ?? {};
    if (!found || state.startsWith('Z')) return [];
    const command = line.slice(found[0].length);
    const all = behind.get(Number(pid)) ?? '';
    const environment = all.startsWith(command) ? all.slice(command.length).split(' ') : [];
    const mark = valueOf(environment, name);
    const service = valueOf(environment, serviceName);
    const app = service?.startsWith('application.') === true ? service : undefined;
    return [
      {
        pid: Number(pid),
        parent: Number(parent),
        born,
        ...(mark !== undefined && { mark }),
        ...(app !== undefined && { app }),
      },
    ];
  });
};

const readMac = async (name: string): Promise<ProcessRow[]> => {
  const [list, environments] = await Promise.all([
    ps(['-A', '-ww', '-o', 'pid=,ppid=,stat=,lstart=,args=']),
    ps(['-A', '-ww', '-E', '-o', 'pid=,args=']),
  ]);
  return parseMac(list, environments, name);
};

const readOne = async (pid: number, name: string): Promise<ProcessRow[]> => {
  const [stat, environment] = await Promise.allSettled([
    readFile(`/proc/${String(pid)}/stat`, 'utf8'),
    readFile(`/proc/${String(pid)}/environ`, 'utf8'),
  ]);
  // It ended meanwhile.
  if (stat.status === 'rejected') return [];
  // The name of the program comes before, in brackets, and can hold anything.
  const [state, parent, ...more] = stat.value.slice(stat.value.lastIndexOf(')') + 2).split(' ');
  if (state === 'Z' || state === 'X') return [];
  // That of another user cannot be read, and is none of ours.
  const all = environment.status === 'fulfilled' ? environment.value.split('\0') : [];
  const mark = valueOf(all, name);
  // The 22nd field of all.
  const born = more[17] ?? '';
  return [{ pid, parent: Number(parent), born, ...(mark !== undefined && { mark }) }];
};

const readLinux = async (name: string): Promise<ProcessRow[]> => {
  const pids = (await readdir('/proc')).filter((one) => /^\d+$/u.test(one)).map(Number);
  return (await Promise.all(pids.map((pid) => readOne(pid, name)))).flat();
};

const isMac = process.platform === 'darwin';

const fitToShow = (name: string): string | undefined =>
  /^[\w.+-]{1,64}$/u.test(name) ? name : undefined;

// Linux has a name of its own for it too, but that is the one of a thread: any program in Node would
// be called `MainThread`.
// A program can write a title over all of it, and what follows a blank there may be anything.
const nameOnLinux = (command: string): string | undefined => {
  const [first = ''] = command.split('\0');
  return /\s/u.test(first) ? undefined : fitToShow(basename(first));
};

const calledOnLinux = async (pid: number): Promise<string | undefined> =>
  nameOnLinux(await readFile(`/proc/${String(pid)}/cmdline`, 'utf8'));

const calledOnMac = async (pid: number): Promise<string | undefined> =>
  fitToShow((await ps(['-o', 'ucomm=', '-p', String(pid)])).join('\n').trim());

// Of what this process runs, only the name, as what stands behind it can hold a password. Nothing if
// it cannot be told, or is not fit to be shown. Never rejects.
const programOf = async (pid: number): Promise<string | undefined> => {
  try {
    return await (isMac ? calledOnMac : calledOnLinux)(pid);
  } catch {
    return undefined;
  }
};

// All processes that run on this machine, with the value of this variable where one has it. Of a
// Mac's own programs, such as its shells, nobody can see the environment.
export const processTable: {
  read: (name: string) => Promise<ProcessRow[]>;
  programOf: typeof programOf;
  parseMac: typeof parseMac;
  nameOnLinux: typeof nameOnLinux;
  serviceName: string;
} = { read: isMac ? readMac : readLinux, programOf, parseMac, nameOnLinux, serviceName };
