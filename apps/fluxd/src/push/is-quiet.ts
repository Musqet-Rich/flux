import type { Notifications } from '@flux/protocol';

// `HH:MM` as a clock on the wall there shows it. Nothing if this computer does not know the zone.
const clockIn = (zone: string, at: number): string | undefined => {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(at);
  } catch {
    return undefined;
  }
};

// Whether notifications have to wait now (4-session-life, 3.8). It goes by the clock on the wall,
// so a change to summer time moves nothing. From a time to the same time is never.
export const isQuiet = (
  { quiet, 'muted-until': mutedUntil }: Pick<Notifications, 'quiet' | 'muted-until'>,
  now: number,
): boolean => {
  if (typeof mutedUntil === 'number' && mutedUntil > now) return true;
  if (!quiet) return false;
  const clock = clockIn(quiet.zone, now);
  if (clock === undefined) return false;
  const { from, to } = quiet;
  return from <= to ? clock >= from && clock < to : clock >= from || clock < to;
};
