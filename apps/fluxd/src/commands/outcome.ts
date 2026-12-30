import type { RefusedCode } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';

// What a command comes to. `entries` are written in one go with its result.
export type Outcome =
  | { readonly refused: RefusedCode }
  // Something is looked at first, outside the log. Nothing is written, and the command is judged anew once
  // that is over. So it can still be withdrawn, and a fluxd that is killed meanwhile begins again.
  | { readonly isLooking: true }
  | {
      readonly entries: readonly Draft[];
      readonly answer?: unknown;
      // Whose next step may be due now.
      readonly session?: string;
      // The person let go of what is held there.
      readonly isFreed?: true;
      // It takes time. The result so far is `started`, and this writes the other one when it is
      // over. To be called once all is written.
      readonly after?: () => void;
    };
