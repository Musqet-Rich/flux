import type { ReactElement } from 'react';
import { useId } from 'react';

interface Props {
  label: string;
  // The id of the member that it is about. Two can have the same name, and a name can be a lie.
  about?: string | undefined;
  choose: () => void;
}

export const AnswerButton = ({ label, about, choose }: Props): ReactElement => {
  const own = useId();
  if (about === undefined) {
    return (
      <button type="button" className="btn" onClick={choose}>
        {label}
      </button>
    );
  }
  return (
    <div className="act">
      <button type="button" className="btn" aria-describedby={own} onClick={choose}>
        {label}
      </button>
      <span id={own} className="more">
        Id: {about}
      </span>
    </div>
  );
};
