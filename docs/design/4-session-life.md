# 4. Session life

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[proved]** tested (P1, P2, P6 to P10, P13, P15: a stand-in for Anthropic's server, plus a few real turns), **[docs]** read in Anthropic's documentation, **[V2]** read in V2's code or records, **[assumed]** none of these.

## 1. What this settles

1. Only the owner runs a session or writes its state. Each step is written down before it is done, so after a crash there is one next action.
2. A steer goes to the agent at once. Queued messages stay in fluxd until their turn.
3. Ownership is a numbered record. The highest wins, so on record there is exactly one owner.
4. Settled and snoozed are worked out from facts by whoever is looking.
5. A changed setting reaches every running session on every box by itself.
6. This document describes Claude. What another agent cannot do is hidden: without steering a steer waits in the queue, without compacting there is no "Compact at".

## 2. Records and states

### 2.1 Entries (which kinds are values, and "newest wins" are in 1-log)

| Kind                         | Written by                            | Body                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session.created`            | the box it is opened on               | agent, repo (named as below) or none, reports-to, title, first message (never without one). This and every later message has text or at least one attachment; an attachment's `mime` may be empty or missing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `session.owner`              | giver or taker (2.4)                  | box, how (`handed`, `taken`), position                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `session.state`              | owner                                 | run (2.2), `since` (when `run` was entered, so also since when `why` holds), `why`, doing, `afterTurn`, the latest turn (id, opened by a message, "carry on" or the agent; when and how it ended), context size now and after the last compaction, folder, repo, branch, its pull requests with the state last seen and which it still waits for, `background`, a model or effort if chosen for this session, else `null`, `answered`, the model that gave the last answer by its full name and in which turn, `{turn, model}`, else `null` (3.8), and `foundSignIns`, the list of what was found and waits for the person's answer, else `null`: at most 20, each `{id, name, place, from, carriesSignIn, address}` (5-accounts, 3.6) |
| `queue`, one per message     | owner                                 | from (operator, a session, Flux), mode (`steer`, `queue`), status (`waiting`, `held`, `given`, `removed`), the turn it was given in, ids of reports in it (6-director). Text only until `given`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `msg.user`, `msg.agent`      | owner                                 | the chat. `msg.user` is written in one go with `given`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `turn.ended`                 | owner                                 | turn, how, ids of the messages the agent had read (3.2) or may have (3.7), account, number of tools used and of files changed (`tools`, `files`; missing means not known, and the app shows nothing, not 0), fast mode if at least one answer was fast, `usage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `choices`, one per turn      | owner                                 | the turn, and 1 to 20 options of up to 200 characters: an option card, from `flux_choices`. A later set in the same turn replaces the earlier one. The operator's answer is a message like any other, and the app drops the buttons once a later message is there                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `note`                       | owner, or a box that lost the session | a row from Flux, such as "moved"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `session.mark`, one per mark | any full box                          | title, place, order, seen (2.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

**`why`** says why a session is in Needs you or Waiting for account (2.2), as a short code: `question`, `failed`, `cut`, `worktree_failed`, `held`, `away`, `context_full`, `sign_in` (something found waits for an answer), `other_account` (the folder is signed in to another account), `no_answer` (`claude auth status` gave none), `service`, `no_account`, `no_agent` (nothing on its box can run its agent; the messages wait, and run once fluxd starts with one that can) or `unusable_agent` (the agent on its box does not start or lacks something Flux needs, and a note says what; it is looked at again every few minutes). A later 3.x may add codes. A reader that meets one it does not know shows the state without the reason.

**`background`** lists what the agent left running after its turn: for each command or subagent an id, a title, since when, and `sort`: `command` or `agent`, missing if the agent does not say which it is. The stop button names the id (3.4).

`doing` is the step in progress: `none`, `turn`, `compact`, `stop`, `worktree`, `move` or `take`. `afterTurn` holds what waits for the turn to end: a move, a worktree, or both. New values of `doing` need gate 2 (2-messages-versions, 2.6). The owner watches the pull requests the session waits for. A new owner compares them with the state last seen, and wakes the session if something changed.

**A pull request** belongs to a session once its agent has opened it. Claude says so by itself, with the address, and only GitHub counts (`github.com/team/web#12`) **[proved]**. It says the same after it wrote to one, changed, merged or closed it, and that adds none: it may be somebody else's. A session keeps 50: over that the oldest go, those first that are not open any more. Beside its state (`open`, `merged`, `closed`), its last commit and whether the session waits for it, each has what was last seen: `title`, `checks` (`running`, `passed`, `failed`, `unknown` if the sign-in may not read that, or `null` if nothing tests it), `review` (`required`, `approved`, `changes` or `null`) and `trouble`, why the owner cannot look at it now. Until the first look these are missing. `trouble` leaves the rest as it was: `no_program` (the box has no `gh`), `signed_out`, `refused` (gone, or not for this sign-in, which GitHub does not tell apart) and `no_answer`, else `null`. `troubleSince` says since when, so that an app can show how old the rest is.

**How they are watched.** The owner asks through the person's own `gh`, whose sign-in Flux never reads: once a minute, one question for the open ones of all its sessions, at most 25 at a time **[V2]**. Those of deleted sessions and of sessions settled by hand are left out. Only what is new is written, so a restart tells nothing twice. If it goes wrong, the next look comes after 2 minutes, then 4, up to 30 **[V2]**; after at most 5 if `gh` is missing or signed out, as somebody may be putting that right; and after at least 15 if GitHub says that it was asked too much **[V2]**. The budget there is the person's own: with fewer than 200 questions left for the hour, Flux waits for the next one **[V2]**. One that is refused is asked for every half hour. `no_answer` is written after five failures in a row, about half an hour; the others at once.

**In every value of 4 to 6** a field that no longer applies is written as `null`, never left out, because leaving it out means "I do not know it" (2-messages-versions, 2.1). Examples are the folder of a removed worktree, `afterTurn` with nothing waiting, and no next account.

`turn.ended.how`: `finished`, `stopped` (by a person or manager), `failed` (the agent gave an error), `cut` (the process, fluxd or the box went down), `out` (the account ran out, or the service cannot be reached).

**A repo is named by its remote address,** or by box and folder if it has none. The remote is `origin`, or the only one if there is no `origin`; one that is just a path on the box counts as none. An ssh alias is first replaced by the host it stands for (`ssh -G`). The name is host and path only, compared without regard to capitals: `example.com/team/web`. Scheme, port, user name, password, token, anything after `?` and a final `.git` or `/` are taken off before it is written. So ssh and https addresses of one repo match, and no secret gets into the log. A box that lacks the repo clones it from that name, over https and then ssh, with its own access. `flux_open` and a move carry the name. Each of the two forms may carry the other's fields as `null`, and whoever changes the form writes them so. A repo named in both forms at once is refused.

**`usage`** has one line per model used in the turn, with the model as its `name`: fresh input, cache read, cache write 5m, cache write 1h, output, web searches, the agent's own cost, and whether that cost was a guess (5-accounts, 3.5). What an agent does not give is left out, never 0, so the record fits Pi too. `turn.ended` is an entry and not a value: nothing replaces it, so the rule on `null` does not touch it. A field can be added later, as unknown ones are ignored, but counts that were merged can never be split again.

### 2.2 Run state

| State               | Entered when                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working             | A turn starts, whoever opened it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Waiting for account | A turn ended `out`, or one is due, and no account is usable (5-accounts, 2). Or its own turn ended `out` for the service, and it tries again (5-accounts, 3.4). The app says which                                                                                                                                                                                                                                                                                                                               |
| Needs you           | A turn ended `failed`, with a question, or `cut` when it was itself a "carry on"; a worktree failed; messages are held after a takeover or an absence (3.2); its context is full (3.9); a sign-in was found that nobody has answered for, or the account's folder is signed in to another account, or `claude auth status` gives no answer (5-accounts, 3.6); the service has failed it for 2 hours (not built yet), or 3 turns in a row that may cost money (5-accounts, 3.4); work was cut by an absence (3.2) |
| Finished            | Anything else                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

"With a question": the report says so (6-director). A session with no manager has no report; there it is an option card, or a reply that ends in a question mark. For a managed session, Needs you means its manager.

### 2.3 Place in the inbox

Two marks work while the owner sleeps: `place` (normal, settled, or snoozed until a time, the turn it was set at, and `at`, the time it was set, filled in by the box that writes the entry, by its own clock, never taken from an app) and `seen` (the last turn whose result the operator has had on screen). First match wins:

1. Working, Waiting for account or Moving: shown as that.
2. Snoozed, the time has not come, and it has not entered Needs you since (in Needs you, with `since` later than the mark's `at`): Snoozed.
3. Settled by hand, no turn has started since, and it has not entered Needs you since (as in 2): Settled. Settling one that already asks something works.
4. Quiet for the "settle after" time (default 3 days; it can be off), and not in the next paragraph: Settled.
5. Otherwise Needs you or Finished.

**Never settles by itself:** the Director, Leads and Builders; a session in Needs you; one with an unseen result, a message in its queue, or background work.

The Director cannot be settled or snoozed. Settling by hand takes effect once no turn runs and none needs anyone; the owner then stops the agent and what it started, and stops watching its pull requests. A new message reopens it.

Worktrees stay until the operator presses "Remove worktree". But settling by hand, or a manager's `close`, removes one if all the session's pull requests are merged, at least one, and nothing would be lost **[V2]**. The setting "Remove merged worktrees" turns that off, and then only the button, or erasing a deleted session, removes one. Removing is refused while a turn runs, or while work is not committed and pushed or merged; it names the ignored files that go too. "Merged" means the pull request says so and its last commit is the worktree's, so a squash merge counts. Removing writes the folder in the state as `null` and keeps repo and branch; a folder that is missing counts as cleared. The next message makes the worktree again (3.5 from step 2), from the default branch, saying so, if the remote no longer has its branch. The box's page lists, with the same button, worktrees left by sessions that moved away, were taken over or were deleted. When a deleted session is erased (1-log, 3.7) its worktree goes too, unless that would be refused.

### 2.4 Who owns a session, and which entries count

`session.created` is term 1. After that the owner is the box in the winning `session.owner` entry (1-log, 2.3).

**Writers:** only the owner writes `handed`, as its last act for the session. Only a full box writes `taken`, for itself. Readers do not check this, except that nothing from a limited member counts (3-security, 3.5).

**Readers:** an entry that only an owner may write (`session.state`, `queue`, `msg.*`, `turn.ended`, `choices`, `visual`, `report`, `notes`) counts if the owner of its term wrote it and it is not **late**. Late means written by the old owner after `position`, which names a log and a number in it. Any log the old owner opened after that one is late as a whole. For spending every `turn.ended` counts (5-accounts, 3.5). The chat shows entries that do not count under "written on the old box after it was taken over".

A box checks that it is the owner after every start of fluxd, and before each turn, message given and move step.

## 3. Flows

**Write the intent, do it, write the result.** Entries that belong together are written in one go. The owner runs one session's steps one at a time.

### 3.1 Opening

The box writes `session.created`, `session.state` and the command's result in one go. With a repo: 3.5 from step 2. Without one the agent starts in the folder that holds the repos, which is chosen on each box. Then a turn.

- **The folder that holds the repos** is the home folder, or what `FLUXD_REPOS` says. The repos in it are those up to four levels down. Hidden folders are passed over, and in the home of a Mac also those that it asks the person about, such as Documents.
- **A repo the box lacks** is cloned into that folder: under a hidden name first, so that half a clone is never taken for a repo, and under its own once it is whole. Half a clone that a killed fluxd left goes at the next start. Two sessions that want it at once share one clone.
- **Until the worktree is there** the state has `doing: worktree` and no folder, and no agent starts. If it fails, `why` is `worktree_failed` and a note has the reason, in Flux's own words: what git says can hold a password. "Try again", a new message or a restart begins again. It never starts without its worktree. A session that asked for one part-way has a folder to go back to, so there a message does something else (3.5).
- **A named branch** that is checked out somewhere on the box, has commits there that the remote lacks, or follows another one, is left alone. So is one whose name differs from another only in capitals, as many disks take the two for one. The worktree then gets a branch with a few letters more in its name, from what the remote has, and the note says so.
- **Submodules** are not fetched, as each may come from any server that the repo names. The note says so if the repo has any.
- **Hooks of the repo do not run** while it is cloned and its worktree is made.

### 3.2 A turn

1. Look at which sign-in Claude would use (5-accounts, 3.6). If the person must be asked, nothing is sent and the message stays in the queue. Then compact if the size asks for it (3.9). Then write in one go: the message as `given`, its `msg.user`, and Working with `doing: turn`.
2. Start the agent if it is not running or must take up a setting (3.8). Hand over the message, under Flux's message id.
3. Text streams live. Finished pieces are written as `msg.agent`.
4. The agent's result closes the turn and names the messages it answered **[proved]**. Write `turn.ended` and the new state.
   **Every `turn.ended`, however the turn ended, names all messages the agent had read.** Where no result says so, its history does. A message named there is **settled**.
5. Do waiting commands, then the first that applies: a move in `afterTurn`; a worktree in `afterTurn`; a carry on; nothing, if the running agent still holds an unread steer, because it opens a turn with it by itself **[proved]**; the first queued message that is not held.

A turn the agent opens itself, when background work ends or a steer came late, is written as Working with `doing: turn` when it opens. An idle agent may be stopped to save memory; one with background work is not idle.

**A message with files** is given only once the box has all of them whole:

- Until then it keeps its place, and what was said after it waits too, as it may be about that file. Only a "carry on" goes before it, and one is written as if this message were not there (5-accounts, 3.4). This holds for a first message, a queued one and a steer alike.
- If nothing more of its files comes for 10 minutes, a `note` says so once, and what is behind it goes ahead. The message still goes as soon as its files are here. A file that is on the disk and cannot be read counts as not here. The person can also take the file out by an edit, or remove the message.
- The agent is told the name, the size and the path of each file. The name is quoted, as somebody typed it, and the path is in Flux's own data folder, never in the repo.
- Pictures that the agent takes are also shown to it. To Claude Code those are PNG, JPEG, GIF and WebP **[docs]**, whole, with at most 3000 pixels a side, 3.75 MB each and 10 MB in one message. These are Flux's limits: the API takes 8000 pixels, but about 3000 once a request has more than 20 pictures, and the whole history counts **[docs]**. What a picture is goes by its content, never by its name or `mime`. Any other picture is only a file, and a `note` says which and why. A picture that the API refuses would spoil the session, as it is sent again with every later message.

**Whenever fluxd ends an agent process, for any reason, or finds it gone,** the owner looks at each `given` message that is not settled. If the agent's history lacks it, it goes back to the front of the queue (held, after a Stop), to be given again with the same id and its text from `msg.user` **[proved: answered once]**. If the history has it, its turn is written as `cut`, or `stopped` after a Stop. This comes before any next step.

**This look at the history is the only guard against running a message twice.** One that the history already has, given again first after a restart, runs a second time **[proved, 19 of 19]**. So fluxd reads the history only once the process is gone, and never relies on Claude to skip a repeat.

**The agent's own history can be gone:** Claude deletes it after 30 days unless told otherwise **[docs]**. fluxd passes `cleanupPeriodDays` as 36,500 at every start; the least is 1, and 0 is not allowed **[docs]**. That is obeyed, and beats a repo's value **[proved]**. But a Claude started by hand without it deletes Flux's histories too, through the linked folders (5-accounts, 2) **[proved]**. It goes by the file's date, not by what is inside **[proved]**. **So fluxd renews the date of the histories it owns, at its start and every few hours:** the main file and every file under the side folder of the same name, which holds subagents and large tool results. With only the main file renewed, the large results were deleted; with both, all was kept **[proved]**. The dates of the folders do not matter **[proved]**. fluxd writes nothing inside the files. The job itself is not built yet. Before each start fluxd checks that the history is there, if a turn has ended in it. It looks for the id in every project folder, as the file stays in the folder of the old place when a session gains a worktree **[proved]**. **If it is missing, the session starts a new agent with the chat in front, as in 3.7 step 5, and unsettled messages count as unsure,** not as unread.

**After a crash or restart** the owner first ends whatever the session had started, even if the agent is gone, because its shell commands live on **[proved]**. They are found by the session marker in their environment **[V2]**. Then the rule above, and the first row that fits:

| Found                                                                     | Next action                                                                   |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| The state's term is lower than the owner's                                | This box has just become the owner: 3.6 step 6 (handed) or 3.7 step 3 (taken) |
| `doing: take`                                                             | 3.7 step 4                                                                    |
| `doing: stop`                                                             | Write `turn.ended: stopped`, hold the queue                                   |
| `doing: compact`                                                          | Step 5. It compacts again if the size still asks for it                       |
| `doing: worktree`                                                         | 3.5 from step 2                                                               |
| `doing: move`                                                             | The move failed. Carry on if it had stopped a turn                            |
| `doing: turn`, and the history lacks the message that opened it           | Step 5. That message is in front                                              |
| `doing: turn` otherwise, or the history has a message that is not settled | Write that turn as `cut`, then carry on                                       |
| None of these                                                             | Step 5                                                                        |

"The history has it" means the id is a user row's `uuid`, **or** is in a user row's `mergedSendUuids` (messages that opened one turn together), **or** is the `source_uuid` of a `queued_command` row (a steer read inside a turn) **[proved]**. A `queue-operation` row does not count.

**After a long time away.** fluxd notes the time every minute. After a start or a wake it writes no new note until this rule has been applied. It is applied after the wait (1-log, 3.2), with the setting as it is by then, and only in sessions the box still owns:

| "After a long time away"     | At a start or a wake                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| Ask after 24 hours (default) | It asks if the last note is over 24 hours old. Otherwise it carries on                               |
| Always carry on              | It never asks                                                                                        |
| Always ask                   | It asks however short the absence was, also after a crash of fluxd. **Not after an update of fluxd** |

**An update does not ask,** because fluxd waits for running turns before it restarts (2-messages-versions, 3.4). No work was cut, and asking would stop every session with a queue at each release. Before that restart fluxd leaves a mark on the box; the next start removes it, and it counts only if the last note is under 10 minutes old. With no mark, it asks.

**"Always carry on" skips only the question.** The wait, the ownership check, the end time of each command and the rule on a cut "carry on" all stand.

**When it asks,** nothing carries on by itself: a paused or open turn is written as `cut`, and what was already in the queue is held. A session with work due goes to Needs you: "(Box) was away since (time). Go on?" One tap carries on and releases the queue. Messages sent since then run as usual.

**Carry on** is one message from Flux: what stopped, which background work was lost, that an unfinished command may or may not have taken effect, then continue. A cut "carry on" goes to Needs you, so a crash loop costs two turns.

### 3.3 Steer and queue

**What a normal send does** is a setting: steer (default) or queue. A long press does the other. The app reads it and sends the message as one or the other, so no box needs it. It is for the operator's sends only; managers' orders have their own rule (6-director, 3.2).

1. **Queue:** fluxd keeps it until step 5 of 3.2. It can be edited, removed or sent now, which makes it a steer. An edit carries the whole message as it is to be, its attachments too; for what it lacks the owner writes `null`, so nothing of the old text stays. One per turn, in order, after any steer. The order is that of each message's first entry, so a change does not move it.
2. **Steer, no turn running:** it goes first and starts a turn.
3. **Steer, turn running:** write it as `given`, hand it over with priority `next`. The agent reads it when its running tool ends, in the same turn. If it is only writing text, usually in a turn of its own after that **[proved]**. `given` says that the agent has it, not that it read it: the turn that read it names it in its `turn.ended`. Several go in their order, and all that wait when a turn starts go into that turn.
4. **The turn ends at that moment:** it lands in that turn or opens the next. In 600 tries every message was answered exactly once **[proved]**.
5. **An edit after it was given** is refused, and so are a removal and "send now". One that comes back unread (3.2, 3.4) can be edited again. Given again it has a second `msg.user` with the same id, and the chat shows only the last.
6. **A steer waits all the same**, and goes before all that is queued:
   - between two turns, while the agent still holds one that it is about to open a turn with. It goes into that turn;
   - behind a "carry on" from Flux, or behind a steer that this process dropped before and takes no more. Those start a turn;
   - for its files, or behind a message that waits for its files (3.2);
   - once somebody else is to pay than who pays for the running turn (3.8), or during a Stop (3.4);
   - with an agent that reads nothing during a turn.

### 3.4 Stop

1. Stop names the turn it was pressed for. If that is over: "already finished".
2. Write `doing: stop`. Cancel each unread steer in the agent by its id, then send a plain interrupt **[proved]**. A cancel that does not answer yes proves nothing: that steer's state follows the usual rule (3.2). **Never have the agent drop everything it has queued:** that also loses a waiting notice that a background command ended **[proved]**.
3. When its result comes, or after 10 seconds by ending the process (5-accounts, 3.5), write `turn.ended: stopped`.
4. Unread steers go back to the front (3.2). An unread "carry on" from Flux is taken out instead (5-accounts, 3.4). The whole queue is held until the operator or its manager writes, or taps "send now".

The running command and subagents end. **Background commands keep running [proved]**; the app lists them, each with a stop button (`stop_task` **[proved]**). Until the queue is released, a turn the agent opens by itself is interrupted at once **[proved]**. Several can come in a row, one per command that ended. Each is written as `stopped`, though the agent reports an error, and the agent reads the kept notices with the next message **[proved]**. Not proved: a real model, and a notice that lands between the cancel and the interrupt.

### 3.5 Gaining a worktree part-way

A session has at most one. The agent asks with a Flux tool, `flux_worktree` (repo, optional branch), without permission. Of an address only the name of the repo is kept (2.1), as there can be a password in it.

1. The tool refuses while background work runs, naming it. It also refuses a second worktree, there or on its way, a name it cannot read, and a call by a subagent, as the whole session goes there. Then it asks the remote, 10 seconds at most, whether it has that repo and that branch. To find the repo on the box comes before that and has a limit of its own. If not, or if it does not answer, the tool refuses and says what to do instead: leave the branch out to get a new one, or check the repo. Nothing is fetched or written for that. Otherwise write `afterTurn: worktree` and answer "end your turn, you will continue there".
2. After the turn, write `doing: worktree` and end the agent (3.2, unread steers). Fetch from the remote, 60 seconds at most. Start from the branch as the remote has it, or its default branch, never from the local one.
3. Make the worktree in a folder named after the session and term, on a new branch or the one named.
4. Write in one go: folder, repo, branch, a note, and one message from Flux: "you are now in this folder and branch, carry on". What else Flux had to tell the agent goes into the same message.
5. Start the agent there with its history. That message opens the turn, the steers that wait go with it, and what is queued comes after it.

**What comes between the tool's answer and the end of the turn:**

- **A steer the agent has not read** when its turn ends would make it open a turn in the old folder by itself. So it is ended at once, and the steer goes to it in the new one.
- **A Stop, a question at the end of the turn, or a turn that failed:** nothing is made until the person writes. Then the worktree comes first, and the message goes to the agent there. After a Stop or a failed turn Flux does not tell it to carry on, only where it is and to go by what the person says.
- **The service failed:** the worktree waits for the same 5 minutes as the turn (5-accounts, 3.4).
- **The session is deleted:** nothing is made, unless it is brought back and used.
- **Background work that it began after it asked** ends with it. The agent and the person are told. If it ends by itself before that, as after a question, the turn that the agent opens for it is stopped at once, as after a Stop: nothing more is done in the old folder.

If it fails here:

- **The fetch, though the remote had it in step 1:** no worktree. The session goes to Needs you with the reason and "Try again", and nothing goes on by itself. Old code is never used. A repo with no remote uses its default branch, and the note says so.
- **"Try again",** or a restart with something in the queue, tries again. A restart never drops the request.
- **A new message from the person** drops it, so that a session with a folder is never stuck. The agent goes on in its old folder. One message from Flux says so, together with what else Flux had to tell it: the worktree could not be made, it is still where it was, and it may ask again. That message opens the turn, and the first message that waits goes with it. A note tells the person the same. If the files of the new message are not here yet (3.2), Flux's message goes alone, and tells the agent to wait for the person, unless other work of Flux's goes on with it.
- **A crash in 2 or 3:** remove the folder, begin at step 2.

The repo's own files and rules are then in force, but the recorded system prompt still names the old folder **[proved]**. So anything that can change goes in a message.

### 3.6 Moving to another box

Between two awake full boxes. "Now" stops the turn first and carries it on at the far end. "Move everything" is one such move per session.

| Step | A (owner)                                                                                                                     | B (new box)                                                                                                                                                                                 | Owner |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1    | Goes on working                                                                                                               | Checks agent, account and disk. Clones the repo if missing                                                                                                                                  | A     |
| 2    | Writes `afterTurn: move`, and `doing: move` once no turn runs. New messages join the queue                                    |                                                                                                                                                                                             | A     |
| 3    | Ends the agent (3.2, unread steers). Packs commits the remote lacks, uncommitted and untracked files, and the agent's history |                                                                                                                                                                                             | A     |
| 4    |                                                                                                                               | Unpacks into a new worktree, replaces any older history, flushes to disk. Answers "ready"                                                                                                   | A     |
| 5    | **Writes `session.owner` (handed, term + 1, B).** Never acts for the session again                                            |                                                                                                                                                                                             | **B** |
| 6    |                                                                                                                               | Once it has caught up with A's log up to that entry, writes its own state. Carries on only if the move stopped a turn or something is due. The new folder goes in front of the next message | B     |
| 7    | Sees B's state. Drops the pack, lets go of the branch                                                                         |                                                                                                                                                                                             | B     |

If it fails here:

- **1 to 4** (B refuses, a crash, 10 minutes without progress): A writes `doing: none` and a note, and goes on. B drops its copy.
- **A crashes at 5:** if the entry is on disk B is the owner, if not the move failed.
- **The network drops after 5:** nobody runs it. It shows "Moving to B" and starts when the entry reaches B from any box.
- **B never comes back:** the operator takes it over on A, which uses its own copy.

The operator is told what does not move: running processes, local databases, ignored files such as `.env`, tool details. Refused: a repo with no remote, or a pack over 1 GB (naming the biggest files).

### 3.7 Taking over from a sleeping box

Not for a session opened on a limited member: its history may have been tampered with. Open a new one.

1. The operator picks a full, awake box C. C makes the checks of 3.6 step 1. Then the operator confirms: "Work not pushed from (box) since (last contact) is left behind." The command names the term the app saw; if C knows a later one, it refuses.
2. C writes `session.owner` (taken, term + 1, C, position).
3. C writes its own state with `doing: take` and no latest turn, and **holds the whole queue**, since the old box may have run any of it unseen. Any `send` the old box has not answered joins it, held. If a turn was open or a `given` message is not settled, C writes `turn.ended: cut` with those messages as **unsure**, which settles them. It leaves out `tools` and `files`, which it does not know. The chat marks each "may not have been acted on".
4. C makes a worktree, unless it already has, from the session's branch if the remote has it, else from fresh code on a new branch.
5. C starts a new agent. In front of its first message it gets the chat (the latest in full, older parts shortened), a manager's notes (6-director), what was lost, the unsure messages in full, and "carry on" if C wrote a cut turn. If C had handed the session over and the new owner never wrote, it uses its own copy in place of 4 and 5. So does a box that rejoined with its data folder kept, for a session that its old id owned (1-log, 3.8); not after `fluxd join --fresh`. `doing: take` lasts until the first turn is written.

**Held messages** wait for "send now" or removal. If a late entry shows one was given on the old box, it stays held, marked "may have been started on (box)".

**The old box wakes still believing it is the owner:**

1. fluxd has a 5-second timer. A tick over 30 seconds late by the wall clock means the box slept. Still to be tested, as is the reason for it: comparing two clocks fails on a Mac **[assumed]**.
2. It pauses its agents, gives no message, and does the wait of 1-log, 3.2. After a start it does the same. A wait that begins for another reason (1-log, 3.2) pauses nothing: running turns go on, and steps 3 and 4 follow.
3. **It is no longer the owner:** it ends the agent and what it started, lets go of the branch and writes a note: "Work not sent is on (box), in (folder)". Its queue is not run.
4. **Nothing newer, or no answer:** it goes on (only as 3.2 allows), and checks again at the next contact.

### 3.8 A changed setting

**A changed setting takes effect at once in every running session, on every box, with no restart by the operator.** fluxd reads the current value when it needs one, never a copy. If the agent reads a value only at its start, fluxd starts it again with its history before the next turn, once no background work runs (3.2, unread steers).

| Setting (* also sent to a limited member)                                    | Applies                                                                                                                                                             | The app shows                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| What a box is called *, its own only                                         | at once, on every device, also for a box that is asleep                                                                                                             | nothing                                                          |
| Model *                                                                      | next request, even in mid-turn **[proved]**. If the size is above the new model's window less 33,000: after the turn, once the old model has compacted              | nothing, or "Applies after compacting"                           |
| Effort *                                                                     | next turn **[proved]**                                                                                                                                              | "Applies from the next turn"                                     |
| Compact at *                                                                 | next turn (3.9)                                                                                                                                                     | the same                                                         |
| Current and next account *, its own only                                     | next turn, by a restart, or when its background work ends; an API account that somebody picked another for: at once, also if background work runs (5-accounts, 3.2) | the same, or "when its background work ends"                     |
| Go back when it resets, go back from API *, its own only                     | at once: if the one that counts is turned on and current is usable, the box goes back after its running turns (5-accounts, 3.4)                                     | nothing                                                          |
| Answer about a sign-in that was found *, its own only                        | before the next turn, by a restart if an agent is running; a yes withdrawn, when the running turn ends, also if background work runs (5-accounts, 3.6)              | which sign-in each session uses                                  |
| API limit *                                                                  | at once; a running turn finishes                                                                                                                                    | nothing                                                          |
| Limit on open Leads and Builders                                             | at once, for the next one opened; none is closed                                                                                                                    | nothing                                                          |
| What a normal send does                                                      | at once, on every device; a message already sent stays as it was                                                                                                    | nothing                                                          |
| After a long time away *                                                     | at the next start or wake                                                                                                                                           | nothing                                                          |
| Settle after *                                                               | at once: sessions settle, or come back, by the new number                                                                                                           | beside "off": "sessions stay in the list until you settle them"  |
| Remove merged worktrees *                                                    | the next time a session is settled by hand or closed                                                                                                                | "Ignored files in the worktree, such as `.env`, are deleted too" |
| Keep tool details *                                                          | at the next daily clean-up                                                                                                                                          | nothing                                                          |
| Notifications: which ones, quiet hours (with their time zone), mute **[V2]** | at once                                                                                                                                                             | nothing                                                          |
| Theme                                                                        | at once, on every device; it is a shared setting                                                                                                                    | nothing                                                          |
| Price of a model *                                                           | at once, for past turns too (5-accounts, 3.5)                                                                                                                       | nothing                                                          |
| `relays` *                                                                   | at once: the box hosts its room on each                                                                                                                             | nothing                                                          |
| `required/<feature>` *                                                       | at once: a box without the feature runs no sessions (2-messages-versions, 2.6)                                                                                      | "Update me"                                                      |
| Agent instructions *                                                         | next turn, as a message in front of it                                                                                                                              | "Applies from the next turn"                                     |

**Names, defaults and scope** of the settings that are a plain choice. All follow 1-log, 2.3: a default is not written, `null` goes back to it, the newest wins, and only full boxes and paired apps write them.

| Setting                                       | Name                                 | Default                                                                           | Other values                                                                                                                                                         | Scope                                   |
| --------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| What a normal send does                       | `setting/send`                       | `steer`                                                                           | `queue`                                                                                                                                                              | all boxes                               |
| After a long time away                        | `setting/away`                       | `ask-after-24h`                                                                   | `carry-on`, `ask`                                                                                                                                                    | all boxes                               |
| Settle after                                  | `setting/settle-after`               | 3 days                                                                            | a number of days from 1, `off`                                                                                                                                       | all boxes                               |
| What a box is called                          | `setting/box/<box>/name`             | none: the name of its computer                                                    | a name of up to 300 characters                                                                                                                                       | per box                                 |
| Go back when it resets                        | `setting/box/<box>/go-back`          | on for a limited member, off for a full box                                       | on, off                                                                                                                                                              | per box                                 |
| Go back from API                              | `setting/box/<box>/go-back-from-api` | on                                                                                | off                                                                                                                                                                  | per box                                 |
| Compact at                                    | `setting/compact-at`                 | 200,000                                                                           | 67,000 and up (3.9)                                                                                                                                                  | all boxes                               |
| Price of a model                              | `setting/price/<agent>/<model>`      | the shipped list                                                                  | a price for each kind of token                                                                                                                                       | all boxes                               |
| Limit on open Leads, and on Builders per Lead | `setting/team-limit`                 | 8 **[V2]**                                                                        | a number from 1                                                                                                                                                      | all boxes                               |
| Remove merged worktrees                       | `setting/remove-merged-worktrees`    | on **[V2]**                                                                       | off                                                                                                                                                                  | all boxes                               |
| Keep tool details                             | `setting/keep-details`               | 90 days                                                                           | a number of days from 1, `forever`                                                                                                                                   | all boxes                               |
| Notifications                                 | `setting/notifications`              | `needs-you` on, `idle` off, `done` off, `quiet` none, `muted-until` none **[V2]** | each of the first three on or off; `quiet`: from and to as `HH:MM`, and a time zone name; `muted-until`: a time in UTC                                               | all boxes; not sent to a limited member |
| Model                                         | `setting/model/<agent>`              | the agent's own                                                                   | a model that the agent lists                                                                                                                                         | all boxes; sent to a limited member     |
| Effort                                        | `setting/effort/<agent>`             | the agent's own                                                                   | an effort that the agent lists                                                                                                                                       | all boxes; sent to a limited member     |
| Theme                                         | `setting/theme`                      | `mode` is `system`, `colours` are Flux's own                                      | `mode`: `light`, `dark`; `colours`: a theme with its light and dark colours; a colour that is `null` is Flux's own. Text size and fonts stay on each device **[V2]** | all boxes; not sent to a limited member |
| Agent instructions                            | `setting/instructions`               | none                                                                              | one text for all agents, up to 64 KB                                                                                                                                 | all boxes; sent to a limited member     |

Current and next account, and the answers about sign-ins that were found, are in 5-accounts, 2.

**What a box is called.** The app shows the first of these that there is: the name a person gave it, the name of its computer, "Box" with the first characters of its id. If two boxes go by the same name, the first characters of its id follow each, as in "ubuntu (qByUms)", until one is called something else. fluxd reads the name of the computer when it starts and puts it into `box.info`, which only members get: on a Mac the name in its settings, elsewhere the host name without `.local`. No session may name a box, not even the Director. The name is not an answer about an account, so a box that waits for one does not try again because of it.

**A model's price** is in dollars per million tokens. A kind left out or `null` uses the shipped price, else it is unknown, never 0.

A box that does not know a value goes by 2-messages-versions, 2.6.

Default model and effort are set per agent. A session follows them unless one was chosen for it, at opening or later with `session.model` (2-messages-versions, 2.5); the app says which. A box whose agent does not list the model uses the agent's own default, and the same goes for an effort that the model in use does not have. The session says so with a note, once, and what was chosen stays chosen. No message waits longer than 10 seconds for the agent to take a new model or effort: then it goes on with what it has, says so, and changes once the agent answers. A model that the session does not fit into is noted the same way and tried again after each turn and each compaction. A sleeping box applies a change once it has woken and caught up. The app says "(box) applies this when it wakes". Claude accepts a wrong model name in silence when it starts, and when it runs it asks the server first, which is a request **[proved]**. So the app offers only those the agent lists, and a box sets no other.

**What a box offers** is in its `box.info` (2-messages-versions, 2.6). Claude lists its models, each with its efforts, when it starts, also to somebody who is not signed in; the list differs by how one is signed in **[proved with made-up sign-ins]**. So a box tells what its check of the agent found, until a session has said it for the account it runs on.

**What really ran** can be another model than the one chosen, as when the agent falls back to one. `answered` is taken from the answers themselves, not from what was asked for, and leaves out subagents. An effort is in no answer, so nobody can say which one really ran. Each change of model leaves a few words in Claude's own history, which the model reads **[proved]**. No model with a smaller window than the others was seen, so what happens at such a one is **[proved on a stand-in]** only.

### 3.9 Compacting

**One setting, "Compact at", decides when any session compacts, the Director included.** No size blocks tools.

1. **Between turns, fluxd decides.** If the size is at or above the point (the setting, or see the table) when a turn is due, it writes `doing: compact` and sends `/compact` first **[proved]**, with the words "keep every open order, question and promise, and the ids of reports dealt with".
2. **Inside a long turn, Claude decides,** between two steps, and the turn goes on **[proved]**. It compacts 33,000 below the `autoCompactWindow` it was started with **[proved]**. fluxd passes the point plus 33,000 and corrects it from `autoCompactThreshold`. It also passes `autoCompactEnabled: true` in the settings that outrank a repo's (5-accounts, 3.6). Compacting is never turned off.
3. **A running agent keeps its old point inside turns** until the restart of 3.8. Until then a long turn may pass a lowered setting, or compact below a raised one.

| Case                                                                            | What happens                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lowered below the present size                                                  | It compacts before its next turn. An idle session does nothing until then                                                                                                                                                                                                        |
| The model's window is too small                                                 | The window less 33,000 is used and shown. The app offers 67,000 up to there; Claude ignores less in silence **[proved]**                                                                                                                                                         |
| Compacting leaves less than 20,000 of room below the setting                    | This session's point becomes the size left plus 50,000 **[V2]**, at most the window less 33,000, until the setting changes. The app shows "Compacts at (number): the setting is too low for this session"                                                                        |
| The point is at that most, and compacting still leaves less than 20,000 of room | The context is full. No turn runs and the queue waits. Needs you: "Clear the context or pick a model with a larger window", for this session alone with `session.model`. A session with no manager rings. A clear, a new model or a message from the operator makes it try again |
| Compacting fails                                                                | History is kept **[proved]**. A note, the turn runs, and it tries again when the next is due. Only `compact_result` tells; `result` says success **[proved]**                                                                                                                    |
| fluxd dies during it                                                            | The table in 3.2. The history is the old or the compacted one **[assumed]**                                                                                                                                                                                                      |

Not tested: a real model's summary, and the 20,000. A manager is told to read its notes again after compacting **[V2]**.

## 4. Known limits

1. **Two agents at once after a takeover.** Unlikely: the old box finds nobody in 20 seconds and goes on alone, as a box must work offline. Both could push to one branch; git refuses one push.
2. **Some seconds of running on wake** before the agents are paused.
3. **A takeover loses the agent's own memory,** unsent code, and the pictures and files in the chat, which are only on the sleeping box (1-log, 2.1).
4. **An agent in the parent folder can edit a repo's main checkout.**
5. **A move does not carry a half-finished merge or rebase.** Rare. The files arrive, the git state does not.
6. **Removing a worktree deletes its ignored files,** also when settling removes it, and then without naming them. "Remove merged worktrees" can be turned off, but erasing a deleted session still does it.
7. **Work finished offline is done again after a takeover,** since the new box saw only an open turn. Rare; the work is then on two branches.
8. **A session closed before its pull request is merged keeps its worktree** until the button is pressed.
9. **A repo on a server with an unusual port cannot be cloned by its name.** The open or move fails with the reason. Clone it by hand on that box once, and it is found. Some hosts use another path or user name for ssh than for https, and a fork that is `origin` on one box is another repo than the original on the next: these count as two repos.
10. **A sleeping Mac that wakes itself for moments** may note the time on each occasion **[assumed]**. Then a week with the lid shut does not count as a long absence, and old work carries on by itself. "Always ask" avoids it.
11. **With "settle after" off, the session list grows without end** unless sessions are settled by hand. It is always sent whole (1-log, 3.3), so the phone connects more slowly over the years, and owners go on watching those pull requests.
12. **A box is off for more than 30 days, and Claude is started there by hand before fluxd.** Rare. Claude may delete the old histories. A session whose history is missing starts a new agent with the chat in front (3.2).
13. **A repo asks for a very short time, such as one day, and Claude is started there by hand while fluxd has been off or asleep for that long.** Rare. Histories in every project can go. The same rule covers it.
14. **`claude -p --continue`, run by hand in a folder that Flux uses, may pick up a Flux chat,** because it takes the newest file **[proved]**. `claude --continue` and the list of `claude --resume` leave Flux's chats out, also after their dates are renewed **[proved]**. Claude seems to tell them apart by a mark on how each was started, so fluxd does not set `CLAUDE_CODE_ENTRYPOINT` **[assumed]**.
15. **On Linux, a browser or another app that an agent opened is closed with the agent,** if it was not running before. fluxd ends all that a session started, and there nothing tells such an app from the rest. On a Mac it stays open.
16. **On a Mac, some programs that an agent left running are not found** once whatever started them is gone: Apple's own, such as a shell or `sleep`, and those that give themselves another name, as `npm run` does. They go on until somebody ends them or the Mac restarts.
17. **A second fluxd on a copy of the data folder ends the agents of the first one,** as both have the same sessions. Try out a backup only while the real one is stopped, or on another machine.
18. **"Send now" or "go on" is forgotten if fluxd is killed right after it, while a turn that went wrong is still being closed,** and the agent's history does not say whether the message of that turn was read. Rare: closing takes seconds. After the restart the queue is held and the session needs you; "go on" gives what waits. Nothing is lost.
19. **If the computer sleeps in the moment after fluxd has killed what a session left running,** fluxd can give up on it once it wakes, though it is only just going. That message fails once, and the next try works.
20. **A "carry on" that a Stop takes out is told to the person only.** After a crash it was also what told the agent that its background work is gone and that a command may be half done, so whoever writes next has to say that if it matters. Where the agent works after it gained a worktree (3.5) is kept, and it hears that with the next message.
21. **If fluxd is killed while git makes a worktree, on a Mac that git goes on for a moment,** as it is one of Apple's programs (16). The next fluxd may then find the repo busy. It says so, and "Try again" works.
22. **A long job that goes on after its account was used up, or the service failed, is a "carry on" turn** (5-accounts, 3.4). If its agent dies in that turn, the session goes to Needs you and not on by itself (3.2).
23. **Where an organisation decides which MCP servers Claude Code may use, the tools of Flux can be missing,** and an older Claude Code may not start with them at all. Not tried, only read in the program: the newest says that it ignores them.
24. **While a worktree is being made there is no turn, so nothing to stop.** Stop answers `not_possible`, and the agent goes on once the worktree is there, or the session needs the person. Mostly that is a matter of seconds, but a clone or a very large checkout can take many minutes.
25. **A pull request that was opened without `gh`, or by a script that does not show its address, is not known to the session,** as Claude says nothing of it. If the same command also shows another pull request after it, Claude names that one instead, so it counts as the session's own and the opened one is missing **[proved]**. Nor is one known whose opening fluxd could not write down, on a full disk.

## 5. Left out on purpose

- An archive separate from Settled; leases or voting between boxes; a second worktree; moving a session to or from a limited member.
- Claude's `now` priority, which usually starts a new turn, and `later`, which puts messages out of reach.
- V2's amber and red marks, hidden sum and tool block. Clearing a context works as in V2.

## 6. Open questions for the operator

None.
