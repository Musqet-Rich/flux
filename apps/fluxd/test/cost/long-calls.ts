import type { Profiler } from 'node:inspector';
import { fileURLToPath } from 'node:url';

// The calls of one function of fluxd. While one lasts, nothing else of fluxd runs.
export interface LongCall {
  // File, line and name.
  readonly place: string;
  // The longest one, in ms. With what it waits for the drive.
  readonly time: number;
  // All of them, in ms, and how many the samples can tell apart.
  readonly all: number;
  readonly count: number;
  // Who made the longest one, the nearest first.
  readonly from: readonly string[];
}

type Node = Profiler.ProfileNode;

const source = '/fluxd/src/';
// Every use of the log goes through these, so they say nothing of what it was.
const everywhere = /^log\/(?:steps|in-one-step|log-file|explaining)\.ts/u;
// In ms, of all of them. What is shorter is no news.
const least = 5;
// One that does little but call another says less than that other.
const mostOfIt = 0.85;
const callers = 5;

const placeOf = ({ callFrame }: Node): string | undefined => {
  const { functionName, url, lineNumber } = callFrame;
  if (!url.includes(source)) return undefined;
  const file = fileURLToPath(url).split(source).at(-1) ?? '';
  return everywhere.test(file)
    ? undefined
    : `${file}:${String(lineNumber + 1)} ${functionName}`.trim();
};

// By the id of a node: the places of fluxd on the way to it, the outermost first, each once. Nothing for what
// has no stack, as when Node collects what nobody needs any more: that is a part of whatever ran.
const stacksOf = (nodes: readonly Node[]): Map<number, readonly string[]> => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const stacks = new Map<number, readonly string[]>();
  // One comes before all that it called.
  const walk = (node: Node, above: readonly string[]): void => {
    const place = placeOf(node);
    const its = place === undefined || above.includes(place) ? above : [...above, place];
    stacks.set(node.id, its);
    for (const id of node.children ?? []) {
      const next = byId.get(id);
      if (next) walk(next, its);
    }
  };
  const [root] = nodes;
  if (root) walk(root, []);
  for (const { id, callFrame } of nodes) {
    if (['(garbage collector)', '(program)'].includes(callFrame.functionName)) stacks.delete(id);
  }
  return stacks;
};

// What each function of fluxd took, the most first, out of samples of its stack.
export const longCalls = ({
  nodes,
  samples = [],
  timeDeltas = [],
}: Profiler.Profile): LongCall[] => {
  const stacks = stacksOf(nodes);
  const longest = new Map<string, LongCall>();
  const open = new Map<string, { time: number; stack: readonly string[] }>();
  const end = (place: string): void => {
    const { time = 0, stack = [] } = open.get(place) ?? {};
    open.delete(place);
    const before = longest.get(place) ?? { time: 0, from: [], all: 0, count: 0 };
    const isLongest = time >= before.time;
    longest.set(place, {
      place,
      time: isLongest ? time : before.time,
      from: isLongest ? stack.slice(0, stack.indexOf(place)).toReversed() : before.from,
      all: before.all + time,
      count: before.count + 1,
    });
  };
  for (const [at, id] of samples.entries()) {
    const stack = stacks.get(id);
    if (stack) {
      for (const place of open.keys()) if (!stack.includes(place)) end(place);
      for (const place of stack) if (!open.has(place)) open.set(place, { time: 0, stack });
    }
    for (const one of open.values()) one.time += timeDeltas[at + 1] ?? 0;
  }
  for (const place of open.keys()) end(place);
  const calls = [...longest.values()].filter(({ all }) => all / 1000 >= least);
  return calls
    .filter(
      ({ place, all }) =>
        !calls.some((one) => one.from.includes(place) && one.all > all * mostOfIt),
    )
    .toSorted((a, b) => b.all - a.all)
    .map(({ place, count, from, time, all }) => ({
      place,
      count,
      time: time / 1000,
      all: all / 1000,
      from: from.slice(0, callers),
    }));
};
