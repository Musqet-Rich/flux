import type { ReactElement } from 'react';

import { AnswerButton } from './AnswerButton.tsx';

interface Props {
  name: string;
  remove: () => void;
  goBack: () => void;
}

// Asked before a removal, as nothing brings the member back.
export const RemoveForGood = ({ name, remove, goBack }: Props): ReactElement => (
  <>
    <p>
      <b>Remove {name} for good?</b> To come back it has to be paired anew.
    </p>
    <div className="acts">
      <AnswerButton label="Yes, remove it" choose={remove} />
      <AnswerButton label="Go back" choose={goBack} />
    </div>
  </>
);
