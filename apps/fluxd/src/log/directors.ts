import type { KnownEntry } from '@flux/protocol';
import { entryKinds, settings } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

type Setting = Extract<KnownEntry, { kind: 'setting' }>;

const name = settings.writeName({ sort: 'director' });
const isOne = (one: KnownEntry): one is Setting => one.kind === 'setting' && one.body.name === name;

const key = JSON.stringify(['setting', '', name]);

// Every version of the setting that names the Director, the newest first. By its key, as only that has an
// index: by kind it would be a look through the whole log.
export const directors = ({ sql }: LogFile): Setting[] =>
  sql(
    `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq) WHERE key = ? AND counts = 1
     ORDER BY term DESC, stamp DESC, log DESC, seq DESC`,
  )
    .all(key)
    .map((row) => stored.sound(row))
    .filter((one) => entryKinds.understands(one))
    .filter((one) => isOne(one));
