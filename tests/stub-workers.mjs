// Stub de `cloudflare:workers` para os testes rodarem em Node.
//
// As integrações importam `env` no topo do módulo. Em Node esse import não
// resolve, então o bundle de teste nunca conseguia alcançar lib/integracoes.
// Quem precisa de segredo real continua fora do teste: aqui o env é vazio de
// propósito, e só as funções puras (normalização, repartição) são exercidas.
// Espelha o process.env: assim um teste consegue dizer "finja que existe o
// token do Instagram" sem precisar de rede nem de segredo de verdade. O que
// não estiver no ambiente continua indefinido, como antes.
/* O que o teste injeta a mais. `process.env` só guarda texto, e o binding do
   D1 é um objeto: sem este desvio não dá para exercitar nada que escreva no
   banco sem subir um Worker. */
const posto = {};
export function definir(chave, valor) { posto[chave] = valor; }
export function limparPostos() { for (const k of Object.keys(posto)) delete posto[k]; }

export const env = new Proxy({}, {
  get: (_, chave) => (typeof chave === "string"
    ? (chave in posto ? posto[chave] : process.env[chave])
    : undefined),
  has: (_, chave) => typeof chave === "string" && (chave in posto || chave in process.env),
});
/* O runtime de verdade estende a vida do isolate; aqui basta guardar a
   promessa para o teste poder esperar por ela. */
const pendentes = [];
export function waitUntil(p) { pendentes.push(Promise.resolve(p)); }
export async function aguardarPendentes() { const p = pendentes.splice(0); await Promise.all(p); }

const workers = { env, waitUntil };
export default workers;
