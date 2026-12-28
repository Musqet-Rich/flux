import { guards } from './guards.ts';

// A new version of a value keeps every field of the one it replaces that its writer does not know
// (2-messages-versions, 2.1 item 11). Without it, an older box or app that changes one thing would
// erase what a newer one had written beside it.
//
// A writer need not say what it knows. Leaving a field out means "I do not know it", so whatever
// the new version lacks is copied. A field goes away only by being written as `null`.

// Whether the writer understands an item of the old version, which it then left out on purpose.
// `path` holds the names of the fields that lead to the list.
type Understands = (item: unknown, path: readonly string[]) => boolean;

type JoinLists = (before: unknown[], after: unknown[], path: readonly string[]) => unknown[];

const merge = (
  before: unknown,
  after: unknown,
  path: readonly string[],
  joinLists: JoinLists,
): unknown => {
  if (Array.isArray(before) && Array.isArray(after)) return joinLists(before, after, path);
  if (!guards.isRecord(before) || !guards.isRecord(after)) return after;
  const carried = Object.entries(before).filter(([name]) => !Object.hasOwn(after, name));
  const written = Object.entries(after).map(([name, value]): [string, unknown] => [
    name,
    Object.hasOwn(before, name) ? merge(before[name], value, [...path, name], joinLists) : value,
  ]);
  // `fromEntries` defines each field, so one called `__proto__` stays plain data.
  return Object.fromEntries([...written, ...carried]);
};

// What an item of a list is found by. An id and a name never stand for each other.
const identity = (item: unknown): string | null => {
  if (!guards.isRecord(item)) return null;
  const { id, name } = item;
  if (typeof id === 'string') return `id ${id}`;
  return typeof name === 'string' ? `name ${name}` : null;
};

// For a writer that holds the whole value, such as a session's owner or an app that edits a list.
// An item that stays keeps its unknown fields, and an item of a sort the writer does not
// understand stays too, at the end. A list of plain values is replaced whole.
const intoNew = (before: unknown, after: unknown, understands: Understands): unknown => {
  const joinLists: JoinLists = (old, items, path) => {
    const known = new Map(old.map((item) => [identity(item), item]));
    known.delete(null);
    const staying = new Set(items.map((item) => identity(item)));
    staying.delete(null);
    // For an item with neither id nor name that the writer handed through as it was.
    const written = new Set(items.map((item) => JSON.stringify(item)));
    return [
      ...items.map((item) => {
        const same = known.get(identity(item));
        return same === undefined ? item : merge(same, item, path, joinLists);
      }),
      ...old.filter(
        (item) =>
          guards.isRecord(item) &&
          !understands(item, path) &&
          !staying.has(identity(item)) &&
          !written.has(JSON.stringify(item)),
      ),
    ];
  };
  return merge(before, after, [], joinLists);
};

// For the box that applies `value.set`, which holds only the fields that change. A list in it is
// whole and replaces the old one: the app has kept what it did not know.
const intoChanged = (before: unknown, change: unknown): unknown =>
  merge(before, change, [], (_before, after) => after);

export const carryOver: { intoNew: typeof intoNew; intoChanged: typeof intoChanged } = {
  intoNew,
  intoChanged,
};
