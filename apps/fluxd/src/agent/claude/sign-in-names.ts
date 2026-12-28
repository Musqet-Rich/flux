// The names that decide who pays and where a session's messages go, as Claude knows them.
export const signInNames = {
  // A key, a token, or a way to get one.
  key: [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_CONFIG_DIR',
    'ANTHROPIC_FEDERATION_RULE_ID',
    'ANTHROPIC_FOUNDRY_API_KEY',
    'ANTHROPIC_FOUNDRY_AUTH_TOKEN',
    'ANTHROPIC_IDENTITY_TOKEN',
    'ANTHROPIC_IDENTITY_TOKEN_FILE',
    'ANTHROPIC_PROFILE',
    'CLAUDE_CODE_OAUTH_TOKEN',
  ],
  cloud: [
    'CLAUDE_CODE_USE_ANTHROPIC_AWS',
    'CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_FOUNDRY',
    'CLAUDE_CODE_USE_GATEWAY',
    'CLAUDE_CODE_USE_VERTEX',
  ],
  headers: ['ANTHROPIC_CUSTOM_HEADERS'],
  address: [
    'ANTHROPIC_AWS_BASE_URL',
    'ANTHROPIC_BASE_URL',
    'ANTHROPIC_BEDROCK_BASE_URL',
    'ANTHROPIC_BEDROCK_MANTLE_BASE_URL',
    'ANTHROPIC_FOUNDRY_BASE_URL',
    'ANTHROPIC_FOUNDRY_RESOURCE',
    'ANTHROPIC_UNIX_SOCKET',
    'ANTHROPIC_VERTEX_BASE_URL',
  ],
  // Which login is read. fluxd sets this itself, so one found anywhere is never used.
  folder: ['CLAUDE_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR'],
  // The person's own are used without a question.
  proxy: [
    'ALL_PROXY',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    'all_proxy',
    'http_proxy',
    'https_proxy',
    'no_proxy',
  ],
  // Whom to trust as the server at the other end. As for a proxy.
  trust: ['NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED'],
} as const;
