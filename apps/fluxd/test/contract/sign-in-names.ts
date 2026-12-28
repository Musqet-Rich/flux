// By hand, when a new Claude Code comes out: node test/contract/sign-in-names.ts <the program>
// Fails when the program knows a name or a setting for signing in that nobody has looked at. It
// then belongs in sign-in-names.ts or sign-in-settings.ts, or in looked-at-names.txt or
// looked-at-settings.txt if it cannot change who pays or where messages go. It reads the program's file only: names, never a value.
import { readFileSync } from 'node:fs';

import { signInNames } from '../../src/agent/claude/sign-in-names.ts';
import { signInSettings } from '../../src/agent/claude/sign-in-settings.ts';
import { newNames } from './new-names.ts';
import { newSettings } from './new-settings.ts';

const lookedAt = (file: string): readonly string[] =>
  readFileSync(new URL(file, import.meta.url), 'utf8')
    .split('\n')
    .filter((name) => name !== '');
const program = readFileSync(process.argv[2] ?? 'claude', 'latin1');
const names = [...Object.values(signInNames).flat(), ...lookedAt('looked-at-names.txt')];
const settings = [...Object.values(signInSettings).flat(), ...lookedAt('looked-at-settings.txt')];
const found = [newNames(program, names), newSettings(program, settings)];
const lines = found.flatMap((one) => one ?? ['one of its lists was not found']);
console.log(lines.length === 0 ? 'nothing new' : lines.join('\n'));
process.exitCode = lines.length === 0 ? 0 : 1;
