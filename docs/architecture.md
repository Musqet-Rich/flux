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
| fluxd port, for direct connections between boxes | 8798       | not built yet             | none      |
| app dev server                                   | 5183       | `apps/app/vite.config.ts` | 5173      |

The relay listens on 127.0.0.1 only; a reverse proxy in front of it terminates TLS. Behind one, set `FLUX3_TRUST_PROXY=1`: the relay then counts its limits by the address the proxy adds to `X-Forwarded-For`. Without it everybody shares one limit.

## What exists today

`packages/protocol` has every message definition of 3.0, one reader per message, from untrusted text to a typed value or a named refusal:

- the frozen shapes (document 2, section 2.1): `relay-message`, `guest-frame`, `handshake-hello`, `pairing-link`, `door-message`, `member-record`, `entry`, `features`, `carry-over`;
- the entries: `entry-kinds` with the bodies, `settings`, `stamps` for order and for which version is in force;
- the traffic: `channel-message` with `frame`, then `requests`, `topics` and `commands`.

An entry that a box does not understand is kept as its text and passed on.

Its folder `src/secure/` holds everything that uses a key, on WebCrypto alone, so one code runs in Node and in the browser: the keys and ids of members, a host's proof to the relay, the handshake, the sealed channel, and the digits and proof of pairing. The exact bytes are written down beside the code there and held by `src/golden/`.

The relay is complete. fluxd opens its data folder, says where it is and exits. The app is a page with one line on it.

In the relay, `create-relay-server.ts` is the whole of it on a port of 127.0.0.1, and its tests run that. `relay-connection.ts` takes one connection from its join to its end, `relay-room.ts` says who gets what, and `relay-numbers.ts` holds the limits. `create-relay-app.ts` serves the built app from `apps/app/dist`, or the folder in `FLUX3_APP_DIR`, with its security headers. It never serves a path with a part that begins with a dot. It does follow symbolic links, so keep links that lead out of that folder out of it.

In fluxd, `src/open-data-folder.ts` finds and makes the data folder and `src/open-box.ts` opens this box in it. One fluxd at a time has the folder, by a lock that ends with the process. In it are:

- `key`, the permanent key of this box with its id. Made at the first start only. If it is lost or damaged fluxd stops and says so;
- `members.db`, the member list: the records as the exact texts that came, and who claims what about whom;
- `fluxd.lock`, always empty.

`src/members/members.ts` is the only way to the member list. Who is served is worked out in `standings.ts`, and what counts of the lists that others bring in `weigh.ts`, both without a clock, a disk or a network.

In fluxd, `src/agent/agent.ts` is all the rest of fluxd may know of an agent: start, messages with ids, stop, questions, usage, events. Nothing in it names one. `scripted-agent.ts` is an agent that follows a script, for the tests of everything above it.

`src/agent/claude/` is the only place that knows Claude Code. It runs the person's own installed `claude` and exchanges JSON lines with it. `start-claude.ts` is the one way to start it, always with the sign-in, server address and proxy that were agreed to held against a repo's settings. What it relies on that Anthropic does not document is in `undocumented.ts`. `claude-agent.ts` is what the session runner gets: it keeps the promises of `agent.ts` for one running process, with `claude-stream.ts` turning what Claude says into events. `claude-history.ts` reads which messages it has read, and keeps its histories from being cleaned up. `find-sign-ins.ts` lists all that would change who pays or where messages go; whatever is held back unasked is in that list. It looks in managed settings too (`managed-places.ts` says where): nothing outranks those, so with anything in them that was not agreed to, no session starts. `sign-in-status.ts` asks the installed `claude` which account is signed in, with all else held back, so that a stray key cannot hide it. That is asked before every turn; `agreed-source.ts` is the second check, on what Claude says at the start of a turn, and one that uses another sign-in is stopped. What Claude is started with can hold a proxy's password, so it goes through `starting/` in the data folder, open to the user only and emptied at fluxd's start. `check-claude.ts` tries the installed program as nobody, in an empty folder, to see that it does what Flux needs, and `tested-versions.ts` holds the versions this release was tested with. `test/contract/scenarios.ts` lists what Flux relies on: every test run plays it from recordings in `test/fixtures/claude/`, and `node test/contract/claude.ts <program>` runs the same list with a real Claude Code and can record it again. `test/contract/sign-in-names.ts` compares the names Flux knows with those in the installed program.

`src/log/log-store.ts` is the only way to the log: write entries, take those of other boxes, read the values in force and the pages of a session. The file has two sorts of table:

- `entries`, the exact texts, and `clocks`, how far each box's clock is off. A step in `log-file.ts` may only add to these, so an older 3.x can go on with the file of a newer one;
- `d_...`, everything worked out from the entries: which count, what is in force. It is thrown away and made again after every change of fluxd's version. Change these tables freely.

`src/open-log.ts` opens it after the members, in `log.db`, and has it work itself out again when somebody turns out to be a full box or not. Copying between boxes is not there yet.
