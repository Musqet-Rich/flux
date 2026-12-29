import type { BoxPresence } from './box-presence.ts';
import { boxPresence } from './box-presence.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { PairingNews } from './pairing-asks.ts';
import { pairingAsks } from './pairing-asks.ts';
import type { SessionRow } from './session-row.ts';
import { sessionRow } from './session-row.ts';

// What a `live` frame can be about (2-messages-versions, 2.3). An unknown topic is ignored.
//
// `queue`, `stream` and `tool` go only to an app that has the session open: from the moment the box
// gets its `session.page` without `before`, until its `session.leave` or the end of the connection.
// If it opens one in the middle of a turn, the box first sends the piece so far, from 0, and every
// tool that is running.

export interface TopicData {
  // New entries, each as the exact text `entry.read` takes.
  entries: { entries: string[] };
  // The whole new row of a session, whenever anything in it changes, and that of a new session. It
  // takes the place of the one the app has. The box may join quick changes into one. Rows that
  // change while it answers `sessions.list` come after the last part, also if that is an error, so
  // the later is the newer.
  session: SessionRow;
  // The ids of all messages that wait or are held, in the order they will run: the same list as
  // `queue` of `session.page`, and empty if there are none. Sent whenever the order or the set
  // changes, after the `entries` that changed it, and never between the parts of a page. The app
  // replaces its list by it and never works out an order. The texts come by `entries`. If it lacks
  // the entry of an id, it asks `session.page` again.
  queue: { session: string; ids: string[] };
  // Text as the agent writes it. `at` is where it belongs in the piece being written, so a reader
  // that missed some can tell. The finished piece comes as `msg.agent`.
  stream: { session: string; turn: string; at: number; text: string };
  // A tool call of the running turn, sent when it starts and when it ends. Afterwards it is a
  // detail (`detail.get`).
  tool: {
    session: string;
    turn: string;
    id: string;
    name: string;
    // One line for people, such as the command or the file.
    title: string;
    state: 'running' | 'done' | 'failed';
  };
  // How a box is doing: averages over 1 and 5 minutes, from 0 to 1, and bytes.
  box: {
    box: string;
    processor: [number, number];
    memory: [number, number];
    disk: { free: number; size: number };
    // It cannot write its log. New turns fail with this reason (1-log, 3.5).
    diskFull?: boolean | undefined;
  };
  // Whenever a box wakes or goes away. All of them are in `values.list`.
  boxes: BoxPresence;
  // Entries still to come before this box is caught up.
  copying: { left: number };
  // How the pairing goes that this connection opened (`pairing.open`).
  pairing: PairingNews;
}

export type Topic = keyof TopicData;

const { isShape, isOneOf, isList, isString, isOptional, isBoolean, isNumber } = guards;
const { isCount, isName } = fields;

const isAverages: Guard<[number, number]> = (value): value is [number, number] =>
  isList(isNumber)(value) && value.length === 2;

const topicData: { [K in Topic]: Guard<TopicData[K]> } = {
  entries: isShape<TopicData['entries']>({ entries: isList(isString) }),
  session: sessionRow,
  queue: isShape<TopicData['queue']>({ session: ids.isSession, ids: isList(ids.isRandom) }),
  stream: isShape<TopicData['stream']>({
    session: ids.isSession,
    turn: ids.isRandom,
    at: isCount,
    text: isString,
  }),
  tool: isShape<TopicData['tool']>({
    session: ids.isSession,
    turn: ids.isRandom,
    id: ids.isRandom,
    name: isName,
    title: isString,
    state: isOneOf(['running', 'done', 'failed']),
  }),
  box: isShape<TopicData['box']>({
    box: ids.isMember,
    processor: isAverages,
    memory: isAverages,
    disk: isShape<{ free: number; size: number }>({ free: isCount, size: isCount }),
    diskFull: isOptional(isBoolean),
  }),
  boxes: boxPresence,
  copying: isShape<{ left: number }>({ left: isCount }),
  pairing: pairingAsks.isNews,
};

const has = (topic: string): topic is Topic => Object.hasOwn(topicData, topic);

const understands = <K extends Topic>(topic: K, data: unknown): data is TopicData[K] =>
  topicData[topic](data);

export const topics: {
  all: readonly string[];
  has: typeof has;
  understands: typeof understands;
} = { all: Object.keys(topicData), has, understands };
