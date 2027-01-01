import type { ReactElement } from 'react';
import { useId } from 'react';

interface Props {
  title: string;
  type: (title: string) => void;
  // It is on its way, and stays as it is until there is an answer.
  isSaving: boolean;
  // Why it was not taken.
  why: string | undefined;
}

// As many letters as a box keeps.
const longest = 200;

// The field for the name of a session. What is in it is marked at first, so that typing takes its place.
export const NewName = ({ title, type, isSaving, why }: Props): ReactElement => {
  const id = useId();
  return (
    <div className="keep">
      <label>
        <span className="small muted">Name</span>
        <input
          type="text"
          dir="auto"
          maxLength={longest}
          autoComplete="off"
          enterKeyHint="done"
          aria-describedby={id}
          aria-invalid={why !== undefined}
          value={title}
          readOnly={isSaving}
          onFocus={({ target }) => {
            target.select();
          }}
          onChange={({ target }) => {
            type(target.value);
          }}
        />
      </label>
      <output id={id} className={`small ${isSaving ? 'muted' : 'bad'}`} dir="auto">
        {isSaving ? 'Sent. Waiting for your box.' : why}
      </output>
    </div>
  );
};
