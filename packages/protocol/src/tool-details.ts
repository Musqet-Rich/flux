import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Reading } from './read-json.ts';
import { readJson } from './read-json.ts';

// What `detail.get` gives for `tools`, with the id of a turn: a JSON list with one of these for each
// tool call of the turn, in the order they started. Those of subagents are among them, though they
// are not shown live. What went in and came out of one is `text`, with the id of the call.
export interface ToolDetail {
  id: string;
  name: string;
  // One line for people, such as the command or the file.
  title: string;
  state: 'running' | 'done' | 'failed';
}

// A box lists at most so many calls of one turn, the first ones.
const most = 5000;
// Of the whole list, in bytes. So many calls with the longest names and titles fit.
const longest = 16_777_216;

const { isShape, isString, isOneOf, isList } = guards;

const isTools: Guard<ToolDetail[]> = isList(
  isShape<ToolDetail>({
    id: ids.isRandom,
    name: fields.isName,
    title: isString,
    state: isOneOf(['running', 'done', 'failed']),
  }),
);

// From the whole text, once all its pieces are here.
const read = (text: unknown): Reading<ToolDetail[]> => {
  const reading = readJson(text, longest);
  if (!reading.ok) return reading;
  const { data } = reading.value;
  return isTools(data) ? { ok: true, value: data } : { ok: false, refusal: 'bad_shape' };
};

export const toolDetails: { readonly most: number; read: typeof read } = { most, read };
