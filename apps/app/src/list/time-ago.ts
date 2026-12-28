const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

// How long ago, as short as it can be. What seems yet to come, by a clock that is off, is now.
export const timeAgo = (moment: number, now: number): string => {
  const ago = now - moment;
  if (ago < minute) return 'now';
  if (ago < hour) return `${String(Math.floor(ago / minute))}m`;
  if (ago < day) return `${String(Math.floor(ago / hour))}h`;
  return `${String(Math.floor(ago / day))}d`;
};
