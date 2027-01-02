import type { FluxItem, Message, QueueItem, SessionState, TurnHow } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { AgentHistory, ModelUsage, TurnEnded } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { folderMessage } from './folder-message.ts';
import type { Away, SessionLog } from './session-log.ts';
import { standingWords } from './standing-words.ts';
import { splitText } from './split-text.ts';
import type { Turn } from './turn.ts';
import { turnResult } from './turn-result.ts';
import { usageLines } from './usage-lines.ts';

export interface ToKnow {
  readonly item: QueueItem;
  readonly message: Message;
}

// A message on its way from the queue to the agent.
export interface GivenMessage {
  readonly item: QueueItem;
  readonly message: Message;
  // The orders in front of it that are only to be known. The agent gets all as one message, so what
  // became of this one became of them.
  readonly toKnow?: readonly ToKnow[];
  // What Flux says in front of an order: the reports and orders that its item names.
  readonly beside?: string | undefined;
  // What a manager that begins anew was given with it.
  handover?:
    | { readonly text: string; readonly reports: NonNullable<QueueItem['reports']> }
    | undefined;
  // Whether the agent was handed it, so that only the agent can say what became of it.
  sent: boolean;
  // The agent said that it read it. Its history outranks this, if it has one.
  saidRead: boolean;
}

// What a turn begins with.
export interface Beginning {
  readonly item: QueueItem;
  // No process of the agent runs yet that could take it.
  readonly isStart: boolean;
  // For the person, about the files of the message.
  readonly note?: string | undefined;
  // The orders that go in front of it.
  readonly toKnow?: readonly ToKnow[];
  // What Flux says in front of it.
  readonly beside?: string | undefined;
}

export interface End {
  // The messages it had read.
  readonly read: string[];
  // Who paid, if that is known.
  readonly account: string | null;
  // What the session comes to, if its account says more about it than the turn.
  readonly state?: Partial<SessionState> | undefined;
  // Under this id the agent is told to carry on, if the service or the account ended the turn. Not
  // if a message of the operator waits already: that goes in its place.
  readonly carryOn?: string;
  // It was tried as often as Flux may by itself, so only what waits goes on.
  readonly isSpent?: boolean;
  // What waits and has all of its files.
  readonly waiting: readonly QueueItem[];
  // The id of its report, if one is written.
  readonly report: string;
  // Somebody is stopping it, or Flux is.
  readonly isStopping: boolean;
  // The agent still holds a message, and opens the next turn with it by itself.
  readonly goesOn: boolean;
  // Nothing came of it, so the session stands as before.
  readonly isAside?: boolean;
}

export interface Cut {
  readonly how: 'cut' | 'failed' | 'stopped';
  readonly account: string | null;
  // For the person.
  readonly text?: string | undefined;
  readonly given: readonly GivenMessage[];
  // Nothing if the agent has none and need not have one, as no turn has ended in it yet.
  readonly history: AgentHistory | undefined;
  // Whether what is in the queue waits for somebody to look first, and with it the session.
  readonly hold: boolean;
  // The person is asked first, as the box was away. That is why it is held.
  readonly away?: Away | undefined;
  // Nothing if nobody knows, which is not the same as none.
  readonly usage?: readonly ModelUsage[] | undefined;
  // Under this id the agent is told to carry on, once what is held may go.
  readonly carryOn?: string | undefined;
  // Nothing came of it, so the session stands as before. What the agent had left running is still to be told.
  readonly isAside?: boolean;
  // Without that, under this id the agent is told what it had left running before this turn.
  readonly tellLost?: string | undefined;
}

const longestNote = 2000;

const notPickedUp =
  'The last turn stopped before its end. What waits here goes next, so the agent is not told to look how far it came, or to finish that work.';

const noteText = (log: SessionLog, text: string): Draft =>
  log.entry('note', { text: text.slice(0, longestNote) });

const works = { run: 'working', why: null } as const;

// `isStuck`: the session needs somebody until the service answers, which this turn only tries.
const working = (
  log: SessionLog,
  { id, openedBy }: Turn,
  more: Pick<Partial<SessionState>, 'background' | 'foundSignIns'> = {},
  isStuck = false,
): Draft =>
  log.change({
    ...more,
    ...(isStuck ? {} : works),
    doing: 'turn',
    // The end of the one before must not be carried over into it.
    turn: { id, openedBy, how: null, ended: null },
  });

const over = (
  log: SessionLog,
  { id, openedBy, model }: Turn,
  how: TurnHow,
  change: Partial<SessionState>,
  isAside = false,
): Draft =>
  log.change({
    ...change,
    doing: 'none',
    turn: { id, openedBy, how, ended: log.now() },
    // An open question is looked for in the turn that answered last, so one that is aside is not that.
    ...(model !== undefined && !isAside && { answered: { turn: id, model } }),
  });

const give = (log: SessionLog, turn: Turn, { toKnow = [], ...given }: GivenMessage): Draft[] =>
  [...toKnow, given].flatMap(({ item, message }) => [
    log.entry('queue', { ...item, status: 'given', turn: turn.id, message: null }),
    log.entry('msg.user', { ...message, id: item.id, from: item.from, turn: turn.id }),
  ]);

// With those of the orders in front of each.
const idsOf = (given: readonly GivenMessage[]): string[] =>
  given.flatMap(({ item, toKnow = [] }) => [...toKnow.map((one) => one.item.id), item.id]);

// Whether nobody asked anything with these, as they only warn of an update. Also if there are none.
const isWarning = (given: readonly GivenMessage[]): boolean =>
  given.every(({ item }) => fluxItem.isOfUpdate(item));

// `isStart`: no process of the agent runs yet, so none of its background work does either.
const begin = (
  log: SessionLog,
  turn: Turn,
  given: GivenMessage,
  { isStart, isStuck }: { isStart: boolean; isStuck: boolean },
): Draft[] => [
  ...give(log, turn, given),
  working(log, turn, { foundSignIns: null, ...(isStart && { background: null }) }, isStuck),
];

const say = (log: SessionLog, turn: Turn, text: string): Draft[] =>
  splitText(text).map((piece) => log.entry('msg.agent', { turn: turn.id, text: piece }));

const end = (
  log: SessionLog,
  turn: Turn,
  event: TurnEnded,
  { read, account, state, carryOn: next, waiting, report: id, isStopping, goesOn, ...more }: End,
): readonly Draft[] => {
  const report = turn.reportAtEnd({
    how: event.how,
    isManaged: log.isManaged(),
    isStopping,
    goesOn,
    isOwnOrder: event.isOwnOrder === true,
  });
  const { how, reason, text, run, why, stopped } = turnResult(event, turn.asks(report));
  const by = stopped ?? turn.endedBy;
  turn.endedBy = goesOn && !isStopping ? by : undefined;
  // One of our own that waits picks that work up. A message of the operator goes in its place, and
  // nobody else's does.
  const mayPickUp =
    next !== undefined && by !== undefined && !waiting.some((one) => fluxItem.isOfItsWork(one));
  const isLeft =
    mayPickUp && (more.isSpent === true || waiting.some(({ from }) => from === 'operator'));
  const { files, fast } = event;
  return [
    ...(report ? [log.entry('report', { ...report, id, turn: turn.id })] : []),
    log.entry('turn.ended', {
      turn: turn.id,
      how,
      reason,
      read,
      account,
      ...(turn.tools !== undefined && { tools: turn.tools }),
      ...(files !== undefined && { files }),
      ...(fast !== undefined && { fast }),
      usage: usageLines(event.usage),
    }),
    ...(text === undefined ? [] : [noteText(log, text)]),
    ...(mayPickUp && !isLeft ? [carryOn(log, next, { why: by, isGone: false })] : []),
    ...(isLeft ? [noteText(log, notPickedUp)] : []),
    ...(how === 'finished' ? turn.toldOf(log) : []),
    over(log, turn, how, { run, why, ...state }, more.isAside),
  ];
};

// What was only to be known waits for the next message, whatever comes of the one it was given with.
const keepToKnow = (log: SessionLog, { toKnow = [] }: GivenMessage): Draft[] =>
  toKnow.map(({ item, message }) =>
    log.entry('queue', { ...item, status: 'waiting', turn: null, message }),
  );

// Nothing is named by it any more, so its reports and orders wait again.
const unnamed = { reports: null, orders: null } as const;

// To the front of the queue. It keeps its place, which goes by its first entry, and is a steer from
// now on, so that no later one gets before it. A wake never waits: it is out of the queue, and what goes
// into the next one is worked out then (6-director, 3.3). Nor does a warning of an update: whatever became
// of that one, it is over. `failed`: the turn, if that is why.
const takeBack = (
  log: SessionLog,
  given: GivenMessage,
  status: 'waiting' | 'held',
  failed: string | null = null,
): Draft[] => {
  const { item, message } = given;
  const back =
    fluxItem.isWake(item) || fluxItem.isOfUpdate(item)
      ? ({ ...item, status: 'removed', turn: failed, message: null } as const)
      : ({ ...item, ...unnamed, mode: 'steer', status, turn: null, message } as const);
  return [...keepToKnow(log, given), log.entry('queue', back)];
};

// Out of the queue, unread.
const drop = (log: SessionLog, item: QueueItem): Draft =>
  log.entry('queue', { ...item, status: 'removed', turn: null, message: null });

// The person hears what the agent does not. Where it works it is told all the same.
const takeOut = (log: SessionLog, item: QueueItem): Draft[] => {
  const kept = folderMessage.keep(log, item, 'held');
  if (kept) return [kept];
  const text = item.message?.text ?? '';
  return [
    drop(log, item),
    noteText(log, `After your Stop the agent is not told this any more: "${text}"`),
  ];
};

// After a Stop. That the agent is to carry on is not true any more.
const stopped = (log: SessionLog, given: GivenMessage): Draft[] =>
  fluxItem.isOfItsWork(given.item)
    ? [...keepToKnow(log, given), ...takeOut(log, { ...given.item, message: given.message })]
    : takeBack(log, given, 'held');

const asksFirst = (log: SessionLog, { since }: Away): Partial<SessionState> => ({
  run: 'needs_you',
  why: 'away',
  // Of this question, also if it needed somebody before for something else.
  since: log.now(),
  awaySince: since,
});

// What waits, until somebody writes.
const holdAll = (log: SessionLog): Draft[] =>
  log.waiting().map((item) => log.entry('queue', { ...item, status: 'held' }));

// The agent has to begin anew, and knows nothing of what was said before.
const lostHistory = (log: SessionLog): Draft[] => [
  noteText(log, 'The agent no longer has its history of this session, and starts without it.'),
  log.change({ context: null, contextCompacted: null }),
];

// Between turns, after the box was away. What was under way, such as a worktree, begins anew.
const askFirst = (log: SessionLog, away: Away): Draft[] => [
  ...holdAll(log),
  log.change({ ...asksFirst(log, away), doing: 'none' }),
];

// Whoever asks for more may not know that the context is full, or has made room for it.
const tryFull = (log: SessionLog): Draft[] =>
  log.state()?.why === 'context_full' ? [log.change({ run: 'finished', why: null })] : [];

// What was held may go.
const letGo = (log: SessionLog): Draft[] => [
  ...tryFull(log),
  ...log
    .queue()
    .filter(({ status }) => status === 'held')
    .map((item) => log.entry('queue', { ...item, status: 'waiting' })),
];

// At a Stop.
const holdBack = (log: SessionLog): Draft[] => [
  ...holdAll(log),
  ...log
    .waiting()
    .filter((one) => fluxItem.isOfItsWork(one))
    .flatMap((item) => takeOut(log, item)),
];

const stopping = (log: SessionLog): Draft[] => [log.change({ doing: 'stop' }), ...holdBack(log)];

const titlesOf = (log: SessionLog): string =>
  (log.state()?.background ?? []).map(({ title }) => title).join(', ');

// The report of a turn is kept only if that turn finished.
const notKept =
  'If you had made a report in that turn, it was not kept, so make one again once you are done.';

interface CarryOn {
  // What stopped the last turn.
  readonly why?: string | undefined;
  // The agent is, and what it had left running with it.
  readonly isGone: boolean;
  // Until the person says so.
  readonly isHeld?: boolean;
}

// Before all others (`queueOrder`).
const fromFlux = (
  log: SessionLog,
  id: string,
  isHeld: boolean,
  words: readonly string[],
): Draft => {
  const text = ['This is from Flux.', ...words].join(' ');
  return log.entry('queue', {
    id,
    from: 'flux',
    what: 'carry_on' satisfies FluxItem,
    mode: 'steer',
    status: isHeld ? 'held' : 'waiting',
    turn: null,
    reports: null,
    message: { text },
  });
};

const carryOn = (
  log: SessionLog,
  id: string,
  { why = 'Your last turn was stopped.', isGone, isHeld = false }: CarryOn,
): Draft => {
  const titles = isGone ? titlesOf(log) : '';
  const { turn } = log.state() ?? {};
  // Of one that ended in order the agent knows what it did. At a Stop it may lack the last answer.
  const isDoubted = isGone || ['cut', 'failed', 'stopped'].includes(turn?.how ?? '');
  const asked = turn && isDoubted ? log.askedIn(turn.id) : undefined;
  return fromFlux(log, id, isHeld, [
    why,
    ...(titles === '' ? [] : [`What you had left running has ended with it: ${titles}.`]),
    ...(asked === undefined ? [] : [asked]),
    'A command that was running may or may not have taken effect, so look before you run it again.',
    ...(turn && turn.how !== 'finished' && log.isManaged() ? [notKept] : []),
    folderMessage.goOn,
  ]);
};

// The same if it was at rest, so there is no turn to go on with.
const workLost = (log: SessionLog, id: string, isHeld = false): Draft =>
  fromFlux(log, id, isHeld, [
    `Your process ended after your last turn was over, and what you had left running has ended with it: ${titlesOf(log)}.`,
    'It may or may not have taken effect. Look what came of it, start it again if it is still needed, and go on with what you wanted it for.',
  ]);

// A "carry on" that waits already, and that knew nothing of this.
const alsoLost = (log: SessionLog, item: QueueItem): Draft => {
  const { text = '', ...message } = item.message ?? {};
  const more = `What you had left running has ended since: ${titlesOf(log)}.`;
  return log.entry('queue', { ...item, message: { ...message, text: `${text} ${more}` } });
};

// What an agent had left running, and that ended with it.
const lost = (log: SessionLog): Draft[] => {
  const titles = titlesOf(log);
  if (titles === '') return [];
  const text = 'The agent was ended, and with it what it had left running:';
  return [noteText(log, `${text} ${titles}`)];
};

// The same if that was in a turn after which no "carry on" says it. The person hears of it in any case, and
// the agent if it did not even read what that turn was begun with.
const lostInCut = (
  log: SessionLog,
  unread: readonly GivenMessage[],
  { tellLost, hold, isAside = false }: Cut,
): Draft[] => {
  const drafts = isAside ? [] : lost(log);
  if (drafts.length === 0 || tellLost === undefined) return drafts;
  const back = unread.map(({ item, message }) => ({ ...item, turn: null, message }));
  const told = [...log.queue(), ...back].find((one) => fluxItem.isOfItsWork(one));
  const status = hold ? 'held' : 'waiting';
  return [...drafts, told ? alsoLost(log, { ...told, status }) : workLost(log, tellLost, hold)];
};

// What the session stands at once that turn is closed.
const standsAfter = (
  log: SessionLog,
  { tools }: Turn,
  { how, hold, away, isAside = false }: Cut,
  unsure: readonly GivenMessage[],
): Partial<SessionState> => ({
  ...(!isAside && {
    ...(hold && how !== 'stopped'
      ? { run: 'needs_you', why: how, ...(away && asksFirst(log, away)) }
      : { run: 'finished', why: null }),
    background: null,
  }),
  // Nothing is known of the tools of a turn that another fluxd began. Its agent may have compacted
  // once that was gone, and nobody heard of it.
  ...standingWords.doubted(
    log,
    (message) => tools === undefined || unsure.some(({ item }) => item.id === message),
  ),
});

// For a turn that the agent did not close itself, once its process is gone. Its history says what
// it had read (4-session-life, 3.2).
const cut = (log: SessionLog, turn: Turn, ending: Cut): Draft[] => {
  const { how, account, text, given, history, hold, usage } = ending;
  const next = ending.carryOn;
  const { read, unsure, unread } = turn.sortOut(given, history);
  const ours = log.queue().filter((one) => fluxItem.isOfItsWork(one));
  return [
    log.entry('turn.ended', {
      turn: turn.id,
      how,
      read: idsOf(read),
      unsure: idsOf(unsure),
      account,
      ...(turn.tools !== undefined && { tools: turn.tools }),
      ...(usage && { usage: usageLines(usage) }),
    }),
    ...(text === undefined ? [] : [noteText(log, text)]),
    ...unread.flatMap((one) =>
      how === 'stopped'
        ? stopped(log, one)
        : takeBack(log, one, hold ? 'held' : 'waiting', how === 'failed' ? turn.id : null),
    ),
    ...(hold ? holdAll(log) : []),
    // In place of one that waited already, or it would be told twice.
    ...(next === undefined
      ? lostInCut(log, unread, ending)
      : [
          ...ours.map((one) => drop(log, one)),
          carryOn(log, next, { why: text, isGone: true, isHeld: hold }),
        ]),
    over(log, turn, how, standsAfter(log, turn, ending, unsure), ending.isAside),
  ];
};

// What each step of a turn writes.
export const turnEntries = {
  lostHistory,
  cameOf: (
    turn: Turn,
    { given, history }: Pick<Cut, 'given' | 'history'>,
  ): ReturnType<Turn['cameOf']> => turn.cameOf(given, history),
  working,
  isWarning,
  give,
  idsOf,
  begin,
  works: (log: SessionLog): Draft => log.change(works),
  say,
  end,
  cut,
  takeBack,
  drop,
  stopped,
  hold: holdAll,
  askFirst,
  letGo,
  tryFull,
  holdBack,
  stopping,
  lost,
  carryOn,
  workLost,
  alsoLost,
  note: noteText,
};
