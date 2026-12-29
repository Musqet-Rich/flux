import type { LogStore } from '../src/log/log-store.ts';
import { byText } from './by-text.ts';
import { fileAgent } from './file-agent.ts';
import { startBox } from './start-box.ts';

// A program that runs one session of one message, or goes on with the one of its last run, and is
// killed at one of its writes: `session-until-killed.ts <folder> <which write> <before | after>`.
// If it does not come to that write, it is killed once its session has nothing more to do.
const [folder = '', which = '', when = ''] = process.argv.slice(2);

const kill = (): void => {
  process.kill(process.pid, 'SIGKILL');
};

let writes = 0;
const around = (store: LogStore): LogStore => ({
  ...store,
  append: (drafts) => {
    writes += 1;
    if (when === 'before' && writes === Number(which)) kill();
    const entries = store.append(drafts);
    if (when === 'after' && writes === Number(which)) kill();
    return entries;
  },
});

const script = byText({
  hello: [
    { do: 'say', text: 'I begin.' },
    { do: 'tool', tool: 'Bash', output: 'done' },
    { do: 'say', text: 'I am done.' },
  ],
});
const box = startBox(fileAgent(folder, script).agent, folder, { around });
const [last] = box.store.values('session.state');
const { session } = last?.session === undefined ? box.open('hello') : { session: last.session };
box.sessions.look();
await box.until(
  () => box.state(session)?.doing === 'none' && typeof box.state(session)?.context === 'number',
);
kill();
