import type { PushNotice } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { pushTitle } from './push-title.ts';

export interface Trouble {
  readonly why: 'limit' | 'billing' | 'signed-out';
  // When the account can be used again, if the agent said it.
  readonly resets: number | undefined;
}

const nameOf = (log: LogStore, box: string): string => {
  const said = log.values('box.info').find((one) => ids.boxOf(one.log) === box)?.body.name;
  const name = settingOf(log, { sort: 'name', box }) ?? said ?? '';
  return name.trim() === '' ? 'your box' : pushTitle(name);
};

const wordsOf = ({ why, resets }: Trouble, name: string): Pick<PushNotice, 'title' | 'text'> => {
  const stopped = `Work on ${name} has stopped`;
  switch (why) {
    case 'limit':
      return {
        title: 'Account used up',
        text:
          resets === undefined
            ? `${stopped}. It tries again by itself.`
            : `${stopped}. It goes on by itself once the account can be used again.`,
      };
    case 'billing':
      return {
        title: 'Payment refused',
        text: `${stopped}, as the payment for its account was refused. Put that right with the one who bills you. It tries again by itself.`,
      };
    case 'signed-out':
      return {
        title: 'Signed out',
        text: `${stopped}, as Claude Code is signed out there. Sign in on that computer itself.`,
      };
    default:
      return why satisfies never;
  }
};

// What the phone is told when the work of a box has stopped for its account. It names the box and not
// the account, and two boxes do not take the place of each other.
export const accountWords = (log: LogStore, box: string, trouble: Trouble): PushNotice => ({
  ...wordsOf(trouble, nameOf(log, box)),
  tag: `box:account/${box}`,
  ...(trouble.why === 'limit' && trouble.resets !== undefined && { at: trouble.resets }),
});
