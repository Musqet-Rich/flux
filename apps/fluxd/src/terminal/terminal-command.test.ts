import { expect, test } from 'vitest';

import { terminalCommand } from './terminal-command.ts';

const id = 'A'.repeat(22);

test.each([
  [['pair'], { type: 'pair', member: 'app' }],
  [['pair', 'app'], { type: 'pair', member: 'app' }],
  [['pair', 'box'], { type: 'pair', member: 'full' }],
  [['pair', 'limited'], { type: 'pair', member: 'limited' }],
  [['members'], { type: 'members' }],
  [['members', id], { type: 'members', id }],
  [['members', 'remove', id], { type: 'remove', id }],
  [['relay'], { type: 'relay' }],
  [['relay', 'clear'], { type: 'relay', to: null }],
  [['relay', 'set', 'https://a.example'], { type: 'relay', to: 'https://a.example' }],
  [['update'], { type: 'update', now: false }],
  [['update', '--now'], { type: 'update', now: true }],
])('%j is a command', (args, command) => {
  expect(terminalCommand(args)).toEqual(command);
});

test.each([
  [[]],
  [['']],
  [['help']],
  [['pair', 'full']],
  [['pair', 'app', 'box']],
  [['members', 'remove']],
  [['members', 'remove', id.slice(1)]],
  [['members', 'remove', id, id]],
  [['members', id.slice(1)]],
  [['members', id, id]],
  [['relay', 'set']],
  [['relay', 'https://a.example']],
  [['relay', 'clear', 'all']],
  [['update', 'now']],
  [['update', '--back']],
  [['update', '--now', '--now']],
  [['relay', 'set', 'https://a.example', 'https://b.example']],
])('%j is none', (args) => {
  expect(terminalCommand(args)).toBeUndefined();
});
