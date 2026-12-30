import type { ReactElement } from 'react';

import type { InstructionsInSight } from '../page/instructions-in-sight.ts';
import type { SettingInSight } from '../page/setting-in-sight.ts';
import { SettingState } from './SettingState.tsx';

interface Props {
  draft: InstructionsInSight;
  setting: SettingInSight<'instructions'> & { isUp: boolean };
}

const ownText = ({ draft, setting: { change } }: Props): string | undefined => {
  if (draft.tooMany > 0) {
    return `Too long to be saved. Characters to take out: ${draft.tooMany.toLocaleString('en')}.`;
  }
  if (draft.theirs !== undefined) {
    return 'Another text was saved somewhere else. Yours is still here, but agents do not get it.';
  }
  if (change?.is === 'failed') {
    return change.code === 'newer' && draft.isUnsaved
      ? 'Not saved: it was changed somewhere else just now. Your text is still here.'
      : undefined;
  }
  return draft.isUnsaved && change?.is !== 'sent' ? 'Not saved yet.' : undefined;
};

// How the text in the field stands to what is in force.
export const InstructionsState = (props: Props): ReactElement => (
  <SettingState {...props.setting} instead={ownText(props)} />
);
