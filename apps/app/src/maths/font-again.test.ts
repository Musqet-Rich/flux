import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fontAgain } from './font-again.ts';

interface Face {
  family: string;
  status: string;
  source?: string;
}

class MadeFace implements Face {
  status = 'loading';
  readonly family: string;
  readonly source: string;
  constructor(family: string, source: string) {
    this.family = family;
    this.source = source;
  }
}
const pageWith = (...faces: Face[]): { all: Set<Face>; ask: () => void } => {
  const all = new Set(faces);
  return { all, ask: fontAgain(() => all as unknown as FontFaceSet, '/a.woff2') };
};
const sources = (all: Set<Face>): (string | undefined)[] => Array.from(all, ({ source }) => source);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('FontFace', MadeFace);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each(['unloaded', 'loading', 'loaded'])('a font that is %s is left alone', (status) => {
  const { all, ask } = pageWith({ family: '"Flux Maths"', status });
  ask();
  expect(all.size).toBe(1);
});

test('only ours is asked for again', () => {
  const { all, ask } = pageWith({ family: 'Another', status: 'error' });
  ask();
  expect(all.size).toBe(1);
});

test('one that failed is asked for under another address, one at a time and after a pause', () => {
  const { all, ask } = pageWith({ family: '"Flux Maths"', status: 'error' });
  ask();
  ask();
  vi.advanceTimersByTime(2999);
  ask();
  expect(sources(all)).toEqual([undefined]);
  vi.advanceTimersByTime(1);
  expect(sources(all)).toEqual([undefined, 'url(/a.woff2?again=1)']);
  // It is on its way.
  ask();
  vi.advanceTimersByTime(3000);
  expect(sources(all)).toEqual([undefined, 'url(/a.woff2?again=1)']);
  for (const face of all) face.status = 'error';
  ask();
  vi.advanceTimersByTime(2999);
  expect(sources(all)).toEqual([undefined, 'url(/a.woff2?again=1)']);
  vi.advanceTimersByTime(1);
  expect(sources(all)).toEqual([undefined, 'url(/a.woff2?again=2)']);
  // Nobody has asked since.
  for (const face of all) face.status = 'error';
  vi.advanceTimersByTime(60_000);
  expect(sources(all)).toEqual([undefined, 'url(/a.woff2?again=2)']);
});
