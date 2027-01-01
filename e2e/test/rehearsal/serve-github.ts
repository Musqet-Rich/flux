// The pretend GitHub inside the container of a rehearsal, at the port that it has outside, so that one
// build of fluxd finds it at both.
//
// `node serve-github.ts <what it keeps> <folder of the certificate> <port>`
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';

import { answer } from './answer-as-github.ts';
import { stored } from './stored.ts';

const [kept = '', folder = '', port = ''] = process.argv.slice(2);
const github = stored(kept);
const [key, cert] = ['key.pem', 'certificate.pem'].map((name) => readFileSync(join(folder, name)));
createServer({ key, cert }, (asked, to) => {
  answer(github, asked, to);
}).listen(Number(port), '127.0.0.1');
