import type { Plugin } from 'vite';

// The same demo with only one box, which has a model with a version in its name, and a second coding tool.
const changes: readonly (readonly [string, string])[] = [
  ['  { box: workshop, awake: true, last: now },\n', ''],
  ['  { box: attic, awake: false, last: now - 9 * hour },\n', ''],
  [
    "name: 'Large', about: 'For most work', runs: 'large-1'",
    "name: 'Opus', runs: 'claude-opus-5-6'",
  ],
  ["runs: 'large-1', efforts }", "runs: 'claude-opus-5-6', efforts }"],
  [
    '\n];\n\n// Everything',
    "\n  { id: 'pi', version: '1.0.0', own: 'made', models: [{ id: 'made', name: 'Made', runs: null, efforts }] },\n];\n\n// Everything",
  ],
];

export const oneBox: Plugin = {
  name: 'one-box',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/pretend-fluxd/src/network.ts')) return null;
    return changes.reduce((text, [from, to]) => {
      if (!text.includes(from)) throw new TypeError(`no longer in the pretend fluxd: ${from}`);
      return text.replace(from, to);
    }, code);
  },
};
