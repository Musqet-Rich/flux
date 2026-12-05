// The time on a message bubble, from the event's stored `ts` (when the box logged it), so a
// replayed history shows when each message was sent, not when it was drawn. `short` is the
// muted stamp in the bubble: HH:MM in the device's time zone, with the day and month when the
// message is not from today, and the year as well when it is not from this year, in the
// locale's own order. `full` is the whole date and time for the hover title. Locale is the
// device's unless a caller (a test) passes one; the clock is 24-hour whatever the locale, as
// the stamp is a fixed HH:MM. Formatters are built once per locale and shape, since every
// bubble recomputes together when the day turns. A formatter keeps the time zone it was built
// in, so the cache is dropped when the zone changes; that is checked only when `now` is a new
// object (useToday moves it only on a new day or zone), not once per bubble.

export interface MessageTime {
  short: string;
  full: string;
}

type Shape = 'time' | 'day' | 'year' | 'full';

const shapes: Record<Shape, Intl.DateTimeFormatOptions> = {
  time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  day: { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  year: {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  },
  full: { dateStyle: 'full', timeStyle: 'medium', hourCycle: 'h23' },
};

const formatters = new Map<string, Intl.DateTimeFormat>();

const format = (shape: Shape, at: Date, locale: string | undefined): string => {
  const key = `${locale ?? ''}|${shape}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, shapes[shape]);
    formatters.set(key, formatter);
  }
  return formatter.format(at);
};

const zoneOf = (): string => new Intl.DateTimeFormat().resolvedOptions().timeZone;
let cachedNow: Date | undefined;
let cachedZone = zoneOf();

const checkZone = (now: Date): void => {
  if (now === cachedNow) return;
  cachedNow = now;
  const zone = zoneOf();
  if (zone === cachedZone) return;
  cachedZone = zone;
  formatters.clear();
};

const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const shortShape = (at: Date, now: Date): Shape => {
  if (sameDay(at, now)) return 'time';
  return at.getFullYear() === now.getFullYear() ? 'day' : 'year';
};

export const messageTime = (ts: string, now: Date, locale?: string): MessageTime | null => {
  const at = new Date(ts);
  if (Number.isNaN(at.getTime())) return null;
  checkZone(now);
  return { short: format(shortShape(at, now), at, locale), full: format('full', at, locale) };
};
