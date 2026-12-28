// By hand, when a new Claude Code comes out: node test/contract/sign-in-names.ts <the program>
// Fails when the program knows a name for signing in that nobody has looked at. It then belongs
// in sign-in-names.ts, or in looked-at-names.txt if it cannot change who pays or where messages
// go. It reads the program's file only: names, never a value.
import { readFileSync } from 'node:fs';

import { signInNames } from '../../src/agent/claude/sign-in-names.ts';
import { newNames } from './new-names.ts';

const lookedAt = readFileSync(new URL('looked-at-names.txt', import.meta.url), 'utf8');
const program = readFileSync(process.argv[2] ?? 'claude', 'latin1');
const found = newNames(program, [
  ...Object.values(signInNames).flat(),
  ...lookedAt.split('\n').filter((name) => name !== ''),
]);
const nothingNew = found?.length === 0;
console.log(nothingNew ? 'nothing new' : (found?.join('\n') ?? 'its list of names was not found'));
process.exitCode = nothingNew ? 0 : 1;
