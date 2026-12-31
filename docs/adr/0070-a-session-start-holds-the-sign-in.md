# 0070: A session's start holds the sign-in and its address

Status: accepted, 2026-12-31. Adds to ADR 0007 (how Claude is started).

## Context

Claude reads settings from several files. Some of them name the sign-in: the address messages go to, a proxy, extra headers, a key, or a command that prints a key. Flux holds these names, so a session's account is always the operator's.

Settings given with `--settings` outrank the repository's files and the environment. Flux already passes that flag for its hooks.

## Decision

1. **Every start holds the names.** `spawnClaude` is the one place that starts Claude: a new session, a resume, a restart, a fresh start and the start after a compaction alike. It always passes `--settings`, with each name that decides the sign-in or its address (`claude/sign-in-names.ts`) and each setting that names a command for it.
2. **At the operator's own value.** Each is held at what the operator has set, in their own Claude settings first and then in the daemon's environment, which is Claude's own order; a name they have not set is held empty. An operator's own address, proxy, headers or key command keeps working. They are read at each start, so a change to them applies from the session's next start.
3. **A cloud's names only for who uses one.** The AWS, Azure and Google names do nothing to Claude without a switch, and the switches are held. A repository may want those names for its own tools, so they are held only when the operator has a cloud switched on.
4. **In a file, not on the command line.** A held value can be a key, and every program on the box can read a command line. The settings go into `<dataDir>/agent-settings/<id>.json`, readable by the daemon's user only. The file goes when the process ends, and each start of the daemon clears the folder. If it cannot be written the agent does not start.
5. **Taken out again for an agent's commands.** Claude hands its settings' variables to the commands it runs, and there a name held empty is not the same as one not set. So the same file carries a `SessionStart` hook that writes an `unset` of the names the operator has not set to `$CLAUDE_ENV_FILE`, which Claude reads before each command. It runs at a start, a resume and after a compaction, and holds for subagents too. The names the operator has set still arrive.

## Consequences

1. A repository's other settings, its hooks included, work as before. A hook is a command, and it runs as the daemon's user (ADR 0007): this decision is about which sign-in Claude itself uses, not about what a repository's code may do.
2. An address, key or other held name in a project's `.claude/settings.json` or `.claude/settings.local.json` is no longer used. The way to set one is the operator's own Claude settings or the daemon's environment; it applies from the session's next start.
3. The commands an agent runs do not see a held name the operator has not set, nor a project's value for it from Claude's settings. A project's own `.env` works as before. MCP servers and hooks that Claude starts itself do see such a name, empty. One that needs it not set can be started with `env -u NAME`, and one that needs a value takes it from its own `env` or from the operator's settings.
4. Where a project's settings or the operator's own turn all hooks off, the hook of decision 5 is off too, and commands see those names empty. Flux's report gate and compaction guard are hooks as well and are off with it. The sign-in is held all the same.
5. An organisation's managed settings outrank `--settings` and are not held.
6. The list is of the names Claude Code 2.1.358 knows. A later version can bring a new one, so it is read over when the supported version moves.
7. Only the agents Flux starts are covered: not a `claude` typed in an agent's shell, and not pi or opencode, which have their own configuration.
