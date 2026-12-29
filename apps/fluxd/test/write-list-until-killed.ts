import { DatabaseSync, StatementSync } from 'node:sqlite';

import { membersFile } from '../src/members/members-file.ts';

// A program that stores steps in the member list of argument 1, each with the claims of 400 members
// that settles those of the last one. It dies in step 3 where argument 2 says: at one of its
// statements, or as it ends. With `never` it goes on until it is killed.

const [path = '', where = ''] = process.argv.slice(2);
const ids = Array.from({ length: 400 }, (_, at) => `${at}`.padStart(20, '0'));
let step = 0;
let statements = 0;

const die = (at: string): void => {
  if (step === 3 && at === where) process.kill(process.pid, 'SIGKILL');
};
const before = (target: object, name: string, call: (given: readonly unknown[]) => void): void => {
  const real: () => unknown = Reflect.get(target, name);
  const wrapped = new Proxy(real, {
    apply: (method, self, given): unknown => {
      call(given);
      return Reflect.apply(method, self, given);
    },
  });
  Object.assign(target, { [name]: wrapped });
};
before(StatementSync.prototype, 'run', () => {
  statements += 1;
  die(`${statements}`);
});
before(DatabaseSync.prototype, 'exec', ([sql]) => {
  if (sql === 'COMMIT') die('end');
});

const file = membersFile(path);
file.begin('box', { text: 'step 0', heard: 1 });
for (;;) {
  step += 1;
  statements = 0;
  const now = step;
  file.write({
    records: [{ text: `step ${now}`, heard: 1 }],
    claims: ids.flatMap((by) => ids.map((of) => ({ by: `${now}-${by}`, of }))),
    settled: now === 1 ? [] : ids.map((by) => `${now - 1}-${by}`),
  });
  process.stdout.write(`${now}\n`);
}
