import { spawn } from 'node:child_process';
import { once } from 'node:events';

// What is asked for the whole word.
const question = '(yes/no)';

// Types this line of a shell in a terminal of its own, as only a person can say yes, and then yes to what it
// asks. With the `script` of Linux.
export const yesAtTerminal = async (
  line: string,
  env: NodeJS.ProcessEnv,
): Promise<{ code: number | null; said: string }> => {
  const child = spawn('script', ['-qec', line, '/dev/null'], { env });
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (part: string) => {
    const wasAsked = said.includes(question);
    said += part;
    if (!wasAsked && said.includes(question)) child.stdin.write('yes\n');
  });
  await once(child, 'close');
  return { code: child.exitCode, said };
};
