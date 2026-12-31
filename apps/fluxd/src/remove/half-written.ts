import { join } from 'node:path';

import type { Places } from '../install/places-in.ts';

// What was cut off while it was written. The last one is of the starter, on the way back.
export const halfWritten = ({ program, inForce, list }: Places): string[] => [
  `${inForce}.new`,
  `${list}.new`,
  join(program, 'about-back.new'),
];
