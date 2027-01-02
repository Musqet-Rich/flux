import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { StartError } from '../start-error.ts';
import { serviceFile, type ServiceFileRead, type ServiceSettings } from './service-file.ts';

// The file by which systemd knows the service, on Linux. It does for it what `service-file.ts` does on a Mac.
const unit = `${serviceFile.label}.service`;
// Where systemd looks for what a user has, unless somebody gave it another folder for that.
const pathIn = (home: string): string => join(home, '.config', 'systemd', 'user', unit);

const variables = ['PATH', 'FLUXD_DATA', 'FLUXD_REPOS'] as const;

const checked = (text: string): string => {
  if (!/\p{Cc}/u.test(text)) return text;
  throw new StartError(
    `${JSON.stringify(text)} has a character that cannot be in the file of a service.`,
  );
};
// systemd puts something of its own in place of a `%` with a letter.
const withPercent = (text: string): string => checked(text).replaceAll('%', '%%');
const quoted = (text: string): string =>
  `"${withPercent(text)
    .replaceAll('\\', '\\\\')
    .replaceAll('"', String.raw`\"`)}"`;
const unquoted = (text: string): string => text.replaceAll(/\\(.)/gu, '$1').replaceAll('%%', '%');

const program = (starter: string): string => {
  if (/["'\\]/u.test(starter)) {
    throw new StartError(
      `systemd starts no program with a quotation mark or a backslash in its path, as ${starter} has.`,
    );
  }
  return quoted(starter);
};

// It starts again whenever it ends, 3 seconds later, and systemd never gives up on that. At a stop only fluxd is
// told, as it ends its agents itself. What is left of them after that, or after a crash, is ended
// with it. If memory runs out and the system ends a program of an agent, fluxd goes on.
// The starters of the first candidates, which no update replaces, know by the name that launchd gives
// its services that what is said goes to the file (starter.sh). So it has that name here too.
const text = ({ starter, home, env }: ServiceSettings): string => `[Unit]
Description=fluxd, which runs the agents of Flux
StartLimitIntervalSec=0

[Service]
ExecStart=${program(starter)} service run
WorkingDirectory=${withPercent(home)}
${variables
  .flatMap((name) => {
    const value = env[name];
    return value === undefined ? [] : [`Environment=${quoted(`${name}=${value}`)}\n`];
  })
  .join('')}Environment="XPC_SERVICE_NAME=${serviceFile.label}"
Restart=always
RestartSec=3
TimeoutStopSec=30
KillMode=mixed
OOMPolicy=continue

[Install]
WantedBy=default.target
`;

// As on a Mac, each version reads the file of any other. So these may never change, in no later version:
// - the last line, which says that fluxd wrote it, with a hash of all before it,
// - the line `ExecStart="<starter>" service run`, with a `%` doubled,
// - `WorkingDirectory`, and the names of the three variables, each on a line `Environment="<name>=<value>"`.
// Everything else may be added.
const signed = (all: string): string =>
  `${all}# Written by fluxd, sha256 ${createHash('sha256').update(all).digest('hex')}\n`;
const signature = /^# Written by fluxd, sha256 [\da-f]{64}$/mu;

const write = (settings: ServiceSettings): string => signed(text(settings));

// What is between the quotation marks.
const inside = String.raw`"((?:[^"\\]|\\.)*)"`;

// Nothing if no fluxd wrote it.
const read = (all: string): ServiceFileRead | undefined => {
  const at = all.search(signature);
  if (at === -1) return undefined;
  const valueOf = (line: string): string | undefined => new RegExp(line, 'mu').exec(all)?.[1];
  const starter = valueOf(`^ExecStart=${inside} service run$`);
  const home = valueOf('^WorkingDirectory=(.+)$');
  if (starter === undefined || home === undefined) return undefined;
  const env = Object.fromEntries(
    variables.flatMap((name) => {
      const value = valueOf(`^Environment=${inside.replace('"(', `"${name}=(`)}$`);
      return value === undefined ? [] : [[name, unquoted(value)]];
    }),
  );
  return {
    starter: unquoted(starter),
    home: home.replaceAll('%%', '%'),
    env,
    isChanged: signed(all.slice(0, at)) !== all,
  };
};

export const unitFile: {
  unit: string;
  pathIn: typeof pathIn;
  write: typeof write;
  read: typeof read;
} = { unit, pathIn, write, read };
