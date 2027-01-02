import type { Agent, LogInCommand, SignInFound } from '../src/agent/agent.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';

// What no file, no answer and no log may hold after a sign-in.
export const marked = { link: 'MARKED-LINK', code: 'MARKED-CODE' };

export const link = `https://claude.ai/oauth/authorize?${marked.link}`;

// As `claude auth login` does it, on three pipes. It takes `good…` for a right code and `short…` for
// half of one. A wrong one it says again on both, which the real one does not.
export const says = (address = link, more = ''): string => `
echo 'Opening browser to sign in…'
printf "If the browser didn't open, visit:\\n\\033[1m%s\\033[0m\\n\\nPaste code here if prompted > " '${address}'
${more}
while read -r code; do
  case $code in
    good*) echo 'Login successful.'; exit 0 ;;
    short*) echo "That doesn't look like the full code." ;;
    endless*) exec sleep 1000 ;;
    *) echo "No: $code"; echo "No: $code" >&2; exit 1 ;;
  esac
done
exit 1`;

export const logInWith = (script: string, program = '/bin/sh'): LogInCommand => ({
  program,
  args: ['-c', script],
  env: { PATH: '/usr/bin:/bin' },
  asks: /Paste code here/u,
  asksAgain: /full code/u,
  started: () => Promise.resolve(),
  undo: () => Promise.resolve(true),
});

export const signedIn: SignInFound = {
  pays: 'subscription',
  account: { pays: 'subscription', email: 'p@example.invalid', organisation: 'o' },
  others: [],
};

// An agent that signs in with this script, and is then asked who it is.
export const signingAgent = (
  script = says(),
  found: SignInFound | 'no answer' = signedIn,
  folders: string[] = [],
  // Signs out in this folder, and says whether that went well.
  undo: (folder: string) => boolean = () => true,
): Agent => ({
  ...scriptedAgent(() => [], { signIn: () => found }),
  logIn: ({ accountFolder }) => {
    folders.push(accountFolder);
    return Promise.resolve({
      ...logInWith(script),
      undo: () => Promise.resolve(undo(accountFolder)),
    });
  },
});
