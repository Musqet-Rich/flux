import { join } from 'node:path';

import type { CleanDetails } from './details/clean-details.ts';
import { cleanDetails } from './details/clean-details.ts';
import { Details } from './details/details.ts';

export interface BoxDetails {
  details: Details;
  close: () => Promise<void>;
}

// The details of a box beside its log, which says how long they are kept.
export const openDetails = (folder: string, options: Omit<CleanDetails, 'details'>): BoxDetails => {
  const details = new Details(join(folder, 'details.db'), options.warn);
  const endCleaning = cleanDetails({ ...options, details });
  return {
    details,
    close: async () => {
      await endCleaning();
      details.close();
    },
  };
};
