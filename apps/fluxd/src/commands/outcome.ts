import type { RefusedCode } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';

// What a command comes to. `entries` are written in one go with its result.
export type Outcome =
  | { readonly refused: RefusedCode }
  | {
      readonly entries: readonly Draft[];
      readonly answer?: unknown;
      // Whose next step may be due now.
      readonly session?: string;
    };
