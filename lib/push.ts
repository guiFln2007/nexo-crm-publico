// Notificação no celular: Web Push, do jeito que o padrão manda.
//
// Por que escrito à mão em vez de usar a biblioteca `web-push`: ela depende do
// `crypto` do Node (`createECDH`, `createCipheriv`), que não existe no runtime
// do Workers. O que existe é a `crypto.subtle`, e ela tem tudo o que o padrão
// pede — ECDH P-256, HKDF-SHA256, AES-128-GCM e ECDSA para assinar o VAPID.
//
// São dois documentos:
//
// - RFC 8291 (Message Encryption): o corpo vai cifrado com uma chave que só o
//   navegador de quem assinou consegue derivar. Nem o serviço de push da
//   Apple, do Google ou da Mozilla lê o conteúdo.
// - RFC 8292 (VAPID): um JWT assinado diz ao serviço de push quem está
//   mandando. Sem ele a entrega é recusada.
//
// O par VAPID é fixo e mora nos segredos do worker. Trocar a chave pública
// invalida toda assinatura já feita: os aparelhos param de receber até
// assinarem de novo.
import { env } from "cloudflare:workers";
import { db } from "./d1";

const vars = () => env as unknown as Record<string, string | undefined>;

// ---------------------------------------------------------------------------
// base64url, nos dois sentidos
// ---------------------------------------------------------------------------
export function b64urlParaBytes(s: string): Uint8Array {
  const base = s.replace(/-/g, "+").replace(/_/g, "/");
  const cheio = base + "=".repeat((4 - (base.length % 4)) % 4);
  const bin = atob(cheio);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesParaB64url(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const texto = (s: string) => new TextEncoder().encode(s);

function juntar(...partes: Uint8Array[]): Uint8Array {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let i = 0;
  for (const p of partes) { out.set(p, i); i += p.length; }
  return out;
}

// ---------------------------------------------------------------------------
// VAPID: quem está mandando
// ---------------------------------------------------------------------------
/**
 * Importa a chave privada VAPID para assinar. Ela é guardada como JWK em
 * base64url do campo `d` mais os pontos `x` e `y` — assim o segredo é uma
 * string só, e não um PEM com quebra de linha dentro de variável de ambiente.
 */
async function chaveDeAssinatura(): Promise<CryptoKey> {
  const privada = vars().VAPID_PRIVATE_KEY;
  const publica = vars().VAPID_PUBLIC_KEY;
  if (!privada || !publica) throw new Error("VAPID_PRIVATE_KEY e VAPID_PUBLIC_KEY não configurados.");
  const ponto = b64urlParaBytes(publica);
  if (ponto.length !== 65 || ponto[0] !== 4) throw new Error("VAPID_PUBLIC_KEY não é um ponto P-256 não comprimido.");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC", crv: "P-256",
      d: privada,
      x: bytesParaB64url(ponto.slice(1, 33)),
      y: bytesParaB64url(ponto.slice(33, 65)),
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** JWT ES256 com a audiência do serviço de push (RFC 8292). */
async function tokenVapid(endpoint: string): Promise<string> {
  const aud = new URL(endpoint).origin;
  const cabecalho = bytesParaB64url(texto(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  // 12 horas. O padrão recusa acima de 24, e token de vida longa que vaza em
  // log vale até expirar.
  const corpo = bytesParaB64url(texto(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    // Contato do remetente exigido pelo VAPID. Em produção é o segredo; o
    // padrão é o próprio endereço publicado, que o serviço de push aceita.
    sub: vars().VAPID_SUBJECT || `https://${vars().APP_PUBLIC_HOST || "localhost"}`,
  })));
  const assinado = `${cabecalho}.${corpo}`;
  const assinatura = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, await chaveDeAssinatura(), texto(assinado),
  );
  // A `crypto.subtle` já devolve r||s cru, que é o que o JWT quer (o DER do
  // OpenSSL não serve aqui).
  return `${assinado}.${bytesParaB64url(assinatura)}`;
}

// ---------------------------------------------------------------------------
// Conteúdo cifrado (RFC 8291, aes128gcm)
// ---------------------------------------------------------------------------
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, tamanho: number): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, base, tamanho * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Material efêmero fixo, só para o teste poder conferir o corpo cifrado contra
 * o vetor de exemplo da RFC 8291. Em produção nunca é passado: cada mensagem
 * gera o seu.
 */
export type Efemero = { privada: CryptoKey; publica: Uint8Array; salt: Uint8Array };

export async function cifrar(mensagem: string, p256dh: string, auth: string, fixo?: Efemero): Promise<Uint8Array> {
  const chaveDoNavegador = b64urlParaBytes(p256dh);
  const segredoDoNavegador = b64urlParaBytes(auth);

  // Par efêmero: um por mensagem. Reaproveitar permitiria relacionar envios.
  const efemero = fixo
    ? { privateKey: fixo.privada, publicKey: null }
    : await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicaEfemera = fixo ? fixo.publica : new Uint8Array(await crypto.subtle.exportKey("raw", efemero.publicKey!));

  const compartilhado = new Uint8Array(await crypto.subtle.deriveBits(
    {
      name: "ECDH",
      public: await crypto.subtle.importKey("raw", chaveDoNavegador as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []),
    },
    efemero.privateKey,
    256,
  ));

  // O segredo da assinatura é o salt deste primeiro passo, e a info amarra as
  // duas chaves públicas: é o que impede reaproveitar material de outra sessão.
  const ikm = await hkdf(
    segredoDoNavegador, compartilhado,
    juntar(texto("WebPush: info\0"), chaveDoNavegador, publicaEfemera), 32,
  );

  const salt = fixo ? fixo.salt : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, texto("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, texto("Content-Encoding: nonce\0"), 12);

  const chaveAes = await crypto.subtle.importKey("raw", cek as BufferSource, { name: "AES-GCM" }, false, ["encrypt"]);
  // 0x02 é o delimitador de "último registro". Sem ele o navegador descarta a
  // mensagem sem dizer por quê.
  const claro = juntar(texto(mensagem), new Uint8Array([2]));
  const cifrado = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce as BufferSource }, chaveAes, claro as BufferSource,
  ));

  // Cabeçalho do corpo: salt | tamanho do registro | tamanho da chave | chave.
  const tamanhoRegistro = new Uint8Array(4);
  new DataView(tamanhoRegistro.buffer).setUint32(0, 4096);
  return juntar(salt, tamanhoRegistro, new Uint8Array([publicaEfemera.length]), publicaEfemera, cifrado);
}

// ---------------------------------------------------------------------------
// Aparelhos assinados
// ---------------------------------------------------------------------------
const TABELA = `CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  last_ok_at TEXT,
  failures INTEGER NOT NULL DEFAULT 0)`;

export async function garantirTabela() {
  await db().prepare(TABELA).run();
}

export type Assinatura = { endpoint: string; keys: { p256dh: string; auth: string } };

export async function salvarAssinatura(userId: string, a: Assinatura, userAgent: string | null) {
  await garantirTabela();
  // Mesmo endpoint assinado de novo (reinstalou o app, limpou o site) não vira
  // linha nova: o endpoint é a identidade do aparelho.
  await db().prepare(
    `INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,user_agent,created_at,failures)
     VALUES (?,?,?,?,?,?,?,0)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth,
       user_agent=excluded.user_agent, failures=0
     WHERE push_subscriptions.p256dh IS NOT excluded.p256dh
        OR push_subscriptions.auth IS NOT excluded.auth
        OR push_subscriptions.user_id IS NOT excluded.user_id
        OR push_subscriptions.failures <> 0`,
  ).bind(
    crypto.randomUUID(), userId, a.endpoint, a.keys.p256dh, a.keys.auth,
    (userAgent ?? "").slice(0, 200), new Date().toISOString(),
  ).run();
}

export async function apagarAssinatura(endpoint: string) {
  await garantirTabela();
  await db().prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run();
}

type Linha = { id: string; endpoint: string; p256dh: string; auth: string };

// ---------------------------------------------------------------------------
// Envio
// ---------------------------------------------------------------------------
export type Aviso = {
  titulo: string;
  texto: string;
  /** Caminho que abre quando a pessoa toca no aviso. */
  url?: string;
  /** Junta avisos do mesmo assunto em vez de empilhar na bandeja. */
  tag?: string;
};

export const pushConfigurado = () => !!vars().VAPID_PRIVATE_KEY && !!vars().VAPID_PUBLIC_KEY;

/**
 * Aviso para os aparelhos de UMA pessoa, achada pelo e-mail.
 *
 * O e-mail é a chave porque o id do membro no documento do CRM e o id do
 * usuário na tabela `users` nem sempre são o mesmo — quem entrou por convite
 * tem um, quem foi cadastrado na equipe tem outro, e o `context()` os concilia
 * justamente pelo e-mail.
 */
export async function avisarPessoa(email: string, aviso: Aviso): Promise<{ enviados: number; removidos: number; falhas: number }> {
  const vazio = { enviados: 0, removidos: 0, falhas: 0 };
  if (!email || !pushConfigurado()) return vazio;
  await garantirTabela();
  const { results } = await db().prepare(
    `SELECT p.id, p.endpoint, p.p256dh, p.auth
       FROM push_subscriptions p JOIN users u ON u.id = p.user_id
      WHERE p.failures < 5 AND u.email = ? AND u.active = 1`,
  ).bind(email.trim().toLowerCase()).all<Linha>();
  return results.length ? entregar(results, aviso) : vazio;
}

/**
 * Manda um aviso para todos os aparelhos assinados.
 *
 * Aparelho que responde 404 ou 410 é apagado na hora: é o que o serviço de
 * push devolve quando o app foi desinstalado, e guardar isso para sempre faria
 * cada venda tentar entregar numa porta que não existe mais.
 */
export async function avisarTodos(aviso: Aviso): Promise<{ enviados: number; removidos: number; falhas: number }> {
  if (!pushConfigurado()) return { enviados: 0, removidos: 0, falhas: 0 };
  await garantirTabela();
  const { results } = await db().prepare(
    "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE failures < 5",
  ).all<Linha>();
  return entregar(results, aviso);
}

/** O laço de entrega, compartilhado por quem manda para todos e para um só. */
async function entregar(results: Linha[], aviso: Aviso) {
  let enviados = 0, removidos = 0, falhas = 0;
  const corpo = JSON.stringify(aviso);

  for (const linha of results) {
    try {
      const cifrado = await cifrar(corpo, linha.p256dh, linha.auth);
      const r = await fetch(linha.endpoint, {
        method: "POST",
        headers: {
          Authorization: `vapid t=${await tokenVapid(linha.endpoint)}, k=${vars().VAPID_PUBLIC_KEY}`,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          // Quatro semanas: aparelho desligado no fim de semana ainda recebe.
          TTL: "2419200",
          Urgency: "high",
        },
        body: cifrado as BodyInit,
      });

      if (r.status === 404 || r.status === 410) {
        await db().prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(linha.id).run();
        removidos++;
      } else if (r.ok) {
        enviados++;
        await db().prepare("UPDATE push_subscriptions SET last_ok_at = ?, failures = 0 WHERE id = ?")
          .bind(new Date().toISOString(), linha.id).run();
      } else {
        falhas++;
        await db().prepare("UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?").bind(linha.id).run();
      }
    } catch {
      falhas++;
      try { await db().prepare("UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?").bind(linha.id).run(); } catch { /* ok */ }
    }
  }
  return { enviados, removidos, falhas };
}

/**
 * Quem já ligou o aviso no celular, para a tela de Administração.
 *
 * Existe porque "o aviso não chega" quase nunca é o envio: é CADASTRO. Em
 * 30/11 as chaves estavam no cofre, a cifragem passava byte a byte no vetor da
 * RFC, e `push_subscriptions` tinha zero linhas — ninguém tinha assinado, e
 * não havia nenhuma tela que dissesse isso. Agora há.
 *
 * O `user_agent` vira uma palavra ("iPhone", "Android", "Windows"): o texto
 * cru não cabe na tabela e não responde nada que a pessoa queira saber.
 */
export type AparelhoDeAviso = {
  nome: string; email: string; aparelho: string;
  desde: string; ultimoOk: string | null; falhas: number;
};

const APARELHO = (ua: string): string => {
  if (/iphone|ipad|ipod/i.test(ua)) return "iPhone";
  if (/android/i.test(ua)) return "Android";
  if (/macintosh|mac os/i.test(ua)) return "Mac";
  if (/windows/i.test(ua)) return "Windows";
  return ua ? "Outro" : "Desconhecido";
};

export async function aparelhosComAviso(): Promise<AparelhoDeAviso[]> {
  await garantirTabela();
  const { results } = await db().prepare(
    `SELECT u.name, u.email, p.user_agent, p.created_at, p.last_ok_at, p.failures
       FROM push_subscriptions p JOIN users u ON u.id = p.user_id
      ORDER BY u.name COLLATE NOCASE, p.created_at`,
  ).all<{ name: string; email: string; user_agent: string | null; created_at: string; last_ok_at: string | null; failures: number }>();
  return results.map((r) => ({
    nome: r.name || r.email,
    email: r.email,
    aparelho: APARELHO(r.user_agent ?? ""),
    desde: r.created_at,
    ultimoOk: r.last_ok_at,
    falhas: Number(r.failures ?? 0),
  }));
}
