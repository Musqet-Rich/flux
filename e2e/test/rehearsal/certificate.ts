import { execFileSync } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Certificate {
  // Files, as curl, Node and the proxy take them.
  readonly key: string;
  readonly certificate: string;
  // The hash by which Chrome is told to take this one and no other.
  readonly hash: string;
}

// A certificate for this machine, made for one run and good for two days. Node cannot make one, so
// openssl does.
export const makeCertificate = (folder: string): Certificate => {
  const [key, certificate] = [join(folder, 'key.pem'), join(folder, 'certificate.pem')];
  const names = 'subjectAltName=IP:127.0.0.1,DNS:localhost,DNS:github.com';
  const made = ['-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', certificate];
  const about = ['-days', '2', '-subj', '/CN=Flux rehearsal', '-addext', names];
  execFileSync('openssl', ['req', '-x509', ...made, ...about], { stdio: 'pipe' });
  const { publicKey } = new X509Certificate(readFileSync(certificate));
  const bytes = publicKey.export({ type: 'spki', format: 'der' });
  return { key, certificate, hash: createHash('sha256').update(bytes).digest('base64') };
};
