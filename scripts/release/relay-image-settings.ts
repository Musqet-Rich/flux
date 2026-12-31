import { jsonAt } from './json-at.ts';

const healthCheck =
  "require('node:http').get({ host: '127.0.0.1', port: process.env.FLUX3_RELAY_PORT, " +
  "path: '/healthz' }, (answer) => { answer.pipe(process.stdout); " +
  'process.exitCode = answer.statusCode === 200 ? 0 : 1; })';

const second = 1_000_000_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

// What `apps/relay/Dockerfile` sets, on top of what its base has. It is written out here a second
// time, so that a change in only one of them stops a release. `pnpm run e2e:image` holds the two
// together.
export const relayImageSettings = (
  base: unknown,
  { version, commit }: { readonly version: string; readonly commit: string },
): Record<string, unknown> => {
  const { Cmd: _, ...kept } = isRecord(base) ? base : {};
  const variables: unknown = jsonAt(base, 'Env');
  return {
    ...kept,
    User: '1000:1000',
    ExposedPorts: { '8797/tcp': {} },
    Env: [
      ...(Array.isArray(variables) ? variables.map(String) : []),
      'FLUX3_APP_DIR=/flux/app',
      'FLUX3_RELAY_HOST=0.0.0.0',
      'FLUX3_RELAY_PORT=8797',
      'FLUX3_TRUST_PROXY=1',
    ],
    Entrypoint: ['node', '/flux/relay/relay.mjs'],
    Labels: {
      'org.opencontainers.image.revision': commit,
      'org.opencontainers.image.source': 'https://github.com/Musqet-Rich/flux',
      'org.opencontainers.image.title': 'Flux relay',
      'org.opencontainers.image.version': version,
    },
    Healthcheck: {
      Test: ['CMD', 'node', '-e', healthCheck],
      Interval: 30 * second,
      Timeout: 5 * second,
      StartPeriod: 10 * second,
      StartInterval: second,
      Retries: 3,
    },
  };
};
