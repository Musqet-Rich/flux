import type { InboxItem } from './inbox.ts';
import type { InboxPlaces } from './inbox-places.ts';
import { snoozeTimes } from './snooze-times.ts';

export interface MenuChoice {
  label: string;
  choose: () => void;
}

// What the menu of a session offers: to put it away, or to bring it back.
export const menuChoices = (
  { row, standing }: Pick<InboxItem, 'row' | 'standing'>,
  places: Pick<InboxPlaces, 'settle' | 'snooze' | 'bringBack'>,
  now: number,
): readonly MenuChoice[] => {
  if (standing === 'settled' || standing === 'snoozed') {
    const choose = (): void => {
      places.bringBack(row);
    };
    return [{ label: 'Bring back to inbox', choose }];
  }
  const settle = (): void => {
    places.settle(row);
  };
  const snoozes = snoozeTimes(now).map(({ label, until }) => ({
    label,
    choose: () => {
      places.snooze(row, until);
    },
  }));
  return [{ label: 'Settle', choose: settle }, ...snoozes];
};
