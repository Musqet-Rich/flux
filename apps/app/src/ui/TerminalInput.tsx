import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import type { TerminalRun } from '../terminal/terminals.ts';

interface Props {
  // The newest command.
  last: TerminalRun | undefined;
  // Why nothing can be typed now.
  off: string | undefined;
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
export const TerminalInput = ({ last, off, run, stop }: Props): ReactElement => {
  const [command, setCommand] = useState('');
  const note = useId();
  const isBusy = last?.state === 'asked' || last?.state === 'runs';
  const isOff = off !== undefined;
  const canStop = last?.state === 'runs' && !last.isStopping;
  const start = (): void => {
    if (isBusy || isOff || command.trim() === '') return;
    run(command);
    setCommand('');
  };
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
          disabled={isOff}
          value={command}
          onChange={({ target }) => {
            setCommand(target.value);
          }}
        />
        {/* Always the same button, so that it keeps the focus. */}
        <button
          type="button"
          className="btn"
          aria-disabled={isBusy ? !canStop : isOff}
          onClick={isBusy ? stop : start}
        >
          {isBusy ? 'Stop' : 'Run'}
        </button>
      </form>
      <output id={note} className="note">
        {off}
      </output>
    </>
  );
};
