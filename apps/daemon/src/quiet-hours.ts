import type { FluxSettings } from '@flux/protocol';

// Whether only an urgent push may go out at `at` (ADR 0060 § 3): inside the operator's quiet
// hours, read in the box's local time zone and wrapping midnight when `from` is after `to`, or
// before `mutedUntil`. A malformed value reads as not quiet, as the settings guard refuses one.
// `from` equal to `to` is an empty span, never quiet, not a whole day; the protocol's settings
// patch refuses it, so only a stored row written past the guard could hold it.

const minutesOf = (clock: string): number | null => {
  const match = /^(\d{2}):(\d{2})$/u.exec(clock);
  return match === null ? null : Number(match[1]) * 60 + Number(match[2]);
};

const inHours = (hours: FluxSettings['quietHours'], at: number): boolean => {
  if (hours === null || hours === undefined) return false;
  const from = minutesOf(hours.from);
  const to = minutesOf(hours.to);
  if (from === null || to === null) return false;
  const day = new Date(at);
  const now = day.getHours() * 60 + day.getMinutes();
  return from <= to ? now >= from && now < to : now >= from || now < to;
};

const muted = (until: FluxSettings['mutedUntil'], at: number): boolean =>
  typeof until === 'string' && Date.parse(until) > at;

export const quietHours = (
  settings: Pick<FluxSettings, 'quietHours' | 'mutedUntil'>,
  at: number,
): boolean => inHours(settings.quietHours, at) || muted(settings.mutedUntil, at);
