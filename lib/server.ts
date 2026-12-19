import {upgradeState} from '@/lib/operations';
import {env} from 'cloudflare:workers';
import {userFromRequest,ensureUsers,type AuthUser} from '@/lib/auth';
import {emptyState,demoState,visibleState,assert} from '@/lib/crm';
import {podeVerTela,telaDaRota} from '@/lib/telas';
import {atorDoPedido} from '@/lib/quem-pede';
import type {State,Actor} from '@/lib/crm';
export function json(data:unknown,status=200){return Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});}
// Identidade vem da sessão própria (lib/auth), não mais dos cabeçalhos da hospedagem.
export async function authUser(request:Request):Promise<AuthUser|null>{await ensureUsers();return userFromRequest(request);}
/**
 * Só o número da revisão, sem ler o documento.
 *
 * A busca automática roda a cada 15 segundos em cada aba aberta e, na maioria
 * das vezes, nada mudou. Sem isso, cada uma dessas passadas lia o JSON inteiro
 * do banco, abria, filtrava pelo papel de quem pede e serializava de volta —
 * uns 220 KB de ida e volta para dizer "continua igual".
 */
export async function revisionOf(request:Request):Promise<number|null>{
  const auth=await authUser(request);if(!auth)throw new Error('AUTH_REQUIRED');
  assert(env.DB,'Banco de dados indisponível.');
  const demo=new URL(request.url).searchParams.get('demo')==='1';
  const key=demo?`demo:${auth.id}`:'main';
  const row=await env.DB.prepare('SELECT revision FROM crm_workspaces WHERE id = ?').bind(key).first<{revision:number}>();
  return row?row.revision:null;
}
export async function context(request:Request){
  const auth=await authUser(request);if(!auth)throw new Error('AUTH_REQUIRED');assert(env.DB,'Banco de dados indisponível.');
  const user={userId:auth.id,displayName:auth.name,email:auth.email};
  const demo=new URL(request.url).searchParams.get('demo')==='1';
  const key=demo?`demo:${user.userId}`:'main';let row=await env.DB.prepare('SELECT * FROM crm_workspaces WHERE id = ?').bind(key).first<{id:string;owner_id:string;data:string;revision:number}>();
  if(!row){const state=demo?demoState(user):emptyState(user);await env.DB.prepare('INSERT OR IGNORE INTO crm_workspaces (id,owner_id,data,revision,updated_at) VALUES (?,?,?,0,?)').bind(key,user.userId,JSON.stringify(state),new Date().toISOString()).run();row=await env.DB.prepare('SELECT * FROM crm_workspaces WHERE id = ?').bind(key).first();}
  assert(row,'Não foi possível abrir o workspace.');const state=upgradeState(JSON.parse(row.data) as State,row.owner_id);
  // O dono do workspace é quem tem papel admin na tabela users, não quem criou a linha.
  /* A montagem do ator mora em `lib/quem-pede`: a mesma função serve a rota
     que não precisa do documento inteiro (a Agenda), e assim a regra de
     acesso não existe em duas versões. */
  const {actor,verComo,member}=atorDoPedido(request,auth,
    {members:state.members,projects:state.projects,settings:state.settings},
    m=>state.members.push(m));
  void member;
  // O gate de tela mora aqui porque aqui passa toda rota que tem dono: esconder
  // o item do menu não fecha o endereço do endpoint.
  const tela=telaDaRota(new URL(request.url).pathname);
  if(tela&&!podeVerTela(tela,actor))throw new Error('TELA_NEGADA');
  return {key,demo,state,actor,verComo,revision:row.revision,db:env.DB,user,auth};
}
export function verifyOrigin(request:Request){const origin=request.headers.get('origin');assert(origin&&origin===new URL(request.url).origin,'Origem da solicitação inválida.');}
export async function save(ctx:Awaited<ReturnType<typeof context>>,state:State){const r=await ctx.db.prepare('UPDATE crm_workspaces SET data = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?').bind(JSON.stringify(state),new Date().toISOString(),ctx.key,ctx.revision).run();assert(r.meta.changes===1,'CONFLICT');return {state:visibleState(state,ctx.actor),actor:ctx.actor,revision:ctx.revision+1,demo:ctx.demo,verComo:ctx.verComo};}
export function failure(error:unknown){const message=error instanceof Error?error.message:'Erro inesperado.';return json({error:message==='AUTH_REQUIRED'?'Entre para acessar seu CRM.':message==='TELA_NEGADA'?'Esta tela não faz parte do seu acesso.':message==='CONFLICT'?'Os dados foram atualizados em outra sessão. Atualize e tente novamente.':message},message==='AUTH_REQUIRED'?401:message==='TELA_NEGADA'?403:message==='CONFLICT'?409:400);}
