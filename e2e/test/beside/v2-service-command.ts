import assert from 'node:assert/strict';

import { serviceCommand } from './service-command.ts';
import { v2Environment } from './v2-environment.ts';

export interface InstalledV2 {
  // The folder of the test.
  readonly folder: string;
  readonly daemon: string;
  readonly env: Readonly<Record<string, string>>;
}

// V2's own command for its service, after a look at all that keeps it to this test.
export const v2ServiceCommand = async (
  { folder, daemon, env }: InstalledV2,
  command: 'install' | 'uninstall',
): Promise<void> => {
  await v2Environment.checkService(folder, env);
  const { status, said } = serviceCommand(process.execPath, [daemon, 'service', command], env);
  assert.equal(status, 0, said);
};
