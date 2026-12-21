// How long a process has run, for the Processes tab (ProcessesView.vue): from its `started` (ISO
// 8601, to the second) to `now`, at the coarsest unit that still tells two apart at a glance.
// Under a minute is "<1m"; a start the device's clock puts ahead (the box's clock runs ahead of
// the device's) reads the same, and one that does not parse reads as nothing.

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const format = (started: string, now: number): string => {
  const at = Date.parse(started);
  if (Number.isNaN(at)) return '';
  const ran = now - at;
  if (ran < minute) return '<1m';
  if (ran < hour) return `${String(Math.floor(ran / minute))}m`;
  if (ran < day) {
    const m = Math.floor((ran % hour) / minute);
    return `${String(Math.floor(ran / hour))}h${m === 0 ? '' : ` ${String(m)}m`}`;
  }
  const h = Math.floor((ran % day) / hour);
  return `${String(Math.floor(ran / day))}d${h === 0 ? '' : ` ${String(h)}h`}`;
};

export const processAge: { format: typeof format } = { format };
