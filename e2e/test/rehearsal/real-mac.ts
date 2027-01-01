import { execFileSync } from 'node:child_process';
import { mkdirSync, promises, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { thrownAwayMac } from '../beside/thrown-away-mac.ts';
import { type Program, program } from '../program.ts';
import { type Installed, typed } from '../service-here.ts';
import { givenEnv } from './given-env.ts';
import type { World } from './releasing.ts';

export interface RealMac {
  // Types a line at a terminal of this Mac.
  readonly open: (line: string) => Program;
  // Once it is.
  readonly installed: Installed;
}

const launchctl = (...args: readonly string[]): void => {
  thrownAwayMac();
  execFileSync('/bin/launchctl', args);
};

// The home of the user of a runner, with the scripted agent on the PATH. The line of the page goes to the
// pretend GitHub, and so does the service, which has nothing of a terminal: launchd is told of the
// certificate for all that it starts.
export const realMac = (t: TestContext, { folder, github, certificate }: World): RealMac => {
  thrownAwayMac();
  const [programs, data] = [join(folder, 'agents'), join(folder, 'data')];
  mkdirSync(programs);
  const script = join(import.meta.dirname, '../scripted-claude.ts');
  const claude = `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`;
  writeFileSync(join(programs, 'claude'), claude, { mode: 0o755 });
  const port = String(github.port);
  const curlrc = `cacert = "${certificate.certificate}"\nconnect-to = "github.com:443:127.0.0.1:${port}"\n`;
  writeFileSync(join(folder, '.curlrc'), curlrc);
  launchctl('setenv', 'NODE_EXTRA_CA_CERTS', certificate.certificate);
  // `gh` on its PATH is the pretend one since the first version was published. It is meant to be, also for
  // the service.
  const given = givenEnv();
  const env = {
    ...given,
    PATH: [programs, join(homedir(), '.local/bin'), given['PATH']].join(':'),
    CURL_HOME: folder,
    FLUXD_DATA: data,
    NODE_EXTRA_CA_CERTS: certificate.certificate,
  };
  return {
    installed: {
      program: join(homedir(), '.local/share/fluxd'),
      data,
      output: () => promises.readFile(join(data, 'fluxd-output.txt'), 'utf8'),
      fluxd: typed(join(homedir(), '.local/bin/fluxd'), data),
    },
    open: (line) => {
      thrownAwayMac();
      return program.line(t, env, line);
    },
  };
};
