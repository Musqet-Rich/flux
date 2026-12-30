import type { ReactElement, Ref } from 'react';
import { useId } from 'react';

interface Props {
  field: Ref<HTMLTextAreaElement>;
  text: string;
  isOff: boolean;
  type: (text: string) => void;
}

export const InstructionsField = ({ field, text, isOff, type }: Props): ReactElement => {
  const about = useId();
  return (
    <>
      <label>
        <b>Instructions for all agents</b>
        <textarea
          ref={field}
          dir="auto"
          rows={12}
          value={text}
          disabled={isOff}
          aria-describedby={about}
          onChange={({ target }) => {
            type(target.value);
          }}
        />
      </label>
      <p id={about} className="small muted">
        Applies from the next turn, in every session on every box. The agent gets this text along
        with your next message, and again only when it has changed or the agent no longer has it.
        Your own instruction files, skills and settings of the agent are neither read nor changed.
      </p>
    </>
  );
};
