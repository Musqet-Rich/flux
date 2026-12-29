import type { ReactElement } from 'react';
import { useLayoutEffect, useState } from 'react';

import type { Answer, Question } from '../connection/seam.ts';
import type { Removal } from '../page/question-text.ts';
import { questionText } from '../page/question-text.ts';
import type { SettledTap } from '../page/settled-tap.ts';
import { QuestionAsked } from './QuestionAsked.tsx';
import { RemoveForGood } from './RemoveForGood.tsx';

interface Props {
  question: Question;
  // How many more there are after it.
  more: number;
  tap: SettledTap;
  answer: (answer: Answer) => void;
  // The button that was tapped is gone, and others are in its place.
  changed: () => void;
}

// One question on who is a member. A removal is for good, so it is asked for twice.
export const MemberQuestion = ({ question, more, tap, answer, changed }: Props): ReactElement => {
  const [chosen, choose] = useState<Removal | null>(null);
  const asked = questionText(question);
  // Also a name or a button that changes makes it another question to the eye.
  const shown = JSON.stringify(chosen ?? [asked.title, asked.removes]);
  useLayoutEffect(() => {
    tap.appeared(shown);
  }, [tap, shown]);
  const go = (to: Removal | null): void => {
    tap.take(() => {
      choose(to);
      changed();
    });
  };
  const say = (given: Answer): void => {
    tap.take(() => {
      answer(given);
    });
  };
  if (chosen !== null) {
    return (
      <RemoveForGood
        chosen={chosen}
        remove={() => {
          say({ is: 'remove', member: chosen.member });
        }}
        goBack={() => {
          go(null);
        }}
      />
    );
  }
  return (
    <QuestionAsked
      asked={asked}
      more={more}
      keep={(member) => {
        say({ is: 'keep', member });
      }}
      remove={go}
    />
  );
};
