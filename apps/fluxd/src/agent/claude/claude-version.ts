import type { AskProgram } from '../ask-program.ts';
import { askProgram } from '../ask-program.ts';

export interface AskVersion extends Pick<AskProgram, 'signal'> {
  readonly env: Readonly<Record<string, string>>;
  readonly withinMs?: number;
}

export type ClaudeVersion =
  | { readonly version: string }
  // It ended well and said something else, so it is another program. Or it does not run here at all,
  // or not in time.
  | { readonly not: 'claude' | 'running' };

// Claude Code answers this without a sign-in and without reading any settings.
export const claudeVersion = async (
  program: string,
  { env, withinMs = 10_000, signal }: AskVersion,
): Promise<ClaudeVersion> => {
  const { output, ended } = await askProgram(program, ['--version'], { env, withinMs, signal });
  const version = /^(\d+\.\d+\.\d+)\S* \(Claude Code\)/u.exec(output)?.[1];
  if (version !== undefined) return { version };
  return { not: ended ? 'claude' : 'running' };
};
