import { expect, test } from 'vitest';

import { signInKind } from './sign-in-kind.ts';

test.each([
  ['ANTHROPIC_API_KEY', 'key'],
  ['apiKeyHelper', 'key'],
  ['CLAUDE_CODE_USE_BEDROCK', 'cloud'],
  ['CLAUDE_CODE_USE_NEW', 'cloud'],
  ['ANTHROPIC_CUSTOM_HEADERS', 'headers'],
  ['ANTHROPIC_NEW_BASE_URL', 'address'],
  ['AWS_ENDPOINT_URL', 'address'],
  ['AWS_ENDPOINT_URL_STS', 'address'],
  ['AWS_ENDPOINT_URL_BEDROCK_RUNTIME', 'address'],
  ['AWS_ENDPOINT_URL_NEW_SERVICE', 'address'],
  ['CLAUDE_LOCAL_OAUTH_API_BASE', 'address'],
  ['USE_LOCAL_OAUTH', 'other'],
  ['HTTPS_PROXY', 'proxy'],
  ['ANTHROPIC_VERTEX_PROJECT_ID', 'other'],
  ['ANTHROPIC_FOUNDRY_API_KEY', 'other'],
  ['ANTHROPIC_NEW_THING', 'other'],
  ['CLAUDE_CODE_SKIP_NEW_AUTH', 'other'],
  ['NODE_EXTRA_CA_CERTS', 'other'],
])('%s is of the kind %s', (name, kind) => {
  expect(signInKind(name)).toBe(kind);
});

test.each([
  'PATH',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'ANTHROPIC_CUSTOM_MODEL_OPTION_NAME',
  'ANTHROPIC_LOG',
  'CLAUDE_CODE_USE_POWERSHELL_TOOL',
  'CLAUDE_CODE_SKIP_PLUGIN_MCP_SERVERS',
])('%s has nothing to do with it', (name) => {
  expect(signInKind(name)).toBeUndefined();
});
