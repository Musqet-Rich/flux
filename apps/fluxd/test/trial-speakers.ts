import type { Command, KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { Tried, Way } from './trial-ways.ts';

const directorAt = (entries: readonly KnownEntry[], at: number): unknown =>
  ofKind(entries.slice(0, at), 'setting').findLast(({ body }) => body.name === 'director')?.body
    .value;

type Named = (command: Command, session: string, at: number) => string;

// Who sent it, in the words for whoever gets it. By the commands and the team, and not by the queue.
const naming = ({ entries, team }: Tried): Named => {
  const titles = new Map(
    ofKind(entries, 'session.created').map(({ session, body }) => [session, body.title]),
  );
  return ({ by, args }, session, at) => {
    if (!by.startsWith('session:')) return 'the operator';
    const sender = by.slice('session:'.length);
    const isLead = team.members.get(sender)?.includes(session) === true;
    const isNow = directorAt(entries, at) === sender;
    const who = isLead ? 'your Lead' : isNow ? 'the Director' : 'a former Director';
    const sentTo = Number(new Map(Object.entries(args ?? {})).get('sentTo') ?? 1);
    const others = sentTo === 2 ? 'one other session' : `${String(sentTo - 1)} other sessions`;
    return `${who}, "${String(titles.get(sender))}"${sentTo > 1 ? `, to you and ${others}` : ''}`;
  };
};

const wordsOf = ({ args }: Command): string => {
  const message: unknown = new Map(Object.entries(args ?? {})).get('message');
  return String(new Map(Object.entries(message ?? {})).get('text'));
};

// The last line that says who speaks. One that somebody wrote has a mark in front.
const lastLine = (text: string): string | undefined =>
  [...text.matchAll(/^\[From (?<who>.*)\]$/gmu)].at(-1)?.groups?.['who'];

const isKnown = ({ args }: Command): boolean =>
  new Map(Object.entries(args ?? {})).get('onlyToKnow') === true;

// Each message that a session of the team read says who speaks, right above the words of that one. What was
// only to be known has a line of its own.
export const trialSpeakers = (tried: Tried, ways: readonly Way[]): string[] => {
  const { entries, read, texts, team } = tried;
  const known = new Set(read);
  const sent = new Map(ofKind(entries, 'command').map(({ body }) => [body.id, body] as const));
  const name = naming(tried);
  // Whoever has it may have been replaced at that very moment, before its agent got the words.
  const momentsOf = (last: number): number[] => {
    const time = entries[last - 1]?.time;
    return [last, entries.findLastIndex((one) => one.time === time) + 1];
  };
  const namesOf = (command: Command, session: string, last: number): string[] =>
    momentsOf(last).map((at) => name(command, session, at));
  const inTeam = ways.filter(
    ({ id, session, last }) =>
      known.has(id) &&
      (!team.directors.includes(session) ||
        momentsOf(last).every((at) => directorAt(entries, at) === session)),
  );
  const toKnow = [...sent.values()].filter((one) => isKnown(one));
  return inTeam.flatMap(({ id, session, last }) => {
    const text = texts.get(id) ?? '';
    const command = sent.get(id);
    const who = command ? namesOf(command, session, last) : ['Flux'];
    const said = lastLine(text);
    const beside = toKnow
      .filter((one) => one.to === session)
      .filter((one) => new RegExp(String.raw`${wordsOf(one)}(?!\d)`, 'u').test(text))
      .filter((one) => {
        const words = `, only for you to know]\n\n${wordsOf(one)}`;
        return !namesOf(one, session, last).some((its) => text.includes(`[From ${its}${words}`));
      });
    const wrong = beside.map((one) => `${id} does not say who had ${session} know of ${one.id}`);
    return who.includes(String(said))
      ? wrong
      : wrong.concat(`${id} for ${session} is from ${String(who[0])}, and says ${String(said)}`);
  });
};
