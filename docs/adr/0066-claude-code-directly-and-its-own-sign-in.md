# 0066: fluxd runs the installed Claude Code, and the person's own sign-in decides who pays

Status: accepted, 2026-12-28. Changes design documents 2 to 5.

## Context

The design had fluxd use Claude's Agent SDK, fetched from npm on each box, and a file per account for a token or key where a box has no browser. It also had fluxd blank any key it found in the environment or in a repo's settings.

Tests against a pretend server showed three things. The installed `claude` does all that the design needs over JSON lines. Its own login works on a box without a browser. And a repo's settings that change during a turn take effect inside it, so a check before each turn is not enough.

## Decision

1. **No Agent SDK.** fluxd runs the person's installed, unmodified `claude` through a small client of our own. Nothing is fetched (2-messages-versions, 3.4).
2. **Sign-in is Claude's own,** by the person, in a terminal on the box: `claude auth login`, with `--console` for an API account. Flux never collects, stores, shows or passes on a sign-in or a key (5-accounts, 3.1).
3. **A key, token, address or cloud switch that is found is shown, with who pays, and the person chooses.** Until then nothing is sent. Every Claude is started with everything not agreed to held off, as far as Claude allows (5-accounts, 3.6, and limit 5 there).
4. **Chat histories stay in Claude's folder.** fluxd renews their dates every few hours. A folder of Flux's own would need another sign-in on every box (4-session-life, 3.2).
5. **An `add` record may carry the member's `name`,** so that every app can show it (3-security, 2.4). It is the one change to the shapes frozen at 3.0, made before 3.0.

## Consequences

1. We maintain the message format, much of which is not documented. Tests against recorded output guard it.
2. A box without a browser needs its terminal for each account, and again when a sign-in ends. Flux warns 7 days ahead.
3. A session can wait for an answer about a key before its first turn.
