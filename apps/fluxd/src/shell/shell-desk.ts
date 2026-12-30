import { sep } from 'node:path';

import type { Methods, ReadsFrom } from '../answers/reading.ts';
import { refusal } from '../answers/refusal.ts';
import { whereIs } from '../answers/where-is.ts';
import { isFolder } from '../is-folder.ts';
import { shellEnv } from './shell-env.ts';
import type { ShellLimits } from './shell-limits.ts';
import { shellLimits } from './shell-limits.ts';
import { ShellRun } from './shell-run.ts';

export interface ShellDeskOptions extends Pick<ReadsFrom, 'self' | 'store' | 'members'> {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  // Where a command runs that is for no session.
  readonly reposFolder: string;
  readonly limits?: ShellLimits;
}

export interface ShellDesk {
  // What the app that is this member can ask.
  asks: (app: string) => Methods;
  // Whether a command still runs that was started in this folder, or in one in it.
  hasCommand: (folder: string) => boolean;
  // Ends every command at once.
  close: () => void;
}

// The last command of one app at one place: a session, or the box itself.
interface Kept {
  readonly app: string;
  readonly id: string;
  readonly folder: string;
  readonly run: ShellRun;
}

const unknown = refusal('not_found', 'this box does not know that command any more');

// Where a command would run, or why none can.
const folderOf = (
  { reposFolder, ...from }: ShellDeskOptions,
  app: string,
  session: string | undefined,
): string | ReturnType<typeof refusal> => {
  // Its line ends a moment after it was removed, and a question may still have waited there.
  if (from.members.standing(app) !== 'served') {
    return refusal('not_found', 'this box does not serve that app');
  }
  if (session !== undefined && whereIs(from, session) !== 'here') {
    return refusal('not_found', 'that session is not on this box');
  }
  const folder =
    session === undefined
      ? reposFolder
      : from.store.values('session.state', session)[0]?.body.folder;
  return typeof folder === 'string' && isFolder(folder)
    ? folder
    : refusal('no_folder', 'the folder of this is not there now');
};

const isIn = (folder: string, top: string): boolean =>
  folder === top || folder.startsWith(top + sep);

const runsIn = (all: readonly Kept[], top: string): boolean =>
  all.some(({ folder, run }) => !run.isOver && isIn(folder, top));

const asWritten = (folder: string, home: string): string =>
  isIn(folder, home) ? `~${folder.slice(home.length)}` : folder;

// The commands that the operator types in an app (2-messages-versions, 2.4). Only the app that asked
// for one sees it, reads what it says and can stop it.
export const shellDesk = (options: ShellDeskOptions): ShellDesk => {
  const { env, home, members, limits = shellLimits } = options;
  // By app and place. The last one stays, so that one that is asked for twice runs once.
  const kept = new Map<string, Kept>();
  const around = shellEnv(env);
  const find = (app: string, id: string): ShellRun | undefined =>
    [...kept.values()].find((one) => one.app === app && one.id === id)?.run;

  members.watch(() => {
    for (const { app, run } of kept.values()) if (members.standing(app) !== 'served') run.close();
  });

  const asks = (app: string): Methods => ({
    'terminal.where': ({ session }) => {
      const folder = folderOf(options, app, session);
      return typeof folder === 'string' ? { parts: [{ folder: asWritten(folder, home) }] } : folder;
    },
    'terminal.run': ({ id, session, command }) => {
      if (find(app, id)) return { parts: [{}] };
      const place = `${app} ${session ?? ''}`;
      const last = kept.get(place)?.run;
      if (last?.isOver === false) return refusal('busy', 'the one before it still runs');
      const folder = folderOf(options, app, session);
      if (typeof folder !== 'string') return folder;
      // Otherwise its clock would keep fluxd from ending.
      last?.close();
      const run = new ShellRun({ command, folder, env: around, limits });
      kept.set(place, { app, id, folder, run });
      return { parts: [{}] };
    },
    'terminal.read': ({ id, from }) => {
      const run = find(app, id);
      if (run === undefined || run.isForgotten) return unknown;
      return { later: run.read(from).then((said) => ({ parts: [said] })) };
    },
    'terminal.stop': ({ id }) => {
      const run = find(app, id);
      if (run === undefined) return unknown;
      run.stop();
      return { parts: [{}] };
    },
  });
  return {
    asks,
    hasCommand: (top) => runsIn([...kept.values()], top),
    close: () => {
      for (const { run } of kept.values()) run.close();
    },
  };
};
