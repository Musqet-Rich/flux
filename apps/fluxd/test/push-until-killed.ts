import type { PushFile } from '../src/push/push-file.ts';
import { postPush } from '../src/push/post-push.ts';
import { deskIn } from './desk-in.ts';
import { toService } from './push-service.ts';

// A program whose session comes to need a person, and that is killed at one of its writes while it
// tells of that: `push-until-killed.ts <folder> <port> <time> <which write> <before | after>`. The
// writes are 1: the state of the session, 2: that it was noticed, 3: who is told, 4: the try, and 5:
// that it was sent. It says nothing and is killed at the end too, should it get there.
const [folder = '', port = '', start = '', which = '', when = ''] = process.argv.slice(2);

const kill = (): void => {
  process.kill(process.pid, 'SIGKILL');
};

let writes = 0;
const mortal =
  <A extends unknown[], R>(write: (...args: A) => R) =>
  (...args: A): R => {
    writes += 1;
    const isIt = writes === Number(which);
    if (isIt && when === 'before') kill();
    const written = write(...args);
    if (isIt && when === 'after') kill();
    return written;
  };

let time = Number(start);
const { signal } = new AbortController();
const { desk, begin, state } = await deskIn(folder, {
  now: () => time,
  post: (one) => postPush(one, signal, toService(Number(port))),
  aroundFile: (file): PushFile => ({
    ...file,
    notice: mortal(file.notice),
    settle: mortal(file.settle),
    begin: mortal(file.begin),
    over: mortal(file.over),
  }),
});
const session = begin('A title');
mortal(state)(session, { run: 'needs_you', why: 'question' });
desk.see();
time += 10_000;
desk.work();
await desk.idle();
kill();
