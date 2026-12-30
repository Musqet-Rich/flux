import type { ReactElement } from 'react';
import { useRef, useState } from 'react';

import type { Question, Questions } from '../connection/seam.ts';
import type { ValuesView } from '../connection/value-list.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { SettledTap } from '../page/settled-tap.ts';
import { MemberQuestion } from './MemberQuestion.tsx';

interface Props {
  questions: Questions | undefined;
  values: Watched<ValuesView>;
  tryNow: () => void;
}

// A pretend box asks nothing.
const none: Watched<readonly Question[]> = watched<readonly Question[]>([]);

// "Keep or remove?" (3-security, 2.4), one at a time, above all else on the page. It stays until it
// is answered.
export const MemberQuestions = ({ questions, values, tryNow }: Props): ReactElement => {
  const [first, ...others] = useWatched(questions ?? none);
  const { values: known } = useWatched(values);
  const place = useRef<HTMLElement>(null);
  // It outlives a question: the finger may have gone down on the one before.
  const [tap] = useState(() => new SettledTap());
  const toFront = (): void => {
    place.current?.focus();
  };
  return (
    <aside
      ref={place}
      className="asks"
      aria-label="Members"
      aria-live="polite"
      tabIndex={-1}
      onPointerDownCapture={tap.press}
      onPointerCancelCapture={tap.forget}
      onKeyDownCapture={tap.forget}
    >
      {first === undefined ? null : (
        <MemberQuestion
          key={`${first.is} ${first.member.id}`}
          question={first}
          values={known}
          more={others.length}
          tap={tap}
          changed={toFront}
          answer={(answer) => {
            questions?.answer(answer);
            toFront();
            // There may be a box to use again.
            tryNow();
          }}
        />
      )}
    </aside>
  );
};
