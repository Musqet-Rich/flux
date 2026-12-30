// What a box has said of itself and its accounts, as the app holds it. Not a test itself.
import { readEntries } from '../src/connection/read-entries.ts';
import type { Value, ValuesView } from '../src/connection/value-list.ts';
import { watched } from '../src/connection/watched.ts';
import { box } from './hand-line.ts';
import { madeValue } from './made-value.ts';

export const boxValues = (...all: readonly [string, object][]): Value[] =>
  readEntries(all.map(([kind, body], at) => madeValue(at + 1, kind, body))).map(
    (one) => Object.assign(one, { box }) as Value,
  );

// The same for a page that looks at them while they change.
export const watchedValues = (
  ...all: readonly [string, object][]
): ReturnType<typeof watched<ValuesView>> =>
  watched<ValuesView>({ state: 'ready', values: boxValues(...all) });
