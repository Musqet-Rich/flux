const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

const dayStart = (moment: number, later = 0): number => {
  const start = new Date(moment);
  start.setHours(0, 0, 0, 0);
  // By the calendar, as a day is not always 24 hours.
  start.setDate(start.getDate() + later);
  return start.getTime();
};

// A moment to come, as somebody would say it: "at 14:00", "tomorrow at 09:00".
export const whenText = (moment: number, now: number): string => {
  const at = `at ${time.format(moment)}`;
  if (moment < dayStart(now, 1)) return at;
  if (moment < dayStart(now, 2)) return `tomorrow ${at}`;
  if (moment < dayStart(now, 7)) return `on ${day.format(moment)} ${at}`;
  return `on ${date.format(moment)} ${at}`;
};
