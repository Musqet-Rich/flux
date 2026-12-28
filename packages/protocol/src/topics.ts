import type { BoxPresence } from './box-presence.ts';
import { boxPresence } from './box-presence.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// What a `live` frame can be about (2-messages-versions, 2.3). An unknown topic is ignored.
//
// To an app that opens a session in the middle of a turn, the box first sends the piece so far,
// from 0, and every tool that is running.

export interface TopicData {
  // New entries, each as the exact text `entry.read` takes.
  entries: { entries: string[] };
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
}

export type Topic = keyof TopicData;

const { isShape, isOneOf, isList, isString, isOptional, isBoolean, isNumber } = guards;
const { isCount, isName } = fields;

const isAverages: Guard<[number, number]> = (value): value is [number, number] =>
  isList(isNumber)(value) && value.length === 2;

const topicData: { [K in Topic]: Guard<TopicData[K]> } = {
  entries: isShape<TopicData['entries']>({ entries: isList(isString) }),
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
};

const has = (topic: string): topic is Topic => Object.hasOwn(topicData, topic);

const understands = <K extends Topic>(topic: K, data: unknown): data is TopicData[K] =>
  topicData[topic](data);

export const topics: {
  all: readonly string[];
  has: typeof has;
  understands: typeof understands;
} = { all: Object.keys(topicData), has, understands };
