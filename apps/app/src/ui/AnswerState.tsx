import type { ReactElement } from 'react';

import type { AnswerState as State } from '../chat/box-answers.ts';
import { reasonOf } from '../chat/reason-of.ts';

interface Props {
  // Missing if there is no answer on its way.
  state: State | undefined;
  isUp: boolean;
}

const textOf = ({ state, isUp }: Props): string | undefined => {
  if (state === undefined) return undefined;
  if (state.is === 'sent') {
    return isUp ? 'Sending your answer.' : 'This is sent as soon as a box can be reached.';
  }
  return state.code === 'newer'
    ? 'Not saved: it was answered somewhere else just now. Look at it again.'
    : `Not saved: ${reasonOf(state.code)}.`;
};

// How an answer to a box stands.
export const AnswerState = (props: Props): ReactElement => (
  <output className={props.state?.is === 'failed' ? 'small bad' : 'small muted'}>
    {textOf(props)}
  </output>
);
