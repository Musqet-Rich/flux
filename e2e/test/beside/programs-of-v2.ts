import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { V2Files } from './load-v2.ts';

// To its agent for tests a line that says this is where it can be told to stop: before the second in a turn.
const mark = '{"type":"system","subtype":"status","isReplay":true}';

// Its recording, of two turns, with a place to stop just before the end of the second.
const withStop = (recording: string): string => {
  const lines = recording.trimEnd().split('\n');
  const second = lines.findIndex((line) => line.includes('"type":"result"')) + 1;
  return `${[...lines.slice(0, second), mark, ...lines.slice(second, -1), mark, ...lines.slice(-1)].join('\n')}\n`;
};

// Its own agent for tests, which plays a recording. The first in each folder leaves a program behind, as
// one that serves pages would be, and writes a file. As the real one it keeps a record of each session.
// The turn of a second message goes on until one comes that begins with `go on`.
const agentOf = async (files: V2Files, programs: string): Promise<string> => {
  const agent = join(programs, 'claude-of-v2');
  const recording = join(programs, 'recording.jsonl');
  await writeFile(recording, withStop(await readFile(files.recording, 'utf8')));
  const text = `#!/bin/sh
printf 'hi there\\n' > greeting.txt
mkdir -p "$HOME/.claude/projects/of-v2"
printf '{"type":"user"}\\n' >> "$HOME/.claude/projects/of-v2/$(basename "$PWD").jsonl"
export FLUX_FAKE_FIXTURE='${recording}' FLUX_FAKE_BACKGROUND_FILE="$PWD/left.pid"
export FLUX_FAKE_FOLD_PREFIX='go on'
exec '${process.execPath}' '${files.agent}'
`;
  await writeFile(agent, text, { mode: 0o755 });
  return agent;
};

// The programs that V2 finds first: its agent, and a `gh` that does nothing.
export const programsOfV2 = async (
  box: string,
  files: V2Files,
): Promise<{ folder: string; agent: string }> => {
  const folder = join(box, 'programs-of-v2');
  await mkdir(folder);
  // The real one could be on the PATH of the runner, and it reaches GitHub by itself.
  await writeFile(join(folder, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  return { folder, agent: await agentOf(files, folder) };
};
