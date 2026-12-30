import type { ChangedFile } from '@flux/protocol';

import type { PathBytes } from './path-text.ts';

export interface Row extends Pick<ChangedFile, 'kind' | 'type'> {
  readonly path: PathBytes;
  readonly was?: PathBytes;
}

const kinds = new Map<string | undefined, ChangedFile['kind']>([
  ['A', 'added'],
  ['D', 'deleted'],
  ['R', 'renamed'],
]);
const types = new Map<string | undefined, ChangedFile['type']>([
  ['120000', 'link'],
  ['160000', 'repo'],
]);

const rowOf = (about: string, first: PathBytes, second: PathBytes | undefined): Row => {
  const [before, after, , , status] = about.slice(1).split(' ');
  const type = types.get(after === '000000' ? before : after);
  return {
    path: second ?? first,
    kind: kinds.get(status?.[0]) ?? 'changed',
    ...(second !== undefined && { was: first }),
    ...(type && { type }),
  };
};

// What `git diff --raw -z` says, also if it was cut off somewhere.
export const readRows = (said: string): Row[] => {
  // Behind the last zero byte is nothing, or a part of something.
  const words = said.split('\0').slice(0, -1);
  const rows = new Map<PathBytes, Row>();
  let at = 0;
  while (at < words.length) {
    const [about = '', first, second] = words.slice(at, at + 3);
    const isPair = /^:.* [RC]\d*$/u.test(about);
    at += isPair ? 3 : 2;
    if (first === undefined || (isPair && second === undefined)) break;
    const row = rowOf(about, first, isPair ? second : undefined);
    // One in the middle of a merge comes twice, once only to say that.
    if (!about.endsWith(' U') || !rows.has(row.path)) rows.set(row.path, row);
  }
  return [...rows.values()];
};
