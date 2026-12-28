import type { Entry, Hole } from '@flux/protocol';
import { entry } from '@flux/protocol';

// Those of the texts that can be read.
export const readEntries = (texts: readonly string[]): (Entry | Hole)[] =>
  texts.flatMap((text) => {
    const reading = entry.read(text);
    return reading.ok ? [reading.value] : [];
  });
