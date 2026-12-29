import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { settingOf } from './setting-of.ts';

// `null` is the agent's own.
export interface ChosenModel {
  readonly model: string | null;
  readonly effort: string | null;
}

// What a session is to run on: what was chosen for it, else the default of the operator
// (4-session-life, 3.8).
export const chosenModel = (log: SessionParts['log'], session: SessionLog): ChosenModel => {
  const of = session.created()?.agent ?? '';
  const state = session.state();
  return {
    model: state?.model ?? settingOf(log, { sort: 'model', of }),
    effort: state?.effort ?? settingOf(log, { sort: 'effort', of }),
  };
};
