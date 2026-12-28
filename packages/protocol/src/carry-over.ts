import { guards } from './guards.ts';

// A new version of a value keeps every field of the one it replaces that its writer does not know
// (2-messages-versions, 2.1 item 11). Without it, an older box or app that changes one thing would
// erase what a newer one had written beside it.
//
// A writer need not say what it knows. Leaving a field out means "I do not know it", so whatever
// the new version lacks is copied. A field goes away only by being written as `null`; one that is
// `undefined` is left out, as JSON has no such thing.
//
// The rule for every list in a value, now and in every later 3.x: each record in it has a text
// `id`, or a text `name` that no other in the list has. An `id` may be added to a list of names
// later, if the names stay. Without either, an item cannot be found again and loses what its
// writer does not know.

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
  const given = Object.entries(after).filter(([, value]) => value !== undefined);
  const names = new Set(given.map(([name]) => name));
  const carried = Object.entries(before).filter(([name]) => !names.has(name));
  const written = given.map(([name, value]): [string, unknown] => [
    name,
    Object.hasOwn(before, name) ? merge(before[name], value, [...path, name], joinLists) : value,
  ]);
  // `fromEntries` defines each field, so one called `__proto__` stays plain data.
  return Object.fromEntries([...written, ...carried]);
};

// What an item can be found by. A new symbol equals nothing, so without a name none is found by it.
const keysOf = (item: unknown): { id: unknown; name: unknown } => {
  const { id, name } = guards.isRecord(item) ? item : {};
  return {
    id: typeof id === 'string' ? id : undefined,
    name: typeof name === 'string' ? name : Symbol('no name'),
  };
};

// Finds an item in a list. Two items are the same one by the id if both have one, else
// by the name. So a writer that does not know the ids a later 3.x added still finds its items. An
// id and a name never stand for each other. By maps, as comparing each with each would hold up a
// box for seconds on a long list.
const finder = (list: unknown[]): ((item: unknown) => unknown) => {
  // The first place in the list of each id, of each name, and of each name without an id.
  const byId = new Map<unknown, number>();
  const byName = new Map<unknown, number>();
  const byNameOnly = new Map<unknown, number>();
  for (let at = list.length - 1; at >= 0; at -= 1) {
    const { id, name } = keysOf(list[at]);
    byName.set(name, at);
    if (id === undefined) byNameOnly.set(name, at);
    else byId.set(id, at);
  }
  const none = list.length;
  return (item) => {
    const { id, name } = keysOf(item);
    const at =
      id === undefined
        ? (byName.get(name) ?? none)
        : Math.min(byId.get(id) ?? none, byNameOnly.get(name) ?? none);
    return list[at];
  };
};

// For a writer that holds the whole value, such as a session's owner or an app that edits a list.
// An item that stays keeps its unknown fields, and an item of a sort the writer does not
// understand stays too, at the end. A list of plain values is replaced whole.
const intoNew = (before: unknown, after: unknown, understands: Understands): unknown => {
  const joinLists: JoinLists = (old, items, path) => {
    const inOld = finder(old);
    const inNew = finder(items);
    // For an item with neither id nor name that the writer handed through as it was.
    const written = new Set(items.map((item) => JSON.stringify(item)));
    return [
      ...items.map((item) => {
        const same = inOld(item);
        return same === undefined ? item : merge(same, item, path, joinLists);
      }),
      ...old.filter(
        (item) =>
          guards.isRecord(item) &&
          !understands(item, path) &&
          inNew(item) === undefined &&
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
