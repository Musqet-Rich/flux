import type { ToolAnswer } from '../agent/agent.ts';
import type { GivenFile } from '../files/copy-in.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { RepoError } from '../repos/repo-error.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { oneLine } from './one-line.ts';

const refuse = (text: string): ToolAnswer => ({ text, failed: true });

const noPath = 'The path could not be read. Give the path of one file, as text.';
const noNote = 'The note could not be read. Give one line of text, or leave it out.';
const isFull = 'The disk of this box is full, so the file was not sent. Tell the operator.';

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
  { log, newId, write }: ToolPlace,
  { name, path, size, version, undo }: GivenFile,
  note: string,
): Promise<void> => {
  const turn = log.state()?.turn?.id ?? '';
  try {
    const file = { name: shownName(name), size, path, version, note: note || null };
    write([log.entry('msg.file', { id: newId(), turn, ...file })]);
  } catch (error) {
    await undo();
    throw error;
  }
};

const use: FluxTool['use'] = async (place, { path, note }) => {
  if (typeof path !== 'string' || path.trim() === '') return refuse(noPath);
  if (!isNote(note)) return refuse(noNote);
  try {
    const file = await place.give(path);
    await send(place, file, shownNote(note ?? ''));
    return {
      text: `The operator can download it now. It is in the shared files folder as ${JSON.stringify(file.path)}. If you change your own copy, send it again.`,
      failed: false,
    };
  } catch (error) {
    if (error instanceof RepoError) return refuse(`Nothing was sent. ${error.message}`);
    if (error instanceof DiskFullError) return refuse(isFull);
    throw error;
  }
};

// Gives the person a file (4-session-life, 2.1).
export const sendFileTool: FluxTool = {
  name: 'flux_send_file',
  about: (sharedFolder) =>
    `Give the operator, the person you work for, a file of any size: a report, a picture, or anything you made for them. They see it in the chat and download it to their phone or computer. All such files are in the shared files folder of this box: ${sharedFolder}. You may write yours there yourself. One from the folder you work in, or from the temporary files, is copied there under a name that is free. All sessions share that folder, so leave alone what is not yours. Not for passwords or keys.`,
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
