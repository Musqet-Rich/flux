// Ways to spoil what crosses the line between an app and a box. Not a test itself.
import type { PretendOptions } from '../src/index.ts';

// Whatever crosses, with the fields that are spoiled here.
export interface Fields {
  [name: string]: unknown;
  sessions?: Fields[];
  boxes?: Fields[];
  entries?: string[];
  args?: Fields;
  place?: Fields | null;
  until?: number;
  text?: string;
}

export interface Message extends Fields {
  type?: string;
  method?: string;
  params?: Fields;
  result?: Fields;
  data?: Fields;
  error?: Fields;
}

export interface Broken {
  // The name of the check that has to notice.
  check: string;
  options?: PretendOptions;
  // Called for each line with its number, from 0. Gives back what a message becomes, or nothing if
  // it is lost.
  toBox?: (line: number) => (message: Message) => Message | undefined;
  toApp?: (line: number) => (message: Message) => Message | undefined;
}

const params =
  (method: string, change: (params: Fields) => Fields | undefined) =>
  () =>
  (message: Message): Message | undefined => {
    if (message.method !== method) return message;
    const next = change(message.params ?? {});
    return next && { ...message, params: next };
  };

const results = (change: (result: Fields) => Fields) => () => (message: Message) =>
  message.type === 'res' && message['ok'] === true
    ? { ...message, result: change(message.result ?? {}) }
    : message;

const rows = (change: (row: Fields) => Fields) =>
  results((result) =>
    result.sessions === undefined
      ? result
      : { ...result, sessions: result.sessions.map((row) => change(row)) },
  );

const withEntries = (fields: Fields | undefined, change: (texts: string[]) => string[]): object =>
  fields?.entries === undefined ? {} : { ...fields, entries: change(fields.entries) };

// Changes the entries, wherever they are.
const entries =
  (change: (texts: string[]) => string[]) =>
  () =>
  (message: Message): Message => ({
    ...message,
    ...(message.data && { data: { ...message.data, ...withEntries(message.data, change) } }),
    ...(message.result && {
      result: { ...message.result, ...withEntries(message.result, change) },
    }),
  });

const texts = (from: RegExp, to: string): (() => (message: Message) => Message) =>
  entries((all) => all.map((text) => text.replace(from, to)));

const isLive = (message: Message, topic: string): boolean =>
  message.type === 'live' && message['topic'] === topic;

const command = (name: string, change: (order: Fields) => Fields) =>
  params('command.send', (order) => (order['name'] === name ? change(order) : order));

const later = (order: Fields): Fields => ({ ...order, until: (order.until ?? 0) + 3_600_000 });

export const spoil: {
  params: typeof params;
  results: typeof results;
  rows: typeof rows;
  withEntries: typeof withEntries;
  entries: typeof entries;
  texts: typeof texts;
  isLive: typeof isLive;
  command: typeof command;
  later: typeof later;
} = { params, results, rows, withEntries, entries, texts, isLive, command, later };
