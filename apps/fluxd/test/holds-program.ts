import { programLock } from '../src/update/program-lock.ts';

// Run as a program of its own by `program-lock.test.ts`.
const [, , program = ''] = process.argv;
console.log(programLock(program) === undefined ? 'has it not' : 'has it');
process.stdin.resume();
