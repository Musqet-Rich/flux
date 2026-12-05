// The time on a message bubble, from the event's stored `ts` (when the box logged it), so a
// replayed history shows when each message was sent, not when it was drawn. `short` is the
// muted stamp in the bubble: HH:MM in the device's time zone, after the day and month when the
// message is not from today, and the year as well when it is not from this year. `full` is the
// whole date and time for the hover title. Locale is the device's unless a caller (a test)
// passes one; the clock is 24-hour whatever the locale, as the stamp is a fixed HH:MM.

export interface MessageTime {
  short: string;
  full: string;
}

const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export const messageTime = (ts: string, now: Date, locale?: string): MessageTime | null => {
  const at = new Date(ts);
  if (Number.isNaN(at.getTime())) return null;
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
  const full = new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
    timeStyle: 'medium',
    hourCycle: 'h23',
  }).format(at);
  if (sameDay(at, now)) return { short: time, full };
  const date = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(at);
  return { short: `${date} ${time}`, full };
};
