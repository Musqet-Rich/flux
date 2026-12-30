import type { PairingRequests } from './pairing-asks.ts';
import { pairingAsks } from './pairing-asks.ts';
import type { PushRequests } from './push-asks.ts';
import { pushAsks } from './push-asks.ts';
import type { TerminalRequests } from './terminal-asks.ts';
import { terminalAsks } from './terminal-asks.ts';

// What an app asks of the box it is connected to that is neither in a log nor a value: to let somebody
// in, to be told while it is closed, and to run a command.
export interface BoxRequests extends PairingRequests, PushRequests, TerminalRequests {}

const params: typeof pairingAsks.params & typeof pushAsks.params & typeof terminalAsks.params = {
  ...pairingAsks.params,
  ...pushAsks.params,
  ...terminalAsks.params,
};

const results: typeof pairingAsks.results & typeof pushAsks.results & typeof terminalAsks.results =
  { ...pairingAsks.results, ...pushAsks.results, ...terminalAsks.results };

export const boxAsks: { params: typeof params; results: typeof results } = { params, results };
