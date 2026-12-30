// Takes out of a recording of Pi what is of the place it was made in, and the long texts that Pi tells
// its model, before it goes into this public repository. Nothing else is changed, and no recording is
// ever changed by hand.
import { record } from '../../src/agent/record.ts';
import type { CleanRecording } from './clean-recording.ts';

type Row = Readonly<Record<string, unknown>>;

const isOf = (role: string, one: unknown): boolean =>
  record(record(one)['message'])['role'] === role;

// What is left of a line, or nothing. The partial answers are in the whole ones that follow, and Flux
// reads only the piece of text that each adds.
const shorten = (line: Row): Row => {
  if (line['type'] === 'message_update') {
    const { type, delta } = record(line['assistantMessageEvent']);
    return { type: line['type'], assistantMessageEvent: { type, delta } };
  }
  if (line['type'] === 'agent_end') return { ...line, messages: [] };
  return line;
};

const shortened = (text: string): string =>
  text
    .trim()
    .split('\n')
    .map((one) => JSON.parse(one) as Row)
    .flatMap((row): readonly Row[] => {
      // Of a history, only what says whose it is and what was read.
      if (!('dir' in row)) return row['type'] === 'session' || isOf('user', row) ? [row] : [];
      const line = record(row['line']);
      return isOf('system', line) ? [] : [{ ...row, line: shorten(line) }];
    })
    .map((row) => `${JSON.stringify(row)}\n`)
    .join('');

// Where Pi is installed, which it names when it points at its own guides.
const installed = /\/[^\s"]*(?=\/node_modules\/@earendil-works\/)/gu;

export const cleanPiRecording = (text: string, { folder, never }: CleanRecording): string => {
  const clean = shortened(text).replaceAll(folder, '/made-up').replaceAll(installed, '/made-up');
  const found = never.filter((name) => name !== '' && clean.includes(name));
  if (found.length > 0) throw new Error(`${found.length} private names are left in it`);
  return clean;
};
