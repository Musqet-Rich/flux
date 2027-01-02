import { features } from './features.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// Whether a box can be reached, as the box that says so knows it. For the box itself, always.
export interface BoxPresence {
  box: string;
  awake: boolean;
  // The last contact. Left out if there was none that it knows of.
  last?: number | undefined;
  // From its last hello. Left out if there was none. An older box never says them.
  version?: string | undefined;
  features?: string[] | undefined;
}

export const boxPresence: Guard<BoxPresence> = guards.isShape<BoxPresence>({
  box: ids.isMember,
  awake: guards.isBoolean,
  last: guards.isOptional(fields.isTime),
  version: guards.isOptional(fields.isName),
  features: guards.isOptional(features.isFeatures),
});
