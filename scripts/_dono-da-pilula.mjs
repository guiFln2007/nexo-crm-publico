// Diagnóstico: o horário oferecido ao SDR que bate com uma call é do MESMO
// closer da call (defeito) ou de outro closer que está livre (correto)?
import { comContasDeAuditoria } from "./com-auditoria.mjs";
import { horariosQueCabem } from "../lib/agenda-regras.ts";
import { DURACAO_CALL } from "../lib/agenda.ts";

const BASE = "https://nexo-crm.nexoborba.workers.dev";
const instante = (data, hora) => Date.parse(`${data}T${hora === "24:00" ? "23:59" : hora}:00.000-03:00`);

await comContasDeAuditoria(async (vars) => {
  const r = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_SDR_EMAIL, password: vars.AUDIT_SDR_SENHA }),
  });
  if (!r.ok) throw new Error(`login SDR: ${r.status}`);
  const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const hoje = new Date();
  const de = hoje.toISOString().slice(0, 10);
  const ate = new Date(hoje.getTime() + 9 * 864e5).toISOString().slice(0, 10);
  const d = await (await fetch(`${BASE}/api/agenda?de=${de}&ate=${ate}`, { headers: { cookie } })).json();

  const nome = {};
  for (const c of d.closers ?? []) nome[c.id] = c.nome ?? c.name ?? c.id.slice(0, 8);

  let mesmo = 0, outro = 0, total = 0;
  const detalhes = [];
  for (const [data, porId] of Object.entries(d.janelasPorDia ?? {})) {
    const porMembro = (d.closers ?? []).map((c) => ({ memberId: c.id, janelas: porId[c.id] ?? [] }));
    const livres = horariosQueCabem({
      data, porMembro, ocupacao: d.ocupacao ?? [], duracao: DURACAO_CALL, instante, agora: Date.now(),
    });
    total += livres.length;
    for (const h of livres) {
      const i = Date.parse(h.inicioISO), f = i + DURACAO_CALL * 60_000;
      for (const o of d.ocupacao ?? []) {
        const i0 = Date.parse(o.start), f0 = i0 + o.duration * 60_000;
        if (i >= f0 || f <= i0) continue;
        const igual = o.ownerId === h.memberId;
        if (igual) mesmo += 1; else outro += 1;
        detalhes.push(`  ${h.inicioISO} oferecido com ${nome[h.memberId] ?? h.memberId} · call de ${nome[o.ownerId] ?? o.ownerId} -> ${igual ? "MESMO CLOSER (DEFEITO)" : "closer diferente (correto)"}`);
      }
    }
  }
  console.log(`\nhorários oferecidos no período: ${total}`);
  console.log(`sobrepondo call: ${mesmo + outro}`);
  for (const l of detalhes) console.log(l);
  console.log(`\nmesmo closer (defeito): ${mesmo}`);
  console.log(`closer diferente (correto): ${outro}`);
});
