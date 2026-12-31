// Loaded before fluxd by NODE_OPTIONS: its clock is eight days ahead, and two hours more after its first
// second. fluxd erases what was deleted seven days ago, and only if that is still so an hour after
// it has first seen it.
const hour = 60 * 60 * 1000;

Reflect.set(Date, 'now', (): number => {
  const runs = performance.now();
  const ahead = 8 * 24 * hour + (runs < 1000 ? 0 : 2 * hour);
  return Math.trunc(performance.timeOrigin + runs + ahead);
});
