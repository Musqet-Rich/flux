import type { Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Message } from './session-bodies.ts';

// What a command can ask for, and until when it may be started (2-messages-versions, 2.5). Stop,
// open, send, take, move and update are named by the design; the rest are the buttons that
// 4-session-life describes.

export interface CommandArgs {
  // To a box. The id of the new session is in the answer.
  'session.open': {
    agent: string;
    title: string;
    message: Message;
    repo?: Repo | null | undefined;
    branch?: string | null | undefined;
    reportsTo?: string | null | undefined;
    model?: string | null | undefined;
    effort?: string | null | undefined;
  };
  // The message gets the id of the command.
  'session.send': { message: Message; mode: 'steer' | 'queue' };
  // Names the turn it was pressed for, so that it cannot stop a later one.
  'session.stop': { turn: string };
  // "Go on?" and "Try again".
  'session.continue': Record<string, unknown>;
  'session.clear': Record<string, unknown>;
  // `now` stops the turn first.
  'session.move': { box: string; now: boolean };
  // To the box that is to take over. `term` is the one the app saw.
  'session.take': { session: string; term: number };
  'queue.edit': { message: string; text: string };
  'queue.remove': { message: string };
  // "Send now", which also lets go of a held message.
  'queue.now': { message: string };
  // A command that the agent left running.
  'task.stop': { task: string };
  // To a session, or to a box with the folder of a worktree that a session left behind.
  'worktree.remove': { folder?: string | null | undefined };
  'box.update': Record<string, unknown>;
  // Withdraws the command with this id.
  cancel: { command: string };
}

export type CommandName = keyof CommandArgs;

// The codes of a `refused` result in 3.0. `interrupted` belongs to `failed`.
export type RefusedCode = 'unsupported' | 'expired' | 'cancelled' | 'not_allowed' | 'not_possible';

const minute = 60_000;
const day = 24 * 60 * minute;

const { isShape, isOneOf, isMaybe, isEither, isBoolean, isRecord, isWhole } = guards;
const { isName, isFolder, isWords, isRepo, isAttachments } = fields;

const isMessage = isShape<Message>({ text: isWords, attachments: isAttachments });
const isMessageId = isShape<{ message: string }>({ message: ids.isRandom });

const args: { [K in CommandName]: Guard<CommandArgs[K]> } = {
  'session.open': isShape<CommandArgs['session.open']>({
    agent: isName,
    title: isWords,
    message: isMessage,
    repo: isMaybe(isRepo),
    branch: isMaybe(isName),
    reportsTo: isMaybe(isEither(isOneOf(['director']), ids.isSession)),
    model: isMaybe(isName),
    effort: isMaybe(isName),
  }),
  'session.send': isShape<CommandArgs['session.send']>({
    message: isMessage,
    mode: isOneOf(['steer', 'queue']),
  }),
  'session.stop': isShape<{ turn: string }>({ turn: ids.isRandom }),
  'session.continue': isRecord,
  'session.clear': isRecord,
  'session.move': isShape<CommandArgs['session.move']>({ box: ids.isMember, now: isBoolean }),
  'session.take': isShape<CommandArgs['session.take']>({
    session: ids.isSession,
    term: isWhole(1),
  }),
  'queue.edit': isShape<CommandArgs['queue.edit']>({ message: ids.isRandom, text: isWords }),
  'queue.remove': isMessageId,
  'queue.now': isMessageId,
  'task.stop': isShape<{ task: string }>({ task: ids.isRandom }),
  'worktree.remove': isShape<CommandArgs['worktree.remove']>({ folder: isMaybe(isFolder) }),
  'box.update': isRecord,
  cancel: isShape<{ command: string }>({ command: ids.isRandom }),
};

// What the operator writes, and an update, wait a week for a box that sleeps. A cancel has to
// live as long as the longest command it can meet.
const week: ReadonlySet<CommandName> = new Set<CommandName>([
  'session.open',
  'session.send',
  'queue.edit',
  'queue.remove',
  'queue.now',
  'box.update',
  'cancel',
]);
const orders: ReadonlySet<CommandName> = new Set<CommandName>([
  'session.open',
  'session.send',
  'cancel',
]);

const has = (name: string): name is CommandName => Object.hasOwn(args, name);

const understands = <K extends CommandName>(name: K, value: unknown): value is CommandArgs[K] =>
  args[name](value);

// How long after it is made a command may be started, in milliseconds. A session is a manager.
const lifetime = (name: CommandName, by: 'app' | 'session'): number => {
  if (name === 'session.stop') return 2 * minute;
  if (by === 'session' && orders.has(name)) return day;
  return week.has(name) ? 7 * day : 10 * minute;
};

export const commands: {
  all: readonly string[];
  has: typeof has;
  understands: typeof understands;
  lifetime: typeof lifetime;
} = { all: Object.keys(args), has, understands, lifetime };
