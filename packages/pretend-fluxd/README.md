# Pretend fluxd

A small fluxd inside the page: invented boxes and sessions, in memory, speaking the frames of the real one (`docs/design/2-messages-versions.md`, 2.3). For development, tests and the demo, never in a release (ADR 0067).

## Use

```ts
import { pretendFluxd } from '@flux/pretend-fluxd';
import { Connection } from './connection/connection.ts';

const connection = new Connection(pretendFluxd(), { version: '3.0.0' });
await new Promise<void>((ready) => connection.sessions.watch(ready));
const session = connection.sessions.now().sessions[0]?.session ?? '';
const chat = connection.follow(session);
chat.watch(() => console.log(chat.now().entries.length, chat.now().queue.length));
const message = { text: 'Hello' };
const sent = connection.command('session.send', session, { message, mode: 'steer' });
sent.watch(() => console.log(sent.now().state));
```

In React, `useSyncExternalStore(chat.watch, chat.now)` does for `connection`, `connection.sessions`, `chat` and `sent` alike.

- **The list of sessions** is `connection.sessions`. The connection keeps it up to date, with each row as the box worked it out. `row.stamps` has what `set` asks for.
- **What waits in a session** is `chat.now().queue`, in the order it will run. It may be older than the first of `entries`.
- **Settings, accounts and what each box is** are the entries in `connection.values`, one of each and always the one in force. Its `box` says whose it is, and its `stamp` is what `set` asks for.
- **Commands that are not done** are in `connection.commands`, whichever screen gave them, until `connection.dismiss(id)`. One that was withdrawn goes by itself. Each tab has a list of its own, and a reload empties it.
- **Which boxes are awake** is asked for with `ask('values.list', {})` each time `connection.now().state` becomes `ready`.

## What it does

- **Boxes:** Harbour, which the app is connected to, and Workshop are awake. Attic laptop is asleep, so a command for its session is accepted and waits.
- **A message** starts a turn that streams text, uses two tools and ends. A steer is read when the agent is done with the step it is at, and the queue waits. Stop first says `started`, holds the queue, and is `done` when the turn has ended.
- **Values** are changed with the stamp the app saw, and a newer one is refused with its entry.
- **A long message** is cut to fit an entry, and `connection.detail` fetches the whole of it.
- **It refuses,** with the codes of a real box, what it cannot do: a question for the box that is asleep is `away`, moving a session is `unsupported`.
- `cut()` breaks every line.

| Option     | Does                                                                      |
| ---------- | ------------------------------------------------------------------------- |
| `clock`    | the time it goes by; `clocks.manual(start)` lets a test pass time itself  |
| `delay`    | milliseconds a frame is on its way                                        |
| `pace`     | milliseconds between two things a turn does                               |
| `partSize` | characters in one part of a long answer                                   |
| `rcFormat` | the format of a release candidate, to be refused by an app of another one |
