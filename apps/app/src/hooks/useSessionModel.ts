import type { FoundSession } from '../list/find-session.ts';
import type { ModelChange } from '../model/model-change.ts';
import { modelChange } from '../model/model-change.ts';
import type { ModelOptions } from '../model/model-options.ts';
import { modelOptions } from '../model/model-options.ts';
import { modelText } from '../model/model-text.ts';
import { notInRow } from '../model/not-in-row.ts';
import { offeredModels } from '../model/offered-models.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface SessionModelView {
  // The name of its box.
  box: string;
  options: ModelOptions;
  // Whether the box has said what its agent has.
  isKnown: boolean;
  change: ModelChange;
  // The model of the last answer, if there was one.
  answered: string | undefined;
}

// The model and effort of an open session, as they are now.
export const useSessionModel = (
  { clock, connection, lastChosen }: Pick<AppParts, 'clock' | 'connection' | 'lastChosen'>,
  { row, box: name }: FoundSession,
): SessionModelView => {
  const { values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const commands = useWatched(connection.commands);
  const taken = notInRow(useWatched(lastChosen), row);
  const isUp = useWatched(connection).state === 'ready';
  const now = useWatched(clock) - clock.ahead();
  const box = name ?? 'Its box';
  const offered = offeredModels.on(values, row.owner, row.agent);
  const isAwake = boxes.some((one) => one.box === row.owner && one.awake);
  const change = modelChange(row, commands, { box, isAwake, isUp, now, taken });
  const full = row.state?.answered?.model;
  return {
    box,
    options: modelOptions(offered, change.chosen, offeredModels.defaults(values, row.agent)),
    isKnown: offered !== undefined,
    change,
    answered: full === undefined ? undefined : modelText.answeredName(offered, full),
  };
};
