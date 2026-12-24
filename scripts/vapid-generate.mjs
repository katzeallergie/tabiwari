// VAPID 鍵ペアを生成して標準出力に出すだけ（ファイルには書かない）。
//   pnpm vapid:generate
// 公開鍵 → wrangler.jsonc の vars.VAPID_PUBLIC_KEY、秘密鍵 → `wrangler secret put VAPID_PRIVATE_KEY`
// ローカル検証用は .dev.vars（gitignore済み）に入れる。リポジトリには絶対にコミットしない。
// ※ ES256 (P-256) は Web Push の VAPID (RFC 8292) の必須方式。
import { webcrypto } from 'node:crypto'

const b64url = (buf) => Buffer.from(buf).toString('base64url')
const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const jwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey)
const pub = new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey))
console.log(`VAPID_PUBLIC_KEY=${b64url(pub)}`)
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`)
