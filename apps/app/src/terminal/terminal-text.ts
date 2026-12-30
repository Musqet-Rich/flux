import type { SessionRow, TerminalEnd } from '@flux/protocol';
import { terminalAsks } from '@flux/protocol';

import type { BoxesView, Value } from '../connection/value-list.ts';
import type { TerminalRun, TerminalView } from './terminals.ts';

const ended = ({ code, signal, why }: TerminalEnd, isStopping: boolean): string => {
  if (why === 'stopped') {
    return isStopping
      ? 'Stopped.'
      : 'Ended by the box, as this app was away from it for a minute or more.';
  }
  if (why === 'late') return 'Ended by the box, as it ran for 10 minutes.';
  if (why === 'full') return 'Ended by the box, as it said more than fits here.';
  if (signal !== null) return `Ended by ${signal}.`;
  if (code === null) return 'It could not be started.';
  return code === 0 ? 'Done.' : `Ended with exit code ${String(code)}.`;
};

const refusals: Readonly<Record<string, string>> = {
  busy: 'Not run. Another command still runs here.',
  no_folder: 'Not run. The folder is not there now.',
  not_found: 'Not run. The box does not know this session.',
  too_big: 'Not run. The command is too long.',
  bad_request: 'Not run. The command is too long.',
};

// How a command stands, in words. Nothing while it goes on as it should.
const state = ({ state: now, end, code = '', isStopping }: TerminalRun): string => {
  if (now === 'unsure') return 'Not sure this arrived.';
  if (now === 'lost') return 'How this went on is not known. It may not have finished.';
  if (now === 'refused') return refusals[code] ?? 'Not run. Something went wrong.';
  if (end) return ended(end, isStopping);
  if (isStopping) return 'Stopping.';
  return now === 'asked' ? 'Waiting for the box.' : '';
};

interface Around {
  boxes: BoxesView['boxes'];
  values: readonly Value[];
  // What the box is called.
  name: string;
  // Whether a box can be reached at all.
  isReady: boolean;
  // It is the terminal of the box and not of a session.
  isOfBox?: boolean;
}

// Why nothing can be typed now, if so.
const off = (
  { why }: Pick<TerminalView, 'why'>,
  owner: SessionRow['owner'],
  { boxes, values, name, isReady, isOfBox = false }: Around,
): string | undefined => {
  if (!isReady) return 'No box can be reached now.';
  if (boxes.find(({ box }) => box === owner)?.awake === false || why === 'away') {
    return `${name} is asleep or cannot be reached.`;
  }
  const info = values.find((one) => one.kind === 'box.info' && one.box === owner);
  const lacks =
    info?.kind === 'box.info' && !info.body.features.some((one) => one === terminalAsks.name);
  if (lacks || why === 'unsupported') return `${name} has an older Flux, without a terminal.`;
  if (why === 'no_folder') {
    return isOfBox
      ? `The folder where ${name} keeps its repos is not there now.`
      : 'The folder of this session is not there now.';
  }
  if (why === 'not_found') return `${name} does not know this session.`;
  return undefined;
};

export const terminalText: { state: typeof state; off: typeof off } = { state, off };
