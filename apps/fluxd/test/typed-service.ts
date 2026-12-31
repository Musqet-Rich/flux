import { join } from 'node:path';

import { installedProgram } from '../src/service/installed-program.ts';
import { launchd } from '../src/service/launchd.ts';
import { serviceCommand, type ServiceCommand } from '../src/service/service-command.ts';
import type { InstalledFluxd } from './installed-fluxd.ts';

export interface Typed {
  readonly code: number;
  readonly screen: string;
}

// `fluxd service <command>` as typed at a terminal with these variables, with a stand-in for launchctl.
export const typedService = async (
  fluxd: InstalledFluxd,
  env: Readonly<Record<string, string>>,
  command: ServiceCommand,
): Promise<Typed> => {
  let screen = '';
  const program = installedProgram(join(fluxd.program, 'versions/3.0.0-rc.2/fluxd.mjs'));
  const code = await serviceCommand.run(command, program, {
    env,
    home: fluxd.home,
    launchd: launchd(501, fluxd.launchctl, 1),
    print: (text) => {
      screen += text;
    },
    warn: (sentence) => {
      screen += `! ${sentence}\n`;
    },
  });
  return { code, screen };
};
