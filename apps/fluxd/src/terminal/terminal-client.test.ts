import { PassThrough } from 'node:stream';
import { expect, test, vi } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { terminalClient } from './terminal-client.ts';
import { terminalServer } from './terminal-server.ts';

// More of it is in `terminal-server.test.ts`, and as a program in `index.test.ts`.

test('takes no answer from a pipe, also if a command that asks nothing now asks one day', async () => {
  const over = Promise.withResolvers<unknown>();
  const folder = await tempFolder();
  const close = await terminalServer({
    folder,
    run: async (_, terminal) => {
      over.resolve(await terminal.ask('Sure? '));
    },
    fault: () => {},
  });
  const complain = vi.fn<(sentence: string) => void>();
  const input = new PassThrough();
  const code = terminalClient(folder, ['members'], {
    input,
    isPerson: false,
    print: () => {
      input.write('yes\n');
    },
    complain,
  });
  expect(await over.promise).toBeUndefined();
  expect(await code).toBe(1);
  expect(complain).toHaveBeenCalledExactlyOnceWith(
    'it asks something, and nobody is there to answer',
  );
  close();
});
