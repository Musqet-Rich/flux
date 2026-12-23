# 0064: The app holds a window of a session's log, not all of it

Status: accepted, 2026-12-23. Amends the PWA's sync model (architecture.md § PWA): the log is still synced and cached whole, but no longer held in memory whole.

## Context

The app kept every event of every session opened since it loaded. A session that has run for days has hundreds of thousands of events, most of them tool output, so the heap grew with each session looked at and never shrank. In a measured run (one session of 487,000 events and four of 60,000) it settled at 388 MB, passed 1.1 GB while the long one loaded, and stayed there back on the session list.

Two things needed the whole log: the rows on screen, which are its end, and what the screen derives from all of it (pending comments, tasks, held messages, quotes, the PR), which reads few of its events.

## Decision

1. **A window.** The store holds the newest 2,000 events of a log, cut in steps of 512, whatever is on screen. The screen keeps the rows it shows itself: those of the chat that is open, never the events between them, cut to the last 300 at the end of the chat as before. An earlier draft had the screen tell the store how far back to hold; the two then chased each other, and rows vanished or were read again for ever.
2. **Facts.** What is derived from the whole log reads the session's facts: every event except tool traffic, raw lines, rate limits and a subagent's own messages. They are held whole and saved beside the log.
3. **The cache is the log.** Events are written to the device's storage as they arrive and read back from it. Where it has none (cleared, blocked or full) the box is asked with `events.sync`, whose `since` reaches any point of a gapless log. No protocol change.
4. **One session.** Opening a session lets the one before it go, unless a sync or a send is still using it. What is only ever told live (the reply being streamed, the thinking indicator, the context reading) is kept, a few fields a session.
5. **A sync shows when it is through.** Its pages go to the cache as they land and the screen changes once.

## Consequences

1. The same run now settles between 9 and 29 MB, with a peak of 261 to 277 MB in the first sync of the long session, and opening it from the cache takes no peak to speak of.
2. Returning to a session reads the end of its log from the cache: about 0.16 s for a session of 3,000 events and 0.24 s for the one of 487,000, on a desktop. Keeping the last few sessions' windows would remove that, and is not done.
3. Show earlier no longer says how many rows there are, since the app does not know.
4. A quote of a message from long ago still reads everything between, and shows every row of it, until the operator is back at the end.
5. More than 10,000 events arriving in one sync while the operator is scrolled up takes them to the end: the rows they were reading no longer join on to what is held.
6. The first open of a long session after this change reads its whole cached log once, to make its facts.
