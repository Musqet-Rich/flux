import { askProgram } from '../ask-program.ts';
import type { LogInCommand, LogInPlace } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { holdSignIn } from './hold-sign-in.ts';
import { quiet } from './quiet.ts';
import { settingsFile } from './settings-file.ts';
import type { AskSignInStatus } from './sign-in-status.ts';
import { undocumented } from './undocumented.ts';

// Claude opens the page with this, which does nothing: the person may be at another device, and whoever
// sits at the box is not to be asked.
const opensNothing = { BROWSER: 'true' };

// Claude's own login, with all held back that could lead it to another server or make it a login of
// another sort. It takes a subscription, whatever the settings in that folder say.
export const claudeLogIn = async (
  place: LogInPlace,
  {
    program,
    box,
    privateFolder,
    signal,
  }: Pick<AskSignInStatus, 'program' | 'box' | 'privateFolder' | 'signal'>,
): Promise<LogInCommand> => {
  const held = await holdSignIn({ ...place, agreed: { beside: [] } }, box);
  const [notHeld] = held.notHeld;
  if (notHeld !== undefined) throw new SignInChangedError(notHeld);
  const more = { ...quiet, ...opensNothing };
  const settings = {
    ...held.settings,
    env: { ...held.settings.env, ...more },
    forceLoginMethod: 'claudeai',
  };
  const env = { ...held.env, ...more };
  const file = await settingsFile(settings, privateFolder);
  return {
    program,
    // The option has to come first.
    args: [`--settings=${file.path}`, 'auth', 'login', '--claudeai'],
    env,
    ...undocumented.logIn,
    started: file.remove,
    undo: async (withinMs) => {
      const again = await settingsFile(settings, privateFolder);
      const args = [`--settings=${again.path}`, 'auth', 'logout'];
      try {
        const { ended } = await askProgram(program, args, {
          folder: place.accountFolder,
          env,
          withinMs,
          signal,
        });
        return ended;
      } finally {
        await again.remove();
      }
    },
  };
};
