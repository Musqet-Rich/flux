// A name that a shell can take as one. Others were made up by a file of a repo, and must never reach a
// shell. No command sees them as a variable either.
const isName = /^[A-Za-z_]\w*$/u;

interface CommandHook {
  readonly type: 'command';
  readonly command: string;
}

// A setting of Claude's: a hook at the start of a session, and again after it compacts. What it puts into
// the file that Claude names there runs before each command of the agent, and Claude itself never reads
// it. So a name held empty is not set at all for those commands, as a program takes an empty key or
// address for one that was given. Names only, never a value: what is held at a value stays.
export const commandsWithoutEmpty = (
  held: Readonly<Record<string, string>>,
): { readonly SessionStart: readonly [{ readonly hooks: readonly [CommandHook] }] } => {
  const names = Object.keys(held).filter((name) => held[name] === '' && isName.test(name));
  const command = `[ -z "$CLAUDE_ENV_FILE" ] || echo 'unset ${names.join(' ')}' >> "$CLAUDE_ENV_FILE"`;
  return { SessionStart: [{ hooks: [{ type: 'command', command }] }] };
};
