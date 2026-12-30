import type { ReactElement } from 'react';

import { useSettledTap } from '../hooks/useSettledTap.ts';
import { shownName } from '../line/shown-name.ts';
import { letInText } from '../page/let-in-text.ts';
import type { LetInState } from '../page/let-in.ts';
import { AnswerButton } from './AnswerButton.tsx';
import { Digits } from './Digits.tsx';
import { StepTitle } from './StepTitle.tsx';

interface Props {
  state: Extract<LetInState, { is: 'asks' }>;
  answer: (same: boolean) => Promise<void>;
}

// Whether both screens show the same digits. The name comes last, below the buttons: it may say
// anything, also six digits.
export const CompareDigits = ({ state, answer }: Props): ReactElement => {
  const { question, isAnswered } = state;
  const { take, hears } = useSettledTap(question.id);
  const name = shownName(question.name);
  return (
    <div className="stack" {...hears}>
      <StepTitle text="Compare these six digits" />
      {question.warning === undefined ? null : (
        <p className="bad">{letInText.warning(question.warning)}</p>
      )}
      <Digits digits={question.digits} />
      <p>
        The new one shows six digits too. If they differ, say no: somebody else may have the link.
      </p>
      {isAnswered ? (
        <p>Letting it in.</p>
      ) : (
        <div className="acts">
          <AnswerButton
            label="They are the same, let it in"
            choose={() => {
              take(() => void answer(true));
            }}
          />
          <AnswerButton
            label="No, they differ"
            choose={() => {
              take(() => void answer(false));
            }}
          />
        </div>
      )}
      <p>It becomes one of your devices: it sees everything and can do everything.</p>
      <p className="small muted">
        {name === undefined ? 'It gives no name.' : `It calls itself: ${name}`}
      </p>
    </div>
  );
};
