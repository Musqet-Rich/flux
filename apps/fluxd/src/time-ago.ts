const minute = 60_000;

// How long ago something was, in words for an agent: it has no clock to compare a time with.
export const timeAgo = (moment: number, now: number): string => {
  const minutes = Math.floor((now - moment) / minute);
  if (minutes < 1) return 'just now';
  if (minutes < 120) return `${String(minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${String(hours)} hours ago` : `${String(Math.floor(hours / 24))} days ago`;
};
