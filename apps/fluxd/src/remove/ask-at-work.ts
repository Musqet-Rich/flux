import { PassThrough } from 'node:stream';

import { terminalClient } from '../terminal/terminal-client.ts';

// Which sessions are at work, a line for each, from the fluxd that runs on this folder. Nothing if it does not
// say, such as one that hangs.
export const askAtWork = async (
  data: string,
  patience = 5000,
): Promise<readonly string[] | undefined> => {
  const input = new PassThrough();
  let said = '';
  const code = await terminalClient(data, ['at-work'], {
    input,
    isPerson: false,
    print: (text) => {
      said += text;
    },
    complain: () => {},
    gone: AbortSignal.timeout(patience),
  });
  return code === 0 ? said.split('\n').filter((line) => line !== '') : undefined;
};
