import { logStore } from '../log-store.ts';

// Run as a program of its own by `crash.test.ts`: writes three entries at a time, says so once
// they are stored, and goes on until it is killed, or the test is.

const [, , file = '', box = ''] = process.argv;
const store = logStore({ file, box, version: '3.0.0', isFull: () => true });
const session = `${box}-s1`;
const parent = process.ppid;
for (let step = 1; process.ppid === parent; step += 1) {
  const text = `${step} ${'x'.repeat((step * 997) % 9000)}`;
  store.append([
    { kind: 'msg.agent', session, term: 1, body: { turn: 't', text } },
    { kind: 'notes', session, term: 1, body: { text } },
    { kind: 'setting', body: { name: 'compact-at', value: 100_000 + step } },
  ]);
  process.stdout.write(`${store.log} ${step}\n`);
}
