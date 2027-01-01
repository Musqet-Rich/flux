import type { Repo } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Message } from './message.ts';
import { message } from './message.ts';

// What a command can ask for, and until when it may be started (2-messages-versions, 2.5). Stop,
// open, send, take, move and update are named by the design; the rest are the buttons that
// 4-session-life describes.

export interface CommandArgs {
  // To a box.
  'session.open': {
    agent: string;
    title: string;
    message: Message;
    repo?: Repo | null | undefined;
    branch?: string | null | undefined;
    // A repo named by box and folder is a folder to start in, unless this says that the session is to
    // have a worktree of it. A repo named by its remote always gets one. A box that does not know this
    // field would start in the folder itself, so whoever writes it names the feature `worktree` in
    // `needs`.
    worktree?: boolean | null | undefined;
    reportsTo?: string | null | undefined;
    // It is to be the Director, in place of the one that is there. `stamp`: of the setting `director` as the
    // operator saw it, `null` if there was none. Never together with `reportsTo`. A box that does not know
    // this field would open an ordinary session, so whoever writes it names the feature `open-director`
    // in `needs`.
    asDirector?: { stamp: number | null } | null | undefined;
    model?: string | null | undefined;
    effort?: string | null | undefined;
  };
  // The message gets the id of the command. `onlyToKnow`: the agent is only to know of it, and no turn
  // starts for it. A box that does not know this field would start one, so whoever writes it names the
  // feature `only-to-know` in `needs`. `sentTo`: to how many sessions the sender gave it, if that is more
  // than this one. A box that does not know it leaves it out. `fresh`: the context is cleared first, in one go
  // with the message, or neither is done. A box that does not know it would only send the message, so whoever
  // writes it names the feature `fresh` in `needs`. Not together with `onlyToKnow`. Nor would it know of a
  // `reply` in the message, and the agent would not hear what is answered, so an app names `reply` in `needs`.
  'session.send': {
    message: Message;
    mode: 'steer' | 'queue';
    onlyToKnow?: boolean | null | undefined;
    sentTo?: number | null | undefined;
    fresh?: boolean | null | undefined;
  };
  // Names the turn it was pressed for, so that it cannot stop a later one.
  'session.stop': { turn: string };
  // "Go on?" and "Try again".
  'session.continue': Record<string, unknown>;
  'session.clear': Record<string, unknown>;
  // "Compact now", after the turn that runs. `keep` says what the summary must hold on to. Not
  // `wanted`: it is taken back, as long as it waits.
  'session.compact': { wanted: boolean; keep?: string | null | undefined };
  // `now` stops the turn first.
  'session.move': { box: string; now: boolean };
  // To the box that is to take over. `term` is the one the app saw.
  'session.take': { session: string; term: number };
  // The model from the next request, the effort from the next turn. `null` is back to the default, and
  // what is left out stays.
  'session.model': { model?: string | null | undefined; effort?: string | null | undefined };
  // `message` is the id, `edited` all that it is to say now, its attachments too. For what `edited`
  // lacks, the owner writes `null` (`whole`, `attachments`), or the item would keep the old ones.
  'queue.edit': { message: string; edited: Message };
  'queue.remove': { message: string };
  // "Send now", which also lets go of a held message.
  'queue.now': { message: string };
  // From the manager of a session, and never from an app, which has `value.set` for it. `closed` settles it
  // by hand, which also ends its agent and what that left running. `false` brings it back. With both it is
  // all done or nothing.
  'session.update': { title?: string | null | undefined; closed?: boolean | null | undefined };
  // A command that the agent left running.
  'task.stop': { task: string };
  // To a session, or to a box with the folder of a worktree that a session left behind.
  'worktree.remove': { folder?: string | null | undefined };
  // It names no version, address or file: the box itself finds the newest one that it may go on to. `look`: it
  // only looks what there is. `now`: it does not wait for what runs, and that also ends the wait of one that
  // is under way. It counts for ten minutes, and after that as if it was not there.
  'box.update': { look?: boolean | null | undefined; now?: boolean | null | undefined };
  // Withdraws the command with this id. If that was an order of a manager, also from the queue, as long as
  // the agent was not given it.
  cancel: { command: string };
}

export type CommandName = keyof CommandArgs;

// The `answer` of a `done` result. The other commands have none.
export interface CommandAnswers {
  'session.open': { session: string };
  // Only with `fresh`. Not `cleared`: its agent had read nothing yet, so there was nothing to clear.
  'session.send': { cleared: boolean };
  // Of one that was closed, and had a worktree. `why`: as a sentence, if it stays.
  'session.update': {
    worktree?: { removed: boolean; why?: string | null | undefined } | null | undefined;
  };
  // The one that is in force now, or that was found with `look`. `null`: there is nothing newer. How it went
  // is in the `box.update` of that box, also if the result is `failed`.
  'box.update': { version: string | null };
  // Whether it came before the command it names was started, or an order was given to the agent.
  cancel: { inTime: boolean };
}

// The codes of a `refused` result in 3.0. `interrupted` belongs to `failed`.
export type RefusedCode =
  | 'unsupported'
  | 'expired'
  | 'cancelled'
  | 'not_allowed'
  | 'not_possible'
  // It fits in a command, and not in the log with what goes beside it, such as the message it answers.
  | 'too_big'
  // Of `queue.now` and `session.send`: the order is only to be known, so it is never a steer
  // (6-director, 3.2).
  | 'only_to_know'
  // Of `session.send` with `fresh` and of `session.update` that closes, and then nothing was done
  // (6-director, 3.2 and 3.4). A turn or something else runs that has to be over first; a message waits.
  | 'in_turn'
  | 'messages_wait'
  // Only of `session.send` with `fresh`. Its worktree has changes without a commit; a pull request of it is
  // open; or nobody could say whether one is.
  | 'uncommitted'
  | 'pull_request_open'
  | 'pull_request_unknown'
  // Only of `session.open` with `reportsTo` (6-director, 2). The session it is to report to is gone or
  // closed, or there is no Director; that session is no Lead; as many are open under it as may be; or
  // this kind of agent may not hold that role, which counts for `asDirector` too.
  | 'no_manager'
  | 'not_a_lead'
  | 'team_full'
  | 'wrong_agent'
  // Only of `session.open` that a session asked for: those of this box have opened as many within 24 hours as
  // they may.
  | 'opened_enough'
  // Only of `session.open` with `asDirector`: another was chosen since, or that there is none.
  | 'newer'
  // Only of `session.update` (6-director, 3.4), which can also be refused as `team_full` or `no_manager` if
  // it brings one back. It needs somebody; it is a Lead with open Builders; the operator gave it its title.
  | 'needs_somebody'
  | 'has_builders'
  | 'operator_named'
  // Only of `box.update`: one is under way already.
  | 'under_way';

const minute = 60_000;
const day = 24 * 60 * minute;

const { isShape, isOneOf, isMaybe, isEither, isBoolean, isRecord, isText, isWhole } = guards;
const { isCount, isName, isFolder, isWords, isRepo } = fields;

const isNull = (value: unknown): value is null => value === null;

const isMessageId = isShape<{ message: string }>({ message: ids.isRandom });

const isOpening = isShape<CommandArgs['session.open']>({
  agent: isName,
  title: isWords,
  message,
  repo: isMaybe(isRepo),
  branch: isMaybe(isName),
  worktree: isMaybe(isBoolean),
  reportsTo: isMaybe(isEither(isOneOf(['director']), ids.isSession)),
  asDirector: isMaybe(isShape<{ stamp: number | null }>({ stamp: isEither(isNull, isWhole(0)) })),
  model: isMaybe(isName),
  effort: isMaybe(isName),
});

const args: { [K in CommandName]: Guard<CommandArgs[K]> } = {
  // The Director reports to nobody.
  'session.open': (value): value is CommandArgs['session.open'] =>
    isOpening(value) && !(value.asDirector && typeof value.reportsTo === 'string'),
  'session.send': isShape<CommandArgs['session.send']>({
    message,
    mode: isOneOf(['steer', 'queue']),
    onlyToKnow: isMaybe(isBoolean),
    sentTo: isMaybe(isCount),
    fresh: isMaybe(isBoolean),
  }),
  'session.stop': isShape<{ turn: string }>({ turn: ids.isRandom }),
  'session.continue': isRecord,
  'session.clear': isRecord,
  'session.compact': isShape<CommandArgs['session.compact']>({
    wanted: isBoolean,
    keep: isMaybe(isText(2000)),
  }),
  'session.move': isShape<CommandArgs['session.move']>({ box: ids.isMember, now: isBoolean }),
  'session.take': isShape<CommandArgs['session.take']>({
    session: ids.isSession,
    term: isWhole(1),
  }),
  'session.model': isShape<CommandArgs['session.model']>({
    model: isMaybe(isName),
    effort: isMaybe(isName),
  }),
  'queue.edit': isShape<CommandArgs['queue.edit']>({
    message: ids.isRandom,
    edited: message,
  }),
  'queue.remove': isMessageId,
  'queue.now': isMessageId,
  'session.update': isShape<CommandArgs['session.update']>({
    title: isMaybe(isWords),
    closed: isMaybe(isBoolean),
  }),
  'task.stop': isShape<{ task: string }>({ task: ids.isRandom }),
  'worktree.remove': isShape<CommandArgs['worktree.remove']>({ folder: isMaybe(isFolder) }),
  'box.update': isShape<CommandArgs['box.update']>({
    look: isMaybe(isBoolean),
    now: isMaybe(isBoolean),
  }),
  cancel: isShape<{ command: string }>({ command: ids.isRandom }),
};

const answers: { [K in keyof CommandAnswers]: Guard<CommandAnswers[K]> } = {
  'session.open': isShape<CommandAnswers['session.open']>({ session: ids.isSession }),
  'session.send': isShape<CommandAnswers['session.send']>({ cleared: isBoolean }),
  'session.update': isShape<CommandAnswers['session.update']>({
    worktree: isMaybe(
      isShape<{ removed: boolean; why?: string | null | undefined }>({
        removed: isBoolean,
        why: isMaybe(isText(2000)),
      }),
    ),
  }),
  'box.update': isShape<CommandAnswers['box.update']>({ version: isEither(isNull, isText(64)) }),
  cancel: isShape<CommandAnswers['cancel']>({ inTime: isBoolean }),
};

// What the operator writes, and an update, wait a week for a box that sleeps. A cancel has to
// live as long as the longest command it can meet, and a change of model as long as the message
// sent with it.
const week: ReadonlySet<CommandName> = new Set<CommandName>([
  'session.open',
  'session.send',
  'session.model',
  'queue.edit',
  'queue.remove',
  'queue.now',
  'box.update',
  'cancel',
]);
const orders: ReadonlySet<CommandName> = new Set<CommandName>([
  'session.open',
  'session.send',
  'session.model',
  'cancel',
]);

const has = (name: string): name is CommandName => Object.hasOwn(args, name);

const understands = <K extends CommandName>(name: K, value: unknown): value is CommandArgs[K] =>
  args[name](value);

const isAnswer = <K extends keyof CommandAnswers>(
  name: K,
  value: unknown,
): value is CommandAnswers[K] => answers[name](value);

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
  isAnswer: typeof isAnswer;
  lifetime: typeof lifetime;
} = { all: Object.keys(args), has, understands, isAnswer, lifetime };
