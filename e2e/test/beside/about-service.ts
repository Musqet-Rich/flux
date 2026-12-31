import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { processNumber } from '../process-number.ts';
import { heldService } from './held-service.ts';
import type { Place } from './look-at.ts';
import { noFile, unsaid } from './must-say.ts';
import { serviceCommand } from './service-command.ts';

const labels = { v2: 'com.flux.daemon', v3: 'me.fluxagent.fluxd' } as const;
type Which = keyof typeof labels;

const nameOf = (which: Which): string => `gui/${String(process.getuid?.())}/${labels[which]}`;
const fileOf = (which: Which): string =>
  join(homedir(), 'Library/LaunchAgents', `${labels[which]}.plist`);

// All that launchd says of it. Nothing if it does not know it.
const printed = (which: Which): string => {
  const { status, said } = serviceCommand('/bin/launchctl', ['print', nameOf(which)]);
  return status === 0 ? said : '';
};

// What belongs to the service itself is one step in.
const valueIn = (text: string, name: string): string | undefined =>
  new RegExp(`^\\t${name} = (.+)$`, 'mu').exec(text)?.[1];

interface Read {
  readonly print: () => string;
  readonly file: () => string;
}

// What is compared of a service. A start again shows in the count, also if the number were the same.
const compared = ({ print, file }: Read): Place['asks'] => {
  const value = (name: string) => (): Promise<string> =>
    Promise.resolve(valueIn(print(), name) ?? unsaid);
  return {
    'service process': value('pid'),
    'service state': value('state'),
    'service starts': value('runs'),
    'service path': value('path'),
    'service file': () => Promise.resolve(file()),
  };
};

const of = (which: Which): Place['asks'] =>
  compared({
    print: () => printed(which),
    file: () => (existsSync(fileOf(which)) ? readFileSync(fileOf(which), 'utf8') : noFile),
  });

export const aboutService = {
  fileOf,
  printed,
  compared,
  of,
  // To be asked later what has become another since now.
  held: (which: Which): Promise<() => Promise<string[]>> => heldService(of(which)),
  // Nothing while it does not run.
  pid: (which: Which): number | null => {
    const pid = valueIn(printed(which), 'pid');
    return pid === undefined ? null : processNumber(pid);
  },
  // Whatever state it is in, and also if there is none.
  end: (which: Which): void => void serviceCommand('/bin/launchctl', ['bootout', nameOf(which)]),
};
