# 3. Security

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[proved]** tested here, **[V2]** read in V2's code or records, **[docs]** read in a product's documentation, **[assumed]** none of these.

## 1. What this settles

**A full box is fully trusted. If one is taken over, treat every full box as taken over,** because each can run code on all the others. Nothing here tries to limit a full box while it is a member. What must hold is:

- **(a)** a limited member cannot harm or read other boxes. An account that is signed in on it is only as safe as that box (3.4);
- **(b)** a removed member gets nothing new and gives no orders, also not to a box that was asleep;
- **(c)** the relay cannot read or forge messages;
- **(d)** a stranger cannot join.

V2's encryption stays. Full boxes and apps share a plain member list, with no signatures. One command at one full box's terminal is enough to get back in.

## 2. Records and states

### 2.1 Members

| Type               | Is                                               | May                                                                                 |
| ------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| **App**            | one browser profile on one device                | everything                                                                          |
| **Full member**    | a box                                            | everything: hold all logs, command any box, change settings, add and remove members |
| **Limited member** | a box that runs code we do not trust, such as CI | run sessions it is told to run, and report on them                                  |

**A member has one type for good, and to change it, it is removed and added again. (a)** Otherwise one thief could make every other full box count as limited, without anybody being shown it:

1. The type a box first stored for an id stays. A later `add` with another type is ignored: not stored and not passed on. The box says so once in its own output.
2. So a box's own type is the one it was set up or joined with, whatever others write.
3. If both types of an id that a box does not know yet come together, in one message or during one wait (2.4), the less powerful one counts, in whatever order they came.
4. A type a box does not know counts as Limited. Two such types are still two: they are compared as they are written.
5. No honest member writes a second type for an id: a new member makes a new key for each link (3.1), and Keep repeats the type as it is written (2.4).

### 2.2 Keys

| Key                        | Held by                         | For                                                              |
| -------------------------- | ------------------------------- | ---------------------------------------------------------------- |
| X25519, permanent          | every box and app               | proving who it is **[V2]**                                       |
| X25519, one per connection | both ends, in memory            | old recordings stay unreadable if a permanent key leaks **[V2]** |
| Push key                   | full boxes, in an entry         | notifications                                                    |
| Release keys               | offline; public halves in fluxd | checking updates **[V2: ADR 0022]**                              |

A member's id is the first 22 characters of the base64url SHA-256 of its permanent key. A box's id is also its room at the relay.

### 2.3 The encrypted channel

As in V2, section 3 of its protocol document: both permanent and both one-time keys and a hash of both opening messages go into HKDF-SHA-256, giving one AES-256-GCM key per direction. The nonce is a counter. Compression comes before encryption.

| Change                                                                   | Needed for                                                                                        |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Label `flux-v3`                                                          | None of the four; keeps V2 and V3 apart                                                           |
| A frame must carry exactly the next counter, or the connection is closed | (c): in V2 the relay could drop single frames unnoticed                                           |
| The host proves its key to the relay (2-messages-versions, 2.2)          | (a), (b): else such a member could take a sleeping box's room                                     |
| Between boxes, plain `ws://` on direct routes                            | None: a private address has no certificate. Someone on that network sees what the relay would see |
| The opening hello carries `commit`, on every connection                  | (d): 3.1. The relay cannot tell a pairing from any other connection                               |
| The box seals nothing until a frame from the caller has opened           | (c): below                                                                                        |
| Apps' private keys can be used but not copied out                        | (d)                                                                                               |

**A hello proves nothing.** Anyone can send one with a member's public key, or play an old one again. Whatever the other side sealed for it could be read later by whoever steals that member's permanent key. So:

- the box seals nothing until the caller's first frame has opened. The code refuses to;
- the caller's first frame holds nothing private: `pair`, or an empty part of its member list (`records: []`, `more: true`). It sends the rest when the first frame of the box has opened. So member records still come first.

What went wrong with a frame stays on the side that saw it. The other end only sees the connection close.

A box answers only members, and tells a removed one that it was removed. A stranger gets no answer unless pairing is open, as in V2. **(d)**

### 2.4 Member records

Each box and app keeps its own list, outside the log:

| Record   | Fields                                                                                        |
| -------- | --------------------------------------------------------------------------------------------- |
| `add`    | id, type, public key, time, **added through**: which box, and `name` if there is a usable one |
| `remove` | id, and time if known. Only the id decides                                                    |

1. Both are taken from apps and full boxes, never from a limited member. **(a)**
2. **A `remove` is final and wins over every `add` of that id, in any order.** One that comes back has a new key and id. So any two lists merge to one answer. **(b)**
3. The whole lists are exchanged first on every connection. A new record goes out at once. Apps carry them too, until each box has them. **(b)**
4. Records are kept and passed on as the exact text received, and what a box does not know is ignored.
5. **`name`** is what the new member sent at pairing (3.1), up to 200 characters, and what the app shows. If it is missing or unusable the writer leaves it out and the reader ignores it: the record stays valid, and the app shows the id. It is a label only and decides nothing. If several `add` records of one member differ, the newest one's name is shown.
6. A limited member is given only the full boxes and what was removed. It serves nobody else. **(a)**

**During the wait** (1-log, 3.2) a box exchanges only records. A removed box can stand at the door and would often be first. **(b)** When the wait ends, there is one rule, applied once:

> **Whoever is named as removed, by anyone, is not served, and nothing it brought is taken. Whoever nobody names is believed.**

- Someone named, but not by a member that is believed, is **in dispute** and is told "refused, see (box)". That box's page and terminal show who named whom.
- **Only `fluxd members remove` at that box settles it.** It counts above everything, and frees those whom only the removed one had named. At a limited member the command settles only that box's own dispute.
- A `remove` from a member nobody has named counts at any time, but frees nobody, as that member may have been lied to.
- Until it is settled it is stored, also when the box sleeps again. Otherwise a thief would win by being alone there at the next wake.

_Example._ T was removed while B slept. A tells B so. T says that A was removed, and brings a machine of its own. B serves neither, and takes nothing from either. If C, whom nobody names, also says that T was removed, T is out for good at once, but A stays refused until `fluxd members remove T` is run at B. A's entries still reach B through C.

**What an app does with a removal it heard from only one box:** it asks the operator before it believes it or passes it on. **Until that is answered, the app uses neither the box named nor anything it brought.**

Two things follow, as a removed box can bring a machine of its own that says the same:

- **Every box that is named as removed is asked for its list, however many name it,** until the operator has answered, up to 24 on one connection. It is given an empty list and no work.
- **The word of a box on itself is none.** To be used, it has to be known from another box that nobody names, or be the one the app was paired at. And a removal that two boxes told of is passed on only if neither of them came through the other, or is known from the other alone.

**New members are shown.** Every app shows each member it newly learns of, whenever that is: "New member U, added through X. Keep or remove?" **An app that has just been paired shows the whole list once, in the same way.** **If its only "added through" is a removed member, no box serves U until this is answered.** Keep writes a new `add` through the connected box, **with the type exactly as that box's first record of the member has it,** also if the box does not know that type. **(b)**

**Tried on a model, not in code** (a small script, not kept in this repository): 3 honest members, 2 thieves, every false removal, every choice of who arrives during the wait. That nobody named is served follows from the rule and needs no test. What the model found:

- **Honest boxes are often refused** when thieves lie: at least one in 1,548 of 1,792 cases, even if all honest members know of the removals. These count every lie equally, so they are not likelihoods.
- **A thief that nobody in the wait knows of can have honest members removed for good,** also with honest ones there: 31,059 of 114,688 cases in which they know different removals.
- A member that was lied to earlier can do the same: 3,888 of 21,504.
- If the one who knows comes after the wait, the thief is served until then, or longer if it lied.

_Not in the model:_ false `add` records, apps, limited members, and all that follows the wait.

### 2.5 The relay, treated as hostile

**As the carrier of messages**

| It can                                                                  | Effect                                                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| See addresses, times, sizes and public keys                             | It knows how many boxes and apps there are, and when and how much they are used. Not content, names or sessions |
| Refuse to serve                                                         | The phone is cut off. Boxes that reach each other directly go on                                                |
| Drop, repeat, change or reorder frames, or send them to the wrong guest | The connection closes and is made again. Nothing wrong is accepted                                              |
| Delay                                                                   | A connection is given up after 75 seconds of silence. Commands have an end time                                 |
| Keep one box apart from the others                                      | It may miss a removal (section 4)                                                                               |

**As the server of the app's code.** Whoever controls it can serve a changed app that reads everything and acts as the operator. **Encryption does not help against that,** here or in any web app. So _the relay's operator must be trusted for the app, not for the messages._

### 2.6 What each party holds if stolen or taken over

| Party                                    | Can read                                                                                                                                                                                                                                                                  | Can do until removed                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Full box**, unlocked or its key copied | **Count every full box as taken over.** All messages of all sessions, including any secret typed into a chat. Settings, account names and email addresses, repo names. Its own details, worktrees, agents' logins and git keys. Files and details on boxes that are awake | **Run code on every other box**, and there copy that box's key, logins and git keys. Change settings, delete sessions (7 days to undo), add and remove members |
| **Phone or browser**, unlocked           | Everything the app shows                                                                                                                                                                                                                                                  | Everything                                                                                                                                                     |
| **Limited member**, wholly controlled    | Its own sessions, the settings it was sent, public keys of full boxes, its own logins and git keys                                                                                                                                                                        | Lie about its own sessions, or stop. Use the logins it holds, also outside Flux (3.4). Nothing on another box                                                  |

- After removal a member gets nothing new. **What it has copied it keeps,** also a chat that is deleted later, since it does not hear of that. There is no remote wipe.
- An agent runs as the same user as fluxd, so on a full box it can do whatever that box can.

## 3. Flows

### 3.1 Adding a member

One flow for the first app, another device, another box, and after losing all apps.

1. **Open.** Run `fluxd pair` at any full box's terminal, or tap "Add a device" or "Add a box" (Full or Limited) in an app, which asks the box it is connected to. That box makes a secret that works once, for 10 minutes; three wrong tries end it **[V2]**. **(d)**
2. **Show.** A QR code for a device, or a line for the new machine's terminal, `fluxd join <link>`. Both are `https://<relay>/#<box public key>.<secret>`. The part after `#` never reaches a server's logs. Whatever follows a second dot is ignored. **(c), (d)**
3. **Prove.** The new member connects to that box and sends its keys and name, with an HMAC over both sides' keys made with the secret **[V2]**, and `reveal`: the random bytes behind the `commit` of its hello. If they do not fit, the box refuses and shows nothing. It also says what it is, in `as`: `app` or `box`. The app and `fluxd join` always do. **(c), (d)**
4. **Approve.** The new member's screen and the one from step 1 show the same six digits, made from the secret of their handshake and from `reveal`. The new member shows them only once it has the box's hello and has sent `pair`. The operator compares them and approves. The approval counts for that member on that connection only, and a new connection has new digits. While the operator compares, the box sends `{type: "wait"}` now and then, so that the new member does not give up on a silent connection (2-messages-versions, 2.3). It says nothing else, and a type that a reader does not know is ignored. If `as` does not fit the link, such as a phone that opened a link for a box, the screen warns first. If it says nothing, or something unknown, the screen says "It does not say what it is." Neither is a reason to refuse, nor a defence, as an attacker says what fits: only the digits are. An approval has no time limit, so whoever opened the pairing cancels it when its screen goes away. **(d)**: otherwise whoever scans the code first is in, with every power.
5. The box writes the `add`, tells the others, and gives the new member the list. A box then joins the log (1-log, 3.8).

If it fails here: before 5 nothing is stored. After it, the new member connects again and is known by its key.

**Why the digits are made this way.** They are an HKDF output of their own, with the label `flux-v3 digits`, over the secret and hellos of the handshake and `reveal`. Two simpler ways can be forged, each in seconds **[proved]**:

- **From the new member's public keys.** These cross the relay in the clear. Someone with the link who runs the relay holds the new member back, makes keys until one gives the same digits, and is first with it.
- **From the handshake alone.** Whoever answers sees the caller's hello first, and can try nonces until the digits are the ones it wants. Someone who swaps the link for one to a box of their own could so show the new member the same digits as the real box shows for them.

Now the caller is bound to `reveal` before it sees the answer, and the box has to answer before it knows `reveal`. So neither side can choose the digits, and nobody else can work them out.

**What is left,** for an attacker who runs the relay, can hold back, reorder and repeat what both sides send, and connects as often as the box lets it:

| The attacker                                                                  | What it can do                                                                                                             | Chance that the digits match                                                   |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| can read the link, but not see the new member's screen                        | It does not know which digits to look for. Connecting more often does not help, since the link lets one connection through | 1 in 1,000,000 for each approval                                               |
| can read the link, and sees that screen before anyone approves                | It holds up to 20 connections open, and uses the link on the one with the same digits, if there is one                     | 20 in 1,000,000 each time a new member shows digits: 1 in 50,000 for each link |
| can change the link, so that the new member connects to a box of the attacker | The same, as that box knows the digits once it has `reveal`. It can no longer make them match                              | The same: 1 in 50,000 for each link                                            |

**Who can change the link still has the new member itself:** that one trusts the wrong box, and so the wrong network, whatever its screen shows. What is typed there the attacker reads. The digits protect the real network, not the new member. So a `fluxd join` line has to travel by a way that nobody else can write to, and digits that differ mean: remove what was just joined and make a new link.

**This rests on five things.** The code in `packages/protocol` sees to them, as long as the box answers strangers through an open pairing only, and closes them when it ends (rule 1):

- `reveal` is new for every connection and is made inside that code. One used twice would be known to the first box that got it, which could choose the digits on the second connection;
- the box compares `reveal` with `commit` before it has any digits. A `pair` in which it is missing or wrong is refused, and is a wrong try;
- the new member sends `reveal` only after it has taken the box's hello, and takes one hello for each connection;
- the 20 connections of rule 1 are counted when the box answers, and a pairing takes a `pair` only from a connection that it answered itself;
- an answered connection has no digits until a good `pair` has come in.

And these rules hold:

1. While pairing is open, a box answers at most 20 connections from strangers. Then the pairing ends. They are counted when the box answers and not when `pair` arrives, since an attacker knows its digits before that and can leave if they do not suit it. **When a pairing ends, the box closes the connection of every stranger it answered,** except the newcomer that waits for approval. Otherwise an attacker could end one pairing after another, keep 20 connections from each, and have more to choose from at the next link.
2. One newcomer waits for approval at a time. The approval names its key and its connection. If that connection closes, the pairing ends and needs a new link.
3. The approving screen never changes the digits it shows. Another newcomer is another question.
4. A new member shows digits once for each link. It never connects again by itself, and a new try, also by hand, needs a new link. **For each new link it makes a new key,** an app as well as `fluxd join`: the new link may be for another type, and an id has one type for good (2.1). Once it is approved it is a member. If its line drops then, it connects again with the same key, as the type is the same. For a box a new key is as in "Coming back" (1-log, 3.8): it remembers its old id.
5. When a pairing ends without a new member, the box says why, and the first reason stays: used, three wrong tries, too late, too many connections, or the newcomer went away.

### 3.2 Getting back in

- **All apps lost:** `fluxd pair` at one full box's terminal.
- **Two apps removed each other:** both are out. The same command.
- **A thief is removing the operator's apps and boxes:** `fluxd members remove <the thief's>` at one full box, then `fluxd pair` there. Honest boxes now held as removed join again and keep their log, history and worktrees (1-log, 3.8).

### 3.3 Removing a member, and a lost box

1. In the app: Remove, or `fluxd members remove` at a full box's terminal. **It is always done through another full box than the one being removed,** because what is kept is written there. If none can be reached, the app stops using that box at once, says "not removed yet", and finishes the removal, list included, with the first other full box it reaches. If there is no other full box, there is nothing to remove it from: start a new network on another box, and let a limited member join it with `fluxd join --fresh`. To replace a box that still works, add the new one first. The operator says whether the member was lost, and since when.
2. The app lists **all** members, newest first, each with what it was added through and when this box first heard of it. **`fluxd members remove` shows the same list and asks the same question, and keeps what is not chosen.** **(b)**
   - **Only members first heard of since the loss are ticked. The app in hand and the box it is connected to never are,** nor the box at whose terminal it is run.
   - "First heard of" is when the connected box first received the record, not the record's own time, which a thief can write. What a box got on joining counts as older.
   - That time is the box's own note. A second or newer record of the same member does not change it, it is never in a record, and no box gives it to another. An app gets it in `heard`, beside `records` in the `members` message: the id of each member and the time, in milliseconds. If a member is not in it, the app says nothing about when.
   - What is ticked is removed too. **What is left unticked is kept.** If it was added only through the removed member, it gets its new `add` (2.4) in the same step.
3. Each box that hears of it, at once: closes connections to that member, takes nothing more from it, and starts none of its commands (1-log, 3.8). "3 of 4 boxes know" stays on screen until all do.
4. The removed member is told so and shows it. It stops nothing by itself.
5. The connected box makes a new push key. The app doing the removal signs up at once, every other one when next opened. After a removal at a terminal, that prints "open Flux on each device". **Until then only the removed box can write to that one's lock screen** (section 4). **(b)**

**After a theft** the app says that removal does not undo what was done before it, and shows what is left to do:

- **boxes on which that member ran something** in the last 30 days, or since it was lost. Code may still run there and keys may be copied. Remove them and add them again with `--fresh`;
- **settings changed, sessions deleted and sessions taken over in its logs** since then, also ones that arrive later, each with a way back;
- sign that machine out of each agent account (names shown), remove its git keys, change secrets that were typed into chats;
- take over its sessions (not those of a limited member).

### 3.4 Settings in a repo that steal the account

**Threat.** A repo's own `.claude/settings.json`, and so any pull request, can send the account's token to any address or put in another key, as soon as a session starts there. Claude does not ask first. A file that changes while a turn runs, as a pull does, takes effect at that turn's next request, and an address added that way got the person's sign-in **[proved on a stand-in]**.

**The guard,** on every box, is in 5-accounts, 3.6: nothing found is used without the person's yes, and every Claude is started with the rest held off, as far as Claude allows (its gaps are in 5-accounts, 3.6 and section 4, limit 5).

**What is left:**

- The guard is proved on a stand-in, with a subscription as the picked account. **It must be tested with an API account as the picked one before API accounts ship.** Also not proved: Anthropic's real servers, real cloud providers, Linux, managed settings, certificate settings in a repo, and that we know every name that can redirect traffic.
- **Hooks and MCP servers in the repo still run commands,** as the user, and can read that box's logins. So the guard does not make an untrusted repo safe. Code that is not trusted, such as that of pull requests, belongs on limited members only, with a git key that can do no more than their work needs.
- **Any account can be added to a limited member, and each one there is a login that such code can take.** The app advises keeping few and says why (5-accounts, 3.1). It never blocks. A login that was taken works outside Flux, past any limit set in Flux, until it is signed out or its key is withdrawn at Anthropic. It can use up an account that other boxes share, so that their work stops too, and an API key costs money up to the limit in the Anthropic Console. Nothing in (a) to (d) depends on how many accounts there are.

### 3.5 How a limited member is held to its limits

Full boxes enforce all of it.

**What it is given** (`give`, 2-messages-versions, 2.4): commands for it with their attachments; its own lost entries; the list of full boxes **and what was removed**; names, limits **and this month's spending by other boxes** of the accounts it holds; that one of its sessions was deleted or brought back; the marks `place` and `seen` of its own sessions, without which it could not tell that one is settled; settings for it by name, and the shared settings marked with an asterisk in 4-session-life, 3.8. Model, effort and agent instructions are among them, since it runs agents on its own box; notifications and theme are not. Changes follow at once. Never an unmarked setting, a log, the session list, or anything else about another box.

**What it may send:** answers, and entries of its own logs. If it sends a request, the connection is closed.

**What counts in its logs.** Everything else is stored and has no effect:

| Kind                                                                                                                      | Only if                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `box.info`, `account.state`, `account.using`                                                                              | about itself. They act on itself only                                                                                                                              |
| `command.result`                                                                                                          | the command was for it                                                                                                                                             |
| `session.created`, `session.state`, `queue`, `msg.user`, `msg.agent`, `turn.ended`, `choices`, `note`, `visual`, `report` | the session's id starts with its box id. Each count and cost in `usage` counts only if it is not below zero and the account is one the operator chose for that box |

All of this serves (a). So it cannot claim another session, take part in ownership, delete, or change a setting.

1. **Sessions never move to or from it and cannot be taken over from it,** also after its removal. An attacker may have written their history, and an agent would take it for its own past.
2. **None of its words go into an agent's prompt by themselves.** They could steer the Director, which can command every box. A wake is built only from:
   - fixed words: a report's kind and needs, a result's state and a code from the known list;
   - the title and "reports to" from the **manager's own command** that opened the session. A session that no such command opened reports to nobody;
   - account names from the shared `account` entries. An unknown one is "an account".

   A manager that reads its text on purpose gets it marked as untrusted.

3. At most 50 new logs and 100 MB of entries a day. Above that, full boxes stop copying from it and say so. Otherwise it could fill every box's disk, or make the list of logs that boxes exchange endless.
4. Its stamps raise nobody's.

### 3.6 Who may ask for what

| Asked by                                              | Allowed                                                                                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                                                   | everything                                                                                                                                                            |
| Session on a full box                                 | its Flux tools as 4 and 6 define them: on any box if it is the Director, on its own team if a Lead                                                                    |
| Session on a limited member                           | reporting, and the tools that act only on itself: `flux_worktree`, `flux_pr`, `flux_choices`, `flux_show`                                                             |
| Only an app (members also from a full box's terminal) | members, the Director (`setting/director`), taking over a session, deleting one, updating a box, API accounts, agreeing to a sign-in that was found (5-accounts, 3.6) |

The accepting box fills in who asked, and other full boxes believe it. It also refuses what only an app may ask for. Between full boxes this guards only against agents' mistakes.

### 3.7 Visuals in the chat

A `visual` entry is an agent's page of at most 200 KB, with a text version.

1. The app puts it in a frame inside a frame. The outer is a fixed page whose policy allows nothing to be loaded and no other page to be opened. The inner holds the agent's page with `sandbox="allow-scripts"` only: no access to the app, its storage or keys, no pop-ups or forms. Images and fonts must be in the page.
2. Two messages from it are accepted: its height, within a range, and a choice of up to 2,000 characters. A choice fills the message box and never sends.
3. It has a border and the label "Made by the agent". One from a limited member loads only on tap.

Why two frames: a page can send data out by going to another address. Only the policy of the page around it should stop that **[assumed]**, and the app's own must allow `https:` frames for the Preview tab **[V2: ADR 0044]**. To be tested in three browsers, with WebRTC and early name lookups, before visuals ship.

**Messages** are Markdown, with no HTML and no pictures from the internet.

### 3.8 Notifications

A full box sends straight to the browser maker's push service, encrypted for that phone **[V2: ADR 0013]**. **The session's owner sends,** or the box whose account it is about. Another full box sends only for a limited member, which has no push key, or for something about a box that is away, including what that box wrote in its last minute before it went. Nobody sends about a turn already seen, or about anything more than 10 minutes old that it learnt while catching up, except a limited member's session that is still in Needs you. The rings of 6-director, 3.5 and 3.7 have their own rule. What several may send carries one tag, so the phone shows one: session and turn, a waiting report's id, or an account and its reset time. The push service sees when, not what.

### 3.9 The public demo

`demo.fluxagent.me` is the app built with the pretend fluxd (2-messages-versions, 2.3): plain files on an address of their own.

| Must hold                          | Enforced by                                                                                                                                                                                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| It cannot reach a real box         | **Left out:** nothing from the real side of the seam is in the build. The release fails if the list of files that went in names any of it. **Blocked:** `connect-src 'none'`, in the page as well as from the server                                |
| What is typed stays in the browser | The same, with `form-action 'none'`, pictures and frames only from the page itself, and no Preview tab, notifications, service worker or statistics                                                                                                 |
| The data is made up                | Written by hand, with names from a fixed list. No tool exports real data. A check fails on addresses outside `example.com`, home folder paths and anything shaped like a key. **No check finds every real detail, so a person reviews each change** |

At each release a check clicks through the demo. It fails if anything but the page's own files is asked for, the page moves away, or a WebRTC connection is opened.

## 4. Known limits

| Limit                                                                                                                                                                                                            | How likely                                            | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                             | Why not fixed                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Whoever controls the app's address can serve a hostile app                                                                                                                                                       | Low if the operator runs it                           | Total                                                                                                                                                                                                                                                                                                                                                                                                                                              | Not possible in a browser. Said openly in the README                                                                                                  |
| A stolen, unlocked full box is used before it is removed                                                                                                                                                         | Low                                                   | Every full box counts as taken over, and removal does not undo it (3.3)                                                                                                                                                                                                                                                                                                                                                                            | "Every box can command every box" is the design. Use Limited for anything exposed                                                                     |
| **During the wait a box reaches only the thief's box before the others are back, or only members that have not heard.** One that is reconnecting at that moment counts as away. A hostile relay can arrange this | Low with one box always on                            | It obeys the thief, who can take it over, and the others through it. If told that the honest ones are removed, it refuses them until `fluxd members remove` is run at its terminal. If the lie has already spread to other boxes, the honest box has to join again (3.2)                                                                                                                                                                           | Needs a judge everybody trusts                                                                                                                        |
| A removed box with a changed program waits at the door and names everyone                                                                                                                                        | Very low                                              | Each box that wakes is safe but works alone until the operator settles it at its terminal                                                                                                                                                                                                                                                                                                                                                          | Signed records would avoid it, for another kind of key and its rules                                                                                  |
| An app that has not heard is opened while only the removed box is awake                                                                                                                                          | Rare                                                  | Messages sent then are read there. The screen says "only (T) is awake"                                                                                                                                                                                                                                                                                                                                                                             | Nobody else is there to say so                                                                                                                        |
| **Two** machines that a removed box brought speak for each other to an app that has not heard. _Open until the app has the question "Keep or remove?" (2.4)_                                                     | Very low                                              | They look like any two honest boxes, so the app may give them work, also while the honest ones are awake                                                                                                                                                                                                                                                                                                                                           | Only the operator can tell them apart. With the question, a box that is not yet kept will settle no removal and get no work while one is in dispute   |
| After a removal the app may have no box left that it can use: the one removed names the others when it is asked, or was the only one to tell of them. _Open until the same question_                             | Rare                                                  | The app gives work to nobody and says so. The boxes themselves go on                                                                                                                                                                                                                                                                                                                                                                               | It cannot know which side was removed, and using neither is the safe answer                                                                           |
| Whoever is on the app's own network address, such as a removed box in the same home, uses up the calls that the relay allows one address in a minute                                                             | Low                                                   | The app reaches no box while it goes on, and gives work to nobody. It asks the others first as soon as it gets through                                                                                                                                                                                                                                                                                                                             |
| A removed box keeps the app from the others for a while: it never finishes its list, ends each line at once, or names made-up machines that do the same                                                          | Low                                                   | The app goes on to the next box after 20 seconds and calls this one last from then on. A line ends after three such boxes, which is a minute. While no other box can be reached the time grows, up to 5 minutes for each, so the longest that a line can last is 15 minutes. A box that wakes in that time is only called after it, or at once if the page is loaded again. No work goes to the removed box while another says that it was removed | A shorter limit would cut off an honest box with a very long list on a slow line                                                                      |
| A thief's box writes another box as "added through", or an app it brought in through a deceived box approves more or taps Keep for itself                                                                        | Very low                                              | They are served until the operator answers "Keep or remove?". Every app shows them, and a Keep on one app does not take the question off the others                                                                                                                                                                                                                                                                                                | As the line on the wait                                                                                                                               |
| A box hears of a new member from a thief first, with another type than the member was approved with                                                                                                              | Rare: the thief has to be first, or in the same wait  | On that box the member keeps the thief's type, so it may do less there, or more. The list shows its type                                                                                                                                                                                                                                                                                                                                           | Remove the member and add it again. Which record is the first one written, a box cannot tell                                                          |
| A join that was cut off after the approval, and done again with a new link, leaves a member that nobody uses                                                                                                     | Occasional                                            | It stands in the list until somebody removes it. Its key is only on the machine that made it                                                                                                                                                                                                                                                                                                                                                       | Nobody else can tell that it will not come back                                                                                                       |
| A removed box keeps the old push key                                                                                                                                                                             | Rare                                                  | It can show false notifications on a device whose app has not been opened since; opening one leads to the real app. That device gets no real ones until then. After a removal at a terminal this holds for every device                                                                                                                                                                                                                            | Only that app can sign up again                                                                                                                       |
| A stolen, unlocked phone or box removes the operator's apps first                                                                                                                                                | Low                                                   | 3.2                                                                                                                                                                                                                                                                                                                                                                                                                                                | Equal rights cannot be told apart                                                                                                                     |
| Text from a limited member, such as a pull request, persuades the Director after it chose to read it                                                                                                             | Low                                                   | Severe                                                                                                                                                                                                                                                                                                                                                                                                                                             | Marking it as untrusted helps but does not guarantee                                                                                                  |
| If two members approved minutes apart are the only ones awake, they do not know each other yet                                                                                                                   | Occasional                                            | They connect once an older member or the app has met both                                                                                                                                                                                                                                                                                                                                                                                          | Letting strangers bring their own proof opens a door for removed ones                                                                                 |
| A box that is offline but not asleep reaches a removed limited member a moment before it hears of the removal                                                                                                    | Very rare                                             | It may give it one waiting command or setting. A limited member cannot give orders                                                                                                                                                                                                                                                                                                                                                                 | A wait on every connection of a limited member would cost more                                                                                        |
| A limited member overstates its cost, on an account that others use too                                                                                                                                          | Rare                                                  | That account reaches its monthly limit early, on every box                                                                                                                                                                                                                                                                                                                                                                                         | Give it accounts of its own                                                                                                                           |
| Rights that a Mac's access list gives others on fluxd's data folder are not noticed. fluxd looks at the ordinary rights, closes them at each start and says so if others could read the key                      | Very low: somebody has to have set them               | Whoever has them can read the key and be this box                                                                                                                                                                                                                                                                                                                                                                                                  | Node cannot read access lists                                                                                                                         |
| Untrusted code on a limited member takes the logins there                                                                                                                                                        | Real if it runs such code                             | Every account signed in there can be used, and used up, by someone else until it is signed out                                                                                                                                                                                                                                                                                                                                                     | An agent must be able to use its login, so anything that runs as the same user can too. Few accounts, and ones that no other box needs, keep it small |
| A limited member names a private address in `box.info`, and full boxes try it                                                                                                                                    | Rare                                                  | A failed handshake                                                                                                                                                                                                                                                                                                                                                                                                                                 | Tiny                                                                                                                                                  |
| A hostile relay that a box uses passes on the question of another relay (2-messages-versions, 2.2) and so holds that box's room there, since the proof names the room and not the relay                          | Very low: needs two relays, one of them hostile       | Guests at the other relay cannot reach the box through it. It gives no message and no key                                                                                                                                                                                                                                                                                                                                                          | Each relay would have to be told its own public address                                                                                               |
| Someone who can read or change the link and runs the relay gets the same six digits by luck                                                                                                                      | Very low: at most 1 in 50,000 for each link (3.1)     | Its member is approved, with every power                                                                                                                                                                                                                                                                                                                                                                                                           | More digits are harder to compare                                                                                                                     |
| Someone who can change the link gives the new member one to a box of their own                                                                                                                                   | Low if the link is a QR code on the operator's screen | The new member is in the wrong network. The real one is safe if the digits are compared                                                                                                                                                                                                                                                                                                                                                            | The link is all that a new member knows                                                                                                               |
| A stranger who knows the room, such as a removed box with a new key, ends every pairing with 20 connections or three wrong proofs, again and again. `fluxd pair` as the way back in (3.2) is blocked too         | Low                                                   | Nobody new gets in while it goes on. The box says why the pairing ended (3.1)                                                                                                                                                                                                                                                                                                                                                                      | Answering without end would give a guesser more tries. The relay's limit on connections slows it                                                      |
| Compressed size hints at content; a visual can keep the processor busy                                                                                                                                           | Low                                                   | "A big diff"; the app stutters                                                                                                                                                                                                                                                                                                                                                                                                                     | Accepted in V2; browsers give no limit                                                                                                                |
| A thief that is a full box adds very many members, and all accuse each other                                                                                                                                     | Low: it has to send each accusation                   | With 1,600 of them (2.5 million accusations) a box does nothing else for some seconds as they come. It takes up to 2 GB of memory then, which can end fluxd on a small box. After that it is busy for about half a second at each message with member records, for as long as a member goes on sending them, until `fluxd members remove`                                                                                                          | A limit on the number would drop true removals, and boxes would differ by what came first                                                             |
| One served member, a phone too, sends removals of ids that nobody knows, without end                                                                                                                             | Low: over a million, some 75 MB                       | Each is kept for good, also after that member is removed. In the end fluxd runs out of memory on a small box and does not start again, so `fluxd members remove` cannot help                                                                                                                                                                                                                                                                       | A removal may come before the member it names, so none may be dropped. How to keep them cheaply is still to be settled                                |
| A removal cannot be stored, as the disk is full                                                                                                                                                                  | Rare                                                  | It holds until fluxd stops. After the next start whoever was removed is served again, unless there was room meanwhile and the box stored it, or it hears of it from another member. fluxd says so                                                                                                                                                                                                                                                  | It cannot be kept anywhere else                                                                                                                       |

## 5. Left out on purpose

- Signatures on member records, a chain of trust from the first app, a state for boxes that disagree for good. Their main use was to limit a full box that is still a member. The price is in section 4.
- Remote wipe, encrypted logs (the disk's encryption does that; accepted on 28 December), a password on the app, finer rights than Full and Limited, approvals that run out.

## 6. Open questions for the operator

None. Two things to know: losing every device means one command at one full box's terminal; and keep one full box always on, because a limited member cannot be reached while every full box sleeps, and because an awake full box tells waking ones about removals.
