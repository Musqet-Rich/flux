import type { Script } from '../src/agent/script.ts';
import type { LogStore } from '../src/log/log-store.ts';
import { byText } from './by-text.ts';
import { fileAgent } from './file-agent.ts';
import { letKnow } from './let-know.ts';
import { oneOfEach } from './one-of-each.ts';
import { startBox } from './start-box.ts';

// A program that runs one session of one message, or goes on with the one of its last run, and is
// killed at one of its writes: `session-until-killed.ts <folder> <which write> <before | after>`.
// If it does not come to that write, it is killed once its session has nothing more to do. With
// `queue` behind it, three more messages come while the first runs: one is edited, one removed, and
// the last is sent now. With `to-know`, one comes that is only to be known, and then a message. With
// `compact` or `clear`, one of each kind waits (`oneOfEach`) when that is asked for after the first turn.
// With `instructions`, there are some for all agents. With `fresh`, a message comes after the first turn
// that clears the context.
const [folder = '', which = '', when = '', more = ''] = process.argv.slice(2);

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

// What Flux puts in front of a message is no part of it.
const lastPart = (text: string): string => text.slice(text.lastIndexOf('\n') + 1);
const steps = byText({
  hello: [
    { do: 'say', text: 'I begin.' },
    { do: 'tool', tool: 'Bash', output: 'done' },
    { do: 'say', text: 'I am done.' },
  ],
});
const script: Script = (messages) =>
  steps(messages.map((message) => ({ ...message, text: lastPart(message.text) })));
const box = startBox(fileAgent(folder, script).agent, folder, { around });
if (more === 'instructions') {
  box.store.append([{ kind: 'setting', body: { name: 'instructions', value: 'Be brief.' } }]);
}
const [last] = box.store.values('session.state');
const { session } = last?.session === undefined ? box.open('hello') : { session: last.session };
if (more === 'queue') {
  const to = { to: session };
  const [one = '', two = '', three = ''] = ['one', 'two', 'three'].map((text) =>
    box.send(session, text),
  );
  box.command('queue.edit', { message: one, edited: { text: 'better' } }, to);
  box.command('queue.remove', { message: two }, to);
  box.command('queue.now', { message: three }, to);
}
if (more === 'to-know') {
  letKnow(box, session, 'note');
  box.send(session, 'two');
}
if (more === 'fresh') {
  await box.turns(session, 1);
  const args = { message: { text: 'two' }, mode: 'queue', fresh: true } as const;
  box.command('session.send', args, { to: session });
}
if ((more === 'compact' || more === 'clear') && last === undefined) {
  await box.turns(session, 1);
  const status = more === 'clear' ? 'held' : 'waiting';
  box.store.append(oneOfEach.drafts(session, status));
  box.command(`session.${more}`, more === 'compact' ? { wanted: true } : {}, { to: session });
  if (more === 'clear') box.send(session, 'mine');
}
box.sessions.look();
await box.until(
  () =>
    box.state(session)?.doing === 'none' &&
    box.queue(session).length === 0 &&
    typeof box.state(session)?.context === 'number',
);
kill();
