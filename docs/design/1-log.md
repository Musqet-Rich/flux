# 1. The shared log

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[proved]** tested in P5 (three small processes on one machine, made-up data), **[V2]** read in V2's code or records, **[docs]** read in a product's documentation, **[assumed]** none of these.

## 1. What this settles

1. Only one box ever writes a log, and it starts a new log each time fluxd starts, with the first entry that it has to write. Every other full box keeps a copy, and any box can pass on what it holds.
2. A restored box therefore never reuses a number that others hold. It gets the entries it lost back by ordinary copying.
3. Boxes copy whole logs, oldest entry first. A box catches up with every peer it reaches before it runs anything. Only the phone loads newest first.
4. "Newest wins" does not depend on the clocks being right, except when two boxes changed the same thing without having seen each other.
5. An entry goes away only when its session is deleted. It leaves a hole, so nobody waits for a sleeping box, and a sleeping box cannot be broken by it.

## 2. Records and states

### 2.1 What goes in the log

| Copied to every full box (an **entry**)                                                                                                                    | Kept only by the box that ran it (a **detail**)                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Messages, turn ends with a count of tools used and files changed, session state and ownership, visuals, settings, commands and their results, option cards | Tool calls and output, raw agent events, attachments, diffs, terminal text |

- The V2 database measured for this design holds 6.9 GB, of which about 200 MB is messages and status. Only that is copied.
- Even one short line per tool call would be most of the log, so tool calls are details: shown live during a turn, and later as a count: "This turn used 24 tools and changed 3 files". The app opens them in the chat, below that line, fetched from the box that ran that turn: the list, and of each call what it was given and what it gave back. While a turn runs, those of its calls that are over open too, and they stay when the line breaks. When the turn ends, its line opens if they were open, with what was open and loaded in them, and the focus goes along. Nothing is fetched before somebody opens it, the app keeps nothing of it once it is closed, and it is shown as text only. If the list lacks some, as with more than 5,000, the app says how many.
- The list of a turn's tools has those of its subagents too, so it is as long as the count says, though live they are not shown. It has at most 5000: if the count says more, the list was cut, which the app sees by comparing the two. A turn without tools has no list, and neither has one from before the box kept them.
- What went into a tool call and what came out of it are each kept up to 256 KB. Of a longer text the beginning and the end stay, with a line between them that says how many bytes Flux left out. Of the output only what is text is kept, so no images.
- **Nothing in it is filtered or masked, and the file is not encrypted.** A secret that an agent reads or prints stands there as plain text. The file has the mode 0600, so only the user that fluxd runs as can read it, but the agents run as that same user. Every full member may read all of it through `detail.get`: each app and each full box, as they may read every chat. Limited members may not. How long it stays is in 3.7.
- `failed` may also mean that nobody heard how a call ended: its turn was cut, fluxd was stopped, or there was too little room to store the end. A subagent in the background can go on after its turn. Its calls say `failed` from then until their end comes.
- Entries and details are two SQLite files, so a damaged details file does not harm the log. Sessions then go on without details, and fluxd says so once. A damaged one is put aside and a new one begun.
- They share a disk, and a full one would stop every session of the box. So while less than 256 MB is free for fluxd, it keeps no new details and says so once. The log has that room to itself, and so has the clean-up (3.7), which needs some to delete.

**Attachments** are files of their own beside the log, one folder for each, open only to the user that fluxd runs as:

- Nothing that came with a file is in its path: not its name, its `mime` or its id. It has an ending only if its content shows what it is (PNG, JPEG, GIF, WebP, HEIC, AVIF, BMP, TIFF, PDF), as agents go by that. Once whole it is read-only.
- Each part is on the disk before the box says that it has it, so a part that was answered is still there after a crash.
- While the rest of a file would leave less than 256 MB free, the answer is `disk_full`, and nothing of that part is kept.
- A file stays as long as a session whose agent was given it. Until then it stays while a message waits with it, and otherwise for 24 hours after its last part. fluxd looks for what can go at its start and every 6 hours.

**Shared files:** each box has one folder, `files` in its data folder, for every file that an agent gives the person (4-session-life, 2.1). It is a folder like any other, made at the start for the user that fluxd runs as, and all sessions of the box use it.

- No other copy is kept: not in the log, not beside it and not in the details. The entry `msg.file` only says where the file is and how it was then, so a file that somebody changes or deletes there is changed or gone in the chat too.
- A file that is there already stays where it is. One from elsewhere is copied in, in pieces, under a hidden name until it is whole and on the disk. Then it gets its own name in one step that fails if that name is taken, and the next number is tried: `report 2.pdf`. So nothing is ever written over, also if two agents give the same name at once.
- There is no limit but the disk: a copy that would leave less than 256 MB free is refused, and nothing of it stays.
- **Flux deletes nothing in it,** also not when a session is erased. At its start fluxd clears its own half copies, by their names, and only right in this folder.

### 2.2 The entry

| Field          | When                                     | Meaning                                                                                                                       |
| -------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `log`          | always                                   | `<box id>.<random>`, new at each start of fluxd **[proved]**                                                                  |
| `seq`          | always                                   | 1, 2, 3 ... in that log, no gaps                                                                                              |
| `stamp`        | always                                   | decides order and who wins: the later of the box's clock and "one more than the highest stamp this box has seen" **[proved]** |
| `time`         | always                                   | the box's clock, UTC milliseconds. For showing only                                                                           |
| `kind`, `body` | always                                   | what it is. Unknown kinds and fields are kept as they came (2-messages-versions, 2.6)                                         |
| `session`      | if about one                             | `<id of the box it was opened on>-<random>`                                                                                   |
| `term`         | if only the session's owner may write it | the ownership number. On `session.owner` it is the new one (4-session-life, 2.4)                                              |

An entry is at most 256 KB. An agent's longer answer is split into several entries, and a longer message to an agent is refused. **Not built yet:** longer text is cut there, with the whole of it kept as a detail, and `whole` on the message says so, in a command, in an edit of a queued message and in the queue too. **The owner never gives the agent a cut message:** it fetches the whole one first, and until then the message waits. A `report` status that is too long is refused, never cut. Of `notes` the first 64 KB are kept, with a line that says so, and the file itself is whole (6-director, 2).
**Order** inside a session, the same on every box: `term`, `stamp`, `log`, `seq`. A `note` by a box that has lost the session carries the term it now knows, so it lands where it was written.

### 2.3 Which entries count, and "newest wins"

Many kinds are **values**: only the newest matters. The table in 2.5 says "one per ...". To find the one in force, a box

1. leaves out what does not count: entries a limited member may not write (3-security, 3.5), and owner's entries that did not come from that term's owner or are late (4-session-life, 2.4);
2. takes the highest `term` (0 if there is none), then `stamp`, then `log`.

What does not count also does not raise anyone's `stamp`. What an entry is a value of follows from its kind, its session and its body, never from a separate label, so it cannot claim to be something else. Whoever writes a new version keeps the fields it does not know (2-messages-versions, 2.1, item 11). When two old items of a list share an id or a name, the first is used.

- A change made by someone who could see the old value always wins, even if a clock is hours wrong **[proved]**.
- Only when two boxes change the same value while apart do the clocks decide. The older change may then win. It shows in the app, and changing it again fixes it.

**Settings** are values, one per name (all boxes), or one per name and box. A default is not written, so it can never win. It may differ by kind of box: then "not written" means the default for this kind. Going back to it writes `null`, not the default itself (2-messages-versions, 2.1, item 11). Their names, defaults and scope are in 4-session-life, 3.8. Folders, installed agents and logins are not settings and stay on the box. How a repo is named on every box is in 4-session-life, 2.1.

### 2.4 What a box knows about each log

One number: `last`, the highest `seq` it holds. It holds everything below. The number is worked out from the entries, never stored beside them, so a crash cannot make the two disagree **[proved]**.

A **hole** is a `seq` whose entry is gone on purpose. It is stored and passed on as "gone" and counts as held.

An entry **damaged** on the disk is never passed on, and to its peers the box says that its copy ends before it. So it asks for the rest again, and a good copy from another box takes its place. It asks every other full box, and the box that wrote the log. When all of them have answered and none had one, the entry becomes a hole and is counted. A box whose version copies nothing (3.2) is not waited for, unless it wrote the log. One that has not said hello since this box started is. **Not built yet:** that the box page says how many were lost.

- It waits for one that is away and has not answered. An answer goes on counting while its box is away, and is asked for again when that box is back.
- **If a box is removed before it answered, all the others are asked again.** It may have had a good copy and have given it to one that had answered already. A hole made then would never be put right, as a hole counts as held.

A box is **caught up** with a peer when it holds, for every log, at least what that peer held when they connected.

The session list and the values in force are worked out from the entries. They can be thrown away, and are rebuilt after every change of fluxd version **[assumed: seconds for 200 MB]**.

**The search index** is worked out from them too, but in a file of its own beside the log, as it may take minutes and nothing may wait for it:

- In it are the titles of the sessions and what the operator and the agents said. Not in it: what tools did, what Flux itself or another session wrote, and text that was cut off and is only in the details.
- It is a cache. If it is missing, damaged or of another version, it is made anew from the log. If it cannot be written, everything else goes on, and fluxd says so once.
- It is filled in steps of a few milliseconds, for at most half of the time, so that no start and no turn waits for it. **[measured]** 200 MB with 222,603 entries: 36 s of work on a busy computer, 84 MB of file, and half of all steps took less than 2 ms. A search in it took 3 to 276 ms and let everything else go on at least every 10 ms.
- It is many small tables, one for each 2 MB of text. In a single one SQLite tidies up now and then, which stopped everything for 60 to 260 ms.
- It holds beginnings of words and where they are, not the text. **Whatever it finds is read again from the log,** and shown only if a page would show it. So a session that was deleted is not found from that moment on, whatever the index still holds. Its words are taken out of the file just before its entries are erased (3.7).

### 2.5 The kinds of entry in 3.0

"Any" is any full box. **L**: also counts from a limited member, about itself and the sessions opened on it.

| Kind                                  | Value?                               | Written by                               | Defined in |
| ------------------------------------- | ------------------------------------ | ---------------------------------------- | ---------- |
| `setting`                             | one per name, or name and box        | any                                      | 2.3        |
| `box.info`                            | one per box                          | that box, L                              | 2, 2.6     |
| `box.update`                          | one per box                          | that box, L                              | 2, 3.4     |
| `push.key`, `push.target`             | one; one per app                     | any                                      | 3, 3.8     |
| `command`, `command.result`           | no; first per command id             | accepting box; box that acted, L         | 2, 2.5     |
| `session.created`                     | one per session                      | the box it is opened on, L               | 4          |
| `session.owner`                       | one per session                      | giver or taker                           | 4          |
| `session.state`                       | one per session                      | owner, L                                 | 4          |
| `queue`                               | one per message                      | owner, L                                 | 4          |
| `msg.user`, `msg.agent`, `turn.ended` | no                                   | owner, L                                 | 4          |
| `choices`                             | one per session and turn             | owner, L                                 | 4          |
| `msg.file`                            | one per session and file             | owner, L                                 | 4          |
| `note`                                | no                                   | owner, L; or a box that lost the session | 4          |
| `visual`                              | no                                   | owner, L                                 | 3, 3.7     |
| `session.mark`                        | one per session and mark             | any                                      | 4          |
| `session.deleted`                     | one per session (yes or no)          | any                                      | 3.7        |
| `report`, `notes`                     | one per report id; one per session   | owner, L (`report` only)                 | 6          |
| `account`                             | one per account                      | any                                      | 5          |
| `account.state`, `account.using`      | one per account and box; one per box | that box, L                              | 5          |

Members are not in the log. Each box keeps that list by itself (3-security, 2.4), so a copied log can never add or remove one.

## 3. Flows

### 3.1 Writing

1. In one database step: take the next `seq` for each entry that belongs together, store them, update what is worked out from them. All or none.
2. Only then send them to connected boxes and apps, and answer whoever asked.

Every commit of the log waits until the drive has the data: `synchronous=FULL`, and on a Mac also `fullfsync` **[assumed to be enough there]**. That took 5.5 ms in P5, which is nothing at this rate of writing.

If it fails here: a failed save is forgotten completely, and the next try uses the same `seq` **[proved]**. After a crash following 1, 3.2 delivers what 2 did not. If a power cut still loses the last entries, that is a restore (3.4).

### 3.2 Copying between boxes

1. Each box tells the other its `last` for every log it knows. P5's 460 logs made 10 KB, 2 KB compressed. Five boxes started twice a day add about 3,500 logs a year.
2. Each asks for what it lacks: "log X after 1200", oldest entry first, in pages of up to 256 KB. One request per log at a time, from any peer that has it.
3. New entries are sent as they are written.
4. The receiver takes only the next number. Anything else is dropped and asked for again.
5. It begins once the other box has said hello (2-messages-versions, 2.3), and only with one that has the feature `boxes`. The clock in that hello is noted before the first entry is taken. One without `boxes` is asked nothing and sent nothing, and goes on without the log of the others until it is updated. If there are two lines to one box, the questions go over one of them; when that one ends, all is asked again on the other.
6. A disk that is full ends no line. What came is not stored, and is asked for again once a minute while the disk is full, and when a new day begins, as what a box may bring is counted by the day. It is also said and tried again a minute later if the disk fails in another way while nobody waits for an answer.

If it fails here: whole entries that arrived before a cut are kept. A box gives up on silence, never on total time, or a slow link would never finish. After a crash or a drop, copying goes on from `last`.

**[proved]** in 24 random runs with 650 breaks: nothing lost, doubled, changed or out of order, also through a third box that never met the first. All 200 MB took 3.7 s on one machine and 68 s at 5 MB/s with a 50 ms round trip. The real relay was not tested.

**The wait** (not built yet, stage 5). It begins after a start or a wake, and with any new connection once the box has had none to another full box for 60 seconds. An app's connection begins it, since a removed app may be the first to call; a limited member's does not. Turns that are running go on; only after a wake are they paused.

1. The box exchanges only member records (3-security, 2.4). This ends when each full box it knows has done so or been reported away by the relay, **20 seconds at most from the first connection**. If no connection comes within 20 seconds of a start or wake, it goes on alone, and waits when one does come. A box with no other full boxes does not wait. A limited member cannot ask the relay, so it takes the full 20 seconds unless all have come.
2. It then **catches up with every peer it reached during the wait,** not only the first. A peer that falls silent (2-messages-versions, 2.3) no longer counts. For a limited member, caught up means it has been given everything in 3-security, 3.5 by each full box it reached: each says "that is everything" (`give`, 2-messages-versions, 2.4). If it reached none, it goes on with what it has.
3. It checks who owns each session before it writes in one (4-session-life, 2.4). Until then it starts no turn and runs no waiting command.

**Away for months, or new,** is the same flow and takes minutes. No box keeps a list of who has seen what, so an absent one costs nothing.

### 3.3 The app: newest first

**The app's copy is only a cache.** It may be thrown away at any time, and the box is always right.

1. The app connects to an awake full box and gets the **session list**: a line per session that is not settled, or was settled in the last 30 days. It is always sent whole (83 KB, 35 KB compressed in P5), and asked for again after a reconnect, and once a day by an app left open, as nothing tells of a line that has left the list. **The box works out each line, never the app:** when anything in one changes, or a session is new, the box sends the whole new line, and it takes the place of the old one. Quick changes may be joined into one. Lines that change while the list is being sent follow after it, also if it ends in an error, so the later one is always the newer, and one that came before the list is dropped. For the title, place, order, seen and deleted a line also gives the `stamp` in force, if one was ever set, as a change has to name it (2-messages-versions, 2.4). A session that waits with a question also has `asks`: the last sentence of the agent's reply that ends in a question mark, as plain text of at most 200 characters, or `null` if there is none. That is the reply of the last turn that a model answered in, so an order like `/cost` or a compacting after it changes nothing. One that reports to another and is in Needs you has what its report on that turn says: `reportNeeds`, `reportKind`, and `reportStatus` as one line of at most 200 characters. A turn that did no work of the session does not count here, such as one that only compacted, or in which the program answered an order like `/cost` by itself: then it is the report on the turn before. The three come and go together, and no notification has any of them. A deleted session keeps its line for the 7 days of 3.7. A line the app cannot make sense of is left out, the others are shown, and the app says how many are missing. If it had an older line of that session, it goes on showing that one and counts it too. A good line that comes later takes the session off the count, and the app does not ask for the list again.
2. For a session it opens, it gets the newest 50 messages and shows the end. **A page also holds at most 2 MB of entries,** and always one: with long messages it has fewer than 50, and says that there are older ones. Without that a page could be 43 MB, which takes a box most of a second and is more than may wait for one phone. Versions of a value that were replaced are not in a page. With them come the logs that hold this session and the box's `last` in each. The app keeps these numbers as "seen up to". When the app closes the session it says so (`session.leave`), and gets no more of its queue's order and streaming text.
3. **Older:** "the 50 before this one", on scrolling or in the background. An app that is after an old message names it (`until`), and the page goes back to there at once, as far as 2 MB let it.
4. **Newer,** after a break: "everything in this session after what I have seen". If that is more than one page, by either limit, the app drops the session and does step 2 again.
5. The app sends its numbers with 3 and 4. **A box that holds less than the app has seen says "I am behind" and gives nothing.** The app asks another box, or waits.
6. If it is still behind after 10 seconds and no other box helps, the app drops the session and loads it from this box.

**The queue.** Without this, a queued message further back than the page could not be seen, edited or removed.

- With 2 and 4 comes `queue` beside the page: the entry in force of every message that waits or is held, however old, in the order they will run (4-session-life, 3.3). It is there when empty too, and a page of 2 or 4 without it is a bad answer.
- The page itself stays one unbroken stretch. A waiting message inside it is in both, and one outside it only in `queue`, or the next older page would start from the wrong place.
- **The box works out the order, never the app,** which sees only the newest entry of a message and not its first. Whenever the order or the set changes, the box sends the changed entries first and then the topic `queue`: the ids of the whole queue in order, also when it is empty. A change while a page is being answered follows after the last part. The app replaces its list by it. If it lacks the entry of an id, it asks for the page again.

**What goes beside a page.** The chat of a team needs entries that are of other sessions, or of none. They come with each page as `beside`, as exact entries, and are not part of it: what the page holds, its order and "seen up to" stay as they are.

- **The reports that a wake in the page names,** or another item that brought some, each once. One whose session was erased is left out, and the app shows the words of the wake. Not for what a manager has read by itself, as the chat shows nothing of that. If the page begins with a message from Flux or a session, what the queue says of it comes too, as that is written just before it and so is on the page before.
- **Each Stop, "Go on" and "send now" to this session,** from the stretch of time of the page, with its results. So the app can say who stopped a session and who started it again (6-director, 3.3). No other command is in it. With 4 these are the ones that are new since, or have a new result.
- It has room of its own, **512 KB**, so a page of long messages has it as well. If that is not enough, the oldest reports are left out, then the oldest commands, never an entry of the page, and `besideCut` says so.
- **Live it is the same.** Commands and their results come as they are written. The reports go to the app once more right before the wake that names them, as the app may not have been there when they were written.

**What counts late.** An entry can count, or be readable again, only after the app has seen higher numbers of its log: one of a box that became a member since, or one that was damaged. Asking for what is newer would never bring it. So:

- **To an app that is connected the box sends it live.** When a box joins, that is every value in force, and to each app the newest page of each session it has open, as the app uses an entry once however often it comes. If so much changes at once that the box ends the lines of the apps instead, the next point holds for them.
- **An app that comes back loads the session afresh.** Until fluxd ends, the box remembers in which sessions a damaged entry was put right, and which ones apps had open when a box joined, as a newer entry of that box may overtake its older ones and the line break in between. It takes more than 1000 for all of them. Asked for what is newer in one of those, it answers as if there were more than a page (step 4), until it has given the end of that session on this line. Of any other session an app has seen nothing of the log of a box that joined, so what is newer has all of it.

Steps 5 and 6 are **[proved]** to be needed. Without 5 the phone showed 120 of 160 messages and believed it had all. Without 6 a message that no box has any more stayed for ever and blocked older pages. A deleted session is dropped when it leaves the list.

First screen at 200 MB: about 0.2 s on a pretend phone link **[proved; not on a real phone]**. The app keeps the 50 MB opened last.

### 3.4 A box restored from an old backup

Example: A had written up to 1200 in log X. It is restored to a backup in which X ends at 1000.

1. A starts, so what it writes goes to a new log Y, and it never adds to X again.
2. The next peer has X up to 1200. A copies 1001 to 1200 like any other missing entries.

**A start that has nothing to say leaves no log.** Each log begins with a `box.info`. If that says the same as the last one of this box, it waits for the first other entry and goes in right before it. So a fluxd that ends soon after each start, and is started again by the system each time, does not fill the disk: 40 such starts leave what the first left. Nothing is deleted for that, so the log of the first stays. What is new is always written: a turn that was cut off, how an update went, another version or name, other agents or relays, little room. **A known limit:** with a relay address or an offer of its agents that cannot be told to others, each start still writes one, as only trying shows that it cannot. Why a start failed is not in the log, today as before: fluxd says it at the terminal, each time.

**[proved]** in 33 restores, 22 of them with no peer in reach at first. A power cut is the same case (53 simulated).

A **limited member** copies nobody's logs. A full box that sees it lacks entries of its own gives them back to it (2-messages-versions, 2.4).

A log that was mended after its file was damaged (3.5) is the same case too: what is left of X ends at 1000, and A writes to Y. No number is used again, whether or not the lost entries had gone out, and nobody has to tell A what they were.

If nobody holds the lost entries, they are gone. If nobody answers after the restore, A goes on alone and may run a session it had handed over (section 4).

### 3.5 Full disk, damaged file

1. A failed write leaves nothing behind **[proved, on a real full disk]**. Reading still works, also after fluxd was started again there, updated, or told of another member. What there is no room for is worked out in memory, and stored with the first write that works.
2. fluxd ends the agents whose turns it can no longer record, and tells connected apps "disk full on (box)". New turns fail with that reason.
3. It tries again every minute. When a write works, the stopped turns are treated as after a crash (4-session-life, 3.2), and copying goes on from `last`.

Text that could not be stored may be missing from the chat. **Little room is said before anything is refused.** Once less than 1 GB is free for fluxd it says so at the terminal, at each start too, the page of the boxes shows it, and one notification goes out (3-security, 3.8). It is over at 2 GB, so a disk just at the line is not told of again and again. fluxd looks once a minute. Since when it is so stands in `box.info` as `diskLow`, so a restart sends no second one. If that could not be written, fluxd tries again at each look.

**A damaged file.** fluxd checks the log's file at each start. If it is damaged, fluxd puts it aside and never deletes it, says so, and starts a new one with every entry that can still be read. One that is missing between two others is put in as a damaged entry (2.4), so the other boxes are asked for it, and it is counted if it is lost. What was lost at the end of a log comes from the others as after a restore (3.4), and leaves no trace if they lack it. fluxd names what it put aside, with SQLite's side files, at every start until the operator deletes it.

That check does not see everything. If fluxd only finds the damage when it works out the entries again, as after an update, it does the same. If the new file turns out to be damaged as well, the old one stays in its place, and fluxd says so and stops.

**A disk that cannot be read** ("disk I/O error") is not taken for a damaged file, as that may pass, such as when a drive went away. Nothing is put aside: fluxd says so and stops.

### 3.6 Clocks

`time` is shown as written. On connecting, boxes compare clocks. Each box remembers the difference (one of less than a second from before is ignored, as a hello takes a moment) and corrects by it every time that another box wrote: end times, `out until`, snoozes, the 7 days. A time from a box it has never met is taken as written. Order and winners come from `term` and `stamp`.

A fast clock pulls every box's `stamp` ahead, which only makes a change by a box that is offline at the time more likely to lose.

### 3.7 Deleting and clean-up

**Deleting a session** writes `session.deleted`. Every box hides the session at once, and "Recently deleted" lists it for 7 days with "Bring back", which writes the opposite value. The owner stops the agent and holds the queue, and bringing it back does not start it. After 7 days each box, a limited member too, turns the session's entries into holes, so that their text is in no file of the log any more, and deletes its details, its attachments, a manager's notes **and the agent's history, also from before a clear (4-session-life, 3.10, says how each is found), on every box that has a copy**. A box that was off does so when it next runs, and again whenever more arrives. Its worktree is handled as in 4-session-life, 2.3.

- **The log goes last.** Once an hour the box looks for sessions that are due, and erases those that were due at the look before too, one after the other, so that a clock that is wrong for a while deletes nothing: it ends what is left of the agent, removes the worktree if that may go, takes its words out of the search index, deletes the details and the histories, and then the entries. The entries alone say what else there is, so a fluxd that is killed in between begins again with that session.
- **Whether it was brought back is looked at again before each part,** as that can come from another box at any time. From then on nothing more of it is deleted.
- **What cannot be deleted now is tried again an hour later,** such as a history on a disk that is not there, and the operator is told. The same goes for a session in which something still goes on, such as an agent that does not end, but the operator is told only if that is so an hour later too. A search index that the words cannot be taken out of goes as a whole and is made anew, so it holds nothing up unless its file cannot be deleted either. Until then its entries stay as well. A worktree that has to stay holds nothing up. It is looked at once, and left to the page of the box.
- **Only a history that the log names for this session is deleted,** never one found by a search: the one by the session's own id, and those that notes and the state give. Only a box that has owned the session does so, and never for an id that another session of that box goes by, so a limited member cannot have the history of somebody else's session deleted. It works without the agent's program. With a history goes what Claude Code keeps under the same id elsewhere in its folder: the earlier copies of files it edited, what it set for its shells, its task lists, files that came with messages, its debug log, and histories that Claude Code put aside whole. What sessions share there stays, such as the list of all prompts typed in a terminal and the snapshots of shells. A link in place of one of these folders is followed, as for the histories. What Claude Code keeps in the temp folder of the system, such as its scratchpad and images, is not deleted: it stays until the computer clears that folder.
- **An attachment goes** at the next look for old ones, every six hours, if no other session has it. **What the agent gave the person stays** in the shared files folder (2.1): it is the person's, and other sessions may use it.

- `turn.ended` stays. It has an account and its usage but no words, so a month's spending still adds up. `session.deleted` stays too.
- **The commands go as well:** those to the session, one that takes it over, the one that opened it, and the results that are here by then, since messages and titles stand in them. No command may be started after 7 days (2-messages-versions, 2.5), so none that came before the deletion is still open, and one that comes after it is refused (2-messages-versions, 3.2). A result that arrives when its command is already gone stays: in 3.0 no result has words in it. A box that had it before it erased the command has a hole there, so two boxes may differ in such a result for good. That shows nowhere, unless the result is all that is left of its log: how the logs of a box begin tells which is the older one, and by that whether what an old owner still wrote counts. So a box writes `box.info` first in every log, which no erasing of a session takes away. Only the result that names the session a command opened stays. It has no words, and a second copy of that command, accepted by another box, is known by it.
- A box away for months reads `session.deleted` while catching up, before it shows anything.
- The Director's session cannot be deleted until another is chosen.
- The 7 days are fixed, not a setting: they only have to be long enough to notice a mistake, and boxes that disagreed on them would erase at different times.

**Details** are deleted by their box, which looks every six hours, 90 days after the session was settled, by hand or by itself. "Keep tool details" sets another number of days, or for ever, since they take most of the disk. It says how long the box keeps them. The app says of those that are gone that they "are no longer kept, or never were", as the box does not tell it which. With "settle after" off, only sessions settled by hand lose theirs. Deleting needs some room itself, one more reason to keep no new ones while less than 256 MB is free (2.1). If something else has filled the disk to the end, nothing is deleted until there is room again. They go in small steps, so that fluxd does its other work in between.

**Nothing else is cleaned up in 3.0.** Values that lost and the commands of other sessions are small, and V2's rate gives some hundreds of MB a year. Every 3.x box understands holes, so a later release can clean up more without a break.

### 3.8 Joining and removal

**Joining.** Only a box with no other boxes can join. It takes over the network's member list in place of its own, and keeps its sessions. Its shared values start afresh: of its old logs only its sessions' entries go with it, and the rest become holes before it sends anything. So the network's settings, account names, spending limits and notifications stand. Once caught up, it adds an `account` entry for any account the network does not have.

**Removal** changes no log.

1. A box that knows of the removal takes nothing more from that member directly. Nobody dials it, and its only answer is that it was removed.
2. **All it had given to any other full box stays, counts, and is still copied between the others.** So a new box that is still copying loses nothing, and last lines that only a sleeping box has arrive later.
3. A command in a removed box's log, or sent by a removed app, is not started any more, and a report in it wakes nobody. The app sends the operator's own commands again through another box.
4. The box's sessions show "on a removed box". They can be read. Those opened on a full box can be taken over (4-session-life, 3.7).

**Coming back.** The machine joins with a new key and a new id. If it was a full member of this network before, it keeps its log and values, so work done alone since the removal is shared again. It remembers its old id. **When it takes over a session of that id, it uses its own history and worktree,** so nothing is lost (4-session-life, 3.7). After a theft, or to come back as Limited, it must start empty: `fluxd join --fresh` puts the old data folder aside, and then those sessions are taken over like any others.

## 4. Known limits

| Limit                                                                                                                                                 | How likely                                                                                | Effect                                                                                                                                                              | Why not fixed                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A box that finds nobody in 20 seconds goes on alone. If it was restored, or was taken over from, it may run a session another box owns                | Rare                                                                                      | Two agents on one session until they meet. Both sides' entries are kept, one owner wins                                                                             | The cure is a box that does nothing when offline                                                                                                        |
| A virtual machine put back **with its memory** goes on in the same log                                                                                | Very rare                                                                                 | Two different entries with one number; boxes may differ                                                                                                             | Restart fluxd after such a rollback                                                                                                                     |
| Two machines running as one box (a copy started while the original lives)                                                                             | Very rare                                                                                 | Both run the same sessions. The relay refuses the second one, and fluxd says "another machine may be running as this box"                                           | Remove the box and add it again                                                                                                                         |
| An app is away while a damaged entry is put right, and until fluxd has started again                                                                  | Very rare                                                                                 | It lacks that entry until it drops the session, as when the chat is closed                                                                                          | The box would have to keep on disk what it put right                                                                                                    |
| Two boxes change one setting while apart, and a clock is wrong                                                                                        | Rare                                                                                      | The older change wins; visible, one tap to fix                                                                                                                      | Needs a merge screen                                                                                                                                    |
| "Bring back" is tapped through a box that is cut off from the others, and they meet after the 7 days                                                  | Very rare                                                                                 | Only boxes that had not erased the session still have it                                                                                                            | Waiting for every box would keep deleted text for months                                                                                                |
| Only one box ever held an entry, and it dies                                                                                                          | Real for a box that worked offline                                                        | Lost, as on any one machine                                                                                                                                         | A copy needs a second box awake                                                                                                                         |
| What a removed box gave to a box that had not heard of the removal still counts and spreads: settings, deletions, taking over sessions, text in chats | Low                                                                                       | At worst every box stops its agents. The app lists all of it but the text, each with a way back (3-security, 3.3)                                                   | Nothing tells the thief's entries from the operator's                                                                                                   |
| A box whose clock was far ahead has lifted everyone's `stamp` for good (3.6)                                                                          | Very rare                                                                                 | Changes made by a box while offline nearly always lose                                                                                                              | Any cure would have to be in 3.0, and none is small                                                                                                     |
| After a box has rejoined with a new id, the details of its old turns are asked of its old id, which is removed                                        | Rare                                                                                      | The app says they are not available, though the box has them                                                                                                        | Details only (2.1); the messages themselves are there                                                                                                   |
| A restored box repeats a command whose result is only on a box out of reach                                                                           | Very rare                                                                                 | A message may be given twice                                                                                                                                        | The end time keeps the window short                                                                                                                     |
| A damaged disk flips a bit inside a message, and it still reads as an entry                                                                           | Very rare                                                                                 | One box shows a wrong letter                                                                                                                                        | A checksum for each entry; the other boxes have it right                                                                                                |
| A damaged disk spoils an entry of which no other box has a good copy                                                                                  | Very rare                                                                                 | It is lost, and counted. Words of a deleted session may stay in it until every box was asked                                                                        | As on any one machine. A full box that never comes back has to be removed                                                                               |
| A damaged disk spoils an entry on a limited member                                                                                                    | Very rare                                                                                 | It stays damaged there, and that log is passed on only up to it                                                                                                     | It cannot ask for entries (3-security, 3.5); the full boxes have them                                                                                   |
| A damaged disk spoils a page by which SQLite finds many others                                                                                        | Very rare                                                                                 | All entries under it are lost to Flux unless another box has them, most of the log at worst. The file put aside has them, and keeps words of sessions deleted later | A box alone needs a backup. The operator may delete that file                                                                                           |
| A disk has a place that it can never read again                                                                                                       | Rare                                                                                      | fluxd does not start on that box, and says that the disk could not be read                                                                                          | It cannot be told from a drive that went away, and a good log must not be put aside for that                                                            |
| A damaged disk spoils an index of the log, or a number in what is worked out from it, and the file is otherwise whole                                 | Very rare                                                                                 | What needs it fails on this box, copying too at worst, until the next update of fluxd, which puts it right                                                          | SQLite's quick check does not see it, and a start goes over all entries only after an update                                                            |
| An old copy of the log, put back or brought by a new box, still has an entry that has become a hole elsewhere                                         | Very rare                                                                                 | That box shows this entry, such as an older value of a setting, and the others do not                                                                               | A hole counts as held, so nobody asks for it; writing the value again puts it right                                                                     |
| Storing a tool call of the largest size can hold up fluxd                                                                                             | Now and then, with such calls only                                                        | Everything on that box waits, for up to about half a second                                                                                                         | Usual calls are far smaller, and take about a millisecond. SQLite then empties the side file of the details, which a thread of its own would have to do |
| A tool call that a subagent in the background begins between two turns is not in any list                                                             | Rare; no recording of a real agent has it                                                 | It is not counted either, and what it did cannot be opened later                                                                                                    | It belongs to no turn, and lists are by turn                                                                                                            |
| An older box does not look at the turn when it is asked for the text of a tool call                                                                   | Until it is updated, and only if an id comes twice; no recording of a real agent has that | It gives the newest call with that id, which may be one of another session                                                                                          | The app cannot tell. Updating the box cures it                                                                                                          |
| A damaged file of details that was put aside still has the details of sessions deleted later                                                          | Very rare                                                                                 | Their words stay on that disk until the file is deleted                                                                                                             | fluxd names the file and says that it can be deleted; it is only lost details                                                                           |

## 5. Left out on purpose

- One long log per box. Plain numbers fail after a restore, silently and for good **[proved]**.
- Copying values first, or newest first, between boxes. A box can only be behind a peer that is awake, and the phone can use that peer.
- Voting, a leader, a main box.
- Hash chains, or a signature on each entry. A full member can already command every box.
- A list of the last entry that counts from a removed box. It lost honest work, and only guarded a case in which the thief has won already (3-security, 4).
- Encrypting the database. The disk's own encryption does that (agreed 28 December).

## 6. Open questions for the operator

None.
