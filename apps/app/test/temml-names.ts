// Every command and environment that Temml knows, from its own lists, so that a new version of it is looked
// through whole. Not a test itself.
import environments from 'temml/src/environments.js';
import functions from 'temml/src/functions.js';
import macros from 'temml/src/macros.js';
import symbols from 'temml/src/symbols.js';

const all = [functions, macros, symbols.math, symbols.text].flatMap((list) => Object.keys(list));

export const temmlNames = {
  commands: [...new Set(all)].filter((name) => /^\\[A-Za-z@]+$/u.test(name)),
  environments: Object.keys(environments),
};
