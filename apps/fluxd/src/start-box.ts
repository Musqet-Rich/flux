import type { AnswerWithShellOptions } from './answer-with-shell.ts';
import { answerWithShell } from './answer-with-shell.ts';
import { boxCopying } from './connection/box-copying.ts';
import type { BoxRoom } from './connection/box-room.ts';
import { boxRoom } from './connection/box-room.ts';
import type { Box } from './open-box.ts';
import { openBox } from './open-box.ts';
import { openDataFolder } from './open-data-folder.ts';
import { openHoldings } from './open-holdings.ts';
import { relays } from './relays.ts';
import { type RunBoxOptions, runBox } from './run-box.ts';
import { sayBoxInfo } from './say-box-info.ts';
import { serveTerminal } from './serve-terminal.ts';

type Runs = Pick<RunBoxOptions, 'agents' | 'signIn' | 'endLeftovers' | 'eraseHistory'>;

export interface BoxOptions {
  env: NodeJS.ProcessEnv;
  home: string;
  // What this computer is called, which only members get to see. Never rejects.
  name?: () => Promise<string | undefined>;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
  // Something is wrong with fluxd.
  fault: (error: unknown) => void;
  // The agents of this box, and what they sign in with. Without it sessions can be opened, and
  // their messages wait for a fluxd that has their agent.
  // Is called once no other fluxd has the folder, which it gets, with the environment for its agents.
  runs?: (folder: string, env: Readonly<Record<string, string>>) => Promise<Runs>;
  now?: () => number;
  // How this fluxd is updated. Without it, it cannot be.
  update?: NonNullable<RunBoxOptions['updating']>['here'];
  // How notifications leave, for a test only.
  pushParts?: AnswerWithShellOptions['pushParts'];
}

export interface RunningBox {
  folder: string;
  // Resolves when all of it has ended and another fluxd can have the folder. Twice is as good as
  // once.
  close: () => Promise<void>;
}

type End = () => void | Promise<void>;

const nothingRuns: Runs = {
  agents: new Map([['claude', undefined]]),
  signIn: () => ({ env: {} }),
  endLeftovers: () => Promise.resolve(),
  eraseHistory: () => Promise.resolve(),
};

// What was started last ends first, and what goes wrong with one keeps none of the others.
const endAll = async (ends: End[]): Promise<void> => {
  const end = ends.pop();
  if (end === undefined) return;
  try {
    await end();
  } finally {
    await endAll(ends);
  }
};

const whatItIs = (
  { id: self, version, features, log, warn }: Box,
  name: string | undefined,
  at: () => readonly string[],
): Omit<Parameters<typeof sayBoxInfo>[0], 'folder' | 'now'> => {
  const { platform } = process;
  return { self, name, version, platform, features, relays: at, store: log.store, warn };
};

// Everything that works on an open box, in the order in which each needs the ones before it. The
// relay comes after all that answers there, so whoever calls finds it. Before it ends, the terminal
// and the pairing at it do.
const startAll = async (
  folder: string,
  box: Box,
  {
    env,
    home,
    name,
    fault,
    runs = (): Promise<Runs> => Promise.resolve(nothingRuns),
    now = Date.now,
    pushParts,
    update,
  }: BoxOptions,
  // Is told at once how to end each, in case the next one cannot start.
  started: (end: End) => void,
): Promise<void> => {
  const { id: self, pair: own, members, log, version, features, warn } = box;
  const at = relays(log.store, env);
  const info = sayBoxInfo({ ...whatItIs(box, await name?.(), at), folder, now });
  const { store } = info;
  started(info.close);
  const { close, ...held } = openHoldings(folder, { store, now, warn, self, env, home });
  started(close);
  const parts = { self, store, ...held, members, features, now, warn };
  const { beside, asks: copies, close: endCopying } = boxCopying(parts);
  started(endCopying);
  const { serve, live, hasCommand, hasApp, ...answering } = answerWithShell({
    ...parts,
    folder,
    version,
    home,
    pushParts,
    copies,
    pairs: (line) => room.pairs(line),
    signsIn: () => agents.get('claude')?.agent,
  });
  started(answering.close);
  const room: BoxRoom = boxRoom({ ...parts, own, serve: beside(serve), relays: at });
  const here = await runs(folder, held.env);
  const agents = info.tellOf(here.agents);
  const updating = update && { here: update, folder, version };
  const whileOpen = { live, hasCommand, hasApp, fault };
  const { end, updates } = runBox({ ...parts, ...here, agents, ...whileOpen, updating });
  started(end);
  // Before the agents, which may take a while to end.
  started(answering.endCommands);
  started(room.open());
  const typed = { folder, box, store, env, room, relays: at, updates, fault, now };
  started(await serveTerminal({ ...typed, tell: room.pass }));
};

// fluxd, from its data folder to the apps that reach it. It runs until it is closed.
export const startBox = async (options: BoxOptions): Promise<RunningBox> => {
  const folder = openDataFolder(options.env, options.home, options.warn);
  const box = await openBox(folder, options.now, options.warn);
  const ends: End[] = [box.close];
  try {
    await startAll(folder, box, options, (end) => {
      ends.push(end);
    });
  } catch (error) {
    await endAll(ends);
    throw error;
  }
  let closing: Promise<void> | undefined;
  return {
    folder,
    close: () => (closing ??= endAll(ends)),
  };
};
