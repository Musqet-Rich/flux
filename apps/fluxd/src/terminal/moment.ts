// Moments as people read and type them at the terminal, by the clock and the time zone of this
// machine: 2026-12-24 18:30.

const two = (part: number): string => `${part}`.padStart(2, '0');

// Only the time of day: 18:30.
const clock = (time: number): string => {
  const date = new Date(time);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
};

const write = (time: number): string => {
  const date = new Date(time);
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day} ${clock(time)}`;
};

const shape = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?$/u;

// Without a time it is the beginning of the day. Nothing if there is no such moment.
const read = (text: string): number | undefined => {
  const [, day, hour = '00:00'] = shape.exec(text.trim()) ?? [];
  if (day === undefined) return undefined;
  const time = new Date(`${day}T${hour}`).getTime();
  // Some take 30 February for a day in March.
  return Number.isNaN(time) || !write(time).startsWith(day) ? undefined : time;
};

export const moment = { write, clock, read };
