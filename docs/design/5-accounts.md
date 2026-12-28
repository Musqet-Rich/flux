# 5. Accounts

Status: settled design, 28 December 2026. Marked points are still untested where the mark says so. Marks: **[proved]** tested (P1, P2, P4 and P7 to P9; "on a stand-in" means with made-up tokens and a pretend server), **[docs]** read in Anthropic's documentation, **[V2]** read in V2's code, **[assumed]** none of these.

## 1. What this settles

1. Each box keeps one login folder per account and asks Claude who is signed in there. Flux never reads a login.
2. The operator picks **current** and **next** for each box. What the box is **using** is the box's own state, so an automatic switch never overwrites a choice.
3. When an account runs out in the middle of a turn, the box switches once and every stopped session carries on by itself. If nothing is usable, work waits and starts again at the reset.
4. API accounts cost money, so nothing uses one unless the operator picked it for that box, and the box goes back from it by itself unless told not to. A limit stops new work.
5. Neither the environment nor a repo's settings can swap the account or send its token elsewhere.

This covers Claude. Pi keeps its own sign-in, and its sessions show no account.

## 2. Records and states

| Entry (all values; 1-log)                                                      | Written by   | Fields                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account`, one per account                                                     | any full box | id, name (the email until changed), type, monthly limit in dollars (API only, or none)                                                                                                                                                                                                                                                                                                                      |
| `setting/box/<box>/current`, `.../next`, `.../go-back`, `.../go-back-from-api` | any full box | four settings: an account; an account or none; on or off; on or off. **Go back when it resets** is on for limited members and off for full boxes until someone changes it. Not written means the default for this kind of box. **Go back from API** is on for every box until someone changes it. `next` not written, or `null`, means none; `current` not written, or `null`, means "No current set" below |
| `account.state`, one per account and box                                       | that box     | signed in or out; confirmed by Claude or stated by the operator; 5-hour and weekly percentages; out until; when read                                                                                                                                                                                                                                                                                        |
| `account.using`, one per box                                                   | that box     | account                                                                                                                                                                                                                                                                                                                                                                                                     |

The first two rows are the operator's choices. The four settings are apart so that changing one of the others does not count as picking current again. The Director may change a box's current and next, but only between subscriptions. The last two are facts the box writes about itself: after a check, at fluxd start, when a login fails, when it runs out (`out until` at once), and when a percentage has moved, every 15 minutes at most.

**The id** is Claude's `orgId`, the email and the type (subscription or API) together. A team shares one `orgId`, and one email can be in several organisations. `claude auth status` gives all three without giving out the login **[proved on one box]**. That `orgId` is the same on two boxes is **[assumed]**.

**`out until`** is set when an account is refused and stands until that time. Other readings change only the percentages, because each speaks of one limit out of several. Only one thing overrides it: once the operator picks that account again on a box, an `out until` written before the pick no longer counts on that box. A new refusal does.

An account is **usable** on a box if it is signed in there, no `out until` that counts is in the future, and, for API, this month's spend is under its limit. On a limited member that spend is its own turns plus what it is told other boxes spent (3-security, 3.5). So if one box runs an account out, the others switch before their next turn. A limited member's readings act only on itself: code that is not trusted must not switch other boxes.

A box that joins adds an `account` entry for each account the network lacks. For the others the network's name and limit stand (1-log, 3.8).

**No current set** (a new box, or one that has just joined: its own four settings are gone, 1-log, 3.8): the box uses the subscription it used last, if usable, else any usable subscription signed in there, until the operator or Director picks. Never an API account. With none, sessions with a turn due become Waiting for account, and the operator gets a notice to pick one. With no current set, next counts as usual, and going back means going back to the subscription that the rule in section 2 gives.

**On disk, on each box:**

- The first account is Claude Code's normal folder, as it is. Each further one has its own, passed as `CLAUDE_CONFIG_DIR` **[docs]**.
- In it, `projects/`, settings, CLAUDE.md, skills, agents, commands and plugins are links to the normal folder. So there is one history per session, whichever account runs it **[proved for `projects/`; assumed for the rest]**. Because the folders are linked, a Claude started by hand in any of them can delete old histories for all of them **[proved]**; 4-session-life, 3.2 says what fluxd does about it.
- MCP servers the operator added sit in a file that also holds sign-in details, so it is not linked. Flux passes those servers when it starts the agent.
- For a `setup-token` or an API key, one **login file** in that folder, readable only by that user. The operator puts the value in; Flux's code never reads it.

## 3. Flows

### 3.1 Adding an account to a box

**Any account can be added to any box.** For a limited member the app first advises: "Keep few accounts on this box. An agent can read any login on its own box, and this one may run code you do not trust." It never blocks (3-security, 3.4).

The operator runs these in a terminal on that box. The app shows the lines and waits for the check.

1. `flux account add <email>` (`--api` for API) makes the folder and links. For a subscription, with a browser, it then runs Claude's own `claude auth login`.
2. Without a browser it runs Claude's own `claude setup-token` instead, then opens the login file in the operator's editor to paste the result. API always uses a key: it opens the same file for that.
3. `flux account check <email>` runs `claude auth status` in that folder, and fluxd writes `account.state`.

If it fails here: nothing is offered in the app until `account.state` says signed in, and any step can be run again. At 3, a different email from the one named is refused, with both shown.

**When Claude does not say who it is.** With a made-up `setup-token` neither email nor `orgId` appears **[proved]**; a real one is the operator's test. An API key is treated the same. Then the operator says which account it is: one Flux already knows, or a new email. The app marks it "as you told us". If the real token does show them, it is confirmed and nothing else changes.

**How the login file is used.** For a `setup-token`, a one-line launcher loads the file and becomes Claude. For an API key, Claude's own `apiKeyHelper`, set by Flux, reads the file. The value never enters fluxd, a log or a message.

### 3.2 Changing account by choice

1. The operator or Director sets current. The box acts on every new choice, even of the same account.
2. The app offers only accounts signed in on that box. `flux_account` refuses one that is not usable there and says why. The box writes `account.using`. If current is signed out by then or later, the box's page says "current is signed out, using (other)".
3. This is a changed setting (4-session-life, 3.8). A running turn finishes on the old account. Before the next one the agent is started again in the other folder with the same history; unread steers go back to the queue (4-session-life, 3.2). While background work runs the session keeps the old account, unless that runs out.

A sleeping box changes when it wakes. If the restart fails, the turn ends `failed`.

Carrying on under a second token with the full history is **[proved on a stand-in]**. Under a second real account it is **not proved**: that is P3, and needs the operator. Claude may refuse without `--allow-account-switch` **[docs]**, so Flux passes it. If P3 fails, a session that changes account starts a new agent with a written summary (as in 4-session-life, 3.7 step 5), and the rest stands.

### 3.3 Running out in the middle of a turn

**The sign** is a `rate_limit_event` with status `rejected`, and a result with `is_error` **[proved on a stand-in]**. Never the result's `subtype`, which says success, and never the text. A billing error or failed sign-in is treated the same, without a reset. Overload, server errors and no network are not running out; see 3.4.

1. The owner writes `turn.ended: out`. Work done so far stays in the chat and the history.
2. The box writes `out until`: the reset time given, or 30 minutes from now. Never less than 5 minutes from now by its own clock, so a fast clock cannot make a loop. After a failed sign-in it writes "signed out".
3. The first session to get here picks the account; the others find it done. Current if usable, else next, else none. With no current set, next counts as usual, and going back means going back to the subscription that the rule in section 2 gives. Write `account.using`.
4. **One is usable:** each stopped session gets one "carry on" under it (4-session-life, 3.2, which also puts unread steers back in the queue). This does not count as a crash. The others change at their next turn.
5. **None is usable:** the stopped sessions become Waiting for account. New messages are queued.
6. The operator gets one notice per account and reset time, however many boxes send it: "(Account) ran out. (Box) now uses (other)", or "Work on (box) stopped until 14:05".

If fluxd dies here: after 1, restart sees `out` and does 2 and 3, looking at `account.using` first. After 3, it sees sessions ended `out` with a usable account and does 4.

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

1. The SDK gives running totals per model, subagents included: the counts of 4-session-life, 2.1, and a cost that is an estimate and not a bill (`modelUsage` on a result, `model_usage` on the usage call) **[docs]**. A turn's `usage` is the growth of each since the last reading. Cache write 5m is the overall cache write count less the 1h ones, so writes with no lifetime reported are in it, as in Claude's own cost **[docs]**. The guess mark comes from the turn's own result, or from the reading that closes a cut turn, never from the first reading, which lacks `costBasis`. Fast mode shows only as `usage.speed` on each answer. **fluxd takes the first reading from the agent itself (the usage call) each time it starts one, before the first message.** At a clear nothing restarts, so fluxd sets the last reading to zero itself; the sign is a new session id.
   A resumed agent goes back to the total saved when its process last ended normally, or to zero if it never did. The first reading shows that number, so growth is counted right in both cases **[proved on a stand-in, total cost and counts per model; not proved: real figures and prices, background subagents]**. A total below the last reading counts as nothing, since a crash can report zero **[docs]**.
   Because the total is saved only at a normal end, fluxd ends agents with `close()` or SIGTERM, and uses SIGKILL only on one that does not stop. Before ending one in mid-turn it takes a reading and puts the growth on `turn.ended`.
   The usage call is marked experimental. If it goes away: after a normal end, start from the last `result`; after a hard kill, from the total at the last normal end, or zero if there was none.
2. **A turn's total** is, for each model, the agent's own cost where it had a real price (`costBasis` is not `unknown`), else our price list times the counts, else "price unknown", never 0. The agent's own cost is stored as given and never worked out again from the counts. **The split by kind** (fresh, cache read, cache write, output) is worked out from our list when it is shown, so a corrected price needs no change in the log. What is left between the split and the total, such as web searches, long prompts at another rate, fast mode or US-only processing, is shown as "other". On a subscription the figures say "at API prices".
3. **Our price list** ships with each release. A price per model can be set in Settings. It fills in a missing price and the split, and never beats the agent's own total. Nothing is fetched at run time.
4. Spend for the month is the sum of every box's `turn.ended` for that account, in calendar months, UTC. Every one counts, late or not, whoever owned the session. For a limited member's see 3-security, 3.5.
5. Before each turn, at or over the limit means not usable until the 1st. For a model whose price is unknown the limit counts the agent's own guess, and the page says "includes a guess for (model)".
6. Raising or removing the limit counts at once, and waiting sessions carry on. Lowering it counts from the next turn.

The app says beside the limit that the firm one is set in the Anthropic Console.

### 3.6 Stray keys, and settings in a repo

A key in the environment wins over the signed-in account without a word. So does a key or `apiKeyHelper` in a **repo's own** settings, and a repo can send the account's token to an address of its choice **[all proved on a stand-in]**.

**The guard:**

1. fluxd builds the agent's environment itself and drops every variable that chooses a login, address or provider: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_PROFILE`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CONFIG_DIR` and the cloud switches. Also `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, which was shown to beat the command-line option **[proved]** and may beat the setting that Flux uses **[assumed]**, and the variables that turn compacting off (`DISABLE_COMPACT`, `DISABLE_AUTO_COMPACT`). Then it sets the folder. A line in the fluxd log names what was dropped, never a value.
2. It passes settings that outrank the repo's: `ANTHROPIC_BASE_URL` as the real address, `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` empty, `apiKeyHelper` empty.

With both, the token went only to the right place, and the repo's CLAUDE.md still loaded **[proved on a stand-in, with a token]**. The normal browser sign-in was not tested with it.

**For an API account** the settings in 2 are the same, except that `apiKeyHelper` is Flux's own (3.1). **Not proved.** It must be tested against a repo that sets a key, a helper and an address before API accounts ship. If it fails, the repo's settings are left out, which does block all three **[proved]**, and its CLAUDE.md is sent as a message.

**The alarm.** At the start of each turn fluxd reads `apiKeySource` (`none` for a subscription, the helper for API) and the SDK's `tokenSource`, because the first does not show a stray `ANTHROPIC_AUTH_TOKEN` **[proved]**. If either is wrong it stops the turn as `failed`: "Claude would have used a different account". It cannot take back a token already sent.

Hooks and MCP servers in a repo still run commands on the box, so a box that runs code you do not trust, such as a CI box, needs the limits of 3-security as well.

## 4. Known limits

1. **A limit for one model only** marks the whole account as out, so boxes switch sooner than they must. Likely for heavy users of the largest model. The operator can change the model and pick the account again.
2. **Spend can pass the limit** by the turns already running, and by what a sleeping box has not yet told. A turn whose agent dies before fluxd can take a reading loses its counts and its cost. With "Go back from API" off, or an API account as current, and no monthly limit, nothing in Flux stops the spending.
3. **A subscription with paid extra usage turned on** never reports running out; Anthropic charges instead.
4. **Figures may be missing for a `setup-token` [docs]**, so the box learns that it is out only when refused.
5. **A stated account can be wrong,** which mixes two accounts' figures. And one stated as new on one box but confirmed on another shows as two rows.
6. **The first turn after a change costs more,** as the prompt cache is not shared **[docs]**.
7. **An agent can read the logins on its own box,** as any program of that user can. On a limited member that may be code nobody trusts, so the app advises keeping few accounts there (3.1). What is at risk is in 3-security, 3.4.
8. **Each try while the service is down adds a short "carry on" to the session's history,** up to 12 an hour.
9. **Money figures are estimates.** The split uses today's prices, also for old turns, so "other" can be large or below zero after a price change. A price we do not have leaves a gap in the month, which the page names.

## 5. Left out on purpose

- Switching at a percentage, schedules, and spreading sessions over accounts. An account per session.
- More than one "next". With both out, work waits, or someone picks a third. A list could be added later without a break.
- Sharing or moving logins between boxes. Cloud providers and gateways.
- The SDK's own spend cap. It belongs to a process, not to a month or a limit.
- API by Console sign-in. It is kept outside the folder, so two would collide **[docs]**.

## 6. Open questions for the operator

None.
