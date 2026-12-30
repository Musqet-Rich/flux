import type { AgentHistory } from '../agent.ts';
import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';
import type { GivenLine } from './given-line.ts';
import { hashOf } from './hash-of.ts';
import { piText } from './pi-text.ts';

interface UserEntry {
  readonly hash: string;
  readonly at: number;
}

interface Kept {
  readonly entries: readonly UserEntry[];
  // Its last line was cut off, and may have been a message.
  readonly isWhole: boolean;
}

// The messages in the text of a history.
const keptIn = (text: string): Kept => {
  const lines = text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => parseJson(line));
  const entries = lines.flatMap((line) => {
    const { type, message } = record(line);
    const { role, content, timestamp: at } = record(message);
    const isRead = type === 'message' && role === 'user' && typeof at === 'number';
    return isRead ? [{ hash: hashOf(piText(content)), at }] : [];
  });
  return { entries, isWhole: lines.at(-1) !== undefined || lines.length === 0 };
};

type Read = Extract<GivenLine, { line: 'read' | 'other' }>;

// What was given last with each id, and how that went.
const lastOf = (lines: readonly GivenLine[]): ReadonlyMap<string, GivenLine> => {
  const last = new Map<string, GivenLine>();
  for (const line of lines) {
    if (!('id' in line)) continue;
    // One that was given again comes after those that were given meanwhile.
    if (line.line === 'given') last.delete(line.id);
    last.set(line.id, line);
  }
  return last;
};

const isIt = (entry: UserEntry, { hash, at }: Read): boolean =>
  entry.hash === hash && entry.at === at;

// Which messages are in what Pi has kept. What it said while it ran is looked up by its time. The rest,
// which it can have read just before it was gone, goes by the words and in the order they were given.
export const matchHistory = (lines: readonly GivenLine[], text: string): AgentHistory => {
  const { entries, isWhole } = keptIn(text);
  const left = [...entries];
  const take = (is: (entry: UserEntry) => boolean): boolean => {
    const at = left.findIndex((entry) => is(entry));
    if (at !== -1) left.splice(at, 1);
    return at !== -1;
  };
  const last = [...lastOf(lines)];
  const read = new Set<string>();
  for (const line of lines) if (line.line === 'other') take((entry) => isIt(entry, line));
  for (const [id, line] of last) {
    if (line.line === 'done' || (line.line === 'read' && take((entry) => isIt(entry, line))))
      read.add(id);
  }
  const open = last.flatMap(([id, line]) =>
    line.line === 'given' ? [{ id, hash: line.hash }] : [],
  );
  for (const { id, hash } of open) if (take((entry) => entry.hash === hash)) read.add(id);
  const isOpen = open.some(({ id }) => !read.has(id));
  // Pi can have made other words of one of them, as of a template of the person.
  return { read, doubtful: isOpen && (left.length > 0 || !isWhole) };
};
