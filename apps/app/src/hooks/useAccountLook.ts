import type { Requests } from '@flux/protocol';
import { accountAsks } from '@flux/protocol';
import { useEffect, useState } from 'react';

import { whenText } from '../list/when-text.ts';
import { boxAccounts } from '../new/box-accounts.ts';
import { isSignedOut } from '../new/is-signed-out.ts';
import type { AppParts } from '../page/app-parts.ts';
import { valuesNow } from '../page/values-now.ts';
import { useWatched } from './useWatched.ts';

export interface AccountLook {
  isLooking: boolean;
  // What came of the last one.
  text: string | undefined;
  again: () => void;
}

// What the box said of its look. Nothing if it did not answer.
type Looked = Awaited<ReturnType<typeof ask>>;

const ask = async (
  connection: Pick<AppParts['connection'], 'ask'>,
  box: string,
): Promise<Requests['account.look']['result'] | undefined> => {
  try {
    return await connection.ask('account.look', {}, box);
  } catch {
    // What the box said last stands, and it looks by itself now and then.
    return undefined;
  }
};

// A box that says no time leaves it at what it says of its accounts.
const textOf = (looked: Looked, now: number): string | undefined => {
  if (looked?.at === null) return 'Your box could not tell just now.';
  return looked?.at === undefined ? undefined : `Looked ${whenText(looked.at, now)}.`;
};

// Has a box look who is signed in there, once this is on the screen and each time the person comes
// back to it, as from signing in. Then what is said of who pays is not from long ago. While nobody is
// signed in, it gives how that stands, and what has the box look once more.
export const useAccountLook = (
  { connection, isVisible: visible }: Pick<AppParts, 'connection' | 'isVisible'>,
  box: string | undefined,
  // The tool that is meant. Only Claude signs in to these accounts.
  tool: string | undefined,
  now: number,
): AccountLook | undefined => {
  const { values } = useWatched(connection.values);
  const isUp = useWatched(connection).state === 'ready';
  const isVisible = useWatched(visible);
  const [tries, setTries] = useState(0);
  // What was heard for another box, or an earlier try, does not count.
  const [heard, setHeard] = useState<{ looked: Looked; box: string; tries: number }>();
  const there =
    isUp &&
    tool === 'claude' &&
    box !== undefined &&
    valuesNow.hasFeature(values, box, accountAsks.name)
      ? box
      : undefined;
  useEffect(() => {
    if (there === undefined || !isVisible) return () => {};
    let isMeant = true;
    const look = async (): Promise<void> => {
      const looked = await ask(connection, there);
      if (isMeant) setHeard({ looked, box: there, tries });
    };
    void look();
    return () => {
      isMeant = false;
      // The person comes back to another look.
      setHeard(undefined);
    };
  }, [connection, there, isVisible, tries]);
  if (there === undefined || !isSignedOut(boxAccounts(values, there))) return undefined;
  const isHeard = heard?.box === there && heard.tries === tries;
  return {
    isLooking: !isHeard,
    text: isHeard ? textOf(heard.looked, now) : undefined,
    again: () => {
      setTries((count) => count + 1);
    },
  };
};
