import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { StartError } from '../start-error.ts';

// The file by which launchd knows the service. A name of V3's own; V2 has another one.
const label = 'me.fluxagent.fluxd';
const pathIn = (home: string): string => join(home, 'Library', 'LaunchAgents', `${label}.plist`);

export interface ServiceSettings {
  readonly starter: string;
  readonly home: string;
  readonly env: Readonly<Record<string, string>>;
}

// The only variables that go in. Nothing else that the terminal had is written down.
const variables = ['PATH', 'FLUXD_DATA', 'FLUXD_REPOS'] as const;

const escapes = [
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
] as const;
const escaped = (text: string): string => {
  if (/\p{Cc}/u.test(text)) {
    throw new StartError(
      `${JSON.stringify(text)} has a character that cannot be in the file of a service.`,
    );
  }
  let all = text;
  for (const [sign, name] of escapes) all = all.replaceAll(sign, name);
  return all;
};
const unescaped = (text: string): string => {
  let all = text;
  for (const [sign, name] of escapes.toReversed()) all = all.replaceAll(name, sign);
  return all;
};

// `KeepAlive` starts it at login and again whenever it ends, at most every 10 seconds. Without the
// `ProcessType` launchd would slow down what the agents build. It sets no umask, as that would be the
// agents' too, and then nobody else could read what they make.
const plist = ({
  starter,
  home,
  env,
}: ServiceSettings): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escaped(starter)}</string>
    <string>service</string>
    <string>run</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${variables
  .flatMap((name) => {
    const value = env[name];
    if (value === undefined) return [];
    return [`    <key>${name}</key>\n    <string>${escaped(value)}</string>`];
  })
  .join('\n')}
  </dict>
  <key>WorkingDirectory</key>
  <string>${escaped(home)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ExitTimeOut</key>
  <integer>30</integer>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
`;

const valueOf = (text: string, before: string): string | undefined => {
  const found = new RegExp(`${before}\\s*<string>([^<]*)</string>`, 'u').exec(text)?.[1];
  return found === undefined ? undefined : unescaped(found);
};

// The last line says who wrote the file, with a hash of all before it. By it each version knows a file of
// any other. For that, these may never change, in no later version (ADR 0069, consequence 9):
// - this last line,
// - the starter as the first `<string>` of `ProgramArguments`, right after `<array>`, and all of
//   `<string>starter</string>` on one line, which the starter looks for,
// - `WorkingDirectory`,
// - the names of the three variables.
// Everything else may be added.
const signed = (text: string): string =>
  `${text}<!-- Written by fluxd, sha256 ${createHash('sha256').update(text).digest('hex')} -->\n`;
const signature = /<!-- Written by fluxd, sha256 [\da-f]{64} -->/u;

const write = (settings: ServiceSettings): string => signed(plist(settings));

export interface ServiceFileRead extends ServiceSettings {
  // Somebody has changed it since a fluxd wrote it.
  readonly isChanged: boolean;
}

// What a file that some fluxd wrote says. Nothing if none did.
const read = (text: string): ServiceFileRead | undefined => {
  const at = text.search(signature);
  if (at === -1) return undefined;
  const starter = valueOf(text, '<key>ProgramArguments</key>\\s*<array>');
  const home = valueOf(text, '<key>WorkingDirectory</key>');
  if (starter === undefined || home === undefined) return undefined;
  const env = Object.fromEntries(
    variables.flatMap((name) => {
      const value = valueOf(text, `<key>${name}</key>`);
      return value === undefined ? [] : [[name, value]];
    }),
  );
  return { starter, home, env, isChanged: signed(text.slice(0, at)) !== text };
};

export const serviceFile: {
  label: string;
  pathIn: typeof pathIn;
  write: typeof write;
  read: typeof read;
} = { label, pathIn, write, read };
