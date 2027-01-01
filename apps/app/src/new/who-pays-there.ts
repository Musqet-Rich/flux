import type { Value } from '../connection/value-list.ts';
import { modelText } from '../model/model-text.ts';
import { boxAccounts } from './box-accounts.ts';
import { isUsualPayer } from './is-usual-payer.ts';
import { whoPaysNew } from './who-pays-new.ts';
import type { PaysLine } from './who-pays-text.ts';

// The agent that is meant, as its box tells of it.
interface Tool {
  meant: string;
  hasNone: boolean;
  trouble: string | undefined;
}

// Why nothing can run there yet.
const cannotRun = ({ hasNone, trouble, meant }: Tool, box: string): string | undefined => {
  if (hasNone) {
    return `${box} has no coding tool that Flux can run, so a session waits until it does.`;
  }
  return trouble === undefined
    ? undefined
    : `${modelText.troubleText(trouble, { agent: meant, box })} A session waits until then.`;
};

export interface PaysThere {
  lines: readonly PaysLine[];
  // It is as on most days, so it need not stand on the screen before each start.
  isUsual: boolean;
}

// Who pays for a new session on this box. If nothing can run there, that is said in its place, as
// nothing could cost anything yet.
export const whoPaysThere = (
  tool: Tool,
  { box, name, values }: { box: string; name: string; values: readonly Value[] },
  now: number,
): PaysThere => {
  const text = cannotRun(tool, name);
  if (text !== undefined) return { lines: [{ text, costs: false }], isUsual: false };
  const accounts = boxAccounts(values, box);
  return {
    lines: whoPaysNew(tool.meant, accounts, now),
    // What a box says of its sign-ins is about Claude Code's.
    isUsual: tool.meant === 'claude' && isUsualPayer(accounts, now),
  };
};
