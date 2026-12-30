# 6. The Director and its team

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[V2]** read in V2's manual, records or code and kept, **[assumed]** not tested. Nothing here depends on a test of its own.

## 1. What this settles

1. One shared value names the Director's session. Whatever happens to boxes, at most one session is the Director.
2. Leads report to "the Director", not to a session id, so a replaced or taken-over Director keeps its team.
3. Orders and reports are entries in a log. They wait for a sleeping box, and each is acted on once.
4. Nothing takes over by itself. When the Director's box sleeps, the team works on, its reports wait, and the operator is told and can take over with one tap.
5. V2's tiers, limits, report fields and wake rules stay.

## 2. Records and states

| Record                                       | Written by                           | Body                                                                                    |
| -------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------- |
| `setting/director`                           | a full box, on an app's command only | the Director's session id                                                               |
| reports-to, in `session.created`             | the box that opens it                | nobody, `director`, or a Lead's session id. Fixed for life                              |
| `report`, one per report id                  | the reporting session's owner        | turn if any, kind, needs, status, next                                                  |
| `queue` item from Flux (4-session-life, 2.1) | the manager's owner                  | the wake text and **the ids of the reports in it**                                      |
| `notes`, one per manager                     | the Director's or Lead's owner       | its notes file, up to 64 KB, written if changed, at most once an hour and before a move |

**A report is waiting until a `given` queue item of its manager names it,** or names a later report of the same session as "up to and including". That one rule stops a report being lost or given twice. A wake that would be held or removed (a Stop, a takeover) is dropped instead, so its reports are waiting again.

**Roles** follow the tree **[V2]**: the Director; Leads, which report to it; Builders, which report to a Lead; and ordinary sessions, which report to nobody. A Builder opens nothing. At most 8 Leads may be open, and 8 Builders under each. That number is a setting (4-session-life, 3.8). A settled session does not count.

**Report fields [V2].** `kind`: `progress`, `done`, `blocked`, `question`. `needs`: `none`, `manager`, `operator`. Flux itself writes a `stopped` report, with the reason, when a managed turn ends without one, and **whenever a managed session enters Needs you without one**, turn or no turn: a failed fetch, a crash loop, messages held after a takeover (it lists them, so the manager can send them again). For a sign-in that was found (5-accounts, 3.6) its `needs` is `operator`. A turn that ended `out` writes none, with one exception: when the service cannot be reached (5-accounts, 3.4), the session writes one when it first stops for that, and one when it goes to Needs you. The tries in between write none.

**Tools.** V2's eight, with small changes, and three new ones:

| Tool                                                  | Who            | Change from V2                                                                                                                                              |
| ----------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flux_report`, `flux_pr`, `flux_choices`, `flux_push` | as in V2       | none                                                                                                                                                        |
| `flux_open`                                           | Director, Lead | optional `box`; the default is the caller's own                                                                                                             |
| `flux_send`                                           | Director, Lead | also takes the id of an order to withdraw                                                                                                                   |
| `flux_read`                                           | Director, Lead | with no target it shows what a wake would, so no text from a limited member (3.3), and also lists the boxes: awake or away since when, load, account in use |
| `flux_update`                                         | Director, Lead | `close` replaces archive (it settles the session); `box` moves it (Director only)                                                                           |
| `flux_worktree`                                       | every session  | new (4-session-life, 3.5)                                                                                                                                   |
| `flux_show`                                           | every session  | new: puts a visual in its own chat (3-security, 3.7)                                                                                                        |
| `flux_send_file`                                      | every session  | new: gives the person a file from the shared files folder of the box, and copies it there if it is elsewhere (4-session-life, 2.1)                          |
| `flux_account`                                        | Director       | new: sets a box's current and next subscription (5-accounts, 3.2)                                                                                           |

## 3. Flows

### 3.1 Making and replacing the Director

1. The operator opens a session as the Director, or picks one that reports to nobody. The box writes `setting/director`.
2. Every box works out roles from that value. The former Director becomes an ordinary session, and the Leads report to the new one.
3. The new one's first message holds the team list, the former Director's notes, each Lead's last report, and any report not yet given. It names each Lead's last report as "up to and including", so older ones are dealt with.

When a box joins the network, its own Director becomes an ordinary session, and its Leads report to the network's Director. That one's next wake gives, as in step 3, each of those Leads' last report and any not yet given, and names the last as "up to and including", so older ones are dealt with.

If two phones do this at once through boxes that cannot reach each other, one wins once the logs meet, and the other session becomes an ordinary one. Very unlikely with one operator.

A session checks that it is still the Director before each turn, and the target of an order checks it again (3.2). So a replaced Director that wakes on a box that slept can give no orders. The Director's session cannot be deleted until another is chosen.

### 3.2 An order to a session on any box

1. The tool call makes a `command` in the log of the manager's box, naming the target session, good for 24 hours. The tool answers at once: "delivered", or "saved, (box) has been away since 14:05, it gets this when it wakes".
2. The target's owner checks that the sender is this session's manager now, that the sender's real owner wrote the order (a late one is refused; 4-session-life, 2.4), and that it is in time. For a session on a limited member, the full box that passes the order on makes these checks.
3. It writes the queue item and the result in one go. The order runs as a turn, or steers a running one: managers steer by default, whatever the operator has set for their own sends (4-session-life, 3.3).
4. If the order was refused, failed or not done in time, that goes into the manager's next wake, and causes one.

If it fails here:

- **The manager's box dies before 1 is on disk:** nothing was sent. **After it:** the order is sent, and the "carry on" message lists the orders saved in the cut turn, so that they are not repeated.
- **The target's box sleeps:** the order waits. On waking the box does all waiting commands before starting a turn, so an order and its withdrawal cancel out. Friday's order does not run on Monday.
- **The target's box dies during 3:** all or none of it is on disk. The same id is done once.
- **The target moved or was taken over:** the command names the session, so the new owner acts on it.

`flux_open` is the same with a box as its target, and the result carries the new session's id. The manager's box checks the limit on open sessions first, counting opens not yet answered. A missing repo is cloned by its name (4-session-life, 2.1). An order to several sessions is one command each.

### 3.3 Reports and wakes

1. When a managed turn ends, its owner writes `report`, `turn.ended` and the state in one go. On Claude the Stop hook asks once for a missing report **[V2]**.
2. It wakes the manager if kind is `done`, `blocked`, `question` or `stopped`, or needs is not `none`. Other reports ride along, or go after 60 minutes. Wakes gather for 5 seconds, are 2 minutes apart, and never interrupt a turn **[V2]**.
3. The manager's owner writes the queue item naming the reports, as `given`, with the new state, in one go. Then it hands the text to the agent.

A late report (4-session-life, 2.4) is shown in the chat and wakes nobody. In a removed box's log a report wakes nobody and a command is not started (1-log, 3.8).

If it fails here:

- **Before 3 is written:** the reports are still waiting. **After it:** the crash table (4-session-life, 3.2).
- **The manager moves:** the new owner has the queue items, so it knows what was given.
- **The manager is taken over:** the sleeping box may have given a report in a wake nobody else saw. It is given again. Each line carries its id, and the role card says to skip one already dealt with **[V2]**.

After a long absence the reports come as one wake, oldest first: 20 in full, then "N more, see `flux_read`". All count as given.

**The operator stopped the manager:** it stays stopped. Wakes wait until the operator writes to it.

**From a limited member** no words of its own go into a wake: 3-security, 3.5, point 2 says what may. The wake adds "text not shown, it comes from (box)".

### 3.4 Moving team members

`flux_update` with `box` is a normal move after the current turn (4-session-life, 3.6). The Director may move its Leads and their Builders. Flux puts a row in the Director's chat, "Moved (title) from A to B". A Lead and its Builders may be on different boxes. Closing, settling and deleting a Lead are all refused while it has open Builders; the app offers to close them too. A Lead never settles by itself (4-session-life, 2.3).

The Director cannot take over from a sleeping box, because that loses unsent work. It asks the operator.

### 3.5 The Director's box is asleep

Leads and Builders on awake boxes go on working. Reports for the Director wait. Its row says "Away since 14:05 on (box), 3 reports waiting", and opening it lists them.

**The ring.** If a report that would wake the Director has waited 30 minutes **for any reason** (away, stopped, out of accounts), the phone rings once: "(Title) needs an answer, and the Director is (away)". Time in a running turn does not count, but a turn of 2 hours does **[V2]**. Any full box may send it, with the report's id as the tag, so the phone shows one. Quiet hours and mute hold it like any other notification (4-session-life, 3.8). A box judges this only once it has been awake for 30 minutes and has caught up with another box, if there is one in reach.

**What the operator can do:**

1. Wait. On waking, the box checks that it still owns the Director, then gives it one wake with everything.
2. Answer a Lead or Builder directly **[V2]**.
3. **Run the Director on another box:** a takeover (4-session-life, 3.7). No code is lost, as it has no worktree. It starts with its notes, the recent chat, the team with each last report, and the waiting reports.
4. Write to it anyway. The message waits for the box, and the app says so. After a takeover it is held.

It never happens by itself: a box cannot tell sleep from a broken network, and guessing would make two Directors. If the box is about to sleep, a normal move keeps everything.

### 3.6 The Director's account has run out

Its box switches to the next account and the Director carries on (5-accounts, 3.3). With none left it is Waiting for account: "Waiting for an account until 14:05, 3 reports waiting", with the ring of 3.5. The operator can wait for the reset, pick another account for that box, move the Director to a box with an account to spare, or answer a Lead directly.

### 3.7 When a Lead or the Director is stuck

If a report that would wake a Lead has waited as long as in 3.5, the Director is woken once about it. A top-level session that is down rings the phone **[V2]**. So does a Director that enters Needs you after `failed` or `cut`, with a full context, or because a sign-in was found (5-accounts, 3.6), at once.

## 4. Known limits

1. **A Director taken over by force forgets what it did not write down.** Its notes may be an hour old. Notes, reports and chat cover most of it. Copying the agent's own history everywhere would cure it; 1-log rules that out for size.
2. **A report can be given twice after a takeover.** Rare; the id lets the agent skip it.
3. **An order acted on just before a box slept** can look unanswered. After a takeover it shows as held, and the operator may send it a second time. Rare.
4. **Everyone's box asleep:** nothing runs and nothing rings.

## 5. Left out on purpose

- Automatic takeover, a stand-in Director, voting. More than one Director, or one per box.
- Changing what a session reports to after it is opened. A chain deeper than three.
- Choosing a box by load. The Director sees the load and decides.
- V2's hold on orders while the operator is talking to a session.

## 6. Open questions for the operator

None.
