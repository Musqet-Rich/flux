// What's new in each release, for agents and the operator (ADR 0051). The one maintained source:
// it is BUNDLED INTO THE BINARY like manual.ts (docs/ does not ship), so `flux help` and the
// message after a self-update read it, and the release workflow reads it through
// scripts/whats-new.mjs for the release notes. Newest first.
//
// Maintaining it: a PR that changes what an agent or the operator sees adds a bullet under
// `Unreleased` (add that section at the top if it is not there). Cutting a release renames
// `Unreleased` to the version being cut, in the same commit as the version bump; the release
// workflow fails for a version with no section. Bullets are short and plain, British English,
// no em-dashes: what changed for the reader, not how.

export interface WhatsNewSection {
  // `X.Y.Z`, or `Unreleased` for changes on main since the last release.
  version: string;
  bullets: string[];
}

export const whatsNew: WhatsNewSection[] = [
  {
    version: '2.0.4',
    bullets: [
      "A Claude session always uses the operator's own sign-in and address. One in a project's .claude settings files is no longer used: put it in your own Claude settings or the daemon's environment, then restart the session.",
      'The sign-in names you have not set are held empty for Claude. The commands an agent runs do not see them; MCP servers and hooks do. Start one with env -u NAME if it needs the name not set.',
      "Git, gh, the agents and typed commands are looked up only in PATH's absolute folders, never in the folder they run in.",
      'A command typed in the app that was still running when the daemon was killed is ended at the next start.',
      'The installer stops when the release it fetched is not the version that was asked for.',
    ],
  },
  {
    version: '2.0.3',
    bullets: [
      "On a phone, reopening a session with messages this device has not loaded yet goes to its end, not part-way up with the 'new' button showing.",
      'The words of a review comment on a diff now reach the agent, each with its own file, lines and code.',
    ],
  },
  {
    version: '2.0.2',
    bullets: [
      "A session's question, blocked, done, stopped or crashed report is no longer replaced by a later one: each waits until its manager gets it. Routine progress is still replaced.",
      "After an update, each manager is told which turns and background tasks of its sessions were stopped, and hears how a session that carries on by itself ends, unless that work was the operator's.",
      'A reply cut short by Stop or a crash stays in the chat as far as it got, where it used to disappear.',
      'A manager busy in a turn is no longer reported as ignoring its sessions after 30 minutes. A single turn that has run for 2 hours with reports waiting behind it is still flagged.',
      'flux_send with fresh: true checks GitHub before it refuses over an open PR, so a Builder whose PR has just merged can be cleared at once.',
      "After a switch of account, the usage bars no longer mix the two: each reading replaces all of the account's figures, so a limit that no longer applies goes from the bar.",
      'The app uses far less memory with long sessions: it holds only the recent part of the open one. Show earlier loads the rest and no longer gives a number. The first open of a long session after this update may be slower.',
      'Sending a message waits until the review comments saved on the box have loaded, so none is left behind. If they cannot be read, the message is not sent and stays in the composer.',
      'Known issue: the words of a review comment on a diff do not reach the agent, only the file, lines and code. Until this is fixed, put the words in the message itself.',
      'A long session panel, a chat with long reports, the Help page and a long Markdown file in the Shared tab scroll inside themselves: the page behind them no longer grows or gets a second scrollbar.',
      "The tree row of a session with no manager, the Director's included, shows the start of its latest reply once the turn ends, not a report from before 2.0.",
    ],
  },
  {
    version: '2.0.1',
    bullets: [
      "A manager's replies in a wake turn always show in the chat, with or without a report, never folded under the 'Woke for N reports' row.",
    ],
  },
  {
    version: '2.0.0',
    bullets: [
      'flux_ask, flux_notify, flux_session_answer and the Ask tool setting are gone. A session asks in its reply and rings the phone with flux_push; a session with a manager ends each turn with flux_report.',
      'flux send --wait --json no longer has an asks field.',
      'A flux_report wakes the manager when its kind is done, blocked or question, or its needs is not none. Progress with needs none waits in the digest, at most 60 minutes. Its text is never read for this.',
      'The report: each and batch options on opening, sending and broadcasting are gone.',
      "A session's tree row shows its last flux_report's status.",
      'Managers no longer have flux_session_wait: a manager ends its turn and is woken when a session it manages reports. `flux send --wait` is unchanged.',
      'flux_pr_wait is gone: an agent waiting on CI, a review or a merge ends its turn, and its PR subscription wakes it. A background wait pending at the update becomes a subscription.',
      'The "waiting on PR" chip now shows a session idle with a PR it is subscribed to.',
      'flux_pr replaces flux_pr_status. Reading a PR with it, or opening one, subscribes the session: it is woken when the PR gets a review, its checks finish, it has a merge conflict, or it merges or closes. A new push alone does not wake it.',
      'flux_open replaces flux_session_open: it opens a session one tier below you (the Director opens Leads, a Lead opens Builders) and takes no role.',
      'flux_update replaces flux_session_rename and flux_session_close: it renames a session, archives it, or both in one call.',
      'flux_send replaces flux_session_send and flux_session_broadcast: `to` is a session id, a list of ids, or "children". A send to several sessions reaches each labelled as a broadcast, not to be relayed.',
      'flux_read replaces flux_sessions_list, flux_session_read and flux_events_read. No target lists your children with each last report in full; a target gives its digest; full: true gives the logged events in full.',
      'A merge conflict on a watched PR now shows in its session as its own row.',
      "flux_help is gone. Every session's prompt carries a short role card naming its role, its tools and how it reports, and the manual it points to is a Markdown file the daemon writes to manual.md in its data directory at each start.",
      'With many sessions, the session list scrolls on its own: New session and Archived stay in reach, and the open session is scrolled into view when the list opens.',
      'An agent on an old prompt that calls a tool removed in 2.0 is told what replaces it, rather than getting an unknown tool error. These stubs go in 2.1.',
      "The manual.md the daemon writes now ends with what's new, so an agent with no shell can read the rest of the note it gets after an update.",
      'A Lead whose Director is archived is no longer told it is under the Director, and a manager left below a Lead from before 2.0 is no longer told it opens Builders.',
      'A Director whose wake turn crashes is paged once, not twice.',
      'flux_compact is gone: Flux compacts a session itself at the end of a turn and asks it only to save its notes when it warns. flux_file_send is gone: an agent writes the file into the shared folder and gives its path in its reply.',
      'Archiving a session whose published PRs have all merged, and whose worktree holds nothing else, removes its worktree; the branch, log and Archived row stay. Reopening it, or a Lead reviving it, puts the worktree back from the branch.',
      'The events of sessions you deleted are pruned once they have been quiet for 8 days, and the database is compacted after a prune.',
      'flux daemon takes the data directory lock before it opens the database, so a second daemon on the same box exits at once.',
      'A session you delete from now on no longer stays under Archived. One deleted before this update, or whose worktree was removed by hand, is still listed until you delete it.',
    ],
  },
  {
    version: '1.8.0',
    bullets: [
      'The agent now chooses when your phone rings: flux_notify takes push: true, at most once every 5 minutes per session; a further one goes to the feed marked as not pushed.',
      'Turning off the question setting stops pushes an agent asks for, never urgent ones.',
      "Questions, blocked reports and reports that need something are no longer pushed by themselves; they show in the feed and the app highlights them. The box's own notices (escalations, restarts, loops, usage limits) still push.",
      'There is no longer a 15-minute hold while you are using Flux, and no hour reminder.',
      'Pushes for finished work and idle sessions are now off by default. Quiet hours or a mute hold back every push except urgent ones.',
      'An agent can mark a blocked report as urgent, for something that cannot wait such as a production outage: it is pushed at once, even in quiet hours, at most once every 10 minutes per session.',
      'A second urgent report from a session within 10 minutes is handled as a plain push.',
      "Pushes for escalated reports and crashes now follow the 'the agent asks a question' setting rather than the finished or idle ones, as do pushes for restarts, loops and usage limits, which any setting let through before.",
      "Context size warnings, failed compactions and context escalations are no longer pushed to the phone. The session's context mark still shows them, and a session's manager is still told.",
      'Coming back to the app, or the network coming back, checks the link to the box at once: a link that died while the phone slept is replaced within seconds, rather than after a minute or more.',
      'flux send --wait waits until the session is done, prints its last reply, and exits 0 (done), 2 (asks or blocked) or 1 (ended, timed out or failed). flux sessions lists the sessions to send to.',
      'flux_pr_wait no longer answers a checks or clean wait from the CI run before, when CI was re-armed by removing and re-adding the same label: it waits until the new run has completed.',
      "An interrupt sent just after a message always stops that message's turn, rather than racing it; a second interrupt stops at once. An agent that ignores the stop is killed.",
    ],
  },
  {
    version: '1.7.1',
    bullets: [
      'The note after a compaction tells an agent whose task was done and reported not to report it again.',
      "A write sent while a session compacts itself waits for the turn after the compaction, so the compaction's end no longer reads as that turn stopping without a report.",
      'A monitor that sends the same quiet info (needs: none) every tick is no longer flagged as stuck in a loop; only repeated waking reports count.',
      "Files a manager offers in a turn it woke for show in the chat, not hidden inside the folded 'Woke for N reports' row.",
      "A manager's or the operator's /compact that lands inside a running turn no longer hides that turn's missing report; only the agent's own flux_compact pauses it.",
      'flux_pr_wait until checks or clean waits for a read taken after the call, and not the first read after a label change, so arming CI with a label just before waiting no longer reads as done.',
      'A head whose every check was skipped is not finished: a checks wait ends after three minutes saying none ran, and no "checks passed" is logged. A pass on more checks than one already told is told again.',
      "Up in the app's message box recalls only the operator's own messages, not a manager's, a script's or Flux's, so Enter cannot resend one as the operator's.",
      "A manager's /compact queued behind one the session refused is tried straight after, rather than dropped.",
      'When writing to a session clears "needs you", the unread marker the app shows for it is up to date.',
      'pi sessions are told to wait on CI, a review or a merge with flux_pr_wait background: true and end the turn, as Claude sessions are. The refusal of a long blocking wait no longer blames an MCP client.',
      'Versions follow the SemVer grammar strictly: a malformed pre-release such as rc..1 or rc.01 is refused, and very large pre-release numbers compare correctly.',
    ],
  },
  {
    version: '1.7.0',
    bullets: [
      "flux_session_wait waits at most 25 minutes, so the agent's MCP client does not cut it off.",
      "flux send <session> <text> lets a script on the box message a session. The agent sees it labelled as data from a local script, with no authority, not as the operator's or a manager's word.",
      "A Builder's appended lines tell it to wait on a PR with flux_pr_wait background: true and end its turn, rather than block in it.",
      'flux_session_rename renames a session you opened or that sits directly under you. Its timeline shows who renamed it.',
      'flux_pr_wait takes background: true: it returns at once, waits up to a day and messages the session when it ends. Its quiet turns meanwhile wake no manager, and the tree shows "waiting on PR #<n>".',
      "A blocking flux_pr_wait waits 25 minutes by default and at most 25, so the agent's MCP client does not cut it off; asking for more is refused, saying to use background: true. Long Flux tool calls also send progress, which keeps them alive.",
      'Pre-release versions order by SemVer: 1.7.0-rc.10 is newer than 1.7.0-rc.9, for self-update and for what is new.',
      "flux_session_open fetches origin first, and a new branch with no base starts from the remote's default branch (origin/main) rather than the repository's local HEAD.",
      "flux_pr_wait refuses a sha longer than 40 hex digits (a SHA-256 hash) by saying GitHub's commits are 40-digit SHA-1, rather than calling it not a commit hash.",
      "flux_session_open on a branch only origin has (an open PR's) starts it from origin/<branch>, so its commits are kept.",
      'The note a manager gets when a session under it is archived names who closed it: the operator, the manager that closed it by its title, or "you".',
      '"Needs you" clears when the operator writes to a running session, and when the Director sends an info with needs: none.',
      'Sessions in a manager tree are told that a flux_notify never replaces their reply: the reply itself still carries the same status.',
      "flux_sessions_list shows a last report for sessions that last reported before 1.6.0, read once from their logs. A Lead's unknown-repo refusal names only repositories within its reach.",
      'The app shows "Flux has updated" with a Reload button when the daemon is on a newer version than the open app, so an old tab picks up the new app.',
      'The app says "This box runs an older Flux" when the daemon is on an older version than the open app, with Not now to hide it for that version.',
      "A manager's /compact to a busy session is queued until its turn ends, rather than refused.",
      "Opening a session in a mirror clone no longer fetches over it, so the mirror's own unpushed branches are kept.",
      'The "older Flux" banner now says "Update it in Settings." and its Update button opens Settings, where the box checks for and installs the release.',
    ],
  },
  {
    version: '1.6.0',
    bullets: [
      'A flux_pr_wait or flux_session_wait cut off by a daemon restart reconnects and carries on; other Flux tools say the daemon restarted and the call may not have completed.',
      'A self-update now warns busy sessions first and waits for them to go idle, at most 10 minutes; Settings shows the wait and offers Update now.',
      'After an update each session it stopped is told what was stopped (background tasks, subagents, an open question) so it can re-arm them and carry on.',
      'flux_help has a "what\'s new" topic, and the message after an update lists what is new in the version installed.',
      "flux_sessions_list shows each session's last report (done, blocked, question, progress), lists your own children by default and takes repo and state filters; `all: true` widens it to the fleet.",
      "flux_session_read opens with the session's state and the message its turn is working on, including messages held during a compaction or queued behind the turn.",
      'A progress report with `needs: none` no longer wakes the manager: it rides along with the next delivery.',
      'Cancelling flux_pr_wait or flux_pr_status ends the wait on the box too. pi sessions now have both PR tools, and Builders are told to wait on CI with flux_pr_wait rather than poll gh.',
      'The PR poller stops watching a PR a session only asked about 24 hours after that session last asked, and keeps at most 20 such PRs per session. A checks wait ends with no_checks when the head has no CI for 3 minutes.',
      'Switching daemons in the app lands on the session that was open there, or the first one in the tree.',
      "When you answer the operator's own message in a session with no manager, your reply is the status: no flux_notify is needed, and a reply ending on a question reaches the operator once. Sessions with a manager still report every turn.",
      'The reply push is skipped while the operator has that session open and active in the app.',
      'Cancelling flux_ask now settles the question as aborted on the box too.',
      'Managers have flux_session_wait: it waits until a session is idle, asks a question, or reports done or blocked (up to 60 minutes), instead of polling flux_session_read.',
      "Deleting a session's worktree is now refused before the session is stopped when it holds uncommitted or unpushed work, so a refused delete leaves the agent running.",
      'The sidebar header is tidier: the collapse button sits in it, New session is a + button, and session titles take priority over the count and state chip.',
      'Settings has an Ask tool (flux_ask) switch, on by default. Off, sessions started or restarted after the change have no flux_ask: they raise decisions in their reply and end the turn blocked with the question in needs:.',
    ],
  },
];
