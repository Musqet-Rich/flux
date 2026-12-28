export interface SnoozeTime {
  label: string;
  until: number;
}

const nine = (now: number, daysLater: number): number => {
  const moment = new Date(now);
  moment.setHours(9, 0, 0, 0);
  moment.setDate(moment.getDate() + daysLater);
  return moment.getTime();
};

// What the menu offers. A Monday is always the next one.
export const snoozeTimes = (now: number): readonly SnoozeTime[] => {
  const toMonday = (8 - new Date(now).getDay()) % 7 || 7;
  return [
    { label: 'Snooze for 1 hour', until: now + 60 * 60 * 1000 },
    { label: 'Snooze until tomorrow', until: nine(now, 1) },
    { label: 'Snooze until Monday', until: nine(now, toMonday) },
  ];
};
