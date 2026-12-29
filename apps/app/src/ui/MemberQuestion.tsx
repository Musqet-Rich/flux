import type { ReactElement } from 'react';
import { useState } from 'react';

import type { Answer, Question } from '../connection/seam.ts';
import type { QuestionText } from '../page/question-text.ts';
import { questionText } from '../page/question-text.ts';
import { AnswerButton } from './AnswerButton.tsx';
import { RemoveForGood } from './RemoveForGood.tsx';

interface Props {
  question: Question;
  // How many more there are after it.
  more: number;
  answer: (answer: Answer) => void;
  // The button that was tapped is gone, and others are in its place.
  changed: () => void;
}

// One question on who is a member. A removal is for good, so it is asked for twice.
export const MemberQuestion = ({ question, more, answer, changed }: Props): ReactElement => {
  const [chosen, choose] = useState<QuestionText['removes'][number] | null>(null);
  const go = (to: typeof chosen): void => {
    choose(to);
    changed();
  };
  const { title, text, removes, keeps } = questionText(question);
  if (chosen !== null) {
    return (
      <RemoveForGood
        name={chosen.label}
        remove={() => {
          answer({ is: 'remove', member: chosen.member });
        }}
        goBack={() => {
          go(null);
        }}
      />
    );
  }
  return (
    <>
      <p>
        <b>{title}</b>
        {more > 0 ? <span className="more"> · {more} more to answer</span> : null}
      </p>
      <p>{text}</p>
      <p className="more">Its id: {question.member.id}</p>
      <div className="acts">
        {keeps === undefined ? null : (
          <AnswerButton
            label="Keep"
            choose={() => {
              answer({ is: 'keep', member: keeps });
            }}
          />
        )}
        {removes.map((one) => (
          <AnswerButton
            key={one.member}
            label={keeps === undefined ? `Remove ${one.label}` : 'Remove'}
            choose={() => {
              go(one);
            }}
          />
        ))}
      </div>
    </>
  );
};
