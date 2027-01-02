import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { SystemdPrograms } from '../src/service/systemd-programs.ts';
import { unitFile } from '../src/service/unit-file.ts';

// What systemctl and loginctl do as far as fluxd asks for it, for the services in one home folder. A file in `folder`
// says what it is like: `loaded` is what the service is, `silent` that systemd does not answer this user,
// `elsewhere` that it looks for services in another folder, `bus` the folder without which in XDG_RUNTIME_DIR it is silent too, `refuses` that it starts none, and `forbidden` that
// nobody may linger.
const script = (folder: string, file: string): string => `#!/bin/sh
cd '${folder}' || exit 1
echo "$*" >> asked
if [ -f bus ] && [ "$XDG_RUNTIME_DIR" != "$(cat bus)" ]; then
  echo 'Failed to connect to bus: No medium found' >&2; exit 1
fi
case "$*" in *show*) ;; *linger*) ;; *)
  [ ! -f silent ] || { echo 'Failed to connect to bus: No medium found' >&2; exit 1; }
esac
case "$*" in
'--user show '*)
  [ ! -f silent ] || { echo 'Failed to connect to bus: No medium found' >&2; exit 1; }
  if [ -f loaded ]; then cat loaded; else
    printf 'ActiveState=inactive\\nMainPID=0\\nExecMainCode=0\\nExecMainStatus=0\\n'
    if [ -f '${file}' ] && [ ! -f elsewhere ]; then echo 'FragmentPath=${file}'; else echo FragmentPath=; fi
  fi ;;
'--user start '*)
  [ ! -f refuses ] || { echo 'made up' >&2; exit 1; }
  printf 'ActiveState=active\\nMainPID=77\\nExecMainCode=0\\nExecMainStatus=0\\nFragmentPath=%s\\n' '${file}' > loaded ;;
'--user stop '*) rm -f loaded ;;
'show-user '*) if [ -f lingers ]; then echo Linger=yes; else echo Linger=no; fi ;;
*enable-linger*) [ ! -f forbidden ] || { echo 'Access denied' >&2; exit 1; }; : > lingers ;;
esac
`;

export interface StandInSystemd {
  readonly programs: SystemdPrograms;
  // What it was asked, but for what only looks.
  readonly done: () => string[];
  // Puts one of those files there, or takes it away.
  readonly put: (name: string, text?: string) => void;
  readonly take: (name: string) => void;
}

// `folder` is a new one, outside of the home folder.
export const standInSystemd = (folder: string, home: string): StandInSystemd => {
  mkdirSync(folder, { recursive: true });
  const program = join(folder, 'program');
  const file = unitFile.pathIn(home);
  mkdirSync(dirname(program), { recursive: true });
  writeFileSync(program, script(folder, file), { mode: 0o755 });
  const asked = join(folder, 'asked');
  return {
    programs: { systemctl: program, loginctl: program },
    done: () =>
      (existsSync(asked) ? readFileSync(asked, 'utf8').trim().split('\n') : []).filter(
        (line) => !/(?:^|--user )show/u.test(line),
      ),
    put: (name, text = '') => {
      writeFileSync(join(folder, name), text);
    },
    take: (name) => {
      rmSync(join(folder, name), { force: true });
    },
  };
};
