import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// The real script and the real tsc, over a small workspace of the same shape as this one.

const script = join(import.meta.dirname, 'typecheck.ts');
const base = { module: 'ESNext', moduleResolution: 'bundler', target: 'ES2024', strict: true };
// The smallest library, as reading a larger one is most of the time tsc takes here.
const options = { ...base, isolatedModules: true, skipLibCheck: true, lib: ['ES5'], types: [] };
let root = '';

// Up to nine runs of tsc in one test, on a machine that may be busy with others.
vi.setConfig({ testTimeout: 60_000 });

const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const writePackage = (folder: string, more: object = {}): void => {
  write(`${folder}/package.json`, '{}');
  write(
    `${folder}/tsconfig.json`,
    JSON.stringify({ compilerOptions: { ...options, ...more }, include: ['src'] }),
  );
  write(`${folder}/src/index.ts`, 'export const right: number = 1;\n');
};

const check = async (): Promise<{ code: unknown; said: string }> => {
  const child = spawn(process.execPath, [script], { cwd: root });
  let said = '';
  const hear = (text: string): void => {
    said += text;
  };
  child.stdout.setEncoding('utf8').on('data', hear);
  child.stderr.setEncoding('utf8').on('data', hear);
  const [code] = await once(child, 'close');
  return { code, said };
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'flux-typecheck-'));
  write('tsconfig.json', JSON.stringify({ compilerOptions: options, include: ['*.config.ts'] }));
  write('tool.config.ts', 'export const tool = 1;\n');
  writePackage('packages/protocol', { rootDir: 'src', declaration: true });
  writePackage('apps/app');
  writePackage('apps/app/test/relay');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

test('it passes what is right', async () => {
  expect(await check()).toStrictEqual({ code: 0, said: 'Types are right.\n' });
});

test('it finds an error in every part, also in a package that nobody told it of', async () => {
  const wrong = "export const wrong: number = 'text';\n";
  write('tool.config.ts', wrong);
  write('apps/app/src/index.ts', wrong);
  write('apps/app/test/relay/src/index.ts', wrong);
  write('packages/protocol/src/index.ts', wrong);
  writePackage('packages/new');
  write('packages/new/src/index.ts', wrong);
  const { code, said } = await check();
  expect(code).toBe(1);
  expect(said.split('\n').filter((line) => line.endsWith(': has errors'))).toHaveLength(6);
  for (const part of [
    '.: has errors\ntool.config.ts',
    'apps/app: has errors\napps/app/src/index.ts',
    'apps/app/test/relay: has errors\napps/app/test/relay/src/index.ts',
    'packages/new: has errors\npackages/new/src/index.ts',
    'packages/protocol: has errors\npackages/protocol/src/index.ts',
    'packages/protocol, declarations: has errors\npackages/protocol/src/index.ts',
  ]) {
    expect(said).toContain(part);
  }
});

test('it finds an export of the protocol whose type cannot be written down', async () => {
  const hidden = 'export const Hidden = class {\n  private secret = 1;\n};\n';
  write('packages/protocol/src/index.ts', hidden);
  const { code, said } = await check();
  expect(code).toBe(1);
  expect(said).toContain('packages/protocol, declarations: has errors\n');
  expect(said).toContain('TS4094');
});

test('it looks for packages in every folder that the workspace has them in', () => {
  const workspace = readFileSync(join(import.meta.dirname, '../pnpm-workspace.yaml'), 'utf8');
  // One more here needs one more in `typecheck.ts`, or its types are never checked.
  const listed = 'packages:\n  - apps/*\n  - packages/*\n';
  expect(workspace.split(/^(?=\S)/mu).map((part) => part.trimEnd())).toContain(listed.trimEnd());
});
