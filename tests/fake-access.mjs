// Fake Cloudflare Access: serves JWKS and writes signed test JWTs. Local testing only.
import { generateKeyPairSync, createSign } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
const PORT = 8799, ISS = `http://127.0.0.1:${PORT}`, AUD = 'local-test-aud';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(email) {
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }), p = b64({ iss: ISS, aud: [AUD], email, exp: Math.floor(Date.now() / 1000) + 86400 });
  const s = createSign('RSA-SHA256'); s.update(h + '.' + p);
  return h + '.' + p + '.' + s.sign(privateKey).toString('base64url');
}
writeFileSync(new URL('./tokens.json', import.meta.url), JSON.stringify({ a: token('tester@example.com'), b: token('other@example.com') }));
createServer((q, r) => {
  if (q.url === '/cdn-cgi/access/certs') { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ keys: [jwk] })); }
  else { r.statusCode = 404; r.end(); }
}).listen(PORT, () => console.log('fake access on', ISS));
