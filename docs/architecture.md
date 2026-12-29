# Flux V3: architecture

How the parts fit. The six documents in [`design/`](design/) say how each works and why; where this page and they differ, they win.

## Parts

| part                | runs                       | does                                                                                 |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `apps/fluxd`        | on each box, Node          | runs the agents, writes this box's log, keeps copies of the others'                  |
| `apps/relay`        | on a server, Node and Hono | passes sealed frames between apps and boxes, serves the app                          |
| `apps/app`          | in a browser, React        | shows and steers every session through any one box that is awake                     |
| `packages/protocol` | inside all three           | the message definitions: types, guards, framing, encryption. No runtime dependencies |

Boxes reach each other directly when they can and through the relay when they cannot. The app always goes through the relay.

## Trust

- **A full box is trusted with everything.** Its agents run code, and it can command every other box.
- **A paired app** may do anything its operator can. It is paired once and can be removed.
- **The relay is not trusted.** It cannot read or forge a message. It sees timing, sizes and which room a connection joins.

## Beside V2

V2 and V3 run on one machine and share nothing. These are V3's defaults. fluxd refuses V2's data folder and the relay refuses V2's port:

|                                                  | V3         | set with                  | V2        |
| ------------------------------------------------ | ---------- | ------------------------- | --------- |
| data folder                                      | `~/.fluxd` | `FLUXD_DATA`              | `~/.flux` |
| relay port                                       | 8797       | `FLUX3_RELAY_PORT`        | 8787      |
| relay that fluxd uses, if none is set            | Flux's own | `FLUXD_RELAY`             |           |
| fluxd port, for direct connections between boxes | 8798       | not built yet             | none      |
| app dev server                                   | 5183       | `apps/app/vite.config.ts` | 5173      |

The relay listens on 127.0.0.1 only; a reverse proxy in front of it terminates TLS. Behind one, set `FLUX3_TRUST_PROXY=1`: the relay then counts its limits by the address the proxy adds to `X-Forwarded-For`. Without it everybody shares one limit.

## The app's connection

`apps/app/src/connection/` has two layers (document 2, section 2.3):

- **`seam.ts`** is all the app knows of how it reaches a box: open (with the boxes to avoid), send a frame, a frame arrived, closed, and one member action. It also says who is in the network. Below it is the real way or `packages/pretend-fluxd`.
- **`connection.ts`** is above it and the same for both: questions with a time limit, changed values, commands that are sent until there is a result and listed until they are done or dismissed, the list of sessions, the values in force, which boxes are awake, and a session followed live with its queue, without gaps or doubles. What changes is a `Watched`: `now` and `watch`, as React's `useSyncExternalStore` takes them.

**`apps/app/src/line/`** is the real way, below the seam. The relay is not trusted: whatever it leaves out, repeats, reorders or makes up ends a line at most, and the next one asks again.

- `home.ts` is what this browser is in the network: its key, the relay, the member records as they came, and the order in which the boxes are called (`turns.ts`). `kept-home.ts` says what of it is kept and whether it is whole. It is one value in IndexedDB (`indexed-shelf.ts`), changed in one transaction, so two tabs undo nothing of each other. The private key cannot be copied out. A browser that cannot make or keep such a key gets a `KeepError` with a sentence for the operator.
- `make-key.ts` makes the key and finds out how this browser can keep it, by trying (`is-given-back.ts`): as it is, or wrapped (`wrapped-key.ts`) in one that loses it, as WebKit does (3-security, 2.3). `stored-pair.ts` knows both forms and proves what comes back. `move-key.ts` goes from the second to the first at a start after the browser was mended. When no browser in use has the fault any more, these go, and `home.ts` keeps the pair itself again.
- `member-list.ts` has the rules for the records: a removal wins, one type for good, and nothing that only a removed box brought is used.
- `member-words.ts` has whose word counts, `member-questions.ts` what the operator is asked about the members, and `operator-words.ts` the records that the answers write (3-security, 2.4). `ui/MemberQuestions.tsx` asks, one question at a time. `page/settled-tap.ts` takes no tap on a question that has only just come.
- `box-line.ts` is one connection to one box, from dialling to its end: handshake, both lists, then frames. `pulse.ts` says when it is dead, by the clock, as the timers of a phone that sleeps stand still.
- `relay-line.ts` finds the first box that can be reached, and holds commands and changed values until a second full box has said who is a member, if there is one. `relay-seam.ts` is the seam, with `trouble`: why no box can be reached, if it is more than one that is away.

Its tests in `src/line/` have a relay in memory that cheats. Those in `test/relay/` run the real relay on a free port, with the `sharedChecks` too, and have a `tsconfig.json` of their own, since browser code and Node code meet there.

**`apps/app/src/new/`** is a session that is not there yet. `new-session.ts` keeps what is written until a session has it, and lets one start run at a time, so two taps or a lost answer never open two. `who-pays-text.ts` says before each start which Claude sign-in the box uses and who pays for it, from what the box has said (`box-accounts.ts`). Why a session waits afterwards is in `chat/why-waits.ts`.

**Why a session waits** is said in its chat: `chat/why-waits.ts` has the words for each reason of the protocol and what helps, `chat/found-text.ts` those for a sign-in that was found (5-accounts, 3.6). `chat/box-answers.ts` saves the operator's yes, no or pick for exactly what was in sight, with the stamp of what it replaces. A tap counts only on what was in sight for a while (`hooks/useSettledTap.ts`).

`packages/pretend-fluxd` (ADR 0067) is a small fluxd in memory with invented boxes and sessions, and lines that break, go silent or slow down on request. It is never in a release. Its `sharedChecks` say, frame by frame, what the design promises an app; they run against it now and against the real fluxd once there is one.

## The app's screens

`apps/app/src/` beside `connection/`:

- **`list/`** and **`page/`** are plain TypeScript: where a session stands in the inbox (4-session-life, 2.3), the groups and teams, the words on a row, the address, the clock of the box. They hold what outlives a screen, as a `Watched`. `stay-put.ts` keeps what is being read in its place while the chat grows. One thing is kept on the device, by `send-mode.ts`: what a normal send does, as last known, for the time until the settings are in.
- **`chat/`** is the same for one session: what to show of each entry, what an agent wrote, drafts, and what became of each command. A command that did not work is shown in its session's chat, and above the list when that chat is not on screen. `deliveries.ts` knows which messages have arrived, as the connection lets a command go before the chat is loaded that shows it. A code of a box is put into words in `reason-of.ts` and never shown.
- **An agent's reply** is Markdown. `marked` cuts it into tokens and does nothing else: `chat/read-markdown.ts` makes a tree of our own from them, and `ui/MarkdownBlock.tsx` draws that, so nothing that was written becomes HTML. `safe-link.ts` lets a link lead to the web or a new e-mail only, and a picture is a link, never loaded. `read-limits.ts` bounds the work, the depth and the size, and never the time, so that a reply looks the same on every device; a reply beyond them is shown as it was written. `without-half.ts` holds back the end of a reply that is still being written until it is clear what it will be. What a person wrote is shown letter for letter (`text-spans.ts`).
- **`hooks/useWatched.ts`** is the only way a component listens to a `Watched`.
- **`ui/`** has the components. They show what they are given. Each session of the list, each message and the open chat is in an `ItemGuard`, so a fault in one leaves the rest.
- **`styles/theme.css`** has every colour. Nothing is written into the page itself, as the relay's Content-Security-Policy lets only our own files run.

`start/` is what the page shows first. In a release that is the app if this browser has a key, a pairing if the page was opened with a pairing link, and else how to get one. `pair/` is the app's side of a pairing (3-security, 3.1): `take-link.ts` takes the link out of the address before anything else happens, and `pairing.ts` is one try with one link, one new key and one connection. The old key is replaced only once the box has let the new one in. The kept key is read again for each link, and if another tab was paired meanwhile the person is asked before that one is replaced.

`choose-seam.ts` gives the pretend way to a box to a build that has one. `e2e/served-page.test.ts` holds that the page, as the relay serves it, runs its own files only. `e2e/app-build.test.ts` searches the build of a release for the pretend fluxd and fails if any of it is there.

`e2e/whole-path.test.ts` holds the parts together: a browser is paired by link and digits, a session is started in a folder on the screen for it, messages are answered, a turn is stopped, the page is reloaded, fluxd is killed in the middle of a turn and started again, and the browser is removed. `e2e/test/scripted-claude.ts` stands in for Claude Code. There is one box and one account, so it does not show that a message or a session goes to the right box, or that the right account pays.

## What exists today

`packages/protocol` has every message definition of 3.0, one reader per message, from untrusted text to a typed value or a named refusal:

- the frozen shapes (document 2, section 2.1): `relay-message`, `guest-frame`, `handshake-hello`, `pairing-link`, `door-message`, `member-record`, `entry`, `features`, `carry-over`;
- the entries: `entry-kinds` with the bodies, `settings`, `stamps` for order and for which version is in force;
- the traffic: `channel-message` with `frame`, then `requests`, `topics` and `commands`;
- `rc-format`: the number both ends of a release candidate send, and refuse each other over if it differs (document 2, section 3.5).

An entry that a box does not understand is kept as its text and passed on.

Its folder `src/secure/` holds everything that uses a key, on WebCrypto alone, so one code runs in Node and in the browser: the keys and ids of members, a host's proof to the relay, the handshake, the sealed channel, and the digits and proof of pairing. The exact bytes are written down beside the code there and held by `src/golden/`.

`scripts/start.ts` (`pnpm start`) runs the built relay and fluxd together on one machine, for a trial: [try-it.md](try-it.md) has the steps. It always sends fluxd to that relay, by `FLUXD_RELAY` and with `FLUXD_RELAY_ONLY=1`, which leaves the setting `relays` aside. It leaves V2's variables out of its environment, and refuses to start in a session of V2. `scripts/fluxd.ts` (`pnpm fluxd`) hands a command to that fluxd, and never starts one.

The relay is complete. `fluxd` opens its data folder and runs until SIGINT or SIGTERM, and takes the commands typed at its terminal. It is in its room at the relay, answers its apps and does what they ask. Its agent is the Claude Code that is installed on the box. If there is none on the PATH when it starts, or it does not do what Flux needs, it says so, a message waits and its session says why. Whoever opens a link of `fluxd pair` can be let in, and the app opens one.

The app shows the session list and the chat of the session that is open. It runs on the pretend fluxd with `pnpm --filter @flux/app run dev`, or built with `--mode demo`, which goes to `dist-demo/` and never where a release is packed from. A release has the real way to a box only.

In the relay, `create-relay-server.ts` is the whole of it on a port of 127.0.0.1, and its tests run that. `relay-connection.ts` takes one connection from its join to its end, `relay-room.ts` says who gets what, and `relay-numbers.ts` holds the limits. `create-relay-app.ts` serves the built app from `apps/app/dist`, or the folder in `FLUX3_APP_DIR`, with its security headers. It never serves a path with a part that begins with a dot. It does follow symbolic links, so keep links that lead out of that folder out of it.

`src/start-box.ts` is the whole of fluxd in the order in which its parts need each other: the data folder, the box in it with its key, members and log, the `box.info` that begins each log (`say-box-info.ts`), with what this computer is called (`computer-name.ts`), what mends damage, the answers, the sessions, the relay, so that whoever calls finds all that answers there, and last the terminal. It ends in the opposite order, so an open pairing is over before the relay is left, and waits until the agents are gone, so what they did last is in the log and no other fluxd gets the folder before. If one part cannot start, those before it are ended again. Agents, what they sign in with and the name of the computer are given to it from outside, by `index.ts`.

`src/shared-checks.test.ts` runs the checks that the pretend fluxd passes against all of this, through a real relay and with the scripted agent, and names those that fluxd cannot pass yet.

In fluxd, `src/open-data-folder.ts` finds and makes the data folder and `src/open-box.ts` opens this box in it. One fluxd at a time has the folder, by a lock that ends with the process. In it are:

- `key`, the permanent key of this box with its id. Made at the first start only. If it is lost or damaged fluxd stops and says so;
- `members.db`, the member list: the records as the exact texts that came, and who claims what about whom: a row for each member and step, with a checksum, as a thief can make them millions. One of an older shape or with damage is refused, never read as empty;
- `details.db`, what the agents' tools did in past turns. Losing it harms nothing else, so a damaged one is put aside as `details.damaged.db` and a new one begun;
- `fluxd.lock`, always empty;
- `address-key`, the secret with which this box marks a server address that somebody agreed to, so that other boxes do not learn it. Made anew if it is lost, and then the person is asked once more;
- `starting/`, what Claude is being started with, emptied at each start;
- `terminal.sock`, at which the commands `fluxd pair`, `fluxd members` (all, or one with all who let it in or accuse it), `fluxd members remove` and `fluxd relay` (shows, sets or clears the setting `relays`) reach the fluxd that runs. The folder and the socket are open to this user only, and a folder of another user is refused.

`src/members/members.ts` is the only way to the member list. Who is served is worked out in `standings.ts`, and what counts of the lists that others bring in `weigh.ts`, both without a clock, a disk or a network.

`src/pairing/pairing-desk.ts` takes the connections of strangers while a pairing is open. `pairing.ts` is one pairing from its link to its end: it closes, asks the operator and lets in, and `openPairing` in the protocol package counts and checks. Neither knows a network. `src/connection/door-with-desk.ts` joins the one desk of a box to its front door: `guest-line.ts` hands the line of a caller whom the member list does not know to the desk, and takes it back as one of a member once that caller is let in. The commands at the terminal and the apps open their pairing at the same desk.

`src/terminal/` has the commands. `terminal-client.ts` is all that runs where one is typed: it shows what fluxd says and sends the line typed after a question. `terminal-server.ts` takes it in, and each command is a file of its own. When the program at the terminal ends, its command does too. What asks a question begins only at a real terminal, never with a pipe.

`src/relays.ts` picks the relay, for the link and for the connection: the setting `relays`, else `FLUXD_RELAY`, for a first box that has no app yet to set it with, else Flux's own (`unset-relay.ts`). Tests and trials set `FLUXD_RELAY` to an address on the same machine. `relay-address.ts` says what is an address of a relay.

`src/connection/` is this box's room at the relay. `relay-line.ts` keeps one connection open and tries again when it ends, `relay-socket.ts` is one such connection, and `room.ts` is all that the rest knows of it. `front-door.ts` has everybody who calls, and `guest-line.ts` is one of them from its hello to its end: who is not a served member gets no further. Whether a member is served is asked again after everything that is waited for. The relay is not trusted: whatever it sends, or does not send, costs a connection at most. What answers a member is given to `front-door.ts` as `serve`. `relay-of-box.ts` moves the box to another relay when one is chosen, a few seconds later, so that the app that chose it still gets its answer. `box-room.ts` puts these together.

`src/answers/` is what an app gets once it is past the door. `answers.ts` gives it the news as the log tells of them: the entries, then the rows of the list and the order of the queue that follow from them. `app-line.ts` is one app, with its questions one after the other and the sessions it has open. `reading.ts` has the answer to each question, `session-rows.ts` works out the lines of the session list, and `so-far.ts` keeps what is under way in a turn for an app that comes in the middle of it. `writing.ts` takes in commands and changed values, and does nothing itself: a command goes into the log, and whoever it is for finds it there. `app-pairing.ts` lets an app open a pairing at the desk and answer for the operator, on its own line only: when that ends, so does its pairing. `answer-apps.ts` is all of this beside sessions that run, with what they show and what the log tells in one order.

Its limits: 64 guests, 16 lines of one member, 32 hellos answered in a second, 8 MiB waiting for one guest and 64 MiB for all, and 4 MiB read and not dealt with, past which it stops reading.

In fluxd, `src/agent/agent.ts` is all the rest of fluxd may know of an agent: start, messages with ids, stop, questions, usage, events. Nothing in it names one. `scripted-agent.ts` is an agent that follows a script, for the tests of everything above it.

`src/agent/claude/` is the only place that knows Claude Code. It runs the person's own installed `claude` and exchanges JSON lines with it. `start-claude.ts` is the one way to start it, always with the sign-in, server address and proxy that were agreed to held against a repo's settings. What it relies on that Anthropic does not document is in `undocumented.ts`. `claude-agent.ts` is what the session runner gets: it keeps the promises of `agent.ts` for one running process, with `claude-stream.ts` turning what Claude says into events. `claude-history.ts` reads which messages it has read, and keeps its histories from being cleaned up. `find-sign-ins.ts` lists all that would change who pays or where messages go; whatever is held back unasked is in that list. It looks in managed settings too (`managed-places.ts` says where): nothing outranks those, so with anything in them that was not agreed to, no session starts. `sign-in-status.ts` asks the installed `claude` which account is signed in, with all else held back, so that a stray key cannot hide it. That is asked before every turn; `agreed-source.ts` is the second check, on what Claude says at the start of a turn, and one that uses another sign-in is stopped. What Claude is started with can hold a proxy's password, so it goes through `starting/` in the data folder, open to the user only and emptied at fluxd's start. `check-claude.ts` tries the installed program as nobody, in an empty folder, to see that it does what Flux needs, with the same permission as the sessions have, and `tested-versions.ts` holds the versions this release was tested with. `test/contract/scenarios.ts` lists what Flux relies on: every test run plays it from recordings in `test/fixtures/claude/`, and `node test/contract/claude.ts <program>` runs the same list with a real Claude Code and can record it again. `session-story.ts` there does the same for a whole session, with the real runner and log. `test/contract/sign-in-names.ts` compares the names Flux knows with those in the installed program.

`src/session/session-runner.ts` runs one session, one step at a time: it writes a step to the log, does it, and writes what came of it. What each step writes is in `turn-entries.ts`. A message is written as given before the agent gets it; when the agent dies, its own history says what it had read, and only what it surely never read goes back to the queue. `src/commands/run-sessions.ts` holds the runners of all sessions. Its `look()` is to be called whenever a command or an answer was written to the log, and also every minute or so and after a wake, as some sessions wait only for a time: for a reset, or for the service. It reads the commands without a result, does those that are for this box, and writes each result together with what the command changed. Before every turn `sign-in-gate.ts` asks the agent what it would sign in with, and `judge-sign-in.ts` holds that against what the person said: only then does `turn-start.ts` start the turn, and otherwise the message waits and the session says what was found, by name and place. `current-turn.ts` holds the turn that runs and the messages the agent has, and `agent-process.ts` the one process. A process is started anew when something else was agreed to. Between turns it is ended as soon as something it was started with is taken back, or its account is not the picked one any more (`is-still-agreed.ts`), also when no message waits, as an agent opens turns by itself. Only a subscription is kept until what the agent left running is over and it has heard of that (`kept-account.ts`, `left-running.ts`). All this is asked once more right before a process starts and right before it gets its message. A Stop is written first, holds the queue, and the turn is closed when the agent has let go of it or its process is gone. What waits in the queue can be edited, removed or sent now (`queue-commands.ts`), until it is written as given; each is one write with its result. "Send now" and "go on" also count for a turn that went wrong and is not closed yet: it is then closed without holding the queue, if anything still waits. A new message does not do that if one before it may not have been read, as nobody was asked about that yet. `src/commands/change-value.ts` says who may change what with `value.set`, and whether that is still the value they saw, for whoever takes that from an app or an agent. `session-parts.ts` lists what all this is given from outside. `src/box-sessions.ts` is the one place that starts and ends it. It looks after every new entry and every minute, and has the histories of all sessions renewed at the start and every six hours. At the start it also looks once which account the agent is signed in with (`accounts-at-start.ts`) and writes what a turn would write of it, if that is news, so that an app can say who will pay before the first session. `src/check-agents.ts` tries the installed agent as often, and tells the operator if it does not do what Flux needs or was not tested with this release. No turn starts with one that was found unusable: `src/agent/only-usable.ts` has the look before a turn wait for that check, repeats it if it was bad or if the program is another one by now, as after an update (of a script or a version manager's own starter only a change of that file is seen, and the rest at the next check), and the session needs the person and says why (`unusable_agent`). When fluxd ends, whatever is being asked of the agent is given up at once, so that one that hangs holds nothing up. `src/claude-here.ts` gives all this the installed `claude`, with the environment that fluxd was started with, and so with the person's own sign-in. Only parts of the PATH that depend on the folder are left out, as that folder can be a repo's. It starts with Claude's own default model if nobody chose one.

After a crash or a restart, `left-open.ts` reads in the log what the last fluxd did not close, and the runner closes that before anything else, in the same way as a turn whose agent died. First `leftovers.ts` ends all that the session had started, the agent too if it still runs. That is done also if the box has no agent any more; the turn stays open until it has one again. It finds these processes by `FLUXD_SESSION` in their environment (`process-table.ts`), and by who started them. An app that an agent opened on a Mac has it too, but is the person's from then on, so it is left alone with all that runs in it: macOS marks it with a value of its own in `XPC_SERVICE_NAME`. On a Mac nobody can see the environment of Apple's own programs, nor of one that gives itself another name, as npm does. If one of those runs alone, with whatever started it gone, it is not found, and what it started and hides its environment as well lives on with it. Only then is the agent's history looked at. A message it lacks goes back to the front, and one it has is not given again. If that cannot be told, the message counts as unsure, and the person has to look, also if they wrote meanwhile. Otherwise Flux tells the agent to carry on, as a message of its own in front of the queue; if that turn is cut as well, the person has to look. An agent whose history is gone gets the chat in front of its next message (`chat-in-front.ts`). A command that was started and not finished has failed as `interrupted` (`interrupted-commands.ts`).

`src/log/log-store.ts` is the only way to the log: write entries, take those of other boxes, read the values in force and the pages of a session, and hear what changed (`watch`). `reads.ts` answers what those who run sessions and keep the session list ask: the queue in order, open commands, the results of one. The log's file has two sorts of table:

- `entries`, the exact texts, `clocks`, how far each box's clock is off, and `lost`, the places of damaged entries that nobody had. A step in `open-file.ts` may only add to these, so an older 3.x can go on with the file of a newer one;
- `d_...`, everything worked out from the entries: which count, what is in force. It is thrown away and made again after every change of fluxd's version. Change these tables freely.

`open-file.ts` opens the file, also on a full disk, where it can then only be read. `log-file.ts` runs the steps, and keeps in memory what is worked out until there is room for it. `mend.ts` puts a damaged file aside, and `save-readable.ts` takes what can be read of it into a new one. If a step meets an entry that has been damaged since, `steps.ts` works everything out again without it and repeats the step.

`src/details/` keeps what tools did, for `detail.get`. `details.ts` is the only way to it. It never throws, so whatever happens to its file, a session goes on. `turn.ts` tells it of each call as it starts and ends. `clean-details.ts` deletes the details that nobody needs any more, in small steps between which fluxd does its other work, and `unwanted-details.ts` says which those are: it goes by the same rule as the app (`apps/app/src/list/standing.ts`), so a change of the one is a change of the other.

`src/open-log.ts` opens it after the members, in `log.db`, and has it work itself out again when somebody turns out to be a full box or not.

`src/log/copier.ts` keeps the logs of connected boxes the same: which logs each has, pages of what is lacking, new entries as they are written. It only takes and gives messages; whoever holds the connections passes them on, and minds silence and the wait. `asking.ts` knows what each connected box holds, and asks for what is lacking. `repairing.ts` asks every box that could have it for a good copy of a damaged entry, and gives the entry up when none has. `test/net.ts` joins boxes without a network. `test/model.ts` lets anything happen to a few of them in any order: connections that come and go, kills, backups put back, joining, removal, erasing. In the end all must hold the same. `clean-up.ts` erases deleted sessions, and what a box that joins must leave behind; who calls it first deletes what the session has outside the log. `about.ts` finds the commands that go with a session, `damage.ts` the entries that the disk has spoilt, and `holding.ts` says what the box has of each log.

The copier has no connections to work on yet. `src/mend-from-others.ts` starts it all the same, as it is what gives up a damaged entry that no other box can have.
