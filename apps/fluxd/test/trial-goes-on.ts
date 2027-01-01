import type { KnownEntry } from '@flux/protocol';

import { trialStopped } from './trial-stopped.ts';
import type { Tried } from './trial-ways.ts';

// Whether this is something after which an agent may be told to carry on.
const isCause = (one: KnownEntry): boolean => {
  if (one.kind === 'turn.ended') return one.body.how !== 'finished';
  if (one.kind === 'note') return one.body.text.includes('had left running');
  return one.kind === 'command' && one.body.name === 'session.continue';
};

const sessionOf = (one: KnownEntry): string =>
  (one.kind === 'command' ? one.body.to : one.session) ?? '';

// An agent is told to carry on once for each thing that stopped it: an end that was none of its own, work
// that was lost, or a person who wants it to go on.
export const trialGoesOn = ({ entries }: Tried): string[] => {
  const mayGoOn = new Set<string>();
  const known = new Set<string>();
  const again = entries.flatMap((one) => {
    const session = sessionOf(one);
    if (isCause(one)) mayGoOn.add(session);
    if (one.kind !== 'queue' || one.body.what !== 'carry_on' || known.has(one.body.id)) return [];
    known.add(one.body.id);
    return mayGoOn.delete(session) ? [] : [`${one.body.id} tells ${session} to carry on again`];
  });
  return [...again, ...trialStopped(entries)];
};
