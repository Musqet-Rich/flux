// By hand, with a real Claude Code, before a release and when a new one comes out:
//   node test/contract/sign-in.ts <the program>     does its own login still say what Flux looks for?
// It goes as far as half a code, and nobody is signed in: the home is a temporary one, and a program that
// knows nothing stands in for the Mac's keychain.
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { claudeAgent } from '../../src/agent/claude/claude-agent.ts';
import { newAccountFolder } from '../../src/sign-in/new-account-folder.ts';
import { signInLimits } from '../../src/sign-in/sign-in-limits.ts';
import { SignIn } from '../../src/sign-in/sign-in.ts';
import { box } from './run-scenario.ts';

const [, , program = 'claude'] = process.argv;
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'flux-contract-')));
const [bin, privateFolder] = [join(folder, 'bin'), join(folder, 'starting')];
for (const one of [bin, privateFolder]) mkdirSync(one);
writeFileSync(join(bin, 'security'), '#!/bin/sh\nexit 44\n', { mode: 0o755 });
const env = {
  PATH: [bin, process.env['PATH'] ?? ''].join(delimiter),
  HOME: folder,
  TMPDIR: folder,
  CLAUDE_CODE_TMPDIR: folder,
};
const agent = claudeAgent({ program, box, privateFolder, log: console.log });
const newFolder = (): ReturnType<typeof newAccountFolder> => newAccountFolder(folder);
const one = new SignIn({ agent, env, newFolder, limits: signInLimits });
const found = await one.link();
// What the box itself would not let through, so that the program says what it says to that.
const half = 'link' in found ? await one.give('half') : undefined;
one.end('cancelled');
await one.gone;
agent.close();
const left = readdirSync(join(folder, 'accounts'));
rmSync(folder, { recursive: true, force: true });
const good = 'link' in found && half === 'again' && left.length === 0;
console.log(good ? 'good ' : 'WRONG', 'sign-in', good ? '' : Object.keys(found), good ? '' : half);
process.exitCode = good ? 0 : 1;
