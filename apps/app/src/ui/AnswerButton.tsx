import type { ReactElement } from 'react';

interface Props {
  label: string;
  choose: () => void;
}

export const AnswerButton = ({ label, choose }: Props): ReactElement => (
  <button type="button" className="btn" onClick={choose}>
    {label}
  </button>
);
