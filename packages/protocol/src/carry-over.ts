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

const textOf = (item: unknown, field: 'id' | 'name'): string | undefined => {
  const value = guards.isRecord(item) ? item[field] : undefined;
  return typeof value === 'string' ? value : undefined;
};

const firstPlaces = (texts: (string | undefined)[]): Map<string, number> => {
  const places = new Map<string, number>();
  for (const [at, text] of texts.entries()) {
    if (text !== undefined && !places.has(text)) places.set(text, at);
  }
  return places;
};

// Which old item each new one is, by their places in the two lists. The same id always wins. After
// that a name counts, if one of the two has no id, so a writer that does not know the ids a later
// 3.x added still finds its items. An id and a name never stand for each other, and no old item is
// found twice. By maps, as comparing each with each would hold up a box for seconds on a long list.
const pairUp = (old: unknown[], items: unknown[]): Map<number, number> => {
  const pairs = new Map<number, number>();
  const taken = new Set<number>();
  const take = (at: number, found: number | undefined): void => {
    if (found === undefined || taken.has(found)) return;
    pairs.set(at, found);
    taken.add(found);
  };
  const oldIds = old.map((item) => textOf(item, 'id'));
  const ids = items.map((item) => textOf(item, 'id'));

  // The first place of each. Later ones break the rule for lists, and are found by nothing.
  const byId = firstPlaces(oldIds);
  for (const [at, id] of ids.entries()) take(at, id === undefined ? undefined : byId.get(id));

  const names = old.map((item, at) => (taken.has(at) ? undefined : textOf(item, 'name')));
  const byName = firstPlaces(names);
  const byNameOnly = firstPlaces(
    names.map((name, at) => (oldIds[at] === undefined ? name : undefined)),
  );
  for (const [at, item] of items.entries()) {
    const name = pairs.has(at) ? undefined : textOf(item, 'name');
    if (name !== undefined) take(at, (ids[at] === undefined ? byName : byNameOnly).get(name));
  }
  return pairs;
};

// For a writer that holds the whole value, such as a session's owner or an app that edits a list.
// An item that stays keeps its unknown fields, and an item of a sort the writer does not
// understand stays too, at the end. A list of plain values is replaced whole.
const intoNew = (before: unknown, after: unknown, understands: Understands): unknown => {
  const joinLists: JoinLists = (old, items, path) => {
    const pairs = pairUp(old, items);
    const stay = new Set(pairs.values());
    // For an item with neither id nor name that the writer handed through as it was.
    const written = new Set(items.map((item) => JSON.stringify(item)));
    return [
      ...items.map((item, at) => {
        const same = pairs.get(at);
        return same === undefined ? item : merge(old[same], item, path, joinLists);
      }),
      ...old.filter(
        (item, at) =>
          guards.isRecord(item) &&
          !understands(item, path) &&
          !stay.has(at) &&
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
