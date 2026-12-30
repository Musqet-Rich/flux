import type { ToolAnswer } from '../agent/agent.ts';
import type { FluxTool } from './flux-tool.ts';
import { type SaidOfTurn, turnReport } from './turn-report.ts';

const { most } = turnReport;
const refuse = (text: string): ToolAnswer => ({ text, failed: true });

const kinds = ['progress', 'done', 'blocked', 'question'] as const;
const needed = ['none', 'manager', 'operator'] as const;

const notManaged = 'This session reports to nobody, so nothing was noted. Say it in the chat.';
const notYours =
  'Only the agent of the session itself reports, so nothing was noted. Tell that agent instead.';
const noKind = `Nothing was noted. \`kind\` has to be one of: ${kinds.join(', ')}.`;
const noNeeds = `Nothing was noted. \`needs\` has to be one of: ${needed.join(', ')}.`;
const noStatus = 'Nothing was noted. `status` has to be text that says what came of the turn.';
const noNext = 'Nothing was noted. `next` has to be text, or left out.';

const oneOf = <T extends string>(all: readonly T[], value: unknown): T | undefined =>
  all.find((one) => one === value);

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() : undefined;

// What is wrong with it, or the report.
const read = (input: Readonly<Record<string, unknown>>): SaidOfTurn | string => {
  const kind = oneOf(kinds, input['kind']);
  if (kind === undefined) return noKind;
  const needs = oneOf(needed, input['needs']);
  if (needs === undefined) return noNeeds;
  const status = textOf(input['status']) ?? '';
  if (status === '') return noStatus;
  const next = textOf(input['next'] ?? '');
  if (next === undefined) return noNext;
  const { length } = `${status}${next}`;
  return length > most
    ? `Nothing was noted. The report has ${String(length)} characters, \`status\` and \`next\` together, and may have ${String(most)} at most. Make it shorter and call again.`
    : { kind, needs, status, next: next || null };
};

const use: FluxTool['use'] = ({ log, isSubagent, report }, input) => {
  if (!log.isManaged()) return refuse(notManaged);
  if (isSubagent) return refuse(notYours);
  const said = read(input);
  if (typeof said === 'string') return refuse(said);
  const isAnother = report(said);
  return {
    text: isAnother
      ? 'Noted, in place of the one from before in this turn. It is written down when the turn ends.'
      : 'Noted. It is written down when the turn ends. A later one in this turn takes its place.',
    failed: false,
  };
};

const onCard =
  'End every turn with `flux_report`. `kind`: `done` if the task is finished, `progress` if there is more to do, `question` if you need an answer, `blocked` if you cannot go on. `needs`: `manager` or `operator` if that one has to do something, else `none`. After it, close with a short reply for the operator: what is done, and what is still open.';

// How a session that is managed says what came of a turn (6-director, 2 and 3.3).
export const reportTool: FluxTool = {
  name: 'flux_report',
  roles: ['lead', 'builder'],
  about: () =>
    `Report to your manager what came of this turn. Call it once, at the end of every turn. If you call it again in the same turn, only the last one counts. It is kept when the turn ends by itself, and not if it is stopped or fails. At most ${String(most)} characters. No passwords or keys.`,
  onCard: { lead: onCard, builder: onCard },
  input: {
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: kinds,
        description:
          '`done`: the task is finished. `progress`: there is more to do. `question`: you need an answer. `blocked`: you cannot go on.',
      },
      needs: {
        type: 'string',
        enum: needed,
        description: 'Who has to do something now: `none`, your `manager`, or the `operator`.',
      },
      status: {
        type: 'string',
        description: 'What was done or found, and what you ask, if you do. It stands on its own.',
      },
      next: {
        type: 'string',
        description: 'What you do next, or what you wait for. Leave it out if that is nothing.',
      },
    },
    required: ['kind', 'needs', 'status'],
    additionalProperties: false,
  },
  use,
};
