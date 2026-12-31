import { ShellRun } from '../src/shell/shell-run.ts';
import { shellLimits } from '../src/shell/shell-limits.ts';

// A program that runs this command as fluxd does for an app, and passes on the first that it says:
// `run-command.ts <command>`. It goes on until it is killed.
const [command = ''] = process.argv.slice(2);
const run = new ShellRun({ command, folder: '/', env: process.env, limits: shellLimits });
process.stdout.write((await run.read(0)).text);
