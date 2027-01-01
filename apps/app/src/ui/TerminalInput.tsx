import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { useRunOrStop } from '../hooks/useRunOrStop.ts';
import type { TerminalRun } from '../terminal/terminals.ts';
import { Icon } from './Icon.tsx';

interface Props {
  // The command that is under way.
  now: TerminalRun | undefined;
  // Why nothing can be run now. The field stays as it is: a phone would close its keyboard, and that
  // for a break of a second.
  off: string | undefined;
  // The last command, if it was refused. It is in the field again, unless something else is.
  refused: string | undefined;
  run: (command: string) => void;
  stop: () => void;
}

// No phone may change a command on its way.
const asTyped = {
  autoCapitalize: 'none',
  autoComplete: 'off',
  autoCorrect: 'off',
  spellCheck: false,
  dir: 'ltr',
  enterKeyHint: 'go',
} as const;

// The line to type a command in, and the way to stop the one that runs.
export const TerminalInput = ({ now, off, refused, run, stop }: Props): ReactElement => {
  const [typed, setTyped] = useState<string>();
  const command = typed ?? refused ?? '';
  const note = useId();
  const isBusy = now !== undefined;
  const isOff = off !== undefined;
  const canStop = now?.state === 'runs' && !now.isStopping;
  const start = (): void => {
    if (isBusy || isOff || command.trim() === '') return;
    run(command);
    setTyped(undefined);
  };
  const press = useRunOrStop(isBusy, { start, stop });
  return (
    <>
      <form
        className="tin"
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
      >
        <input
          type="text"
          aria-label="Command"
          aria-describedby={note}
          placeholder="Type a command"
          {...asTyped}
          value={command}
          onChange={({ target }) => {
            setTyped(target.value);
          }}
        />
        {/* Always the same button, so that it keeps the focus. */}
        <button
          type="button"
          className="btn"
          aria-label={isBusy ? 'Stop' : 'Run'}
          aria-disabled={isBusy ? !canStop : isOff}
          onClick={press}
        >
          <Icon name={isBusy ? 'stop' : 'run'} />
        </button>
      </form>
      <output id={note} className="note">
        {off}
      </output>
    </>
  );
};
