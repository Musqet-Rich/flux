import type { OfferedAgent, OfferedModel } from '@flux/protocol';

// Claude Code calls its own "Default", which is also in the list by that name, as one to choose.
const isCalledDefault = (name: string): boolean => /^default\b/iu.test(name);

const inParts = (text: string): string => text.toLowerCase().replaceAll(/[^a-z\d]+/gu, '-');

// "Opus" that runs `claude-opus-5-6` is "Opus 5.6". A longer number is a date, so is one
// that begins with a zero, and one before a year at the very end is a month.
const withNumbers = ({ name, runs }: OfferedModel): string => {
  const own = `-${inParts(name)}-`;
  const full = `-${inParts(runs ?? '')}-`;
  const at = full.indexOf(own);
  if (at === -1) return name;
  const numbers = /^(?:(?!1[0-2]-20\d\d-$)(?:0|[1-9]\d?)-)+/u.exec(
    full.slice(at + own.length),
  )?.[0];
  if (numbers === undefined) return name;
  return `${name}${/\d$/u.test(name) ? '.' : ' '}${numbers.slice(0, -1).replaceAll('-', '.')}`;
};

// What a model of the list is called there. Two are never given the same name, unless the agent itself
// calls them the same.
const inList = ({ models }: OfferedAgent, model: OfferedModel): string => {
  const name = withNumbers(model);
  const isTwice = models.some(
    (one) => one.id !== model.id && [one.name, withNumbers(one)].includes(name),
  );
  return isTwice ? model.name : name;
};

interface Called {
  id: string;
  name: string;
}

// The same for the lists of several boxes together, each model as often as it is there. One that is
// another version on another box has the name that the agent gives it, as no number is right for both.
const inLists = (all: readonly OfferedAgent[]): Called[] => {
  const told = all.flatMap((offered) =>
    offered.models.map((model) => ({
      id: model.id,
      own: model.name,
      name: inList(offered, model),
    })),
  );
  const isSure = ({ id, name }: Called): boolean =>
    told.every((one) =>
      one.id === id ? one.name === name : one.name !== name && one.own !== name,
    );
  return told.map((model) => ({
    id: model.id,
    name: isSure(model) ? model.name : (told.find(({ id }) => id === model.id)?.own ?? model.own),
  }));
};

// The one that a full name stands for, if that is sure. More than one can have the same behind it.
const named = (offered: OfferedAgent, full: string): string | undefined => {
  const [one, ...others] = offered.models.filter(
    ({ name, runs }) => runs === full && !isCalledDefault(name),
  );
  return one === undefined || others.length > 0 ? undefined : inList(offered, one);
};

// What a model is, and not only that it is the default. Nothing if its box does not say that.
const of = (offered: OfferedAgent, model: OfferedModel): string | undefined => {
  if (!isCalledDefault(model.name)) return inList(offered, model);
  const full = model.runs ?? undefined;
  return full === undefined ? undefined : (named(offered, full) ?? full);
};

export const realName = {
  isCalledDefault,
  inList,
  inLists,
  of,
  // What gave an answer, which says only its full name.
  ofAnswer: (offered: OfferedAgent | undefined, full: string): string =>
    (offered && named(offered, full)) ?? full,
};
