import { fluxEvent } from '@flux/protocol';

import type { SessionRecord } from '../create-session-store.ts';
import type { Audit, ManagerControlOptions } from './manager-types.ts';

// `flux_session_read` with `brief: true` (ADR 0042 § 8): the target's state and its last report,
// its newest `flux_notify` summary flattened to one line, the whole digest at most 600 characters,
// so a manager checks a child without paying for the full digest.

const briefCap = 600;

const cutNote = (more: number): string => `… (${String(more)} more characters)`;

// Cut so the text and its note fit the cap together: the note is sized for the longest count it
// could give, so the actual note never takes more room. A cut never splits a surrogate pair.
const capped = (text: string): string => {
  if (text.length <= briefCap) return text;
  const head = text.slice(0, briefCap - cutNote(text.length).length);
  const last = head.codePointAt(head.length - 1) ?? 0;
  const whole = last >= 0xd8_00 && last <= 0xdb_ff ? head.slice(0, -1) : head;
  return `${whole}${cutNote(text.length - whole.length)}`;
};

export const briefRead = (
  options: ManagerControlOptions,
  target: SessionRecord,
  audit: Audit,
): { digest: string; count: number } => {
  const event = options.log.lastOfType(target.session, 'notify');
  const known = event !== null && fluxEvent.isKnown(event) && event.type === 'notify';
  const report = known
    ? `last report (${event.payload.level}, seq ${String(event.seq)}): ${event.payload.summary.replaceAll(/\s*\n\s*/gu, ' ').trim()}`
    : 'no report yet';
  audit(target.session, 'read', known ? 'read its last report' : 'read: no report yet');
  const digest = capped(`${target.session} is ${target.state}; ${report}`);
  return { digest, count: known ? 1 : 0 };
};
