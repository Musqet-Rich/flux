import type { AskSystemd } from './ask-systemd.ts';
import type { ServiceManager } from './service-manager.ts';

export interface Lingering extends Required<Pick<ServiceManager, 'starts' | 'worry' | 'stays'>> {
  // Asks for it, if it is not so yet.
  readonly allow: () => void;
}

// Without a login nothing of a user runs on Linux, unless that is allowed for the user, which systemd calls lingering.
// Most systems let users do that for themselves. Where that is refused, `worry` says what to do: fluxd never
// asks for a password.
export const lingering = (ask: AskSystemd, loginctl: string, user: string): Lingering => {
  const isSo = (): boolean =>
    ask(loginctl, 'show-user', user, '--property=Linger').out.trim() === 'Linger=yes';
  let wasAllowed = false;
  return {
    allow: () => {
      if (isSo()) return;
      ask(loginctl, '--no-ask-password', 'enable-linger', user);
      wasAllowed = isSo();
    },
    starts: () =>
      isSo()
        ? `It starts with this computer, also if nobody logs in, and again if it ends.${wasAllowed ? ' For that, lingering was turned on for you, which holds for all services that are yours.' : ''}`
        : 'It starts when you log in, and again if it ends.',
    worry: () =>
      isSo()
        ? undefined
        : `the service ends when you log out, and its agents with it. To have it run on, also after a start of the computer, type this once, which needs the administrator: sudo loginctl enable-linger ${user}`,
    stays: () =>
      isSo()
        ? `What is yours may still run while you are not logged in. If nothing else needs that, type: loginctl disable-linger ${user}`
        : undefined,
  };
};
