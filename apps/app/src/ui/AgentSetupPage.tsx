import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useSetting } from '../hooks/useSetting.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { instructionsInSight } from '../page/instructions-in-sight.ts';
import { InstructionsField } from './InstructionsField.tsx';
import { InstructionsState } from './InstructionsState.tsx';
import { TheirInstructions } from './TheirInstructions.tsx';

// What every agent is told, on every box.
export const AgentSetupPage = ({ parts }: { parts: AppParts }): ReactElement => {
  const field = useRef<HTMLTextAreaElement>(null);
  const { changes } = parts;
  const { instructions } = changes;
  const setting = useSetting(parts, 'instructions');
  const { value, isKnown, change } = setting;
  const draft = instructionsInSight(useWatched(instructions.kept), setting);
  const { text, meant, theirs, isUnsaved, tooMany } = draft;
  const canSave = isKnown && isUnsaved && tooMany === 0 && change?.is !== 'sent';
  const drop = (): void => {
    instructions.drop();
    // The button that was pressed is gone.
    field.current?.focus();
  };
  return (
    <form
      className="setting instructions"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        instructions.sent(meant, value);
        changes.change('instructions', meant);
      }}
    >
      <InstructionsField
        {...{ field, text }}
        isOff={!isKnown}
        type={(typed) => {
          instructions.type(typed, value);
        }}
      />
      <InstructionsState {...{ draft, setting }} />
      {theirs === undefined ? null : <TheirInstructions text={theirs.text} use={drop} />}
      <div className="acts">
        <button type="submit" className="btn pri" disabled={!canSave}>
          {theirs === undefined ? 'Save' : 'Save mine'}
        </button>
        {isUnsaved && theirs === undefined && change?.is !== 'sent' ? (
          <button type="button" className="btn" onClick={drop}>
            Discard changes
          </button>
        ) : null}
      </div>
    </form>
  );
};
