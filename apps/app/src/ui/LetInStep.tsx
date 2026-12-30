import type { ReactElement } from 'react';

import type { MembersView } from '../hooks/useMembers.ts';
import { letInText } from '../page/let-in-text.ts';
import type { LetInState } from '../page/let-in.ts';
import { memberRows } from '../page/member-rows.ts';
import { CompareDigits } from './CompareDigits.tsx';
import { InviteLink } from './InviteLink.tsx';
import { StepTitle } from './StepTitle.tsx';

interface Props {
  state: Exclude<LetInState, { is: 'none' }>;
  view: MembersView;
  // By how many milliseconds the clock of the box is later than ours.
  ahead: number;
  answer: (same: boolean) => Promise<void>;
}

// How it stands with a new device that is being let in.
export const LetInStep = ({ state, view, ahead, answer }: Props): ReactElement => {
  switch (state.is) {
    case 'opening':
      return <p>Making a link.</p>;
    case 'open':
      return <InviteLink link={state.link} until={state.until - ahead} />;
    case 'asks':
      return <CompareDigits {...{ state, answer }} />;
    case 'joined': {
      const name = memberRows.nameOfId(view.values, view.members, state.member);
      return (
        <>
          <StepTitle text={`${name} is in`} />
          <p>
            {state.isMeant
              ? 'Your other devices may ask whether to keep it. As you have just added it, say Keep.'
              : 'You may be asked whether to keep it. Say Keep only if you have just added it.'}
          </p>
        </>
      );
    }
    case 'ended':
      return (
        <>
          <StepTitle text={state.mayBeIn ? 'It may be in' : 'Not added'} />
          <p>{letInText.ended(state.why, state.mayBeIn)}</p>
        </>
      );
    default:
      return state satisfies never;
  }
};
