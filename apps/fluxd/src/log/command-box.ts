import type { LogFile } from './log-file.ts';

// The box a command was for, or whose session it was for. A command is done once, so only the
// first with an id counts.
export const commandBox = ({ sql }: LogFile, id: string): string | undefined => {
  const row = sql('SELECT box FROM d_commands WHERE id = ? ORDER BY stamp, log, seq LIMIT 1').get(
    id,
  );
  return row === undefined ? undefined : String(row['box']);
};
