import type { ReactElement } from 'react';

import type { Removal } from '../page/question-text.ts';
import { AnswerButton } from './AnswerButton.tsx';

interface Props {
  chosen: Removal;
  remove: () => void;
  goBack: () => void;
}

// Asked before a removal, as nothing brings the member back.
export const RemoveForGood = ({
  chosen: { name, member },
  remove,
  goBack,
}: Props): ReactElement => (
  <>
    <p>
      <b>Remove {name} for good?</b> It is shut out of all your computers. To come back, it has to
      be paired again.
    </p>
    <p className="more">Its id: {member}</p>
    <div className="acts">
      <AnswerButton label="Yes, remove it" choose={remove} />
      <AnswerButton label="Go back" choose={goBack} />
    </div>
  </>
);
