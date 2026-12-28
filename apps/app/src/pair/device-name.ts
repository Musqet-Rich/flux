type Names = readonly (readonly [mark: string, name: string])[];

// The first that is found counts: most browsers name others as well.
const systems: Names = [
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Android', 'Android'],
  ['Windows', 'Windows'],
  ['CrOS', 'ChromeOS'],
  ['Mac', 'Mac'],
  ['Linux', 'Linux'],
];
const browsers: Names = [
  ['Edg', 'Edge'],
  ['OPR', 'Opera'],
  ['Firefox', 'Firefox'],
  ['FxiOS', 'Firefox'],
  ['Chrome', 'Chrome'],
  ['CriOS', 'Chrome'],
  ['Safari', 'Safari'],
];

const find = (names: Names, agent: string): string | undefined =>
  names.find(([mark]) => agent.includes(mark))?.[1];

// What this device calls itself in the list of members, from what the browser says of itself.
export const deviceName = (agent: string): string =>
  [find(browsers, agent) ?? 'Browser', find(systems, agent)]
    .filter((one) => one !== undefined)
    .join(' on ');
