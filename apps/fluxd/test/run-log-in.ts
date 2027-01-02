import { LogInRun } from '../src/sign-in/log-in-run.ts';
import { signInLimits } from '../src/sign-in/sign-in-limits.ts';
import { link, logInWith, says } from './pretend-log-in.ts';

// A program that signs in as fluxd does, and says once it waits for the code. It goes on until it is
// killed: `run-log-in.ts <a file for the number of the command>`.
const [file = ''] = process.argv.slice(2);
// It does not look at its input, or it would end by itself when that is closed.
const command = logInWith(`echo $$ > '${file}'\n${says(link, 'exec sleep 1000')}`);
const run = new LogInRun({ command, folder: '/', limits: signInLimits });
await run.link;
process.stdout.write('waits\n');
