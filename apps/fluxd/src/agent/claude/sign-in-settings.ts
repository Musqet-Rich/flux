// The settings outside `env` that decide who pays and where a session's messages go. The
// contract check compares them with the installed program.
export const signInSettings = {
  // Commands that print a key, headers, or a proxy's sign-in.
  helpers: ['apiKeyHelper', 'customHeadersHelper', 'proxyAuthHelper'],
  // Commands that sign in to a cloud.
  cloud: ['awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh'],
  // Claude takes these from managed settings only. The first two run a program that prints more
  // managed settings, which nobody can know before. The others sign in at an organisation's own
  // server.
  managed: ['policyHelper', 'policyHelpers', 'forceLoginGatewayUrl', 'inferenceIdpOidc'],
} as const;
