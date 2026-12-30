import type { ReactElement } from 'react';

import { reasonOf } from '../chat/reason-of.ts';
import type { SettingChange } from '../page/setting-changes.ts';

interface Props {
  change: SettingChange | undefined;
  isKnown: boolean;
  // Whether a box can be reached.
  isUp: boolean;
  // Said in place of how the change stands.
  instead?: string | undefined;
}

const textOf = ({ change, isKnown, isUp, instead }: Props): string | undefined => {
  if (!isKnown) return 'You can change this once a box has been reached.';
  if (instead !== undefined) return instead;
  if (change === undefined) return undefined;
  if (change.is === 'saved') return change.isOld ? undefined : 'Saved.';
  if (change.is === 'sent') {
    return isUp
      ? 'Saving.'
      : 'This is saved as soon as a box can be reached. Keep this page open until then.';
  }
  return change.code === 'newer'
    ? 'Not saved: it was changed somewhere else just now. This is what it is now.'
    : `Not saved: ${reasonOf(change.code)}.`;
};

// How the last change of a setting stands. The place is always there, or a screen reader would not
// hear what comes into it.
export const SettingState = (props: Props): ReactElement => (
  <output className={props.change?.is === 'failed' ? 'small bad' : 'small muted'}>
    {textOf(props)}
  </output>
);
