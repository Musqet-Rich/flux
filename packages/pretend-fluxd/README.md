# Pretend fluxd

A small fluxd inside the page: invented boxes and sessions, in memory, speaking the frames of the real one (`docs/design/2-messages-versions.md`, 2.3). For development, tests and the demo, never in a release (ADR 0067).

## Use

```ts
import { pretendFluxd } from '@flux/pretend-fluxd';
import { Connection } from './connection/connection.ts';

const connection = new Connection(pretendFluxd(), { version: '3.0.0' });
const { sessions } = await connection.ask('sessions.list', {});
const session = sessions[0]?.session ?? '';
const chat = connection.follow(session);
chat.watch(() => console.log(chat.now().entries.length, chat.now().writing?.text));
const message = { text: 'Hello' };
const sent = connection.command('session.send', session, { message, mode: 'steer' });
sent.watch(() => console.log(sent.now().state));
```

In React, `useSyncExternalStore(chat.watch, chat.now)` does for `connection`, `chat` and `sent` alike.

**A list that is kept** (the sessions, the values, the boxes) is asked for again each time `connection.now().state` becomes `ready`. To miss nothing: `hear('entries')` first, then `ask`, and once the answer is there apply what came since you asked, in order.

## What it does

- **Boxes:** Harbour, which the app is connected to, and Workshop are awake. Attic laptop is asleep, so a command for its session is accepted and waits.
- **A message** starts a turn that streams text, uses two tools and ends. A steer goes into the running turn, the queue waits, and stop holds the queue.
- **Values** are changed with the stamp the app saw, and a newer one is refused with its entry.
- **It refuses,** with the codes of a real box, what it cannot do: `detail.get` is `not_found`, moving a session is `unsupported`.
- `cut()` breaks every line.

| Option     | Does                                                                      |
| ---------- | ------------------------------------------------------------------------- |
| `clock`    | the time it goes by; `clocks.manual(start)` lets a test pass time itself  |
| `delay`    | milliseconds a frame is on its way                                        |
| `pace`     | milliseconds between two things a turn does                               |
| `partSize` | characters in one part of a long answer                                   |
| `rcFormat` | the format of a release candidate, to be refused by an app of another one |
