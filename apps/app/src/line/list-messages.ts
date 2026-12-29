// Well below the limit of one message, and far above the longest record.
const mostBytes = 262_144;

// The app's list of members as `members` messages, each but the last with `more`. At least one, as
// an empty list says something too.
export const listMessages = (records: readonly string[]): string[] => {
  const encoder = new TextEncoder();
  const parts: string[][] = [[]];
  let size = 0;
  for (const record of records) {
    const bytes = encoder.encode(JSON.stringify(record)).length;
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
    }),
  );
};
