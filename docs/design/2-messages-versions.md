# 2. Messages and versions

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[proved]** tested here, **[V2]** read in V2's code or records, **[docs]** read in a product's documentation, **[assumed]** none of these.

## 1. What this settles

1. Four frames carry everything between an app and a box, and between two boxes.
2. Work for an agent or a box is a command: an entry in the log, done once however often it is sent, that survives sleep. Reading is a request, and needs the box awake.
3. Any 3.x talks to any 3.x. Within 3.x we only add. Each side lists its features, and a command names the features it relies on.
4. An older box keeps and passes on entries it does not understand, byte for byte. After an update it reads them properly.
5. App, relay and fluxd can be updated in any order. Release candidates and V2 run beside each other with nothing shared.

## 2. Records and states

### 2.1 Layers

| Layer                                                                         | Who reads it        | Within 3.x                              |
| ----------------------------------------------------------------------------- | ------------------- | --------------------------------------- |
| Relay envelope (2.2)                                                          | the relay           | Frozen, as listed below                 |
| Handshake, encryption, pairing, member records (3-security, 2.3, 2.4 and 3.1) | the two ends        | Frozen, as listed below                 |
| Frames (2.3)                                                                  | the two ends        | Fields, methods and topics may be added |
| Entries (1-log, 2.2)                                                          | everyone, for years | Kinds and fields may be added           |

**Frozen at 3.0. Those marked "now or never" cannot be added later, because a 3.0 box or relay would not obey them.**

1. The room's name and address (`/v3/<room>`), joining, `prove`, `drop`, guest numbers, and 1 MiB per frame.
2. **Now or never: text messages at the relay are control, binary ones are data. Relay, hosts and guests ignore a control message they do not know.** One that has a `type` is read by its `type` alone, whatever other fields it carries.
3. The handshake, the encryption, and pairing (link, proof and six digits), under one version number of their own. The handshake's hello carries it, and a box answers another version with its own, as V2 does. So a flaw can be mended.
   - Both hellos may be up to 65,536 bytes. Every later hello stays a JSON record no longer than that, with a whole number `v`, so that an old side can always read the version and answer with its own.
   - The opening hello always carries `commit`, the SHA-256 of 32 random bytes that are new for each connection, and `pair` carries those bytes as `reveal` (3-security, 3.1). A hello without `commit` is refused, and so is a `pair` without a `reveal` that fits.
   - In a pairing link, whatever follows a second dot is ignored, so a later link can carry more. A link has at most 4,096 characters.
4. Member records come first on every connection, and a `remove` wins. A `remove` needs only its id: a bad or missing time does not undo it.
5. **Now or never: member records are kept and passed on as the exact text received. Unknown fields and unknown kinds of record are kept and ignored.** An `add` may carry a `name` (3-security, 2.4). One that is missing or unusable never makes the record invalid. What a box knows of its own about a member, when it first heard of it, goes to apps in `heard` beside the records, never in one (3-security, 3.3).
6. `needs` on a command (2.5). Left out or `null` means none. A malformed one is refused as `unsupported`.
7. **Now or never: one setting `required/<feature>` for each required feature (2.6). Its value is yes or no; only yes counts.** A box that lacks one runs no sessions.
8. **Now or never: a hole may stand for any entry, and is passed on** (1-log, 2.4), not only for those of a deleted session.
9. **Now or never: a member type that a box does not know counts as Limited** (3-security, 2.1).
10. How a box finds, checks and unpacks a release (3.4). Otherwise a 3.0 box could no longer update itself.
11. **Now or never: whoever writes a new version of a value copies into it, unchanged, every field of the one it replaces that it does not know.** `value.set` carries only the fields that change.
    - A field is any named part at any depth. In a list of records, an item that stays keeps all its fields, and an item of an unknown sort stays too. Two items are the same if their ids match, and that is looked at first, for the whole list. For the items left, a name counts, but only if one of the two has no id. No old item is matched twice. So every record in a list has a text id, or a name that is unique in that list. Ids may be added to a list of names later, if the names stay and stay unique.
    - In `value.set` a list is sent whole and replaces the old one; the app has kept the items it does not know, and the unknown fields of the others. So the box adds nothing to that list, and an item missing from it is removed.
    - A field is removed only by writing it as `null`. Leaving it out, or leaving it undefined in the program, means "I do not know it". A setting written as `null` is back at its default.
    - A box writes its own `box.info` afresh and carries nothing over.
12. **Now or never: which texts are refused.** What a 3.0 box refuses it can never keep or pass on, so no later version may write it. This holds for every message, entry and member record:
    - more than 64 lists and records inside each other;
    - a field name twice in one record;
    - a number that changes when a program reads and writes it again, because it is too long or too large;
    - half of a character that needs two halves (a lone surrogate), unless it is written as an escape such as `\ud800`;
    - a member record of more than 16,384 bytes. For an entry see 1-log, 2.2.

**Not frozen:** every other number, such as guests per room, connections a minute, and the 30 and 75 seconds.

### 2.2 Relay envelope

Each box has a room, at `/v3/<room>` on the relay, and is its host. Apps and other boxes join as guests. Control messages are text, data is binary.

| Message          | Shape                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guest joins      | `{v:3, role:"guest"}`                                                                                                                                                                                                           |
| Host joins       | `{v:3, role:"host", key}`, its public key. The relay checks that it hashes to the room's name and answers `{prove: <one-time X25519 key>}`. The host replies with an HMAC of the room's name under the secret the two keys give |
| Answer to either | `{ok:true}` or `{ok:false, error}`                                                                                                                                                                                              |
| Relay to guests  | `host_joined`, `host_left`, `no_host`                                                                                                                                                                                           |
| Relay to host    | `guest_joined`, `guest_left`, with a guest number                                                                                                                                                                               |
| Host to relay    | `drop`, with a guest number                                                                                                                                                                                                     |
| Data             | guest side: the sealed frame. Host side: guest number (4 bytes), then the sealed frame                                                                                                                                          |

What changed from V2, and why:

1. **The host proves its key**, needed for (a) and (b) of 3-security, 1. V2's relay remembers the first token it sees for a room, so after a relay restart anyone who knows a sleeping box's room can take it. Now nobody can, and the relay stores nothing.
2. **Guest numbers.** Not for security. V2 sends everything the host says to every guest, so copying 200 MB to a new box would also go to the phone.
3. **`drop`**, needed for (a) and (b). A box can throw out a guest. It does so to strangers who have not shown who they are in 10 seconds, to removed members, and to limited members, which never join a room.

Limits: 1 MiB per frame, 32 guests per room and at most 16 of them from one address, 30 new connections a minute per address. **An IPv6 address counts as its /64 block,** since one machine usually has all of it. So one machine cannot fill a room and shut the phone out.

**What waits in the relay's memory** is limited too, since anybody can make a key and host a room. Each waiting frame counts as its bytes and 1 KB more, which is what it costs; otherwise a million frames of one byte would count as 1 MB and take 700.

| What waits                         | At most | Then                                                                                                                                                                                      |
| ---------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| For one guest                      | 8 MiB   | It is cut off. The host's other guests cannot wait for it                                                                                                                                 |
| From one guest, for the host       | 256 KiB | The relay reads no more from it until some has gone. The host is not cut off, or any guest could shut everybody out. What was read before still comes; past 4 MiB the guest is cut off    |
| A message a host has begun to take | 1 MiB   | It counts for the host's address and no longer for the guest's, since only the end of the host's connection frees it. So hosts that read nothing pay for that themselves                  |
| For all of one address             | 32 MiB  | Its largest waiter is cut off. Whoever could be paused is by then                                                                                                                         |
| In the whole relay                 | 256 MiB | The largest waiter of the address that has most is cut off. No address can fill more than an eighth of this, and many small waiters at one place do not cost somebody else the connection |

A frame for or from a guest with nothing else waiting is always taken, however full the relay is: others make room. Nobody is cut off when that could not bring what waits under the ceiling.

Three known limits:

- **A message of which only a part has come is not counted.** It can hold 1 MiB for each open connection, so 128 MiB for one address. A time limit would cut an honest phone on a slow line.
- **Whoever has a whole IPv6 /48 has 65,536 blocks of /64,** and each counts as an address of its own. That is enough to reach the ceiling of the relay, and then to be the many small ones while somebody honest has most.
- **An address with more than about 30 boxes that are all busy at one time can lose some of them,** also through guests from elsewhere who know the names of their rooms. Each box can hold one message of 1 MiB that it has begun to take, and 31 of those fill what one address may have. A box that is cut off can connect again.

- **A connection is given up after 75 seconds of silence.** While something waits for it, only taking that counts as life: a slow phone stays, and one that takes nothing goes, whatever it says.
- **When a host leaves or is replaced, what waits for it is forgotten,** and its guests go on at once.
- **A new host can get frames that a guest sent for the old one,** before that guest's new hello. The relay cannot tell them apart. The box must expect them, and drop what comes from a guest before its hello.
- A guest that is dropped, or a host that is replaced, while much waits for it is cut off without a reason.

### 2.3 Frames, and the seam for a pretend fluxd

JSON inside the encrypted channel. Member records are exchanged first, by the layer below (3-security, 2.4).

| Frame   | Fields                                                                                                        | Use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hello` | `version`, `features`, `clock`                                                                                | first, both ways                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `req`   | `id`, `method`, `params`, `to` (a box or a session, if not for the box connected to)                          | ask                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `res`   | `id`, `ok`, `result` or `error {code, text}`, `more`; the `error` of a `newer` refusal also has `entry` (3.3) | answer, in parts if large                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `live`  | `topic`, `data`                                                                                               | no answer expected: new entries (`entries`), the whole new row of a session in the list whenever anything in it changes (`session`: 1-log, 3.3), the ids of a session's queue in running order whenever that changes (`queue`: 1-log, 3.3), a box that woke or went away (`boxes`: the same row as in `values.list`, 2.4), how a pairing goes (`pairing`: `asks`, `joined` or `ended`, only to the connection that opened it), streaming text, a tool call of the running turn (`tool`: `running`, then `done` or `failed`; afterwards it is a detail, `detail.get`), box stats (processor and memory as 1 and 5 minute averages, and disk), copy progress |

- An app that opens a session in mid-turn is first sent the piece being written, from 0, and the tools that are running. The queue's order, streaming text and tool calls go only to an app that has the session open: from the moment the box gets its `session.page` without `before`, until its `session.leave` or the end of the connection. A leave counts for a page still being answered too, and an error opens nothing.
- An unknown frame, topic or field is ignored. An unknown method gets `error: unsupported`.
- Each side sends something at least every 30 seconds, and gives up on 75 seconds of silence **[V2's times]**.
- `to` is passed on once: app, connected box, owner. Never further. If that box is asleep or cannot be reached, or goes away after the request was passed on, the connected box answers `error: away`, and the app takes its own time limit the same way: ask again when that box is awake. After the request was passed on it may have been done. If waiting is of no use, the answer is `not_found`: a `to` that is no member, or a session that nobody knows or that is on a removed box.

**The seam.** The rest of the app knows a connection by five operations only: open, send a frame, a frame arrived, closed, and one **member action** (add or remove a device or box).

| Above it, always the same code                                                                              | Below it, one of two, chosen when the app is built                                                   |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Every other screen, `hello`, the list and pages, commands, sending again, what is shown while a box is away | **Real:** relay, choice of box, handshake, encryption, keys, member records, pairing and its screens |
|                                                                                                             | **Pretend:** a small fluxd inside the page with made-up data. It offers no member actions            |

- What the pretend one cannot do is missing from its `features`, so it is hidden like anything an old box lacks.
- **One set of tests, frames in and frames out, runs against both the pretend and the real fluxd at every release.**
- It exists from stage 1. It can be told to be slow, to close, to be behind, or to show a sleeping box. The public demo is this build (3-security, 3.9).

### 2.4 Requests

| Method                                                     | From                          | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log.have`, `log.page`                                     | full box                      | copying (1-log, 3.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `sessions.list`, `session.page`, `session.leave`, `search` | app                           | 1-log, 3.3                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `detail.get`                                               | app, full box                 | tool details, an attachment, a move pack by its move id. One part per question, never with `more`: the asker asks again with `from`, the number of bytes it has, until it has `size`. A break is resumed the same way. No data before `size` is reached is a bad answer. Another `size` than before, or a `from` past it, means it is another thing: start again from 0. A pack is never made anew under an id that was given out. `not_found` for an attachment the box does not have whole yet, or a detail that is gone, also between parts: the asker drops what it has |
| `session.cost`                                             | app                           | what a session has cost so far: `dollars`, all its turns together by the agent's own figures (5-accounts, 3.5), or `null` if none has a price that is known, and `unpriced`, the models used without one, which the sum lacks. A price that the agent guessed is not known. `partial: true` if a turn never said what it used, as one that was cut, so that it cost more. `not_found` for a session that this box does not have                                                                                                                                             |
| `box.repos`                                                | app                           | the repos in the folder of this box that holds them (4-session-life, 2.1): `repos`, each `{repo, folder, branch}` with the name as `session.open` takes it, the main checkout and the default branch as this box last knew it. `cut`: looking took too long, so there may be more. Never an address, a user name or a token                                                                                                                                                                                                                                                 |
| `files.*`, `diff.*`, `box.*`                               | app                           | views of one box                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `terminal.*`                                               | app                           | a terminal on one box. **Input is never sent again by itself.** After a break the app says "not sure this arrived"                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `attachment.put`                                           | app                           | `{id, from, data, size}`: a file that comes with a message, in parts, as told below. `{has}`: how many bytes of it the box holds by now                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `command.send`                                             | app                           | hand in a command (3.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `values.list`                                              | app                           | the values in force that are not about a session. `entries`: the exact entries (settings, accounts, `account.state`, `account.using`, `box.info`, required features), in parts if large. `boxes`: `{box, awake, last}` for each member box; `last` is the last contact as this box knows it, left out if unknown. Changes then come live, by `entries` and `boxes` (2.3)                                                                                                                                                                                                    |
| `value.set`                                                | app                           | change a value (3.3); carries the `stamp` of the value the app saw, or `null` if it saw none. For a session's title, place, order, seen and deleted it is in `stamps` of the row (1-log, 3.3)                                                                                                                                                                                                                                                                                                                                                                               |
| `give`                                                     | full box, to a limited member | what it needs, since it may not ask: commands, attachments, settings (those marked in 4-session-life, 3.8: model, effort and agent instructions among them, notifications and theme not), the list of full boxes **and what was removed**, the spending (`spent`: a list of `{account, month, dollars}`, with the month in UTC as `2026-12`), deletions and marks that concern it (3-security, 3.5), and its own entries that it lost. The field `complete` says "that is everything", and is sent once per connection, after the first full set                            |
| `pairing.open`                                             | app                           | opens a pairing at this box for a new member of `type`: `{pairing, link, until}`, by the clock of this box (3-security, 3.1). `already_open`: another is open, also if it is the app's own. `not_a_full_box`. What comes of it is told by the topic `pairing` (2.3), never before this answer                                                                                                                                                                                                                                                                               |
| `pairing.answer`                                           | app                           | what the operator says of the digits: `{pairing, question, same}`. `{}`: it was heard, and the topic says what came of it. `not_found`: it is not a pairing of this connection, or that is not asked any more                                                                                                                                                                                                                                                                                                                                                               |
| `pairing.cancel`                                           | app                           | ends the pairing `{pairing}`, also fine if it is over. After a yes it is too late, and `joined` comes                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

A page or part is at most 256 KB, one at a time per log or file, so chat is never stuck behind a copy. An entry is never cut, so a part that holds only one may be larger, up to twice that as JSON.

**A full disk** is the answer `disk_full` to `command.send`, `value.set` and `attachment.put`: nothing was stored, and the app may send the same again. What no box could read or is too long is `bad_request`.

**One question at a time.** A box answers the questions of one connection in the order they came, each once the answer before it has left. 256 may wait, and at most 32 MiB of them on all connections of one member. Whoever has more waiting is cut off, and of several connections of one member the one that keeps the most. They wait as text, as what is made of a message can take fifty times its size. An answer is worked out in one step, so an entry that is written meanwhile is either in it or comes live. Only `box.repos` takes a moment: the questions after it do not wait, and its answer comes once it is there.

**One part at a time.** The next part of an answer goes only when the one before has left the box, so an entry that is written while a page of 2 MB goes out comes between two of its parts and not after all of them. The app keeps such an entry until it has the whole page. What it would take for older than the answer goes after the last part: changed rows after the list, and the queue, running tools and streaming text after the page that opens the session. If more than 500 rows of the session list change at once, the box ends the connections of its apps, and they ask for the list again.
**Tool details:** `detail.get` with the sort `tools` and the id of a turn gives a JSON list of `{id, name, title, state}`, one for each call in the order they started, with the fields as they are live (2.3). With the sort `text` and the id of a call it gives what went in and what came out, as text for people to read. What is kept is in 1-log, 2.1. With the sort `text` and the id that a message has in `whole`, it gives the whole message.

**Attachments.** A message names each of its files by `{id, name, mime, size}`, with an id that the app makes up. The bytes go by `attachment.put`, before or after the message:

1. The app sends one part, and the next once that is answered, from byte `has` on. So a part that comes twice does no harm, and one that would leave a gap is not kept: the answer says where to go on.
2. After a break it asks with `data` empty how far it came, and goes on from there. The parts live through a restart of the box.
3. Another `size` starts the file again. Once it is whole it never changes, as an agent may have read it: another size is then `bad_request`. A changed file gets a new id.
4. A box that takes files has the feature `attachments`. A message with files names it in `needs`.

| Limit                                       | Is      | Beyond it                                    |
| ------------------------------------------- | ------- | -------------------------------------------- |
| one part, as bytes of the file              | 180,000 | `bad_request`                                |
| one file                                    | 20 MB   | `bad_request`; the message is `not_possible` |
| all files of one message                    | 50 MB   | the message is `not_possible`                |
| files of one message                        | 20      | the message is `not_possible`                |
| of one app, all that no agent was given yet | 200 MB  | `too_much`: the app may send it again later  |

The box that runs the session keeps the files as in 1-log, 2.1, and gives them to the agent as in 4-session-life, 3.2. `detail.get` with the sort `attachment` and the id of the file gives it back.

An attachment goes to the owner, or to the connected box if the owner is asleep or limited. That box keeps it until the owner has it. **Not built yet:** so far a file can only go to the box that the app is connected to.

### 2.5 Commands

A `command` entry, in the log of the box that accepted it:

| Field          | Meaning                                                                                                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | random, made by the asker before the first try                                                                                                                                                                                                 |
| `to`           | a session, or a box if it is about none. **For a session, its owner acts on it**, whoever that is when the command is read. `take` goes to the box that is to take over                                                                        |
| `name`, `args` | what to do                                                                                                                                                                                                                                     |
| `needs`        | names of the features it relies on. Left out or `null` means none. A box that lacks one refuses it, and so does any box if the field is malformed, as `unsupported`. In 3.0 already, because a 3.0 box would ignore the field if it came later |
| `by`           | `app:<id>`, or `session:<id>` with its `term`. Filled in by the accepting box, never taken from the asker                                                                                                                                      |
| `until`        | must not be started after this                                                                                                                                                                                                                 |

A `command.result` entry, in the log of the box that acted on it:

| State     | Meaning                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `started` | begun; it touches files or processes                                                                                                              |
| `done`    | finished, with any answer: for `session.open` the id of the new session, `{session}`; for a cancel whether it came in time, `{inTime}`, yes or no |
| `refused` | nothing was changed. Code: `unsupported`, `expired`, `cancelled`, `not_allowed`, `not_possible`                                                   |
| `failed`  | tried, did not work, with the reason as a code. `interrupted`: fluxd went down part-way. Never tried again by itself                              |

`until` by type: `stop`, 2 minutes. Anything else that acts on a box or worktree, 10 minutes. A manager's order, 24 hours (6-director). An update, and the operator's message (steer or queue), new session or `session.model`, 7 days; the app shows "waiting for (box)" with a cancel button.

**Known limit:** once a box has taken a new session for one that is away, only the open page shows it. After a reload the app says nothing of it and cannot take it back, for up to 7 days: there is no session in the list yet, and what was written is gone from the screen. Whoever writes it again gets two sessions. Until a box has taken it, it is held by the page alone, and the app says to keep that open.

**`session.open`** names the repo to work in as `repo`, in either form (4-session-life, 2.1), and optionally a `branch` of it. By its remote address the session always gets a worktree. By box and folder it starts in that folder itself, unless `worktree` is yes: then it gets a worktree too. A box that does not know that field would start in the folder, and an older one refuses an address, so whoever wants a worktree puts the feature `worktree` in `needs`. The answer comes before the worktree is made; whether that works is told by the state of the session.

**`session.model`** changes the model or effort of an open session. It carries `model` and `effort`, each optional; `null` goes back to the default. The model holds from the next request, the effort from the next turn (4-session-life, 3.8). It waits as long as a message does, 24 hours from a manager, so it never runs out before one sent with it.

### 2.6 Features and unknown things

`features` is a list of names. The same list, the version, the name of the box's computer, its direct addresses and its relays are in its `box.info` entry, so a sleeping box's features are known too.

**`agents`** in `box.info` lists what the agents installed on the box let a person choose, as the agents themselves list it. A box writes it again when it changes: when a session starts under an account that has other models, or after an update of the agent. It is left out until the box knows it, and an older box never has it, so an app cannot count on it.

| Field     | Holds                                                                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`      | the agent, as in `session.created`                                                                                                                                                                 |
| `version` | of the agent, if it says                                                                                                                                                                           |
| `own`     | the `id` of the model it takes if nobody chose one                                                                                                                                                 |
| `models`  | each `{id, name, about, runs, efforts}`: what a setting or `session.model` takes, two texts for the person, the full name of the model behind it, and its efforts. Empty if the agent does not say |

| Case                                                  | Rule                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unknown kind                                          | Kept as the exact text received and copied on. No effect. In a session it shows as "something newer happened here, update (box)"                                                                                                                                                                                                  |
| Unknown field                                         | Kept, passed on, ignored. Copied into the next version of a value (2.1, item 11)                                                                                                                                                                                                                                                  |
| A value whose newest entry this box cannot understand | It uses the newest one it does understand, and the app shows "update (box)". So a setting with a choice it does not know stays as it last understood it, or at the default if there is none. A limited member goes by the values it was given. An app that is given a choice it does not know uses the default and shows "reload" |
| Known kind, senseless body                            | Kept and passed on, not used, counted on the box's page                                                                                                                                                                                                                                                                           |

**The rule for adding to 3.x:** an older box that ignores the new thing must still be right, only less informed. A field added to a value must also still be right when an older box carries it along unchanged. So a setting may be added, such as the name of a box (4-session-life, 3.8): a 3.x box that does not know it keeps it and passes it on, and an app that does not shows the name of the computer. What cannot meet that has two gates:

1. **Something new is asked of a box:** `needs` in the command, checked by whoever ends up acting on it. The app also hides or greys what a box lacks.
2. **Something new changes how shared entries are read:** it may not be written until every member box lists the feature. New values of a session's `doing` (3.0 has those in 4-session-life, 2.1) or of how a turn ended fall under this gate. The first box to use the feature sets `required/<feature>` to yes; no withdraws it. One setting each, so that two boxes starting two features while apart lose neither. **A box that lacks a required feature runs no sessions and says "update me".** So a box that is put back, or joins later with an old version, cannot misread who owns what. This check too is in 3.0, and these settings are sent to limited members.

No 3.x release may remove or rename a kind, field, method or state, change what one means, or make an optional field required.

## 3. Flows

### 3.1 Connecting

**App.** It tries the box it used last, then the others in turn. The relay says at once if a host is away. If a box goes to sleep, the same again. The app shows what the first box gives it, but **sends nothing until it has member records from a second full box too,** or the relay has said that the others are away, or 5 seconds have passed. Otherwise a box that another device removed could still be given work. A call that the relay refuses, or that breaks, says nothing of that box and is no answer. If a line ends before the others have answered, the next one asks them first. **A box has 20 seconds from the call until its whole list is here;** then the app closes the call and goes on to the next box. **The boxes wait in one queue. A box whose call ended before work could go to it has had its turn, whatever ended the call, and goes to the back; so does a box that is heard of for the first time. Only one that work could go to goes to the front.** So every box known now is called before any that is named later. A call that the app itself cuts short, as the line is over, was no turn. If the relay lets no more calls in while the others are asked first, and let at least one of that line through, that was the turn of the box that the line was for: it was not called, but if it kept its place the same would be asked before it each time. The queue is kept over a reload. After three turns the line ends, as a removed box could name one made-up machine after another; a box that is away goes to the back too, but does not count towards the three. If a box ran out of its time and no work could go on that line, the next one gives each twice as long, up to 5 minutes, so that a very long list on a slow line gets through. While only one box is awake the screen says "only (T) is awake". Reads in flight are asked again, commands and values are sent again.

**Box to box.** A full box tries the direct addresses in the other's `box.info` and the relay at the same time, and keeps the direct connection if both come up. At the relay the box with the lower id joins the other's room. If the other is away it stays there, so that `host_joined` tells it the moment the other wakes. Direct addresses are tried again when a box's own network changes. A limited member never dials; full boxes dial it. After a start, a wake or a time offline comes the wait of 1-log, 3.2.

### 3.2 A command

1. The app makes the `id` and sends `command.send`.
2. The connected box writes the `command` and answers "accepted".
3. The entry reaches the owner like any other, at once if it is awake. For a limited member, a full box first checks `by` (is the sender still this session's manager, and did the sender's owner write it), because a limited member cannot know. It then hands over the command with `give`, and repeats this until there is a result.
4. The owner checks, in this order: was it accepted by a box that is a member, and, if an app sent it, has that app not been removed; am I the owner; is there a result for this `id`; `needs`; cancelled; past `until`; is the session it acts on deleted (`refused`, code `not_possible`, unless it brings the session back); allowed for `by`.
5. **If the whole effect is entries,** they are written in one go with `done`. **If it touches files or processes,** `started` is written first, then `done` or `failed`.
6. The result is copied back. The app shows it.

| If it fails                                                            | Then                                                                                                                                                 |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before 2 is on disk                                                    | No answer; the app sends it again                                                                                                                    |
| After 2, before the answer, or the accepting box falls asleep before 3 | The app sends it again, perhaps to another box, also when the target is awake and no result has come in 10 seconds. Two entries, one `id`, done once |
| The owner sleeps                                                       | It waits until `until`. On waking the box first catches up (1-log, 3.2), so it sees a cancel or a new owner before it acts                           |
| The owner crashes after `started`                                      | On restart it writes `failed`, code `interrupted`. A person or the Director looks                                                                    |
| No result by `until`                                                   | The asker is told "no answer in time". A result that still arrives replaces that                                                                     |
| The session changes owner                                              | After a hand-over the new owner has all results of the old one, and does the open commands. After a takeover messages are held (4-session-life, 3.7) |

A **cancel** is a command with the first one's id. Whichever the owner writes first wins, and the result says which. Commands in one log are done in order. `until` is corrected by the difference last measured between the two boxes' clocks.

### 3.3 A changed setting

1. The app sends `value.set`: a setting, `setting/director` too; a session's mark; `session.deleted`, yes or no; an account's name or limit. The connected box writes the entry in its own log and answers. No command is needed, as no single box has to act.
2. The entry goes to every connected box and app at once.
3. A full box passes it to limited members with `give`, if it is one they need (3-security, 3.5).

What each box then does with it, also one that was asleep, and what the app shows, is in 4-session-life, 3.8.

If it fails here: no answer to 1, and the app sends it again. If a value newer than the one the app saw is in force, the box refuses with `newer` and sends that value's exact entry along as `entry`; the app shows it, so a late repeat cannot undo a newer choice. **Only a repeat of the same request is answered without writing.** It is known by the value in force being newer than the one the app saw, and the one the app sent. Choosing the same value again on purpose is a new choice and is written.

### 3.4 Updating

| Part          | How                                                                                                                                                                   | Meanwhile                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Relay and app | Whoever runs the relay redeploys one image, as in V2                                                                                                                  | Everyone reconnects in seconds. An open app goes on with its old code and offers "Reload" |
| fluxd         | From the app: `box.update` to each box. It finds, checks and installs the signed release itself, waits for running turns, and restarts **[V2: ADR 0021, 0022, 0048]** | Other boxes go on. Its sessions carry on afterwards                                       |

Any order works, because each pair only uses what both have. If the connected box is old and a newer one is awake, the app changes over. "Update all" sends each box its own command, sleeping ones too, with 7 days to live.

**Flux runs Claude Code, and a release does not contain it.** fluxd runs the `claude` that the person installed on the box, unmodified, over JSON lines through a small client of our own. It fetches nothing. Much of that message format is not documented by Anthropic, so tests against recorded output fail when a message changes, each release names the versions of `claude` it was tested with, and fluxd checks at the start that what it needs is there. With an untested version the box's page says so. With no `claude`, or one that lacks something fluxd needs, the box starts no Claude turns and says why. How a release of Flux is found, checked and unpacked does not change (2.1, item 10).

**An entry from the future** is stored as its exact text and handed on. When the box is updated, everything worked out from entries is rebuilt (1-log, 2.4) and the entry counts in its right place. It never acts late on an old command, because it refused that as `unsupported` at the time.

**Going back** to an earlier 3.x is done from the box's terminal. Entries stay and the rest is rebuilt. The details file only gains tables and columns within 3.x.

**Testing.** Each release runs against the first and the latest 3.x before it, both ways round, with a recorded log holding every kind ever released plus invented ones.

### 3.5 Release candidates and V2

|                                 | V2             | V3 candidates     | V3 released     |
| ------------------------------- | -------------- | ----------------- | --------------- |
| App and relay                   | `fluxagent.me` | `rc.fluxagent.me` | `fluxagent.me`  |
| Box program                     | the V2 daemon  | `fluxd`           | `fluxd`         |
| Data folder, port, service name | V2's           | its own           | the candidates' |

- Both run on one machine. Two addresses keep the browser's storage and notifications apart. They share the agents' sign-ins and the repos, with different worktree folders and branch names.
- **Before 3.0.0 the "only add" rule does not hold.** Candidates carry a number, `rcFormat`, in `hello`. If it differs, the two refuse each other and say which to update. A candidate that raises it starts with an empty log. The last ones before 3.0 must not raise it, so their data carries over.
- A released box is never offered a candidate.

**The setting `relays`** lists the addresses at which every box hosts its room. With two in it, a network can move from one to the other while boxes sleep. The steps of the move to `fluxagent.me` belong in the release notes.

## 4. Known limits

| Limit                                                                                                            | How likely                                  | Effect                                                                                                                | Why not fixed                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Only a limited member is awake                                                                                   | Common if every full box is one that sleeps | The app cannot connect, so the limited member cannot be managed                                                       | A limited member must not hold others' data. The help text advises one full box that is always on                                                                                                                                                                                                               |
| Two messages sent within seconds through two different boxes                                                     | Very rare                                   | They may arrive in the other order                                                                                    | Needs waiting rules for a case that needs a box to sleep in between                                                                                                                                                                                                                                             |
| A box's clock is put right while it sleeps                                                                       | Very rare                                   | One waiting command expires early or runs late                                                                        | Corrected at the next meeting                                                                                                                                                                                                                                                                                   |
| A long-sleeping old box holds back a gate 2 feature                                                              | Rare                                        | The feature waits, and the app names the box                                                                          | The operator can remove it                                                                                                                                                                                                                                                                                      |
| A limited member on the same network as the phone or other boxes uses up that address's connections at the relay | Rare                                        | Phone and boxes behind it cannot reach the relay; direct routes and mobile data go on                                 | Put the limited member on another network                                                                                                                                                                                                                                                                       |
| A signed release that crashes at start                                                                           | Rare                                        | The box stays down until someone uses its terminal                                                                    | As in V2. An automatic way back can also undo a good release                                                                                                                                                                                                                                                    |
| A wrong address in the setting `relays`, where no relay is, takes every box away from every app                  | Rare: the terminal warns before it          | Nobody reaches them, and `FLUXD_RELAY` does not help, as the setting wins                                             | `fluxd relay set` with the old address, or `fluxd relay clear`, at the terminal of each full box cures it. A limited box cannot be cured there: it has to be let in anew with a new data folder, if no full box reaches it directly. Going back by itself could lead back to a relay that was left for a reason |
| An app stays at the relay it was paired at. The setting `relays` does not move it                                | Whenever a network changes its relay        | It reaches no box any more                                                                                            | Pair it again, or set the old relay again: the terminal says so before the change. To be closed before the first network has to move                                                                                                                                                                            |
| A box is only at the first address of the setting `relays`                                                       | Whenever there are two                      | An app finds it through the others only once they are the first                                                       | Its front door has one room at a time. Before the first network has to move                                                                                                                                                                                                                                     |
| A queue whose ids alone are over 1 MB, about 25,000 messages in one session, is too long for the topic `queue`   | Practically never                           | Apps that have it open are not told of a new order until it is shorter. A page still has all of it                    | Nobody has so many waiting                                                                                                                                                                                                                                                                                      |
| `search` answers `unsupported`                                                                                   | Until the log has an index for it           | The app hides or refuses searching; the list and the pages are whole                                                  | Not built yet                                                                                                                                                                                                                                                                                                   |
| What a slow phone has not read yet of a page waits at the relay, and the box cannot see that                     | Common on a bad line                        | A live entry comes after what the relay holds, at most 8 MiB. Between the box and the relay it goes between two parts | Would need the app to say what it has read                                                                                                                                                                                                                                                                      |

## 5. Left out on purpose

- Deciding by version number. Only features count; the version is for people.
- Turning entries from one version's shape into another's.
- A second, faster way of delivering commands. The log is the fast way.
- Direct connections from the phone. Binary formats.

## 6. Open questions for the operator

None.
