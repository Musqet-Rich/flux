import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { tellWhy } from '../beside/tell-why.ts';
import { type Program, program } from '../program.ts';

// Types a line that has to succeed, and gives what it said.
export const typeOnMac =
  (t: TestContext, open: (line: string) => Program) =>
  async (line: string): Promise<string> => {
    const { status, said } = await program.result(open(line));
    t.diagnostic(tellWhy.cleaned(`${line}\n${said}`));
    assert.equal(status, 0, said);
    return said;
  };
