import { useEffect } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { terminalText } from '../terminal/terminal-text.ts';
import type { Terminal, TerminalPlace, TerminalView } from '../terminal/terminals.ts';
import { useWatched } from './useWatched.ts';

export interface OpenTerminal {
  terminal: Terminal;
  view: TerminalView;
  // Why nothing can be typed now.
  off: string | undefined;
}

// The terminal at a place. Where it is gets asked again whenever `folder` changes, or the box can
// be reached again.
export const useTerminal = (
  { connection, terminals }: Pick<AppParts, 'connection' | 'terminals'>,
  { box, session }: TerminalPlace,
  { name, folder }: { name: string; folder?: string | null | undefined },
): OpenTerminal => {
  const terminal = terminals(session === undefined ? { box } : { box, session });
  const view = useWatched(terminal);
  const { boxes } = useWatched(connection.boxes);
  const { values } = useWatched(connection.values);
  const isReady = useWatched(connection).state === 'ready';
  const isAwake = boxes.find((one) => one.box === box)?.awake;
  const asked = isReady && isAwake !== false ? `in ${folder ?? 'none'}` : undefined;
  useEffect(() => {
    if (asked !== undefined) terminal.look();
  }, [terminal, asked]);
  const off = terminalText.off(view, box, {
    boxes,
    values,
    name,
    isReady,
    isOfBox: session === undefined,
  });
  return { terminal, view, off };
};
