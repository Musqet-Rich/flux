# 5. Accounts

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[proved]** tested (P1, P2, P4, P7 to P9 and P12 to P15; "on a stand-in" means with made-up tokens and a pretend server), **[docs]** read in Anthropic's documentation, **[V2]** read in V2's code, **[assumed]** none of these.

## 1. What this settles

1. Each box keeps one login folder per account and asks Claude who is signed in there. The person signs in through Claude's own login, in a terminal on the box. Flux never collects, reads, stores, shows or passes on a sign-in or a key.
2. The operator picks **current** and **next** for each box. What the box is **using** is the box's own state, so an automatic switch never overwrites a choice.
3. When an account runs out in the middle of a turn, the box switches once and every stopped session carries on by itself. If nothing is usable, work waits and starts again at the reset.
4. API accounts cost money, so nothing uses one unless the operator picked it for that box, and the box goes back from it by itself unless told not to. A limit stops new work.
5. A key, token, server address or cloud switch found in the environment or in settings is shown, with who pays, and used only if the person says so. Flux never starts silently on a paid key.

This covers Claude. Pi keeps its own sign-in, and its sessions show no account.

## 2. Records and states

| Entry (all values; 1-log)                                                      | Written by                    | Fields                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account`, one per account                                                     | any full box                  | id, name (the email until changed), type, monthly limit in dollars (API only, or none)                                                                                                                                                                                                                                                                                                                      |
| `setting/box/<box>/current`, `.../next`, `.../go-back`, `.../go-back-from-api` | any full box                  | four settings: an account; an account or none; on or off; on or off. **Go back when it resets** is on for limited members and off for full boxes until someone changes it. Not written means the default for this kind of box. **Go back from API** is on for every box until someone changes it. `next` not written, or `null`, means none; `current` not written, or `null`, means "No current set" below |
| `account.state`, one per account and box                                       | that box                      | signed in or out; `signInEnds`, when the sign-in ends, or `null` if it has no end (3.1); 5-hour and weekly percentages; out until; when read                                                                                                                                                                                                                                                                |
| `account.using`, one per box                                                   | that box                      | account                                                                                                                                                                                                                                                                                                                                                                                                     |
| `setting/box/<box>/sign-in/<id>`, one per sign-in found                        | any full box, for an app only | the answer, `use` or `picked` (3.6); the name found; the place; `from` (3.6); for a server address `address`: `{origin, hasPath, hash}` (3.6). Not written, or `null`, means ask. `<id>` is a hash of the name and the place, and for headers also of whether they carry a sign-in, made only by that box                                                                                                   |

The first two rows and the last are the operator's choices. The four settings are apart so that changing one of the others does not count as picking current again. The Director may change a box's current and next, but only between subscriptions. `account.state` and `account.using` are facts the box writes about itself: after a check, at fluxd start, when a login fails, when it runs out (`out until` at once), and when a percentage has moved, every 15 minutes at most.

**The id** is Claude's `orgId`, the email and the type (subscription or API) together. A team shares one `orgId`, and one email can be in several organisations. `claude auth status` gives all three, for an API account too, without giving out the login **[proved on one box; API on a stand-in]**. An account made from a key that was found (3.6) has no such id, so its id is `<box id>.<id>`, with the `<id>` of the row above for what was found. Who pays follows from the name of what was found, and for headers from `carriesSignIn` (3.6); for a name the app does not know it says "not known who pays". That `orgId` is the same on two boxes is **[assumed]**.

**`out until`** is set when an account is refused and stands until that time. Other readings change only the percentages, because each speaks of one limit out of several. Only one thing overrides it: once the operator picks that account again on a box, an `out until` written before the pick no longer counts on that box. A new refusal does.

An account is **usable** on a box if it is signed in there, no `out until` that counts is in the future, and, for API, this month's spend is under its limit. On a limited member that spend is its own turns plus what it is told other boxes spent (3-security, 3.5). So if one box runs an account out, the others switch before their next turn. A limited member's readings act only on itself: code that is not trusted must not switch other boxes.

A box that joins adds an `account` entry for each account the network lacks. For the others the network's name and limit stand (1-log, 3.8).

**No current set** (a new box, or one that has just joined: its own four settings are gone, 1-log, 3.8): the box uses the subscription it used last, if usable, else any usable subscription signed in there, until the operator or Director picks. Never an API account. With none, sessions with a turn due become Waiting for account, and the operator gets a notice to pick one. With no current set, next counts as usual, and going back means going back to the subscription that the rule in section 2 gives.

**On disk, on each box:**

- The first account is Claude Code's normal folder, as it is. Each further one has its own, passed as `CLAUDE_CONFIG_DIR` **[docs]**.
- In it, `projects/`, `settings.json`, `CLAUDE.md`, `skills/`, `agents/`, `commands/`, `plugins/`, `rules/` and `output-styles/` are links to the normal folder. So there is one history per session, whichever account runs it, and the person's own rules and tools are there too **[proved]**. Flux makes an empty `plugins/` in the normal folder if there is none, or adding a plugin source fails **[proved]**. The others may be missing: the link finds them once they exist. Because the folders are linked, a Claude started by hand in any of them can delete old histories for all of them **[proved]**; 4-session-life, 3.2 says what fluxd does about it.
- MCP servers the operator added sit in a file that also holds sign-in details, so it is not linked. Flux passes those servers when it starts the agent.
- The sign-in itself is where Claude puts it: the keychain on a Mac, or a file in that folder that only that user can read.

## 3. Flows

### 3.1 Adding an account to a box

**Any account can be added to any box.** For a limited member the app first advises: "Keep few accounts on this box. An agent can read any login on its own box, and this one may run code you do not trust." It never blocks (3-security, 3.4).

The operator runs these in a terminal on that box. The app shows the lines and waits for the check.

1. `flux account add <email>` (`--api` for API) makes the folder and links, and prints the command for step 2.
2. The operator runs it: `claude auth login` for a subscription, `claude auth login --console` for API, with `CLAUDE_CONFIG_DIR` set to that folder. For API, Claude makes the key in the Console and keeps it itself. Two subscriptions and two API accounts side by side each used their own **[proved on a stand-in]**.
3. `flux account check <email>` runs `claude auth status` in that folder, and fluxd writes `account.state`.

**Without a browser on the box** it is the same command. Claude prints an address. The operator opens it on any device, signs in, and pastes the whole code back into the same terminal **[proved on a stand-in]**. Flux sees neither.

**On a Mac over ssh** the keychain is locked. For API the operator unlocks it first (`security unlock-keychain`), or Claude makes the key, cannot save it, and leaves it over in the Console **[proved on a stand-in]**. The app says so beside the command. It never suggests `/login` inside Claude: one of its ways keeps the sign-in outside the folder and signs the subscription out **[read, not tested]**.

If it fails here: nothing is offered in the app until `account.state` says signed in, and any step can be run again. At 3, an email or type other than the one asked for is refused, with both shown.

**When a sign-in ends.** Claude tells the end date from the moment of signing in, in `claude auth status` and on every result **[proved on a stand-in]**. The real end can be up to 3 days earlier **[read, not tested]**, so `account.state` holds that earlier date. Using Claude does not move it; only a new sign-in does **[read, not tested]**. The operator gets a notice 7 days before it, then one a day, with the command to run. A Console key has no end. After the end the account is signed out, as in 3.3.

### 3.2 Changing account by choice

1. The operator or Director sets current. The box acts on every new choice, even of the same account.
2. The app offers only accounts signed in on that box. `flux_account` refuses one that is not usable there and says why. The box writes `account.using`. If current is signed out by then or later, the box's page says "current is signed out, using (other)".
3. This is a changed setting (4-session-life, 3.8). A running turn finishes on the old account. Before the next one the agent is started again in the other folder with the same history; unread steers go back to the queue (4-session-life, 3.2). While background work runs the session keeps the old account, unless that runs out: new messages run on it too, and the agent is ended once it has heard that the work is over, also if no message waits. **One exception:** an agent on an API account is ended at once, also if background work runs, and the chat says what was lost. Each further turn costs money, and picking another account is the only way to say no to that. This goes for a choice somebody made, not for a return that Flux makes by itself (3.4).

A sleeping box changes when it wakes. If the restart fails, the turn ends `failed`.

Carrying on under a second token with the full history is **[proved on a stand-in]**. Under a second real account it is **not proved**. Claude may refuse without `--allow-account-switch` **[docs]**, so Flux passes it. If that fails, a session that changes account starts a new agent with a written summary (as in 4-session-life, 3.7 step 5), and the rest stands.

### 3.3 Running out in the middle of a turn

**The sign** is a `rate_limit_event` with status `rejected`, and a result with `is_error` **[proved on a stand-in]**. Never the result's `subtype`, which says success, and never the text. A billing error or failed sign-in is treated the same, without a reset. Overload, server errors and no network are not running out; see 3.4.

A session on an account made from a found key (3.6) does step 1 only, then goes to Needs you with the question of 3.6. No other account is picked for it.

1. The owner writes `turn.ended: out`. Work done so far stays in the chat and the history.
2. The box writes `out until`: the reset time given, or 30 minutes from now. Never less than 5 minutes from now by its own clock, so a fast clock cannot make a loop. After a failed sign-in it writes "signed out".
3. The first session to get here picks the account; the others find it done. Current if usable, else next, else none. With no current set, next counts as usual, and going back means going back to the subscription that the rule in section 2 gives. Write `account.using`.
4. **One is usable:** each stopped session gets one "carry on" under it (4-session-life, 3.2, which also puts unread steers back in the queue). This does not count as a crash. The others change at their next turn.
5. **None is usable:** the stopped sessions become Waiting for account. New messages are queued.
6. The operator gets one notice per account and reset time, however many boxes send it: "(Account) ran out. (Box) now uses (other)", or "Work on (box) stopped until 14:05".

If fluxd dies here: after 1, restart sees `out` and does 2 and 3 (for a found key, the question), looking at `account.using` first. After 3, it sees sessions ended `out` with a usable account and does 4.

### 3.4 Resets, and going back

1. One minute after `out until`, and when it wakes, the box looks again.
2. **Sessions waiting for an account** carry on by themselves (only as 4-session-life, 3.2 allows): on current if usable, else on next.
3. **Going back** means returning to current as soon as it is usable. Running turns finish first. With going back off, the box stays on the account in use until that runs out or reaches its limit. If the account in use is no longer current or next, the box leaves it before the next turn, whatever the two settings say: current if usable, else next, else none. The one exception is a box with no current set, for the subscription that the rule in section 2 gives. With no current set, next counts as usual, and going back means going back to the subscription that the rule in section 2 gives. The type of the account in use decides which setting counts:

   | In use                             | Setting that counts                        | Default                                     |
   | ---------------------------------- | ------------------------------------------ | ------------------------------------------- |
   | a subscription that is not current | "Go back when it resets"                   | on for a limited member, off for a full box |
   | an API account that is not current | "Go back from API"                         | on for every box                            |
   | current, of either type            | none: the box is where the operator put it |                                             |

4. **"Go back from API" is on by default** because otherwise a choice made to survive one evening costs money for weeks. Someone who wants to stay on API can turn it off for that box. The app then says "this box stays on API, and costs money, until you change it or the account's limit is reached". **That a box never goes to an API account the operator did not pick for it is fixed, not a setting.**
5. A signed-out account becomes usable after the operator signs in and the check passes.
6. **The service cannot be reached** (overload, server error, no network, after Claude's own tries): the turn ends `out` with the reason "service", and no account is marked or switched. That session tries again by itself every 5 minutes, a little spread out. Other sessions are not held back. After 2 hours it shows Needs you **and goes on trying**; it stays in Needs you until a try works. Its manager is told when it first stops and at Needs you, not at each try (6-director, 2).

### 3.5 Usage, spend and the limit

1. Claude gives running totals per model, subagents included: the counts of 4-session-life, 2.1, and a cost that is an estimate and not a bill (`modelUsage` on a result, `model_usage` on the usage call) **[docs]**. A turn's `usage` is the growth of each since the last reading. Cache write 5m is the overall cache write count less the 1h ones, so writes with no lifetime reported are in it, as in Claude's own cost **[docs]**. The guess mark comes from the turn's own result, or from the reading that closes a cut turn, never from the first reading, which lacks `costBasis`. Fast mode shows only as `usage.speed` on each answer. **fluxd takes the first reading from the agent itself (the usage call) each time it starts one, before the first message.** At a clear nothing restarts, so fluxd sets the last reading to zero itself; the sign is a new session id.
   A resumed agent goes back to the total saved when its process last ended normally, or to zero if it never did. The first reading shows that number, so growth is counted right in both cases **[proved on a stand-in, total cost and counts per model; not proved: real figures and prices, background subagents]**. A total below the last reading counts as nothing, since a crash can report zero **[docs]**.
   Because the total is saved only at a normal end, fluxd ends agents with SIGTERM, and uses SIGKILL only on one that does not stop. Exit code 143 is then normal, and the total is saved **[proved]**. It does not end them by closing their input, which does nothing while a background command runs **[proved]**. Before ending one in mid-turn it takes a reading and puts the growth on `turn.ended`.
   The usage call is not documented. If it goes away: after a normal end, start from the last `result`; after a hard kill, from the total at the last normal end, or zero if there was none.
2. **A turn's total** is, for each model, the agent's own cost where it had a real price (`costBasis` is not `unknown`), else our price list times the counts, else "price unknown", never 0. The agent's own cost is stored as given and never worked out again from the counts. **The split by kind** (fresh, cache read, cache write, output) is worked out from our list when it is shown, so a corrected price needs no change in the log. What is left between the split and the total, such as web searches, long prompts at another rate, fast mode or US-only processing, is shown as "other". On a subscription the figures say "at API prices".
3. **Our price list** ships with each release. A price per model can be set in Settings. It fills in a missing price and the split, and never beats the agent's own total. Nothing is fetched at run time.
4. Spend for the month is the sum of every box's `turn.ended` for that account, in calendar months, UTC. Every one counts, late or not, whoever owned the session. For a limited member's see 3-security, 3.5.
5. Before each turn, at or over the limit means not usable until the 1st. For a model whose price is unknown the limit counts the agent's own guess, and the page says "includes a guess for (model)".
6. Raising or removing the limit counts at once, and waiting sessions carry on. Lowering it counts from the next turn.

The app says beside the limit that the firm one is set in the Anthropic Console.

### 3.6 Which sign-in will be used, and settings in a repo

A key or token in the environment wins over the signed-in account without a word. So does a key, token or `apiKeyHelper` in a **repo's own** settings, and a repo can send the account's token to an address of its choice **[all proved on a stand-in]**. Flux does not blank these silently and does not block a way of signing in. It shows what was found, and the person chooses.

**Looking.** Before a session's first turn, before every later one, and when the person taps "Look again", fluxd works out what Claude would use where the session runs:

1. It runs `claude auth status --json` in the account's folder, with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` so that a key it finds is not used for calls. It does this before every turn, with the environment that Claude would be started with. If the answer names another account than the one this folder is for, or there is no answer, nothing is sent: the session shows Needs you and says why (`other_account` or `no_answer`). A key that was found or agreed to is the exception, as the answer then names that key. Never `initialize`: that contacts servers with the key it finds and runs a repo's helper **[proved]**.
2. That misses a repo's key or token, and any address or header **[proved]**. So fluxd also looks for the names below in the session's environment, the person's `settings.json`, the repo's `settings.json` and `settings.local.json` in the folder where Claude starts, `settings.local.json` also where the repo begins and at the root of the main checkout, and managed settings. Claude reads the main checkout's local file in a subfolder and in a worktree too, but not its `settings.json` **[proved]**. fluxd finds both roots by reading `.git`, and runs nothing for it. A file that is reached by two ways counts once.
3. **It keeps names and places, never a value,** also not in a log or an error. The one exception is a server address, a proxy set by a repo included. Only its scheme, host and port are shown and stored, with "and a path" if it has one (`origin` and `hasPath`), and `hash`, a hash of the whole, made with a key that only this box has, so that nobody else can test guesses against it. fluxd reads the whole address from its place when it starts Claude, and asks again if the hash differs. One with a user name, password, query or fragment, or that is no http or https address, gets no hash (`null`) and cannot be agreed to. In an answer all three are there. The person's own proxy is read only to be held, and is never logged, shown or sent.
4. **With each thing found goes `from`,** where it was found: `environment`, `person` (their own settings), `repo` or `managed`. The app reads from it how far an answer reaches and whether "Use the picked account" can be offered. If it does not know the word, from a later 3.x, it says that it does not know how far the answer reaches, and does not offer the picked account. With headers goes `carriesSignIn` too: whether they carry a sign-in, judged by the headers' names, and yes if in doubt or if it is missing.

| Found                               | Names                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key, token or helper                | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `apiKeyHelper`                                                                                                                                                                                                                                                                                 |
| Where requests go                   | `ANTHROPIC_BASE_URL`, `ANTHROPIC_CUSTOM_HEADERS`, `customHeadersHelper`, and a proxy (`HTTPS_PROXY` and the like) if a repo sets it                                                                                                                                                                                                                                    |
| Cloud provider                      | everything that starts `CLAUDE_CODE_USE_`                                                                                                                                                                                                                                                                                                                              |
| Which login is read                 | `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR`. Never offered for use: fluxd sets the first itself and removes the second, says so in its log, and holds both against a repo **[assumed]**                                                                                                                                                                     |
| Login of a cloud                    | `AWS_PROFILE`, `GOOGLE_APPLICATION_CREDENTIALS`, the AWS and Azure keys and the like, `awsCredentialExport`, `awsAuthRefresh`, `gcpAuthRefresh`. Only beside a cloud provider's switch, as they pay nothing without it. A name set in the person's own environment or settings is used without a question, like their proxy; the three commands are always asked about |
| An organisation's program or server | `policyHelper`, `policyHelpers`, `forceLoginGatewayUrl`, `inferenceIdpOidc`, in managed settings only. "Not known who pays", as nobody can know what such a program will print                                                                                                                                                                                         |
| Anything else                       | every other name that starts `ANTHROPIC_` and is not known to be harmless, such as one that names a model                                                                                                                                                                                                                                                              |

**It is the account the box is using, and nothing else was found:** the turn starts.

**Something else was found, and there is no answer for it yet:** nothing is sent. The session shows Needs you, with what was found, where, and who pays, or "not known who pays". The person chooses:

| Choice                     | Then                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Use it**                 | It becomes an account of this box that they picked, of type API, with a name and, if they like, a monthly limit. Sessions that meet it in that place run on it, and the app says so on each. `current`, `next` and `account.using` do not change, so it is used nowhere else. Before the person confirms, the app says how far it reaches: "every session on (box)" for the environment or their own settings, "every session in (repo) on (box)" for a repo's file. An address or a proxy makes no account: see below |
| **Use the picked account** | Claude is started without it, because the person said so                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Fix it themselves**      | They change the file or the environment and tap "Look again"                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Everything found is shown in one question, with who pays for the combination. At most 20 things are asked about at once; if there are more, fluxd asks about the rest when it looks again. At most one key, token, helper or cloud switch can be agreed to at a time; an address, headers or a proxy can be agreed to beside it. Only a key, token, helper, cloud switch, or headers that carry the sign-in make an account. An address or a proxy alone makes none: the account in use stays and is what is sent there, and the app says so.

- **A yes is to one name in one place.** If a key, helper, headers or anything else that is left free is also set in a file that the person did not agree to, that file could win, so Claude is not started and the question is put again. In the environment it is simply left out.
- The answers are kept one for each thing found, per box, name and place (2), so each is asked about once. The place of a repo's file is the repo's name (4-session-life, 2.1) and the file, not the worktree. Something new, or another address, is asked again. The box's page lists the answers, and each can be changed there. If a yes is withdrawn, fluxd restarts the agent when the running turn ends, also if background work runs, and the chat says what was lost.
- **Only the person answers, in an app.** Not the Director, and Flux never does. A managed session's `stopped` report therefore has needs `operator` (6-director, 2).
- If an account made this way is refused or reaches its limit, its sessions go to Needs you and the question is put again, although an answer is stored: nothing is sent until the person answers anew. They are not switched.
- **A server address from a repo is never followed without the person's yes,** because it receives their sign-in. The app says that. A proxy set by a repo is treated the same. The person's own address is asked about like a key. Their own proxy keeps working and is not asked about.

**Holding.** Looking before each turn is not enough, because a repo's file that changes takes effect inside the running turn **[proved]**. So every Claude process, from the first, is started with `--settings`, which outranks the repo's:

1. Every sign-in name in the table is held empty, except one that the person agreed to use, which is left free. The address is always held: at the real one, or at the one agreed. Headers and a helper are held empty, or left free if the person agreed to them, because fluxd does not keep their value. One found in the environment and not agreed to is also left out of the environment that Claude is started with. Names are held one by one, so this covers those that this release of Flux knows. An unknown one that a repo adds in mid-turn is found before the next turn. Holding them empty worked for keys, tokens, helpers, addresses, headers and cloud switches, and also for a key and an address that were added to a repo's file in mid-turn **[proved on a stand-in]**.
2. An agreed address is held at the agreed value, so a repo cannot change it later. An agreed proxy is held the same way. Beside a cloud provider's switch, the login names of a cloud are held at the person's own values, or empty. `AWS_PROFILE`, `AWS_CONFIG_FILE`, `AWS_SHARED_CREDENTIALS_FILE`, `AWS_CONTAINER_CREDENTIALS_FULL_URI` and `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI` are held empty only if a file sets them, because empty ones break the `aws` program for the agent **[proved]**.
3. No value that may be secret goes on a command line, where other programs can read it.
4. This is not silent: fluxd still looks before each turn, and anything new is shown and asked about. The one gap is a name that was agreed to and left free (section 4, limit 5).
5. Managed settings may outrank all of this **[not tested]**. So if something is found there, "Use the picked account" is not offered. The person agrees to it or has it removed, and until then nothing is sent. Managed settings can also arrive while Claude runs, from the organisation's server or a macOS profile. If a look finds a new one, fluxd ends the running process before anything is sent, because only a new start refuses.

**Proxies.** All proxy names, in capitals and small letters, and `NO_PROXY` are held at the person's own values, or empty if they have none. Because such a value can hold a password, everything held is passed in a file that only the user can read, and fluxd deletes it once `initialize` has answered **[proved on a stand-in; not on Linux, nor with a proxy that needs a password]**.

**The second check.** At the start of each turn fluxd compares `apiKeySource` with the sign-in that was agreed. It is only one check among these: it does not show a token, an address or a header **[proved]**, and it can name a Console key that is saved beside a subscription although the subscription is used **[proved]**. If Claude reports another sign-in than the one agreed, the turn is stopped as `failed`: "Claude would have used a different account". `/login managed key` with a subscription picked is not a difference if `claude auth status` has just named that subscription. Stopping cannot take back a token already sent.

**Variables that change compacting are not sign-ins,** so fluxd drops them from the agent's environment and names them in its log: `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, which beats the setting that Flux uses, and `DISABLE_COMPACT` and `DISABLE_AUTO_COMPACT`, which turn compacting off **[proved for the first and the last]**.

**What this does not do.** Hooks and MCP servers in a repo still run commands on the box, so none of this makes an untrusted repo safe. A box that runs code you do not trust, such as a CI box, needs the limits of 3-security as well.

## 4. Known limits

1. **A limit for one model only** marks the whole account as out, so boxes switch sooner than they must. Likely for heavy users of the largest model. The operator can change the model and pick the account again.
2. **Spend can pass the limit** by the turns already running, and by what a sleeping box has not yet told. A turn whose agent dies before fluxd can take a reading loses its counts and its cost. With "Go back from API" off, or an API account as current, and no monthly limit, nothing in Flux stops the spending.
3. **A subscription with paid extra usage turned on** never reports running out; Anthropic charges instead.
4. **An account that nobody signs in again stops** when its sign-in ends. The box then uses the other one picked for it, if usable; if not, its work waits. The notices of 3.1 come first.
5. **A key, headers or a helper replaced by another under the same name, in the same place, is not noticed,** because fluxd keeps no values. If the person agreed to a repo's key, a later change to that repo can put in another one. The same goes for another branch or another clone of that repo. While a turn runs, the same name in another place can also take over: a repo's file changed in mid-turn can replace a key that the person agreed to in their environment. fluxd sees the new place before the next turn and asks then. Headers or a helper that were agreed to are left free in the same way, and have the same gaps. An address or a proxy is held, so it cannot change this way. Two more gaps last until the next look: managed settings that arrive while a turn runs, which for a new account can be its first, and, with a cloud provider agreed to, one of the five AWS names of 3.6 (Holding, 2) that the person has not set and a repo adds while a turn runs. An `AWS_PROFILE` can only pick another of the logins that the person keeps on that box. A container address can bring in a login from elsewhere, but only on a box with no AWS login of its own before it **[proved on a stand-in]**. Claude Code on Linux inside Windows can also take managed settings from the Windows registry, where fluxd does not look.
6. **The first turn after a change costs more,** as the prompt cache is not shared **[docs]**.
7. **An agent can read the logins on its own box,** as any program of that user can. On a limited member that may be code nobody trusts, so the app advises keeping few accounts there (3.1). What is at risk is in 3-security, 3.4.
8. **Each try while the service is down adds a short "carry on" to the session's history,** up to 12 an hour.
9. **Money figures are estimates.** The split uses today's prices, also for old turns, so "other" can be large or below zero after a price change. A price we do not have leaves a gap in the month, which the page names.
10. **If the person signs an account's folder in to an API account while an agent runs,** the turns that this agent opens by itself are not looked at: fluxd asks who is signed in only before the turns it starts, and at those it stops. Whether a running Claude takes up such a sign-in is **not tested**.

## 5. Left out on purpose

- Switching at a percentage, schedules, and spreading sessions over accounts. An account per session.
- More than one "next". With both out, work waits, or someone picks a third. A list could be added later without a break.
- Sharing or moving logins between boxes. Setting up cloud providers and gateways: one that is found is shown and asked about (3.6).
- Claude's own spend cap. It belongs to a process, not to a month or a limit.
- Any other way of signing in through Flux. The person uses Claude's own (3.1).

## 6. Open questions for the operator

None.
