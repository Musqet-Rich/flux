import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useStayPut } from '../hooks/useStayPut.ts';
import type { OpenTerminal } from '../hooks/useTerminal.ts';
import { runNow } from '../terminal/run-now.ts';
import { TerminalInput } from './TerminalInput.tsx';
import { TerminalRunItem } from './TerminalRunItem.tsx';

const nothing = (): void => {};

// A simple terminal: what each command said, and a line to type in. `name` is that of the box.
export const Terminal = ({
  terminal,
  view: { runs, folder, refused },
  off,
  name,
}: OpenTerminal & { name: string }): ReactElement => {
  const box = useRef<HTMLElement>(null);
  const column = useRef<HTMLDivElement>(null);
  useStayPut(box, column, nothing);
  const now = runNow({ runs });
  const run = (command: string): void => {
    terminal.run(command);
    // Whoever types wants to see what comes, wherever they were. This box counts from its end.
    box.current?.scrollTo({ top: 0 });
  };
  return (
    <div className="terminal">
      {/* Reached with the keys, as it scrolls. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section ref={box} className="term" aria-label="Commands and what they said" tabIndex={0}>
        <div ref={column} className="runs">
          {runs.length === 0 ? (
            <p className="muted">
              Each command runs by itself{folder === undefined ? '' : ` in ${folder}`}, and nothing
              it started goes on after it. Programs that ask for an answer do not work here.
            </p>
          ) : null}
          {runs.map((one) => (
            <TerminalRunItem
              key={one.id}
              run={one}
              {...{ name }}
              isOff={off !== undefined || now !== undefined}
              again={() => {
                terminal.again(one.id);
              }}
              leave={() => {
                terminal.leave(one.id);
              }}
            />
          ))}
        </div>
      </section>
      <TerminalInput {...{ now, off, refused, run }} stop={terminal.stop} />
    </div>
  );
};
