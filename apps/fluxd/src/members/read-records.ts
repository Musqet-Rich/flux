import { DamagedListError } from './damaged-list-error.ts';
import type { MembersFile } from './members-file.ts';
import { readRecord } from './read-record.ts';
import type { MemberList } from './standings.ts';
import type { Brought } from './weigh.ts';

// The list on the disk. One text in it that does not read means that the file is damaged.
const stored = async (file: MembersFile, path: string): Promise<MemberList> => {
  const { records: texts, claims } = file.read();
  const records = await Promise.all(
    texts.map(async ({ text, heard }) => {
      const kept = await readRecord(text);
      if (kept === undefined) throw new DamagedListError(path);
      return Object.assign(kept, { heard });
    }),
  );
  return { records, claims };
};

// What members brought. What does not read is left out.
const brought = (
  lists: readonly { from: string; texts: readonly unknown[] }[],
): Promise<Brought[]> =>
  Promise.all(
    lists.map(async ({ from, texts }) => {
      const records = await Promise.all(texts.map((text) => readRecord(text)));
      return { from, records: records.filter((one) => one !== undefined) };
    }),
  );

export const readRecords = { stored, brought };
