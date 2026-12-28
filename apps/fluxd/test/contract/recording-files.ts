// Where the recording of one process is, and the history as it was when that process was gone. A
// session that is resumed has two processes, so two recordings.
export const recordingFiles = (
  first: string,
  resumed: boolean,
): { readonly said: string; readonly history: string } => {
  const base = `${first.slice(0, -'.jsonl'.length)}${resumed ? '.resumed' : ''}`;
  return { said: `${base}.jsonl`, history: `${base}.history.jsonl` };
};
