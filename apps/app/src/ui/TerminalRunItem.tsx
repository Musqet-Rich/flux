import type { ReactElement } from 'react';

import { ansiOutput } from '../terminal/ansi-output.ts';
import { terminalText } from '../terminal/terminal-text.ts';
import type { TerminalRun } from '../terminal/terminals.ts';
import { AnsiText } from './AnsiText.tsx';
import { CopyButton } from './CopyButton.tsx';

interface Props {
  run: TerminalRun;
  // What the box is called.
  name: string;
  isOff: boolean;
  again: () => void;
  leave: () => void;
}

// One command, what it said and how it ended.
export const TerminalRunItem = ({ run, name, isOff, again, leave }: Props): ReactElement => {
  const { command, folder, output, state } = run;
  const hasOutput = output.blocks.length > 0 || output.open.length > 0;
  return (
    <article>
      <div className="typed">
        <code dir="ltr">
          <span className="muted">{folder === undefined ? name : `${name}:${folder}`}$ </span>
          {command}
        </code>
        {hasOutput ? (
          <CopyButton
            of={output}
            read={() => ansiOutput.words(output)}
            label={`Copy what ${command} said`}
          />
        ) : null}
      </div>
      {hasOutput ? (
        <pre dir="ltr">
          <AnsiText output={output} />
        </pre>
      ) : null}
      <output className="small muted">{terminalText.state(run)}</output>
      {state === 'unsure' ? (
        <div className="acts">
          <button type="button" className="btn" disabled={isOff} onClick={again}>
            Run it again
          </button>
          <button type="button" className="btn" onClick={leave}>
            Leave it
          </button>
        </div>
      ) : null}
    </article>
  );
};
