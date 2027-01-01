import assert from 'node:assert/strict';

// Holds that this version is the one that the service started last, from what it has written. What
// `fluxd --version` says is only which one is in force.
export const mustRun = (output: string, version: string): void => {
  const started = [...output.matchAll(/ starting fluxd (\S+)$/gmu)].map(([, one]) => one);
  assert.equal(started.at(-1), version, 'the version that the service started last');
};
