import type { Attachment } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import { AttachedFiles } from './attached-files.ts';
import { Downloads } from './downloads.ts';
import { holdFile } from './hold-file.ts';
import { keepFile } from './keep-file.ts';
import { prepareFile } from './prepare-file.ts';
import { toItsBox } from './to-its-box.ts';
import { Uploads } from './uploads.ts';

export interface FileParts {
  attached: AttachedFiles;
  uploads: Uploads;
  // From the shared folders of the boxes.
  downloads: Downloads;
  // The whole of a file of a message in this session.
  readFile: ReadFile;
}

export type ReadFile = (id: string, session: string) => Promise<Blob>;

// A file of a message, as far as it takes to show it.
export type ShownFile = Pick<Attachment, 'id' | 'name' | 'size' | 'mime'>;

// What the app has for files: those beside what is written, and those on their way.
export const fileParts = (
  connection: Pick<Connection, 'now' | 'watch' | 'putPart' | 'detail' | 'ask'>,
  { prepare = prepareFile, hold = holdFile, keep = keepFile(navigator) } = {},
): FileParts => {
  const uploads = new Uploads(toItsBox(connection));
  const attached = new AttachedFiles(uploads, prepare);
  const downloads = new Downloads({
    read:
      ({ box, path }) =>
      (from) =>
        connection.ask('files.read', { box, path, from }, box),
    hold,
    keep,
  });
  return {
    uploads,
    attached,
    downloads,
    readFile: async (id, session) =>
      attached.own(id) ?? new Blob([await connection.detail({ sort: 'attachment', id }, session)]),
  };
};
