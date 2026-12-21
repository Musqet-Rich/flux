import type { KnownEvent } from '@flux/protocol';

import type { CardLine, EventView, PushMark } from './event-view.ts';

// The v2 calls a session makes to the operator, as EventItem.vue draws them (ADR 0063 § 3, § 4,
// § 1.4): a managed session's `flux_report` is a card with its kind, need, status and next step;
// a session joining the tree under this one (`open`, on the parent's log) is one info card; a
// top-level session's `flux_push` is a marked row saying whether it rang; and its
// `flux_choices` is a quiet note of what it offered (the buttons themselves sit above the box,
// QuickReplies.vue). Kinds, needs and tiers are loose strings on the wire, so one this build does
// not know is shown as the box wrote it. Null for every other type.

// Looked up by own key only: a loose wire string such as `constructor` must not reach the
// prototype.
const named = (names: Record<string, string>, key: string): string =>
  Object.hasOwn(names, key) ? (names[key] ?? key) : key;

const tiers: Record<string, string> = { director: 'Director', lead: 'Lead', builder: 'Builder' };

const kinds: Record<string, string> = {
  progress: 'Progress',
  done: 'Done',
  blocked: 'Blocked',
  question: 'Question',
};

type Report = Extract<KnownEvent, { type: 'report' }>['payload'];
// A stop or a need is the operator's to look at, so it warns; a finished piece of work is ok.
const reportTone = ({ kind, needs }: Report): EventView['tone'] => {
  if (kind === 'blocked' || kind === 'question' || needs !== 'none') return 'warn';
  return kind === 'done' ? 'ok' : null;
};
const reportCard = (payload: Report): EventView => {
  const { kind, status, needs, next } = payload;
  const badges = [named(kinds, kind), ...(needs === 'none' ? [] : [`needs the ${needs}`])];
  const lines = next === '' ? [] : [{ label: 'Next', text: next }];
  const card = { title: 'Report', rich: true, badges, body: status, lines };
  return {
    kind: 'card',
    text: `Report (${badges.join(', ')}): ${status}`,
    detail: undefined,
    tone: reportTone(payload),
    card,
  };
};

type Open = Extract<KnownEvent, { type: 'open' }>['payload'];
// `open` lands on the parent's log, so an opener that is that session is named as this one.
const openCard = (own: string, open: Open): EventView => {
  const { session, tier, title, repo, branch, harness, by } = open;
  const role = named(tiers, tier);
  const opener: CardLine =
    by === undefined || by === own
      ? { label: 'Opened by', text: by === undefined ? 'you' : 'this session' }
      : { label: 'Opened by', text: 'manager', session: by };
  const lines: CardLine[] = [
    { label: 'Branch', text: branch },
    { label: 'Repo', text: repo },
    { label: 'Agent', text: harness },
    opener,
  ];
  const card = { title: `Opened ${role}`, rich: false, badges: [], body: title, session, lines };
  return {
    kind: 'card',
    text: `Opened ${role} ${title} on ${branch}`,
    detail: undefined,
    tone: null,
    card,
  };
};

// What became of a push: the box writes at most one of `notPushed` and `held`.
type Push = Extract<KnownEvent, { type: 'push' }>['payload'];
const pushMark = ({ notPushed, held }: Push): PushMark => {
  if (notPushed === true) {
    const title = 'Not rung: this session rang in the last 5 minutes, or pushes are off';
    return { state: 'unsent', title };
  }
  if (held === true) {
    return { state: 'held', title: 'Held for quiet hours or a mute; it rings when they end' };
  }
  return { state: 'pushed', title: 'Pushed to your phone' };
};

export const describeCards = (event: KnownEvent): EventView | null => {
  if (event.type === 'report') return reportCard(event.payload);
  if (event.type === 'open') return openCard(event.session, event.payload);
  if (event.type === 'push') {
    const text = `Push: ${event.payload.text}`;
    const push = pushMark(event.payload);
    return { kind: 'note', text, detail: undefined, tone: 'warn', push };
  }
  if (event.type === 'choices') {
    const text = `Quick replies offered: ${event.payload.options.join(' · ')}`;
    return { kind: 'note', text, detail: undefined, tone: null };
  }
  return null;
};
