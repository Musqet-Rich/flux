# 6. The Director and its team

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[V2]** read in V2's manual, records or code and kept, **[assumed]** not tested. Nothing here depends on a test of its own.

## 1. What this settles

1. One shared value names the Director's session. Whatever happens to boxes, at most one session is the Director.
2. Leads report to "the Director", not to a session id, so a replaced or taken-over Director keeps its team.
3. Orders and reports are entries in a log. They wait for a sleeping box, and each is acted on once. Those that go to another box are not built yet (stage 5).
4. **Not built yet (stage 5).** Nothing takes over by itself. When the Director's box sleeps, the team works on, its reports wait, and the operator is told and can take over with one tap.
5. V2's tiers, limits and report fields stay. Its wake rules changed (ADR 0068): what only informs starts no turn, each report is given once, and wakes are spaced and never stopped.

## 2. Records and states

| Record                                       | Written by                           | Body                                                                                                                                                  |
| -------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setting/director`                           | a full box, on an app's command only | the Director's session id                                                                                                                             |
| reports-to, in `session.created`             | the box that opens it                | nobody, `director`, or a Lead's session id. Fixed for life                                                                                            |
| `report`, one per report id                  | the reporting session's owner        | turn if any, kind, needs, status, next, and a code if Flux wrote it                                                                                   |
| `queue` item from Flux (4-session-life, 2.1) | the manager's owner                  | what it is (`wake` or `reports_read`), the wake text until it is given, and **the ids of the reports in it**                                          |
| `notes`, one per manager                     | the Director's or Lead's owner       | its notes file, up to 64 KB, written if changed, at most once an hour, and at a clear, when a Director is replaced, when fluxd ends and before a move |

**A report is waiting until a `given` queue item of its manager names it.** For the Director an item of any Director before it counts as well, so what a former one was given is not new to the next: that gets it once, in its handover (3.1). None replaces another. That one rule stops a report being lost or given twice. Only the handover to a Director that comes after another (3.1) can also name a report as "up to and including", which counts the earlier ones of that session too. A wake is put together when its turn starts and written as `given`, so it never waits in the queue. One that comes back unread (a Stop, a crash, a takeover) is removed, so its reports are waiting again. Reports that a manager read with `flux_read` are named by a `given` item without a text, `reports_read`, once that turn has ended `finished`.

**An order that came to nothing** (3.2, step 4) waits to be told in the same way, until a `given` item of that manager names its id in `orders`: a wake, or `reports_read` if the answer of the tool said it already. Its result can come from another box long after it was written, so no later entry can show that the manager knows of it.

**Roles** follow the tree **[V2]**: the Director; Leads, which report to it; Builders, which report to a Lead; and ordinary sessions, which report to nobody. A Builder opens nothing. At most 8 Leads may be open, and 8 Builders under each. That number is a setting (4-session-life, 3.8). A settled session does not count. One that comes back, by a message or because "settled" or "deleted" is taken back, counts again, and can take a team over the number: then nothing more is opened until it is under it. Pi may be a Builder only, for now (ADR 0068).

A role is worked out each time and stands nowhere. A session whose kind of agent may not hold a role does not have it, whatever the setting says. A session that names a Lead stays its Builder when that Lead is settled or deleted: its reports wait, and the operator can write to it. The operator opens under any manager, a manager only under itself.

**Report fields [V2].** `kind`: `progress`, `done`, `blocked`, `question`. `needs`: `none`, `manager`, `operator`. Flux itself writes a `stopped` report, with the reason, when a managed turn ends without one, and **whenever a managed session enters Needs you without one**, turn or no turn: a failed fetch, a crash loop, messages held after a takeover (it lists them, so the manager can send them again). It is written in one go with the state that it tells of, and never twice for the same halt. While something goes on by itself, such as a message that waits after a failed turn, there is none; it is written once that message is taken out. Its `needs` is `manager`, and `operator` for what only they can put right: a sign-in that was found, another account, an agent that does not say which account it uses, that is missing or that cannot be used (5-accounts, 3.6). A turn that ended `out` writes none, with one exception: when the service cannot be reached (5-accounts, 3.4), the session writes one when it first stops for that, and one when it goes to Needs you. The first is a `progress` with needs `none`, as Flux tries again by itself. The tries in between write none. Three turns in a row that failed for the same reason write one with needs `operator`, also if more waits, and no more for that until a turn finishes, unless something that a person or another session has sent since fails too, or what "Go on" had it do: then one more, as whoever asked for it must hear of it. A turn that was stopped, was cut, was lost to an account or failed only after it had done its work neither counts nor ends the row.

A report of Flux's own has a `code` that says why it was written: one of the codes of `why` (4-session-life, 2.1), or `no_report` (the turn ended without one), `stopped` (somebody stopped it), `compacted` (it ended by compacting: a `progress` with needs `none`, as nobody has to be woken for it) or `failed_again` (the three in a row). A report of an agent has none. A later 3.x may add codes; a reader that meets one it does not know goes by the kind, the needs and the text.

A report has at most 4,000 characters, its status and its next together. A longer one is refused, and the tool says so. If a turn has several, the last one counts.

**Tools.** V2's eight, with small changes, and four new ones. Three of the twelve are not built yet: `flux_choices`, `flux_show` and `flux_account`.

| Tool                          | Who                         | Change from V2                                                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flux_report`, `flux_choices` | as in V2                    | none. **`flux_choices` is not built yet**                                                                                                                                                                                                                                                 |
| `flux_push`                   | Director, ordinary sessions | one sooner than 5 minutes after the last is refused, also after a restart of fluxd and in quiet hours. The words stand in the chat too. What it does is in 3.7                                                                                                                            |
| `flux_pr`                     | every session               | never holds up a turn. May name a commit, and a check that must be among those that passed; `stop` ends the wait and `look` only looks (4-session-life, 2.1)                                                                                                                              |
| `flux_open`                   | Director, Lead              | always on the caller's own box; `box`, for another one, is not built yet (stage 5). What it takes and answers is below                                                                                                                                                                    |
| `flux_send`                   | Director, Lead              | also takes the id of an order to withdraw, and can say that an order is only to be known (3.2)                                                                                                                                                                                            |
| `flux_read`                   | Director, Lead              | with no target it shows what a wake would, so no text from a limited member (3.3), and also has a line for its own box: load and account in use. The other boxes, awake or away since when, are not built yet (stage 5). The reports it showed count as given once that turn has finished |
| `flux_update`                 | Director, Lead              | `title`, `stop`, `close` and `open` (3.4). `close` replaces archive: it settles the session. `box`, which moves it (Director only), is not built yet (stage 5)                                                                                                                            |
| `flux_worktree`               | every session               | new (4-session-life, 3.5)                                                                                                                                                                                                                                                                 |
| `flux_show`                   | every session               | **not built yet (stage 7).** New: puts a visual in its own chat (3-security, 3.7)                                                                                                                                                                                                         |
| `flux_send_file`              | every session               | new: gives the person a file from the shared files folder of the box, and copies it there if it is elsewhere (4-session-life, 2.1)                                                                                                                                                        |
| `flux_account`                | Director                    | **not built yet (stage 6).** New: sets a box's current and next subscription (5-accounts, 3.2)                                                                                                                                                                                            |

**The card of a role.** Flux tells the agent of a Director, a Lead or a Builder what it is, under whom, how a turn ends, and what it is to leave alone. An ordinary session gets none, and what it is sent stays as it was.

- It goes in front of a message by the rules of the agent instructions (4-session-life, 3.8): once, again when it changes, and again when it is not in the context any more. It also changes with the title of the manager, or when there is none. A session whose role was taken away is told once that it is an ordinary one now.
- The sentence about a tool stands with the tool in the code, so the card never names one that is not there.
- A manager keeps notes in a file of its own, `notes/<session>.md` in the data folder of fluxd. The card names it. After compacting it is told to read it again.
  - **fluxd makes the file,** empty and only for the person's own user, before a turn of a manager. It never writes in it.
  - **It is copied into the log** if it changed, once a turn has ended and at most once an hour, and it is looked at once a minute at most. At once: in the write of a clear, when a Director is replaced, and when fluxd ends in the normal way. After a crash the next start does it. A file that is gone takes nothing out of the log.
  - **At most 64 KB,** cut where a line ends, with a line that says so. What is not text is shown as well as it can be. A link, a folder or a pipe in its place is not read, and fluxd says so once.
  - **After a clear, or with its history gone,** a manager gets them below its card: at most 20,000 characters, else the beginning and where the rest is. Each line has `> ` in front, so nothing in them can pass for words of Flux or of the operator. They come in its handover (3.1), with its team and what is open.
  - **No rule about permissions is needed for the file.** fluxd starts every agent with all allowed, so it can write there without being asked, and gets nothing that it did not have. If Flux ever starts one that has to ask, two rules of Claude Code, `Read(//path)` and `Edit(//path)` with the full path of this one file, are enough. That was tried with Claude Code 2.1.358: with them it wrote its notes unasked, while the key, the notes of another, a new file beside them and a link in the place of the file were still asked about.
- The chat gets a line only when an ordinary session becomes the Director or the other way round.

**Who speaks** is the first line of every message to a session with a role, also of a steer: `[From the operator]`, `[From the Director, "title"]`, `[From your Lead, "title"]`, `[From a former Director, "title"]` for an order of one that was replaced since, or `[From Flux]`. An order that went to several says so there: `[From the Director, "title", to you and 2 other sessions]`, and the card says not to pass such a one on. fluxd writes it from what the queue says of the sender, never from the text, and a title cannot leave its line or its quotes. An agent may run messages that waited together into one text, so a line like it in a message gets `>` in front, and every one without that is Flux's. The card says so. A line counts as like it also with wide letters, unseen characters, or blanks and Markdown signs around the bracket, and a line begins behind every sign that ends one anywhere. Letters of other alphabets that look the same are not caught. Only the `>` is added: that line and all others stay as they were written. The chat shows the message as it was written. A command of the operator's, such as `/review`, goes without the line, as it would be none any more. An order that begins with `/` has it, and is read as plain text.

**What a message answers** stands in front of its words and below that line, in any session, with a role or without: `In reply to your earlier message:`, `In reply to the operator's own earlier message:` or `In reply to an earlier message from your Lead, "title":`, with the same names as above, and `from another session` if it has no role. Then come the words of that message, each line behind `>`, so none of them can pass for one of Flux. If not all of it is there, it says so. What is gone is `In reply to an earlier message that Flux does not have any more.` In the chat that an agent is given in place of its lost history this is one short line. An order of a session never has it, so a line like it in one is the sender's own, as the line above the order says whose words they all are.

**An agent is told only of the tools for its role,** when its process starts. If the session gets or loses a role, the process is started anew before the next turn, with its history. While work of it goes on in the background that waits, as it would end with the process; the one that runs is then told that its tools are others now, right before its next turn, if the agent can take that. Claude Code then has the new ones, and keeps those that are gone. Each call looks at the role again, so a former Director that still has a tool can do nothing with it.

**`flux_open` takes** the first message, and if wanted a title, repo, branch, whether it gets a worktree, kind of agent, model and effort. What is left out is as in the operator's own form for a new session. Only the kind of agent is always Claude if it is left out: on a box without Claude the tool refuses, and names the agents that can be opened there. A few things are checked before anything is opened, and refused in words that say what to do:

- **The repo** can be a full name, an address, a folder, or the last part of a name if only one repo of the box ends in it. A name that is only like one is never taken: the answer has up to five that are near.
- **Whether a worktree can be made of it,** with that branch. If it still fails later, the new session is in Needs you and says why.
- **A model or effort** that the agent does not list.

**The sessions of one box open at most 200 new ones within any 24 hours,** the Director and all Leads together. The limit on open ones does not end one that opens and closes without end; this does. It goes by the log: a restart forgets nothing, and one that was settled or deleted since counts too. Bringing back one that was settled is no new one. Above it the answer says why, from when on it works again and in how many hours and minutes, as an agent has no clock. The operator's own are not counted and never refused. The operator is told once, by a notification (3-security, 3.8) and on the page of the boxes, and not once for each refusal; if it goes on, once a day. 200 is one number in the code and no setting: 8 Leads that each open 8 Builders three times a day are 200.

A subagent cannot open one, as the session would report to somebody else. The answer has the new session's id, where it works, and how many of the places are taken.

**`flux_send` takes** the order, and to whom it goes: one session, several, or "all". "All" is every open session right below the caller, so for the Director its Leads. It leaves out each one that the operator stopped and that nobody has had go on since: the answer says so, and that naming it by its id starts it again. It can also name a Builder of a Lead. Its own id is left out, and each gets the order once. The answer has a line for each:

- **Delivered,** and when it is read: in the turn that runs, in one that begins with it, or behind how many others. One that waits for the operator, as at a sign-in, or for the service is said to do so. If the operator had stopped that session, the line says so, and that the order starts it again.
- **Not sent,** and what to do instead: the session is not of this team, was deleted or is settled, or its kind of agent is not on this box. That one is refused does not keep the others from it.
- **Saved,** for one that is only to be known.

Where an order waits, the line names its id, and with that the tool withdraws it, one or several in a call. The answer to that says for each whether its agent never got it, or that it is too late and that another order is what helps. An id that is no order to a session of the team is not found, whatever else it is.

A subagent cannot give orders, as the main agent has to know what its team was told. Files cannot go with an order; it names their paths.

**`flux_read` answers** in at most 40,000 characters, as Claude Code takes a tool answer of 45,000 whole and one of 60,000 not (tried with 2.1.358). What does not fit is counted and said, never cut in silence.

- **Without a session:** each open one of the team: how it stands and since when, repo and branch, context, account, a question that it ended with, and whether somebody stopped it. The Director has a line for each Builder below its Leads. Then the reports that are new to the manager, whole, or the last one if none is. Those that need somebody get room first, oldest first. At the end: how many settled ones are not listed, which of these have new reports, for the Director the open Builders whose Lead is settled or deleted, how many reports are new and shown, and a line for the box.
- **With a session of the team,** also a settled one, for the Director also a Builder of its Leads: the same, and what was said in it lately, at most 12,000 characters. Of tools only the titles. Of a message over 4,000 characters the beginning and the end are shown. The answer names the place from which to read further back.
- **What a session wrote** has `> ` before each line, and no line of Flux begins like that. Titles and names of branches stand in quotes, on one line.
- **What counts as given:** the reports shown of sessions that report to the reader itself. Reading again in the same turn brings those that had no room. What a subagent reads counts for nothing, as the main agent may never hear of it.
- A session outside the team is refused in the same words as one that is not there.

## 3. Flows

### 3.1 Making and replacing the Director

1. The operator opens a session as the Director, or picks one that reports to nobody. The box writes `setting/director`. For a new session its own box does that in the same write that opens it, so its first turn has the card and the tools of the Director. If somebody else was chosen after the operator looked, nothing is opened: the text stays in the app, which says who the Director is now. A first message to a Director would make no sense to an ordinary session.
2. Every box works out roles from that value. The former Director becomes an ordinary session, and the Leads report to the new one.
3. The new one's first message holds the team list, the former Director's notes, each Lead's last report, and any report not yet given. It names each Lead's last report as "up to and including", so older ones are dealt with. "Up to and including" comes after all that was not yet given, and is written nowhere but here and in the case that follows. If a report had no room, it names the one before that, and what is behind it one by one: no report that nobody had is ever counted as given unseen.

**The handover** is that text, and one function makes it: for a new Director, and for any manager whose context was cleared or whose history is gone (4-session-life, 3.10).

- **It is no wake.** What a former Director was given wakes nobody, and is not counted in "3 reports wait". Only a Lead that gets nothing (3.7) is told of again, as it still stands still. It goes in front of the first message that starts a turn, whoever sent it, below the card. A command such as `/review` goes alone, and the next message has it.
- **When it is due** stands in no field: the card is given anew, or there are reports that only a former Director was given. A Lead that begins its work gets none, as it has nothing to go on with. So the first Director, chosen again, gets what another was given since, and with it the notes and orders of that one. If no other was given a report, it gets nothing, also not those notes. The same one chosen twice gets nothing.
- **The words of the operator come first.** If the message is the operator's, the handover begins by saying so, and that their words stand at the very end, below `[From the operator]`.
- **It holds,** in this order: its own notes, if its context was cleared; the notes of the former Director, or of the one before that if the former noted nothing down in its time, until it has noted something down itself; at most 10 orders of these that came to nothing and of which nobody was told, with the start of each; the team as `flux_read` shows it, with the new reports, or else the last one of each session, and any question that has had no answer.
- **At most 40,000 characters,** as a wake, and at most half of that notes. The reports that need somebody go first, then 20 others. The rest waits for the next wake, and the text says how many. If a wake is in the same message, that brings the new reports and the handover only the old ones. Then both together may be up to 12,000 characters longer.
- **Reports that a former Director is being given right now,** by a turn that has not ended, are shown as new, as it may not read them. They still wake nobody, unless they come back.
- **Its reports are named by the item of that message,** right before it is sent. If that was not read, they wait again.

**The former Director** is an ordinary session at once: it is woken no more, its tools are gone, and its card says so with its next message. A turn that runs goes on. Its orders that wait stay, and say "a former Director".

**Not built yet (stage 5).** When a box joins the network, its own Director becomes an ordinary session, and its Leads report to the network's Director. That one's next wake gives, as in step 3, each of those Leads' last report and any not yet given, and names the last as "up to and including", so older ones are dealt with.

If two phones do this at once through boxes that cannot reach each other, one wins once the logs meet, and the other session becomes an ordinary one. Very unlikely with one operator.

A session checks that it is still the Director before each turn, and the target of an order checks it again (3.2). So a replaced Director that wakes on a box that slept can give no orders. The Director's session cannot be deleted until another is chosen, and cannot be settled or snoozed. The operator can also have no Director: then the Leads wait for one, and none is opened. A session that is not there, that reports to somebody, or whose kind of agent may not be the Director cannot be made it. Each of these is refused as `not_allowed`, with a text that the app shows.

### 3.2 An order to a session on any box

**Not built yet (stage 5):** an order to a session on another box. What follows holds within one box.

1. The tool call makes a `command` in the log of the manager's box, naming the target session, good for 24 hours. The tool answers within a few seconds: "delivered", or "saved, and it gets it as soon as this box can", with the advice not to send it again.
2. The target's owner checks that the sender is this session's manager now, or the Director if this is a Builder, that the sender's real owner wrote the order (a late one is refused; 4-session-life, 2.4), and that it is in time. For a session on a limited member, the full box that passes the order on makes these checks.
3. It writes the queue item and the result in one go. The order runs as a turn, or steers a running one: managers steer by default, whatever the operator has set for their own sends (4-session-life, 3.3).
4. If the order was refused, failed or not done in time, that goes into the manager's next wake, and causes one.

**An order that is only to be known** starts no turn and is never a steer. It goes in front of the next message that opens a turn, and until then it counts nowhere as something that waits. The newest 20 are kept, for 24 hours. The command names the feature `only-to-know` (2-messages-versions, 2.6), as a box without it would start a turn. Further:

- **In front of the message** each has a line of its own, `[From your Lead, "title", only for you to know]`, also in a session that has no role by then. None goes in front of a command of the operator's, which would be none any more: they wait for the message after it.
- **They share what becomes of that message.** If it was read, so were they. If it comes back unread, as at a Stop, they wait again, but not held.
- **In the chat for an agent without its history** each is marked `(only for you to know)`, also if nobody knows whether it was read, so that it is not acted on.
- **A Stop does not hold them, and one that comes lets go of nothing that is held.** So a session that the operator stopped stays stopped, and "all" has it too.
- **The operator sees them** beside the queue, by `onlyToKnow` in the item, and can remove them. The app does not offer to change one, as it is the word of the manager. "Send now" is refused as `only_to_know`. The number of waiting messages in the list of sessions does not have them.

**Withdrawing an order** is the command `cancel` (2-messages-versions, 2.5). It works until the agent was given the order, also while that is in the queue. After that the answer is that it came too late, also for a steer that the agent has not read yet. One that comes back unread, as at a Stop, can be withdrawn again. A session can withdraw only orders, and only as the manager that the target has now (step 2). So a new Director can withdraw what the former one sent, and no session what the operator sent.

**An order that clears the context first** (`fresh`) is for work that has nothing to do with what the agent did before. From then on it knows only that order, and what stands in front of it as only to be known. The rules of clearing hold (4-session-life, 3.10), and further:

- **It is one order and one write.** So no crash leaves the context cleared without the message, or gives the message to an agent that still knows all.
- **It is refused, and nothing is cleared or sent,** while the session is at work or left something running, while messages wait for it, while its worktree has changes without a commit, or while a pull request of it is open. The first two are judged by the log. For the others the box asks git and GitHub at that moment, only about what the session has, and judges all once more right before it writes. If GitHub does not answer, that is a reason to refuse too.
- **If it has no worktree of its own, nobody looks for changes without a commit,** and the answer says so. The same for the pull requests of an agent that does not say which it opened, as Pi. Commits that were not pushed are no reason to refuse: nothing of them is removed.
- **If the agent has read nothing yet, there is nothing to clear.** It gets the order like any other, and the answer says so.
- **The manager waits up to 40 seconds for the answer.** After that it hears that it is not decided yet, and can withdraw the order. If it is refused later, its next wake says so (step 4). Several sessions in one call are judged each by itself.
- **Reports from before are still given** to the manager, as they are in the log.
- **A fluxd that goes down while it looks** has changed nothing, and the next one looks anew.

If it fails here:

- **The manager's box dies before 1 is on disk:** nothing was sent. **After it:** the order is sent, and the "carry on" message lists the orders saved in the cut turn, so that they are not repeated: the last 20 by name. It also names the orders that the agent asked to withdraw in that turn, and what came of each. One that was refused stands apart, as it did not arrive and may be given again. The id of a command comes from the session, the turn and the agent's own id of that call, so a call that the agent makes twice is one order.
- **The target's box sleeps:** the order waits. On waking the box does all waiting commands before starting a turn, so an order and its withdrawal cancel out. Friday's order does not run on Monday.
- **The target's box dies during 3:** all or none of it is on disk. The same id is done once.
- **Not built yet (stage 5). The target moved or was taken over:** the command names the session, so the new owner acts on it.

`flux_open` is the same with a box as its target, and the result carries the new session's id. The limit on open sessions is judged when the command is done. Commands are done one after the other, so two that come together are both counted. A missing repo is cloned by its name (4-session-life, 2.1). If the result is not there within a few seconds, the answer is that it is asked for and not to be asked for again. An order to several sessions is one command each, and all of them are on the disk before the first is done, or none is.

### 3.3 Reports and wakes

1. When a managed turn ends, its owner writes `report`, `turn.ended` and the state in one go. On Claude the Stop hook asks once for a missing report **[V2]**, but not if a message waits that the turn goes on with, nor after a Stop or a failed request. A report made before the agent read one more message may not say all, so there it asks as well, and without a new one the first counts. It asks no turn twice. If none comes, Flux writes a `no_report`: its status is the last reply before it asked, cut at 4,000 characters, and its needs is `manager` if that reply ends in a question, otherwise `none`. A turn that fails after it was asked gets that report as well, beside its `failed`. A turn that Flux opens only to close a message that the agent said too late that it had read leaves the state as it was. If the service or the account had ended the turn before, the agent is told to carry on after it. It writes a report only if the turn before owed one, because that message was still unread, and never a second time. An order that the program answers by itself, such as `/cost`, asks no model: such a turn writes none, and what the agent had asked before is still asked. A report made in a turn that was stopped, was cut or failed is not kept; the call stands in the details of the turn.
2. It wakes the manager if kind is `done`, `blocked`, `question` or `stopped`, or needs is not `none`, but not for a session that the operator stopped (below), nor for a stop by that manager itself. **Any other report only informs, and never starts a turn:** it rides along with the next wake, or with an order from above that opens a turn. Wakes gather for 5 seconds and never interrupt a turn **[V2]**. They are 2 minutes apart, and 5 once there were 10 in the last hour, counted by the `given` items in the log. The 5 minutes never hold back a `question`, a `blocked` or a needs `operator`. There is no number of wakes after which they stop. A turn that failed before its agent had read the wake counts for these 2 minutes as well, or the next one would come at once and fail too.
3. The manager's owner writes the queue item naming the reports, as `given`, with the new state, in one go. Then it hands the text to the agent. A wake never stands in the queue: it is made when its turn starts, and says what waits at that moment.
4. If the agent surely did not read it, the item is `removed`, and its reports and orders wait for the next wake. After a Stop that comes only once somebody has written to the manager. An order that comes back to the queue names nothing any more either, and takes along what waits when it goes again.

**When it looks.** The time of the next wake is worked out from the log, and again only when something came that may change it. fluxd compares it with the clock every 5 seconds, so a wake can be that much late, and a computer that slept gives one wake for all it missed. The same holds for an old question of a session that the operator had stopped, if a message to it is withdrawn and a held one goes to its agent in its place: it counts again at the next look. A quiet team writes nothing.

**Many at once.** After a start, or when an account is there again, many sessions of a box can have something to begin at one moment: a "carry on", what waits in the queue, or a wake. They then stand in one row, in the order of their ids. The first begins at once and each other 5 seconds after the one before; with more than 13 they stand closer together, so that the last begins within a minute. There is one row for each box, as a box uses one account at a time. Only those stand in it that have something to begin at that moment. Whatever comes up later does not wait for it, and a message of the operator and "Go on" pass at once and move nobody. The row is only in memory: a fluxd that ends meanwhile loses and doubles nothing, as the next one works it out again from the log. Tries of a service that is down are spread in their own way (5-accounts, 3.4).

**What a wake holds.** The reports that need somebody (`question`, `blocked`, or needs not `none`) come first, all of them and in full, oldest first. Of the others it holds 20: first those that wake, so that none is woken without what it is woken for, then those that only inform, each oldest first. It names 20 orders that came to nothing. It has at most 40,000 characters, as many as an answer of `flux_read`: 8 Builders with 5 full questions each would come to 160,000. No report is cut, and none goes before one that has no room. One that is longer by itself, which only another version could write, goes alone. What does not fit is still waiting and comes with the next wake, 2 minutes later if one of them is a cause; the wake says how many there are.

**At rest.** A session is at rest if it has no turn, nothing in its queue or in the background, no pull request and no account that it waits for, and no open session of its own that is not at rest. If it has been so for 30 minutes, and a report of it was not given, or its `question` or `blocked` was given and no order came since, its manager is woken once for all such sessions: "at rest, nothing asked", or "still waiting for your answer". Not while the manager itself waits for the operator, not for a session that the operator stopped, and not again until something else has opened a turn of the manager. The 30 minutes also count from the last thing that the manager was given, or every wake would be followed by such a one. The log shows which wake was such a one: it names no order and no report that was a cause.

**In Needs you** a manager is woken if it asked the operator something, if its last turn failed, but not after three in a row that failed alike, or if only the look before a turn had kept one from starting: a sign-in, another account, or an agent that is missing, unusable or silent. That look comes before each turn, so the wake waits for it as a message does. Any other reason has to be put right first. **Waiting for an account** holds a wake back until there is one.

**The operator's words and reports never share a turn,** but for the handover to a new Director or after a clear (3.1). If reports wait when the operator writes to a manager, that turn gets one line from Flux: "3 reports wait, see `flux_read`". They still wait after it. A command such as `/cost` goes without the line, and so does a turn that brings it reports anyway. The first line of each message to a session with a role says who speaks (2).

**What goes first** when several things wait: "carry on", the operator, orders, wakes. Within one of these it goes by time, and whether something is a steer counts only among those of the same sender: its steers take the first of the places that its messages have. So no manager's steer gets before the operator, nor before an order of another manager. This is one function, `queueOrder` in the protocol package, and nothing else sorts a queue. A message that waits for its files does not hold up a wake either.

- **News of a pull request, and whatever a later 3.x puts into the queue,** stand with the orders, by time.
- **A message that waits for its files** keeps back only what the same sender said after it (4-session-life, 3.2). So an older order need not wait for a file that the operator still uploads.
- **Only a message of the operator goes in place of "carry on"** (5-accounts, 3.4). An order, a wake and all other news wait behind it.
- **Tries that may cost money** (5-accounts, 3.4, point 6) begin anew with a message or an order, never with a wake or other news from Flux.

A late report (4-session-life, 2.4) is shown in the chat and wakes nobody. In a removed box's log a command is not started (1-log, 3.8). That a report in it wakes nobody is not built yet (stage 5).

If it fails here:

- **Before 3 is written:** the reports are still waiting. **After it:** the crash table (4-session-life, 3.2).
- **Not built yet (stage 5). The manager moves:** the new owner has the queue items, so it knows what was given.
- **Not built yet (stage 5). The manager is taken over:** the sleeping box may have given a report in a wake nobody else saw. It is given again. Each report carries its id. The role card has to say then that one already dealt with is to be skipped **[V2]**; today it does not.

After a long absence the reports come in the same way. The wake says how many more wait, and only those that it names count as given.

**What the operator stopped** is not started again by routine, be it a Builder or a Lead. The report of it has the code `stopped` and needs `none`. It wakes nobody and rides along: "stopped by the operator, leave it unless they ask". If its manager stopped it, or the Director above that one, the report says so. So does that of a turn which ended in another way before the Stop reached it, unless the agent had reported. An order still works, and one that comes down from the Director counts as the operator's wish. A manager that was stopped gets no wakes until the operator or its own manager writes to it.

**Who stopped a session, and who started it again,** is worked out from the log and stands in no field:

- A `session.stop` that was not refused says by its `by` who stopped it. An app is the operator. If there are several since the last start, the operator's counts, and else the newest: so no manager lifts the operator's Stop by stopping a later turn.
- It holds until a later message, "Go on" or "send now" that was not refused. The `by` of that one says who started it again. A message that is only to be known does not count, nor one that was withdrawn or removed before its agent got it, unless its agent got a message with it that had been held.
- `failed` with `interrupted` counts as stopped: fluxd went down after the stop had begun, and the turn is still written as `stopped`.
- A stop that was refused found nothing to stop, and changes nothing. The one exception: if the manager and the operator stop the same turn, the second is refused, and the operator's counts all the same, however that turn ended, or that manager could start it again. Not if the operator had it go on in between: then that Stop only came late.

**In the chat** of the app a wake is one short row: how many reports, how many of them need somebody, and from whom. It opens to the reports. What else Flux told the agent is such a row too. An order says who gave it, by role and title, and stands apart from what the operator wrote. A sender that is not in the list is called "another session", never by its id. An order that is only to be known stands apart in the queue too, and can be removed but not sent now. A report stands in the chat of its own session, and does not repeat what the agent has just said there.

**From a limited member** (not built yet, stage 5) no words of its own go into a wake: 3-security, 3.5, point 2 says what may. The wake adds "text not shown, it comes from (box)".

### 3.4 Changing and moving team members

**`flux_update` changes one session** of the caller's team, for the Director also a Builder of a Lead: never its own, and not from a subagent. Several things can be asked for at once, and what goes against another is refused before anything is done.

- **`stop`** stops the turn that runs and what it runs, and the answer waits up to 30 seconds for that. It comes first. If the rest would be refused as things stand, nothing is stopped either.
- **`title`, `close` and `open`** are one command, `session.update` (2-messages-versions, 2.5): all of it is done, or nothing.
- **`title` is refused if the operator gave the session the one it has** (4-session-life, 2.3). The answer says that only the operator can change it, in the menu of the session, and to ask for the rest without it.
- **`close` settles the session by hand** (4-session-life, 2.3). It is refused, in words that say what to do, while a turn runs, while a message waits (also one that is held), while it asks something, waits for an account or for the service, or needs the operator or an answer in another way, and for a Lead with open Builders. **A last turn that failed or was cut does not keep it open,** and the answer then says so, unless it failed so often in a row that the operator was asked to look (`failed_again`). It then ends the agent with all that it had left running, and no pull request of it is watched any more. The worktree goes by the rules for one that is settled by hand, never if the session was brought back meanwhile, and the answer says that it went with what git ignores in it, or where it stays and why. Reports that were not given yet are still given.
- **`open` brings back one that is closed.** It counts against the limit again, needs its manager to be open, and begins no turn. One that was deleted is only for the operator to bring back.

**Who closed it** stands with the place in the inbox, as `by`. If that was the operator, `flux_read` and the answer to `flux_update` say so. A manager can still open it again, but by its card it does so only if the operator asks, as with one that the operator stopped. No answer invites it to: once such a one is open again, the answer says to give it an order only if they asked for that.

If fluxd goes down after a session was closed and before the answer, it stays closed, and the next fluxd ends what is left of its agent. A manager whose turn was cut is told what it had asked for.

**Not built yet (stage 5).** `flux_update` with `box` is a normal move after the current turn (4-session-life, 3.6). The Director may move its Leads and their Builders. Flux puts a row in the Director's chat, "Moved (title) from A to B". A Lead and its Builders may be on different boxes. The Director cannot take over from a sleeping box, because that loses unsent work. It asks the operator.

**Close and settle are the same.** A manager's tool says `close`, and the app says "settle". Closing, settling and deleting a Lead are all refused while it has open Builders (snoozing it is not); the app offers to close them too: it names each and what becomes of it, closes the Builders first and the Lead last, each as any single session, and one undo brings all of them back. One that was opened meanwhile is never closed unseen. A Lead that is brought back alone leaves its Builders settled. A Lead never settles by itself (4-session-life, 2.3).

### 3.5 The Director's box is asleep

**Not built yet (stage 5),** but for the ring and points 1, 2 and 4: with one box, everybody sleeps when it does.

Leads and Builders on awake boxes go on working. Reports for the Director wait. Its row says "Away since 14:05 on (box), 3 reports waiting", and opening it lists them.

**The ring.** If a report that would wake the Director (3.3, point 2) has waited 30 minutes **for any reason** (a full context, an account that is used up, but for 3.6), the phone rings once: "(Title) needs an answer, and the Director is (waiting for an account)". It rings again only once the Director was given something and gets nothing anew. **Not if the operator stopped the Director:** they know. Time in a running turn does not count, but a turn of 2 hours does **[V2]**. Only the time counts in which the box was awake and fluxd ran, as nobody could have been woken in any other. It stands in no log, so **a restart of fluxd begins the 30 minutes anew.** The Director's own box sends it, with the report's id as the tag, so the phone shows one; for a Lead that the Director could not be told of, the tag is `stuck/` and the id of that Lead. That it also rings if the Director's box is away, and that any full box may send it, is not built yet (stage 5). Quiet hours and mute hold it like any other notification (4-session-life, 3.8). A box judges this only once it has been awake for 5 minutes, as managers are only being woken then. Once there are other boxes, it must have caught up with one of them too, if one is in reach.

**What the operator can do:**

1. Wait. On waking, the box checks that it still owns the Director, then wakes it with what waits (3.3).
2. Answer a Lead or Builder directly **[V2]**.
3. **Run the Director on another box:** a takeover (4-session-life, 3.7). No code is lost, as it has no worktree. It starts with its notes, the recent chat, the team with each last report, and the waiting reports.
4. Write to it anyway. The message waits for the box, and the app says so. After a takeover it is held.

It never happens by itself: a box cannot tell sleep from a broken network, and guessing would make two Directors. If the box is about to sleep, a normal move keeps everything.

### 3.6 The Director's account has run out

It is Waiting for account. Its row in the list says so, the open session says until when, and the phone is told once for the box (5-accounts, 3.3). **That is ring enough:** as long as the Director waits for an account that the phone was told of, what waits for the Director rings nobody, and the same goes for an open Lead without a Director. If that notification is switched off, or nobody was told for another reason, the phone rings after 30 minutes as in 3.5. Once the account works again and the Director still gets nothing, those 30 minutes count from then. How many reports wait is not shown. The operator can wait for the reset, pick another account for that box, or answer a Lead directly.

**Not built yet:** that its box switches to the next account and the Director carries on (5-accounts, 3.3; stage 6), and that it is moved to a box with an account to spare (stage 5).

### 3.7 When a Lead or the Director is stuck

If a report that would wake a Lead has waited as long as in 3.5, the Director is woken once about it, with the reason and what waits, and not again until the Lead was given something. If the operator stopped that Lead, this wakes nobody and only rides along with the next wake. A Lead of which the Director was not told is something that waits for the Director, so that one can be stuck over it too.

**Who rings.** A session with a manager never does, whatever it needs and also if only the operator can put it right: its manager is woken, and asks them. A top-level session that is down rings the phone **[V2]**. So does a Director that enters Needs you after `failed` or `cut`, with a full context, or because a sign-in was found (5-accounts, 3.6), at once.

**With nobody above it that could answer** (there is no Director, or its Lead is closed or deleted), a Lead or a Builder rings at once like an ordinary session, but only when it needs somebody and never because it has finished. The same if its manager goes away while it needs something. The app counts it under Needs you by the same rule. A Lead that gets nothing then rings in the way of 3.5, as there is no Director to wake.

**An agent can ring by itself** with `flux_push`, if nobody is above it: the Director or an ordinary session, never a Lead, a Builder or a subagent. It counts as Needs you: not sent if that is switched off, and the agent is told so. In quiet hours or a mute it is held, a later one takes its place, and it is dropped if the operator wrote to the session or looked at it by then **[V2]**. If the agent rang in a turn, the phone does not ring again because that turn is over or ends with a question **[V2]**, only if it failed. Once the operator wrote to it since, what comes after that is something new, and rings.

**One trouble, one ring.** A sign-in, another account, or an agent that is missing, unusable or silent is about the box. So of all in teams, the Director with them, only the first one rings for it as long as that one still has it. Ordinary sessions ring each for itself.

## 4. Known limits

Points 1 to 3 come with the takeover, which is not built yet (stage 5).

1. **A Director taken over by force forgets what it did not write down.** Its notes may be an hour old. Notes, reports and chat cover most of it. Copying the agent's own history everywhere would cure it; 1-log rules that out for size.
2. **A report can be given twice after a takeover.** Rare; the id lets the agent skip it.
3. **An order acted on just before a box slept** can look unanswered. After a takeover it shows as held, and the operator may send it a second time. Rare.
4. **Everyone's box asleep:** nothing runs and nothing rings.

What follows is about the team as it works today. All of it is rare, or costs a wake or a ring too many, and not one too few, unless it says so.

| What happens                                                                                                                                                                                                                                                            | Since |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| **Restart.** How long something has waited for a manager stands in no log, so the 30 minutes of 3.5 begin anew                                                                                                                                                          | #523  |
| **fluxd is killed as a ring goes out.** Before it was sent, it comes once 30 minutes have gone by again. After it, but before that was written, it comes twice, and the phone shows one                                                                                 | #523  |
| **One trouble, one ring.** Once the session that rang for it is closed or put right, another of the team that has the same trouble does not ring for that. **That is a ring too few.** If something waits for a manager among them, its own ring comes after 30 minutes | #523  |
| **A held ring of an agent goes out though the operator had the session open,** if it still works: a turn is marked as seen only once it has ended                                                                                                                       | #524  |
| **An agent's own ring is lost** if fluxd ends in the moment between writing and noticing it and stays off for over 10 minutes. The end of that turn rings as usual                                                                                                      | #524  |
| **More than 20 failed orders, or 20 reports that need nobody, for one wake:** the rest waits for the next one, and the wake says how many                                                                                                                               | #516  |
| **The disk is full as the last result of a `close` is written.** The session is closed, and its command stays `started` until fluxd starts again                                                                                                                        | #510  |
| **Conflicts end a wait for a pull request after one look.** An agent that has just pushed what settles them, and waits without naming the commit, can be woken for ones that are gone, if it was not told of them before                                                | #519  |
| **A push that never arrives, after conflicts that the agent was told of.** It waits for the new commit, GitHub stays at the old one, and it hears of that only after 2 hours, as while the conflicts stand nothing else is said of the commit                           | #563  |
| **More than 100 checks on one commit:** GitHub gives the first 100, and the message says so                                                                                                                                                                             | #519  |
| **A Stop on a session that does nothing is refused,** so it does not keep its manager from giving it work                                                                                                                                                               | #495  |
| **The notes of a manager can be an hour old** when its history is lost, and those of the last turn can come into the log a turn late if that was only a command and fluxd is killed                                                                                     | #522  |
| **The search does not find the words of a wake, an order or a report.** They are found by opening the row                                                                                                                                                               | #511  |
| **After a command or a changed setting all managers are worked out anew,** once: about 0.4 s with 110 Leads, 25 ms with 10                                                                                                                                              | #523  |
| **A, B, then A again as the Director:** if B was given no report, A gets no handover, and so not the notes of B                                                                                                                                                         | #527  |
| **An order of a former Director that comes to nothing after the handover,** such as one that expires later, is told to nobody. It stands in the chat of that one. **That is a word too few**                                                                            | #527  |
| **fluxd is killed in a turn of a manager.** Nobody can tell what the agent still has, so its card and the handover come again                                                                                                                                           | #527  |
| **A Director that notes nothing down** gets the notes of the one before again after a clear                                                                                                                                                                             | #527  |
| **A question that the former Director was given and left without an answer** wakes nobody at the new one. It stands in the handover, which comes with the first message to it. **That is a wake too few**                                                               | #527  |
| **A session that nobody writes to stops after its third loss of background work,** and a restart of fluxd that ends such work counts as one (4-session-life, 3.2). It is in Needs you then, or its manager gets a report                                                | #528  |
| **The disk has damaged the entry of a Stop that the operator gave,** and no other box has a good copy. Nothing shows then who stopped that session, so its manager may have it go on                                                                                    | #503  |
| **While a box looks whether a `fresh` order may be done,** the session counts as one that its manager had go on. If the order is refused, that is over                                                                                                                  | #513  |
| **Two managers give an order with one and the same id.** It is done once, and both are told if nothing comes of it                                                                                                                                                      | #516  |
| **Nothing of the app was tried in Safari or on a real iPhone**                                                                                                                                                                                                          |       |

## 5. Left out on purpose

- Automatic takeover, a stand-in Director, voting. More than one Director, or one per box.
- Changing what a session reports to after it is opened. A chain deeper than three.
- Choosing a box by load. The Director sees the load and decides, once it can choose a box (stage 5).
- V2's hold on orders while the operator is talking to a session.

## 6. Open questions for the operator

None.
