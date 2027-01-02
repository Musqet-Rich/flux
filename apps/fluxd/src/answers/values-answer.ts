import { boxPresences } from './box-presences.ts';
import { inParts } from './in-parts.ts';
import type { Answered, ReadsFrom } from './reading.ts';
import { valuesInForce } from './values-in-force.ts';

// All that is in force and not about a session, and which boxes are awake.
export const valuesAnswer = ({
  store,
  self,
  members,
  now,
  others,
}: ReadsFrom): Answered<'values.list'> => {
  const texts = valuesInForce(store);
  const boxes = boxPresences(members, { self, now: now(), others });
  return {
    parts: inParts(texts).map((entries, at) => ({ entries, boxes: at === 0 ? boxes : [] })),
  };
};
