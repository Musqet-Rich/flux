import { homedir, hostname, userInfo } from 'node:os';

// What must never be in a recording: the names of the person and the machine, the home folder, and
// the time zone, as that names a city. UTC names none.
export const privateNames = (
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): readonly string[] => [
  userInfo().username,
  hostname(),
  homedir(),
  ...(/^(?:Etc\/)?UTC$/u.test(zone) ? [] : [zone]),
];
