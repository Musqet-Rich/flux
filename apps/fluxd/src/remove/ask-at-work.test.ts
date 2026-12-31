import { expect, onTestFinished, test, vi } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { type TerminalOptions, terminalServer } from '../terminal/terminal-server.ts';
import { askAtWork } from './ask-at-work.ts';

test('a fluxd that hangs is not waited for', async () => {
  const folder = await tempFolder();
  const gone = Promise.withResolvers<void>();
  const run = vi.fn<TerminalOptions['run']>((_, terminal) => {
    terminal.gone.addEventListener('abort', () => {
      gone.resolve();
    });
    return Promise.withResolvers<void>().promise;
  });
  onTestFinished(await terminalServer({ folder, run, fault: () => {} }));
  expect(await askAtWork(folder, 200)).toBeUndefined();
  expect(run).toHaveBeenCalledOnce();
  // Else the command would never give the prompt back.
  await gone.promise;
});
