// Gera o par de chaves VAPID do Web Push e diz o que fazer com cada metade.
//
// Rodar uma vez só. Trocar a chave pública invalida toda assinatura já feita:
// os aparelhos param de receber aviso até assinarem de novo, e ninguém é
// avisado disso — por isso o par fica guardado no .dev.vars e nos segredos do
// worker, e não é regerado "por garantia".
//
//   node scripts/chaves-push.mjs
import { webcrypto as crypto } from "node:crypto";

const b64url = (b) => Buffer.from(b).toString("base64url");

const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const publica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
const jwk = await crypto.subtle.exportKey("jwk", par.privateKey);

if (publica.length !== 65 || publica[0] !== 4) throw new Error("ponto público fora do formato esperado");

console.log(`
Par VAPID gerado. A pública vai para a tela (o navegador precisa dela para
assinar); a privada é segredo e só o worker usa, para assinar o JWT de envio.

--- .dev.vars (local) ---
VAPID_PUBLIC_KEY=${b64url(publica)}
VAPID_PRIVATE_KEY=${jwk.d}
VAPID_SUBJECT=mailto:dono@exemplo.com

--- publicado (uma vez cada) ---
npx wrangler secret put VAPID_PUBLIC_KEY  --name nexo-crm
npx wrangler secret put VAPID_PRIVATE_KEY --name nexo-crm
npx wrangler secret put VAPID_SUBJECT     --name nexo-crm
`);
