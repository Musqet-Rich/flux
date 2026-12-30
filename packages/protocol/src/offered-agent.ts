import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// What an agent on a box lets a person choose, as the agent itself lists it (4-session-life, 3.8).
// It is in the `box.info` of that box, so it is known of a box that sleeps too.

export interface OfferedModel {
  // What `setting/model/<agent>` and `session.model` take.
  id: string;
  name: string;
  // A line of the agent's own about it.
  about?: string | null | undefined;
  // The full name of the model behind it, as the agent's answers give it. More than one can have
  // the same.
  runs?: string | null | undefined;
  // What `setting/effort/<agent>` and `session.model` take with this model. Empty: it has none.
  efforts: string[];
}

// The versions of an agent that this release of fluxd was tested with, and how the one there is stands
// to them. That can still work if it is none of them.
export interface TestedWith {
  oldest: string;
  newest: string;
  // `tested`, `older`, `newer` or `other`. Whatever else a later 3.x may say is not `tested`.
  is: string;
}

export interface OfferedAgent {
  // As in `session.created`.
  id: string;
  version?: string | null | undefined;
  tested?: TestedWith | null | undefined;
  // Of the models, the one it takes if nobody chose.
  own?: string | null | undefined;
  // Whether it is shown the pictures that come with a message. If not, it gets them as files like any
  // other. Missing if the box does not say.
  pictures?: boolean | null | undefined;
  // Why it cannot be used, for a person: it is too old, say, or does not start. Missing if it can, or if
  // the box does not say.
  trouble?: string | null | undefined;
  // Empty if it does not say.
  models: OfferedModel[];
}

const { isShape, isMaybe, isList, isText, isBoolean } = guards;
const { isName } = fields;

const isModel = isShape<OfferedModel>({
  id: isName,
  name: isName,
  about: isMaybe(isText(2000)),
  runs: isMaybe(isName),
  efforts: isList(isName),
});

export const offeredAgent: Guard<OfferedAgent> = isShape<OfferedAgent>({
  id: isName,
  version: isMaybe(isText(64)),
  tested: isMaybe(isShape<TestedWith>({ oldest: isText(64), newest: isText(64), is: isText(64) })),
  own: isMaybe(isName),
  pictures: isMaybe(isBoolean),
  trouble: isMaybe(isText(2000)),
  models: isList(isModel),
});
