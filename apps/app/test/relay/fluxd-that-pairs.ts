// A real fluxd at the real relay, with an agent that answers with what it is told, and somebody who
// typed `fluxd pair`. Not a test itself.
import type { PairingLink } from '@flux/protocol';
import { pairingLink } from '@flux/protocol';

import type { Agent } from '../../../fluxd/src/agent/agent.ts';
import type { AtTerminal } from '../../../fluxd/test/at-terminal.ts';
import { atTerminal } from '../../../fluxd/test/at-terminal.ts';
import { echoAgent } from '../../../fluxd/test/echo-agent.ts';
import { runs } from '../../../fluxd/test/runs.ts';
import type { WholeBox } from '../../../fluxd/test/whole-box.ts';
import { wholeBox } from '../../../fluxd/test/whole-box.ts';

export interface FluxdThatPairs extends Pick<WholeBox, 'said'> {
  // Ends the fluxd that was there from the start.
  stop: () => Promise<void>;
  // Starts another in the same folder, with this agent or on a box that has none.
  start: (agent?: Agent | 'none') => Promise<{ close: () => Promise<void> }>;
  terminal: AtTerminal;
  link: PairingLink;
  // The digits it shows, once it asks about them.
  digits: () => Promise<string | undefined>;
}

export const fluxdThatPairs = async (first: Agent = echoAgent): Promise<FluxdThatPairs> => {
  const { said, start: startBox } = await wholeBox();
  const start = (agent: Agent | 'none' = echoAgent): ReturnType<WholeBox['start']> =>
    startBox(agent === 'none' ? {} : runs(agent));
  const { folder, close } = await start(first);
  const terminal = atTerminal(folder, 'pair');
  const [written] = /https?:\S+#\S+/u.exec(await terminal.until('Ctrl-C')) ?? [];
  const link = pairingLink.read(written);
  if (link === undefined) throw new Error('the terminal shows no link');
  const digits = async (): Promise<string | undefined> =>
    /\d{3} ?\d{3}/u.exec(await terminal.until('Are they the same?'))?.[0];
  return { said, stop: close, start, terminal, link, digits };
};
