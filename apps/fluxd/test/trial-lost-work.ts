import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { trialDropped } from './trial-dropped.ts';
import type { Tried } from './trial-ways.ts';

interface Now {
  // The work that the log knows of, by its title.
  work: ReadonlySet<string>;
  run: string;
  isStopped: boolean;
  // Deleted, or settled by hand: then only the person is told, by a note.
  isPutAway: boolean;
  // What the operator wrote and its agent does not have.
  readonly waits: Set<string>;
}

interface Gone {
  readonly session: string;
  readonly title: string;
  readonly now: Now;
}

const sessionOf = (one: KnownEntry): string =>
  (one.kind === 'command' ? one.body.to : one.session) ?? '';

// All that the log had running and that then was not there any more, and how its session stood.
const goneFrom = (entries: readonly KnownEntry[]): Gone[] => {
  const all = new Map<string, Now>();
  // What is written right after it in the same go says whether it needs somebody now.
  const after = (at: number, session: string): string => {
    const next = entries[at + 1];
    return next?.kind === 'session.state' && next.session === session ? next.body.run : '';
  };
  return entries.flatMap((one, at) => {
    const session = sessionOf(one);
    const now = all.get(session) ?? {
      work: new Set(),
      run: '',
      isStopped: false,
      isPutAway: false,
      waits: new Set(),
    };
    all.set(session, now);
    if (
      one.kind === 'command' &&
      one.body.name === 'session.stop' &&
      !JSON.stringify(one.body.args).includes('"gone"')
    )
      now.isStopped = true;
    if (one.kind === 'command' && ['session.send', 'session.continue'].includes(one.body.name))
      now.isStopped = false;
    if (one.kind === 'session.deleted') now.isPutAway = one.body.deleted;
    if (one.kind === 'session.mark' && one.body.name === 'place')
      now.isPutAway = one.body.value?.place === 'settled';
    if (one.kind === 'queue' && one.body.from === 'operator') {
      if (['waiting', 'held'].includes(one.body.status)) now.waits.add(one.body.id);
      else now.waits.delete(one.body.id);
    }
    if (one.kind !== 'session.state') return [];
    const work = new Set((one.body.background ?? []).map(({ title }) => title));
    const before = { ...now, waits: new Set(now.waits) };
    const gone = [...now.work].filter((title) => !work.has(title));
    now.work = work;
    now.run = one.body.run;
    return gone.map((title) => ({
      session,
      title,
      now: { ...before, run: `${before.run} ${now.run} ${after(at, session)}` },
    }));
  });
};

const isIn = (title: string, text: string): boolean =>
  new RegExp(String.raw`\b${title}\b`, 'u').test(text);

// The agent is told of each work that went with its process, and once. Not if it was stopped, waits for
// somebody, or the operator wrote meanwhile: then a note says it to the person (4-session-life, 3.2).
export const trialLostWork = ({ entries, read, lost, texts: got }: Tried): string[] => {
  const texts = new Map<string, Set<string>>();
  for (const one of entries) {
    const body =
      one.kind === 'msg.user' ? one.body : one.kind === 'queue' ? one.body.message : undefined;
    const id = one.kind === 'msg.user' || one.kind === 'queue' ? one.body.id : '';
    if (body?.text === undefined || body.text === null) continue;
    texts.set(id, (texts.get(id) ?? new Set()).add(body.text));
  }
  const notes = ofKind(entries, 'note').map(({ body }) => body.text);
  const namedIn = (ids: readonly string[], title: string): boolean =>
    ids.some((id) => [...(texts.get(id) ?? [])].some((text) => isIn(title, text)));
  const { cleared, replaced, stopped } = trialDropped(entries);
  const known = read.map((id) => got.get(id) ?? '');
  return goneFrom(entries)
    .filter(({ title }) => lost.has(title))
    .flatMap(({ session, title, now }) => {
      const told = known.filter((text) => isIn(title, text)).length;
      // What it was still to be told of its work goes with its context, as the note of that says.
      if (told === 1 || (told === 0 && namedIn(cleared, title))) return [];
      const mayMiss =
        now.isStopped ||
        now.isPutAway ||
        now.run.includes('needs_you') ||
        now.waits.size > 0 ||
        namedIn([...replaced, ...stopped], title);
      if (told === 0 && mayMiss)
        return notes.some((text) => isIn(title, text))
          ? []
          : [`nobody hears that ${title} of ${session} is lost (${now.run})`];
      return [`${session} was told ${String(told)} times that ${title} is lost (${now.run})`];
    });
};
