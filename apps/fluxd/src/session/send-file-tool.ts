import type { ToolAnswer } from '../agent/agent.ts';
import type { TakenFile } from '../files/take-file.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { RepoError } from '../repos/repo-error.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { oneLine } from './one-line.ts';

const refuse = (text: string): ToolAnswer => ({ text, failed: true });

const noPath = 'The path could not be read. Give the path of one file, as text.';
const noNote = 'The note could not be read. Give one line of text, or leave it out.';
const isFull = 'The disk of this box is full, so the file was not sent. Tell the person.';

const isNote = (note: unknown): note is string | null | undefined =>
  (note ?? null) === null || typeof note === 'string';

// A name can have anything in it but `/`, and stands in a line of the chat.
const shownName = (name: string): string => name.replaceAll(/\p{C}/gu, '\u{FFFD}');

// What would spoil that line in the words of the agent, or turn the writing of the rest round.
const shownNote = (note: string): string =>
  oneLine(note.replaceAll(/[\u202A-\u202E\u2066-\u2069]/gu, ''))
    .replaceAll(/\p{Cc}/gu, ' ')
    .trim();

const send = async (
  { log, keep, drop, write }: ToolPlace,
  { name, bytes }: TakenFile,
  note: string,
): Promise<void> => {
  const turn = log.state()?.turn?.id ?? '';
  const id = await keep(bytes);
  try {
    const body = { id, turn, name: shownName(name), size: bytes.length, note: note || null };
    write([log.entry('msg.file', body)]);
  } catch (error) {
    drop(id);
    throw error;
  }
};

const use: FluxTool['use'] = async (place, { path, note }) => {
  if (typeof path !== 'string' || path.trim() === '') return refuse(noPath);
  if (!isNote(note)) return refuse(noNote);
  try {
    await send(place, await place.take(path), shownNote(note ?? ''));
  } catch (error) {
    if (error instanceof RepoError) return refuse(`${error.message} Nothing was sent.`);
    if (error instanceof DiskFullError) return refuse(isFull);
    throw error;
  }
  return {
    text: 'The person has the file now, as it is at this moment. If you change it, send it again.',
    failed: false,
  };
};

// Gives the person a file (4-session-life, 2.1).
export const sendFileTool: FluxTool = {
  name: 'flux_send_file',
  about:
    'Give the person a file: a report, a picture, or anything you made for them. They see it in the chat and can open or save it on their phone. It is copied as it is now, so it stays when you change or delete it. It has to be in the folder you work in or among the temporary files, and at most 20 MB. Not for passwords or keys.',
  input: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'The full path of the file, or one from the folder that you work in.',
      },
      note: {
        type: 'string',
        description: 'One short line that says what it is. Leave it out if the name says it.',
      },
    },
    required: ['path'],
    additionalProperties: false,
  },
  use,
};
