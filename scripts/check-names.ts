import type { Rolldown } from 'tsdown';

import { refuseV2Names } from './refuse-v2-names.ts';

// For the build of each app: it fails before it writes a file that is called like one of V2.
export const checkNames = (): Rolldown.Plugin => ({
  name: 'check-names',
  generateBundle: {
    order: 'post',
    handler: (_options, bundle) => {
      refuseV2Names(Object.keys(bundle));
    },
  },
});
