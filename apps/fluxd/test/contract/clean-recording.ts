// Takes out of a recording what is of the place it was made in, before it goes into this public
// repository. Nothing else is changed, and no recording is ever changed by hand.
import { list } from '../../src/agent/claude/list.ts';
import { record } from '../../src/agent/claude/record.ts';

type Row = Readonly<Record<string, unknown>>;

export interface CleanRecording {
  // The folder it was made in, as the program names it.
  readonly folder: string;
  // Must not be in it: the names of the person, the machine and the home folder.
  readonly never: readonly string[];
}

// Long texts of Claude Code's own, which Flux does not use. The names stay, and of a model what a
// person can choose by.
const wordy = ['commands', 'agents', 'models'];
const namesOnly = (all: unknown): unknown =>
  list(all).map((one) => {
    const { name, value, resolvedModel, displayName, supportedEffortLevels } = record(one);
    return name === undefined
      ? { value, resolvedModel, displayName, supportedEffortLevels }
      : { name };
  });

const shorten = (row: Row): Row => {
  const line = record(row['line']);
  const response = record(line['response']);
  const answer = record(response['response']);
  if (!wordy.some((name) => name in answer)) return row;
  const short = Object.fromEntries(
    Object.entries(answer).map(([name, value]) => [
      name,
      wordy.includes(name) ? namesOnly(value) : value,
    ]),
  );
  return { ...row, line: { ...line, response: { ...response, response: short } } };
};

export const cleanRecording = (rows: readonly Row[], { folder, never }: CleanRecording): string => {
  const text = rows
    .map((row) => `${JSON.stringify(shorten(row))}\n`)
    .join('')
    .replaceAll(folder, '/made-up')
    // The folder as Claude makes one name of it.
    .replaceAll(folder.replaceAll(/[^\dA-Za-z]/gu, '-'), '-made-up')
    .replaceAll(/claude-\d+\//gu, 'claude-0/')
    .replaceAll(/\/\d+\.sock/gu, '/0.sock')
    .replaceAll(/"pid":\d+/gu, '"pid":0');
  const found = never.filter((name) => name !== '' && text.includes(name));
  if (found.length > 0) throw new Error(`${found.length} private names are left in it`);
  return text;
};
