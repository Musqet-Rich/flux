import type { ListPart } from './member-news.ts';

// Well below the limit of one message and far above the longest record, so that a slow line has something whole often enough.
const mostBytes = 262_144;

// What a member is given of the list, as `members` messages, each but the last with `more`. At
// least one, as an empty list says something too.
export const listMessages = ({ records, heard }: ListPart): string[] => {
  const parts: string[][] = [[]];
  let size = 0;
  for (const record of records) {
    const bytes = Buffer.byteLength(JSON.stringify(record));
    if (size + bytes > mostBytes) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)?.push(record);
    size += bytes;
  }
  return parts.map((part, at) =>
    JSON.stringify({
      type: 'members',
      records: part,
      more: at < parts.length - 1 ? true : undefined,
      heard: at === 0 ? heard : undefined,
    }),
  );
};
