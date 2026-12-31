import { errorCode } from '../error-code.ts';
import { RepoError } from '../repos/repo-error.ts';

// In words for the agent.
const words = {
  gone: () =>
    new RepoError(
      'There is no file at this path. Give its full path, or one from the folder that you work in.',
      'not_found',
    ),
  outside: () =>
    new RepoError(
      'This file is outside the folder of this session, the shared files folder and the folder for temporary files. Copy it into one of them first, if the operator is to have it.',
      'not_found',
    ),
  // With no word of a copy, or the agent would take it round this.
  kept: () =>
    new RepoError(
      'This is what git or Flux keeps for itself, and it can hold passwords or keys, so Flux does not send it.',
      'not_found',
    ),
  folder: () =>
    new RepoError('This is a folder. Give one file at a time, or pack the folder into one file.'),
  other: () =>
    new RepoError('This is no file that can be copied, but a pipe, a socket or a device.'),
  secrets: () =>
    new RepoError(
      'The name of this file, or of its folder, says that it holds passwords or keys, so Flux does not send it. Tell the operator where it is.',
    ),
  hidden: () =>
    new RepoError(
      'Outside a repo, Flux sends nothing whose name, or whose folder, begins with a dot, nothing from node_modules, and nothing from the private folders of the operator. Tell the operator where it is.',
    ),
  shut: () => new RepoError('Flux may not read this file: it is shut for it.'),
  unread: () => new RepoError('Flux could not read this file from the disk.'),
  changed: () => new RepoError('This file was changed while Flux read it. Try it again.'),
};

const none = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'ENXIO', 'EINVAL']);
const shut = new Set(['EACCES', 'EPERM']);

// Says it in these words if the system says why.
const orWhy = async <T>(step: Promise<T>): Promise<T> => {
  try {
    return await step;
  } catch (error) {
    const code = errorCode(error);
    if (error instanceof RepoError || code === undefined) throw error;
    if (none.has(code)) throw words.gone();
    throw shut.has(code) ? words.shut() : words.unread();
  }
};

export const whyNotGiven: typeof words & { orWhy: typeof orWhy } = { ...words, orWhy };
