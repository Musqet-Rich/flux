// Quiet hours as the settings form edits them (ADR 0060 § 3), checked by the box's own rule
// before Save, so a refusal never has to come back as `bad_params`: two `HH:MM` times on a
// 24-hour clock, never equal. Null when they pass, or when quiet hours are off.

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

export const quietHoursProblem = (on: boolean, from: string, to: string): string | null => {
  if (!on) return null;
  if (!clock.test(from) || !clock.test(to)) return 'Enter both quiet hours times.';
  return from === to ? 'Quiet hours must start and end at different times.' : null;
};
