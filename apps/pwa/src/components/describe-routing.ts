import type { KnownEvent } from '@flux/protocol';

import type { EventView } from './event-view.ts';

// The routing audit rows (ADR 0042 § 16) as one-line notes: where a child's outcome went, what a
// manager was woken with, and what went to the phone instead; and a session joining the tree under
// this one (`open`, ADR 0063 § 1.4), a managed session's `flux_report` (`report`, § 4) and a
// top-level session's `flux_choices` and `flux_push` (`choices`, `push`, § 3), until their cards
// land. Only a turn's latest `choices` is current (current-choices.ts). Kinds and reasons are open sets, so
// one this build does not know is shown as the box wrote it. Null for every other type.

const note = (text: string, tone: EventView['tone'] = null): EventView => ({
  kind: 'note',
  text,
  detail: undefined,
  tone,
});

// The tier as the box sends it, a loose string; one this build does not know is shown as sent.
const tiers: Record<string, string> = { director: 'Director', lead: 'Lead', builder: 'Builder' };

// What became of a `push`: sent to the feed only, held for quiet hours or a mute, or rung.
const pushHow = (notPushed: boolean, held: boolean): string => {
  if (notPushed) return 'Push not sent (feed only)';
  return held ? 'Push held for quiet hours' : 'Pushed to your phone';
};

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

export const describeRouting = (event: KnownEvent): EventView | null => {
  if (event.type === 'routed') {
    const { target, kind, waking } = event.payload;
    return note(`Routed ${kind} to manager session ${target}${waking ? '' : ' (digest)'}`);
  }
  if (event.type === 'wake') {
    const { entries, superseded } = event.payload;
    const replaced = superseded.length === 0 ? '' : `, ${superseded.length} superseded`;
    return note(`Woke for ${count(entries.length, 'report')}${replaced}`);
  }
  if (event.type === 'open') {
    const { tier, title, branch } = event.payload;
    return note(`Opened ${tiers[tier] ?? tier} ${title} on ${branch}`);
  }
  if (event.type === 'report') {
    const { kind, status, needs, next } = event.payload;
    const asked = needs === 'none' ? '' : `, needs the ${needs}`;
    const then = next === '' ? '' : ` · next: ${next}`;
    const tone = kind === 'blocked' || kind === 'question' || needs !== 'none' ? 'warn' : null;
    return note(`Report (${kind}${asked}): ${status}${then}`, tone);
  }
  if (event.type === 'choices') return note(`Quick replies: ${event.payload.options.join(' · ')}`);
  if (event.type === 'push') {
    const { text, notPushed, held } = event.payload;
    const how = pushHow(notPushed === true, held === true);
    return { ...note(`${how}: ${text}`, 'warn'), pushed: notPushed !== true };
  }
  if (event.type === 'escalated') {
    return note(`Escalated to you: ${event.payload.reason.replaceAll('_', ' ')}`, 'warn');
  }
  return null;
};
