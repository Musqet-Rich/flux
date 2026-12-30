import type { Value } from '../connection/value-list.ts';
import { modelText } from '../model/model-text.ts';
import { boxAccounts } from './box-accounts.ts';
import { whoPaysNew } from './who-pays-new.ts';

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

// Who pays for a new session on this box. If nothing can run there, that is said in its place, as
// nothing could cost anything yet.
export const whoPaysThere = (
  tool: Tool,
  { box, name, values }: { box: string; name: string; values: readonly Value[] },
  now: number,
): ReturnType<typeof whoPaysNew> => {
  const text = cannotRun(tool, name);
  return text === undefined
    ? whoPaysNew(tool.meant, boxAccounts(values, box), now)
    : [{ text, costs: false }];
};
