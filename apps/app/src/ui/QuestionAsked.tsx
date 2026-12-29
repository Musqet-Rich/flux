import type { ReactElement } from 'react';

import type { QuestionText, Removal } from '../page/question-text.ts';
import { AnswerButton } from './AnswerButton.tsx';

interface Props {
  asked: QuestionText;
  // How many more there are after it.
  more: number;
  keep: (member: string) => void;
  remove: (one: Removal) => void;
}

// A question on a member, with its answers.
export const QuestionAsked = ({
  asked: { title, text, removes, keeps },
  more,
  keep,
  remove,
}: Props): ReactElement => (
  <>
    <p>
      <b>{title}</b>
      {more > 0 ? <span className="more"> · {more} more to answer</span> : null}
    </p>
    <p>{text}</p>
    {keeps === undefined ? null : <p className="more">Its id: {keeps}</p>}
    <div className="acts">
      {keeps === undefined ? null : (
        <AnswerButton
          label="Keep"
          choose={() => {
            keep(keeps);
          }}
        />
      )}
      {removes.map((one) => (
        <AnswerButton
          key={one.member}
          label={one.label}
          about={keeps === undefined ? one.member : undefined}
          choose={() => {
            remove(one);
          }}
        />
      ))}
    </div>
  </>
);
