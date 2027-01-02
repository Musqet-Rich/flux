import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

type Setting = Extract<KnownEntry, { kind: 'setting' }>;

// Every version of this setting that counts, the newest first. By its key, as only that has an index: by
// kind it would be a look through the whole log.
export const settingVersions = ({ sql }: LogFile, name: string): Setting[] =>
  sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq) WHERE key = ? AND counts = 1
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC`,
  )
    .all(JSON.stringify(['setting', '', name]))
    .map((row) => stored.sound(row))
    .filter((one) => entryKinds.understands(one))
    .filter((one) => one.kind === 'setting');
