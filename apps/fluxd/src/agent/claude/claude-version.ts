import { askProgram } from './ask-program.ts';

// Undefined when it is not there, is something else than Claude Code, or does not say in time. It
// answers this without a sign-in and without reading any settings.
export const claudeVersion = async (
  program: string,
  env: Readonly<Record<string, string>>,
  withinMs = 10_000,
): Promise<string | undefined> => {
  const { output } = await askProgram(program, ['--version'], { env, withinMs });
  return /^(\d+\.\d+\.\d+)\S* \(Claude Code\)/u.exec(output)?.[1];
};
