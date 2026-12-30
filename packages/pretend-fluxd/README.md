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

In React, `useSyncExternalStore(chat.watch, chat.now)` does for `connection`, `connection.sessions`, `connection.boxes`, `chat` and `sent` alike.

- **The list of sessions** is `connection.sessions`. The connection keeps it up to date, with each row as the box worked it out. `row.stamps` has what `set` asks for. `leftOut` says for how many sessions the last row made no sense: they are missing, or shown as they were before.
- **What waits in a session** is `chat.now().queue`, in the order it will run. It may be older than the first of `entries`.
- **Settings, accounts and what each box is** are the entries in `connection.values`, one of each and always the one in force. Its `box` says whose it is, and its `stamp` is what `set` asks for.
- **Commands that are not done** are in `connection.commands`, whichever screen gave them, until `connection.dismiss(id)`. One that was withdrawn goes by itself. Each tab has a list of its own, and a reload empties it.
- **Which boxes are awake** is `connection.boxes`, with a `leftOut` of its own.

## What it does

- **Boxes:** Harbour, which the app is connected to, and Workshop are awake. Attic laptop is asleep, so a command for its session is accepted and waits until it wakes.
- **Sessions** in every state a screen has to show: at work, waiting for an answer, failed, held, snoozed, settled, deleted and more. One is at work from the start.
- **A team:** the Director leads _Export rounding_ and _Docs refresh_, and between them these lead three Builders that are open. One of them, _Take new pictures_, waits for the operator. A fourth was settled by its Lead and no longer counts. A Lead can be settled or deleted only when no Builder of it is open, so all that an app does to close a team can be tried here. Who may report to whom, and how many, is judged as on a real box, and so is whether a new session may be the Director.
- **Beside a page** come the reports that its wakes name, and each Stop, "Go on" and "send now", as from a real box. The chat of _Docs refresh_ has one of each thing that a team brings: an order, one that is only to be known, a wake with four reports, one of those at rest, a pull request, a turn that the Director stopped, and reports by the agent and by Flux.
- **A message** starts a turn that streams text, uses two tools and ends. A steer is read when the agent is done with the step it is at, and the queue waits. Stop first says `started`, holds the queue, and is `done` when the turn has ended.
- **A word in the message** chooses how its turn goes: `question` ends it with a question and two choices, `fail` ends it as failed, `format` answers with one of each thing a reply can be formatted with, and `long` takes a hundred steps.
- **Values** are changed with the stamp the app saw, and a newer one is refused with its entry. The instructions for all agents can be saved, but no agent here is given them.
- **A long message** is cut to fit an entry, and `connection.detail` fetches the whole of it.
- **The tools of a turn** that ran here can be fetched in the same way: `tools` lists them, and `text` says what went in and came out of one. Of the sessions it begins with only their number is known.
- **Files that come with a message** are taken in parts and can be fetched again. A message waits until its files are here, and what is behind it waits as well.
- **What a session has changed** in its files: a file of every kind in the sessions of the repo `lantern` and in any that is opened in a folder, and nothing in those of `fieldnotes`. The others are in no repo. No turn changes any of it.
- **What is in the folder of a session:** in a repo a file of every kind, and in `odd/` all that is hard to show: a long log, a single long line, one that is not UTF-8, one that is gone when it is opened, one too large, and a folder with more names than a box lists. A session in no repo has two files. No turn changes any of it.
- **"Compact now"** waits for the turn that runs, and takes a few steps. It can be taken back as long as it waits, and Stop ends it.
- **What the agent gave the person:** the session "Speed up the search" has been sent a file of each kind, one of which is gone. A message with the word "give" has the agent send one more.
- **"Clear the context"** leaves the chat as it is, with a line where the agent begins anew. It is refused while something runs.
- **A worktree** can be removed from _Export rounding_. _Mend the login page_ has one that has to stay, and says why.
- **It refuses,** with the codes of a real box, what it cannot do: a question for the box that is asleep is `away`, one for a box or session nobody knows is `not_found`, moving a session is `unsupported`.

| Option     | Does                                                                     |
| ---------- | ------------------------------------------------------------------------ |
| `clock`    | the time it goes by; `clocks.manual(start)` lets a test pass time itself |
| `delay`    | milliseconds a frame is on its way                                       |
| `pace`     | milliseconds between two things a turn does                              |
| `partSize` | characters in one part of a long answer                                  |

## Trouble on request

| Call                      | Does                                                                    |
| ------------------------- | ----------------------------------------------------------------------- |
| `cut()`                   | breaks every line; a new one can be opened at once                      |
| `silence()`               | nothing arrives on the lines there are, and they close after 75 seconds |
| `slow(milliseconds)`      | from now on a frame takes this long                                     |
| `behind(true)`            | it holds less than any app has seen, until `behind(false)`              |
| `sleep(box)`, `wake(box)` | a box other than Harbour falls asleep, and wakes                        |

## The shared checks

`sharedChecks` is the list of what the design promises an app, frames in and frames out. It needs no test framework, and is to run against the real fluxd as well as this one. Each check names its section of the design and what it `needs`: `nothing`, `turns` (an agent that runs them) or `sleeper` (a second box that can be told to sleep).

```ts
for (const { name, run } of sharedChecks) test(name, () => run(bench));
```

A `bench` says how to open a line, the box it reaches, an agent, a message that keeps it busy, a repo with changes in it, and the box that can sleep. The checks open sessions and change settings, so give them a folder of their own. For each check, `test/broken-versions.ts` has at least one box that breaks its promise, to show that the check notices.
