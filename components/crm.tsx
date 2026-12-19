'use client';
const SuccessWorkspace=lazy(()=>import('./success/workspace').then(m=>({default:m.SuccessWorkspace})));
import {FollowupPanel,FollowupOverview} from './engagement/followup';
const TrainingPanel=lazy(()=>import('./engagement/training').then(m=>({default:m.TrainingPanel})));
const OperationMapPanel=lazy(()=>import('./engagement/map').then(m=>({default:m.OperationMapPanel})));
import {OBJECTIONS,STOPS as FOLLOWUP_STOPS,brazilDate} from '@/lib/lifecycle';
import {ehAdmin,podeVerTela,telaInicial,type Tela} from '@/lib/telas';
import {DIAS,DURACAO_CALL,horariosLivres,instante,rotuloDoHorario} from '@/lib/agenda';
import {horariosQueCabem} from '@/lib/agenda-regras';
import {TodosJuntos, horariosDeTodos} from './agenda-escolha';
import {PERGUNTAS,PESOS_PADRAO,calcularScore,faixaDoScore,pesosDe,pesosValidos} from '@/lib/score';
import {isoParaLocal,localParaIso,resetDe} from '@/lib/reset';
import {PRODUTOS_CALL,PRODUTO_PADRAO,RESULTADOS,estadoDoValor,motivosDe,vendaPendente} from '@/lib/call-resultado';
import type {ResultadoCall} from '@/lib/call-resultado';
import type {PesosScore,Prequal} from '@/lib/score';
import {Percent} from './divisao';
const DivisaoEComissoes=lazy(()=>import('./divisao').then(m=>({default:m.DivisaoEComissoes})));
import {Package} from './produtos';
const MapaDeProdutos=lazy(()=>import('./produtos').then(m=>({default:m.MapaDeProdutos})));
import {IconeMetricas} from './metricas';
const Metricas=lazy(()=>import('./metricas').then(m=>({default:m.Metricas})));
import {RecipientPicker,TaskBoard,TeamGroups} from './operations/tasks';
import {AcquisitionInsights,FunnelWorkspace} from './operations/acquisition';
import {eligibleRecipients} from '@/lib/task-assignment';
import {AutomationStatus} from './automation-status';
const GrowthWorkspace=lazy(()=>import('./growth/workspace').then(m=>({default:m.GrowthWorkspace})));
const Formularios=lazy(()=>import('./growth/formularios').then(m=>({default:m.Formularios})));
import {SyncGuard} from '@/lib/sync-guard';
import {InstagramConnection} from './instagram-connection';
import {projectFinancials} from '@/lib/project-financials';
import {ProjectDonut} from './project-donut';
import {DateRangePicker} from './date-range-picker';
import {businessDay,periodBuckets,periodRange,rotuloPeriodo,withinPeriod} from '@/lib/period';
import {usePipelineDrag} from './use-pipeline-drag';
import {ExperienceSettings,useExperience} from './experience';
import {AvisosDeVenda,ConviteDeAviso,TelaDeAtivacao,useAvisoDeVenda,usePushDoAparelho} from './aviso-venda';
import {FaixaDeNovaVersao,useNovaVersao} from './nova-versao';
import {AvisosDeCall,CallsDeHoje,FaixaDaCall,horaDe,useAvisoDeCall} from './calls-do-closer';
import {telefoneJaCadastrado} from '@/lib/telefone';
import {ORIGENS_EM_ORDEM} from '@/lib/operations';
import {BotaoVendaManual} from './venda-manual';
const Desempenho=lazy(()=>import('./desempenho').then(m=>({default:m.Desempenho})));
import {MenuDoPerfil,useMinhaFoto} from './perfil';
import {Modal} from './modal';
const AgendaCalendario=lazy(()=>import('./agenda-calendario').then(m=>({default:m.AgendaCalendario})));
import {AcoesFlutuantes,type AcaoDaTela} from './acoes-flutuantes';
import {BotaoFiltros,ChipsDeFiltro,FolhaDeFiltros,type Chip} from './filtros-celular';
import {Esqueleto,FORMA_DA_TELA} from './esqueleto';
// Formulários de duas colunas ficam apertados em 560px.
const LARGOS=['task','member','won','receipt','rule','integration','experiment','projectDetails'];
import React,{createContext,lazy,Suspense,useContext,useEffect,useMemo,useRef,useState} from 'react';
const GraficoRitmo=lazy(()=>import('./grafico-ritmo'));
import {useConfirmacao} from './confirmar';
import {MenuDoCard} from './card-menu';
import {AcoesPosNoShow,BotaoNoShow,ContadorDeContato,EtiquetaNoShow,callParaNoShow,useRelogioDeMinuto,useRelogioDoNoShow} from './no-show';
import {Activity,AlertTriangle,ArrowDownLeft,ArrowDownToLine,ArrowLeft,ArrowRight,ArrowUpRight,BarChart3,Bell,BellRing,BriefcaseBusiness,CalendarDays,Check,CheckCheck,CheckCircle2,CheckSquare,ChevronDown,ChevronLeft,ChevronRight,ChevronsUpDown,ClipboardCheck,Clock,CloudSun,Columns3,Copy,CreditCard,DollarSign,Download,ExternalLink,Eye,FileText,Filter,Flag,Flame,Folder,GripVertical,History,Inbox,LayoutDashboard,Link2,List,LoaderCircle,LogOut,Mail,Menu,Megaphone,MessageCircle,Moon,MoreHorizontal,PanelLeftClose,Paperclip,Pause,Phone,Play,Plus,Receipt,RefreshCw,Search,Send,Settings2,ShieldCheck,SlidersHorizontal,Snowflake,Sparkles,Sun,Tag,Target,Trash2,TrendingUp,Undo2,Users,UsersRound,Video,Volume2,VolumeX,Wallet,X,Zap} from 'lucide-react';
import {responseMetrics} from '@/lib/response-metrics';
import {DEFAULT_STAGES,experimentStats,scopeOperation} from '@/lib/operations';
import {AWARENESS,STAGES,COLUNAS_PIPELINE,colunaDe,funcaoDe,percentDoSocio,money,initials,stamp,stageName,contactOf,saleStatus,estimate} from '@/lib/crm';
import type {State,Actor,Deal,Stage,Sale,Fee,Meeting,Task,Member,Experiment,Feedback} from '@/lib/crm';
import Login from '@/components/login';
import Compradores from '@/components/compradores';
import Pagamentos from '@/components/pagamentos';
import Iscas from '@/components/iscas';
import {Acessos,Dados} from '@/components/acessos';
import Integracoes from '@/components/integracoes';
import { ICONE_V } from '@/lib/icones';

type Page='success'|'followupInfinite'|'training'|'operationMap'|'metricas'|'forms'|'courses'|'appearance'|'operations'|'experiments'|'funnels'|'dashboard'|'pipeline'|'leads'|'inbox'|'agenda'|'tasks'|'finance'|'compradores'|'automations'|'integrations'|'team'|'admin'|'lixeira'|'pagamentos'|'iscas';
type Modal={kind:string;data?:any}|null;
type Filters={funnel:string;period:string;project:string;owner:string;source:string;sdr:string;closer:string;from:string;to:string;score:string;ordem:string};
type ContextType={escopo:'operacao'|'pessoa';setEscopo:(v:'operacao'|'pessoa')=>void;quemVejo:string;setQuemVejo:(v:string)=>void;allState:State;setProject:(p:string)=>void;state:State;actor:Actor;demo:boolean;busy:boolean;page:Page;setPage:(p:Page)=>void;modal:Modal;setModal:(m:Modal)=>void;openDeal:(id:string)=>void;mutate:(type:string,payload:Record<string,any>,quiet?:boolean)=>Promise<State|null>;notify:(s:string,error?:boolean)=>void;refresh:()=>Promise<void>;filters:Filters;filtered:Deal[];search:string;setSearch:(v:string)=>void;setSelected:(v:string|null)=>void;move:(d:Deal,s:Stage)=>void;mandarPraLixeira:(d:Deal)=>void;confirmar:(p:{titulo:string;texto?:string;acao:string;perigo?:boolean})=>Promise<boolean>;toggleDemo:()=>void;revision:number;verComoPapel:(papel:string)=>void;};
const Ctx=createContext<ContextType>(null!);const useCRM=()=>useContext(Ctx);
/* Motivo de devolucao e lista fechada de proposito: texto livre fragmenta o
   ranking e ninguem consegue dizer qual e o problema mais comum. */
const MOTIVOS_DEVOLUCAO=[{value:'Fora do perfil',label:'Fora do perfil'},{value:'Sem orçamento',label:'Sem orçamento'},{value:'Não compareceu',label:'Não compareceu'},{value:'Já é cliente',label:'Já é cliente'},{value:'Momento errado',label:'Momento errado'},{value:'Lead duplicado',label:'Lead duplicado'},{value:'Outro',label:'Outro'}];
/**
 * Menu enxuto: as mesmas telas, em cinco blocos.
 *
 * O menu chegou a 23 itens numa lista so, e lista de 23 ninguem le -- procura.
 * Cada bloco responde a uma pergunta do dia: vou vender, vou falar com alguem,
 * vou entregar, quero ver numero, vou configurar. O que se usa de vez em
 * quando fica atras de "Mais".
 *
 * Nenhuma tela sai do produto: o que nao esta no bloco esta no Mais do bloco.
 */
const BLOCOS=[
  {nome:'Vender',telas:['pipeline','leads','agenda','tasks'],mais:['followupInfinite','experiments','forms','funnels']},
  {nome:'Entregar',telas:['success','training'],mais:['courses','compradores']},
  {nome:'Dados',telas:['dashboard','metricas','finance'],mais:['operationMap']},
  {nome:'Config',telas:['integrations','team','admin'],mais:['operations','automations','appearance','lixeira']},
] as const;

/**
 * O menu, na ordem em que o dono pediu, com as seções que ele desenhou.
 *
 * `oculta` tira do menu SEM apagar nada: a tela continua existindo e abre pelo
 * endereço (#training, #courses). É assim porque esconder é decisão de foco, e
 * decisão de foco se volta atrás.
 */
const SECOES:Record<string,string>={followupInfinite:'FOLLOW-UPS',compradores:'DADOS',forms:'AQUISIÇÃO',automations:'GESTÃO'};
const nav=[{page:'operations',label:'Operações',icon:BriefcaseBusiness},{page:'dashboard',label:'Visão geral',icon:LayoutDashboard},{page:'pipeline',label:'Pipeline de vendas',icon:Columns3},{page:'leads',label:'Leads',icon:Users},{page:'agenda',label:'Agenda',icon:CalendarDays},{page:'tasks',label:'Tarefas',icon:CheckSquare},{page:'followupInfinite',label:'Follow-ups',icon:RefreshCw},{page:'success',label:'Success',icon:CheckCircle2},{page:'compradores',label:'Compradores',icon:UsersRound},{page:'finance',label:'Financeiro',icon:Wallet},{page:'metricas',label:'Métricas',icon:IconeMetricas},{page:'forms',label:'Formulários',icon:FileText},{page:'funnels',label:'Origens e funis',icon:Target},{page:'iscas',label:'Iscas',icon:Megaphone},{page:'experiments',label:'Desempenho',icon:BarChart3},{page:'integrations',label:'Integrações',icon:Link2},{page:'team',label:'Equipe',icon:Users},{page:'pagamentos',label:'Pagamentos da equipe',icon:Wallet},{page:'admin',label:'Administração',icon:Settings2},{page:'operationMap',label:'Mapa da Operação',icon:Target},{page:'training',label:'Treinamento',icon:Play,oculta:true},{page:'courses',label:'Cursos e nutrição',icon:Video,oculta:true},{page:'appearance',label:'Aparência e sons',icon:Sparkles}] as const;
/* O código de cada tela, pedido ANTES do clique.
   Passar o mouse (ou encostar o dedo) num item do menu já começa a baixar o
   pedaço daquela tela: quando o clique vem, ele quase sempre já chegou. O
   `catch` vazio é de propósito — prefetch que falha não é erro, é só um
   download que não aconteceu e vai ser refeito no clique. */
const PREFETCH:Record<string,()=>Promise<unknown>>={
  agenda:()=>import('./agenda-calendario'),
  experiments:()=>import('./desempenho'),
  metricas:()=>import('./metricas'),
  dashboard:()=>import('./grafico-ritmo'),
  success:()=>import('./success/workspace'),
  forms:()=>import('./growth/formularios'),
  courses:()=>import('./growth/workspace'),
  training:()=>import('./engagement/training'),
  operationMap:()=>import('./engagement/map'),
  finance:()=>import('./divisao'),
  admin:()=>import('./produtos'),
};
const jaPedido=new Set<string>();
const prefetch=(page:string)=>{
  if(jaPedido.has(page)||!PREFETCH[page])return;
  jaPedido.add(page);
  void PREFETCH[page]().then(()=>{
    /* O código da Agenda chegou: aproveita e já pede os DADOS da semana.
       É a tela mais cara do CRM (dois segundos de servidor) e a mais
       visitada depois do Pipeline. */
    if(page==='agenda')void import('./agenda-calendario').then(m=>m.prefetchAgenda());
  }).catch(()=>jaPedido.delete(page));
};

/* Iniciais: prata e aço, com o azul-luz à frente. Roxo e rosa saíram — eles
   eram o que mais destoava num quadro preto e prata. */
const colors=['#7fa6ff','#c9ced6','#8fb8c9','#aeb3bb','#9fb0c4','#d6dae0'];
/**
 * A cor de cada pessoa da equipe, fixa pela posição no cadastro.
 *
 * Sai da mesma paleta do avatar de propósito: a borda do card e a inicial da
 * pessoa têm de ser a mesma cor, senão o card vira um arco-íris sem significado.
 */
const corDoMembro=(id:string,members:Member[])=>{const i=members.findIndex(m=>m.id===id);return i<0?'':colors[i%colors.length];};
const channels=['Instagram','WhatsApp','E-mail','TikTok','Indicação','Site'];
/** Nome curto do período, para caber no chip de filtro do celular. */
const PERIODO_CURTO:Record<string,string>={hoje:'Hoje',ontem:'Ontem',semana:'Esta semana',mes:'Este mês','7':'7 dias','30':'30 dias',anterior:'Mês anterior',ano:'Este ano',custom:'Período escolhido',tudo:'Todo o período'};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateInput=(d:Date)=>{const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d);return parts.replace(' ','T');};
const iso=(s:string)=>new Date(s.length===16?s+':00-03:00':s).toISOString();
function Avatar({name,size='normal',index=0}:{name:string;size?:string;index?:number}){return <span className={`avatar ${size}`} style={{'--avatar-color':colors[index%colors.length]} as React.CSSProperties}>{initials(name||'?')}</span>;}
function Instagram({size=18}:{size?:number}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".7" fill="currentColor"/></svg>;}
function ChannelIcon({channel,size=15}:{channel:string;size?:number}){const Icon=channel==='Instagram'?Instagram:channel==='WhatsApp'?MessageCircle:channel==='E-mail'?Mail:channel==='Site'?ExternalLink:channel==='Indicação'?Users:Play;return <Icon size={size}/>;}
function Badge({children,color='blue'}:{children:React.ReactNode;color?:string}){return <span className={`badge ${color}`}>{children}</span>;}
function Empty({title='Nada por aqui ainda',text='Seus registros vão aparecer aqui.',action}:{title?:string;text?:string;action?:React.ReactNode}){return <div className="empty"><div className="empty-icon"><Inbox size={26}/></div><h3>{title}</h3><p>{text}</p>{action}</div>;}
function Button({children,onClick,primary=false,small=false,disabled=false,type='button',className=''}:{children:React.ReactNode;onClick?:()=>void;primary?:boolean;small?:boolean;disabled?:boolean;type?:'button'|'submit';className?:string}){return <button type={type} className={`btn ${primary?'primary':''} ${small?'small':''} ${className}`} onClick={onClick} disabled={disabled}>{children}</button>;}
function Panel({title,subtitle,action,children,className=''}:{title:string;subtitle?:string;action?:React.ReactNode;children:React.ReactNode;className?:string}){return <section className={`panel ${className}`}><div className="panel-heading"><div><h3>{title}</h3>{subtitle&&<p>{subtitle}</p>}</div>{action}</div>{children}</section>;}
function Toggle({checked,onChange,label,disabled=false}:{checked:boolean;onChange:()=>void;label:string;disabled?:boolean}){return <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked?'on':''}`} onClick={onChange} disabled={disabled}><span/></button>;}
/* `disabled` existe por causa da Visão geral: a caixa de filtro continua na
   grade nos dois modos (senão a barra muda de altura e a tela pula), e no modo
   em que ela não se aplica fica desligada, dizendo o que vale. */
function Select({value,onChange,children,label,disabled}:{value:string;onChange:(s:string)=>void;children:React.ReactNode;label:string;disabled?:boolean}){return <div className={`select-wrap${disabled?' desligado':''}`}><select aria-label={label} value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>{children}</select><ChevronDown size={14}/></div>;}
function StageBadge({stage}:{stage:string}){const s=STAGES.find(s=>s.id===stage);return <span className="stage-badge" style={{color:s?.color}}><span style={{background:s?.color}}/>{s?.short||stage}</span>;}
function MoneyTrend({value,label,icon:Icon,sub,accent='blue'}:{value:string;label:string;icon:React.ElementType;sub:React.ReactNode;accent?:string}){return <article className="metric"><div className="metric-top"><span>{label}</span><span className={`metric-icon ${accent}`}><Icon size={18}/></span></div><div className="metric-value">{value}</div><div className="metric-foot">{sub}</div></article>;}
function Donut({data,center,label}:{data:{name:string;value:number;color?:string}[];center:string;label:string}){const total=data.reduce((n,d)=>n+d.value,0);let pos=0;const gradient=data.filter(d=>d.value>0).map((d,i)=>{const start=pos;pos+=total?d.value/total*100:0;return `${d.color||colors[i%colors.length]} ${start}% ${pos}%`;}).join(',');return <div className="donut-layout"><div className="donut" style={{background:total?`conic-gradient(${gradient})`:'var(--line)'}}><div><strong>{center}</strong><span>{label}</span></div></div><div className="legend">{data.map((d,i)=><div className="legend-row" key={d.name}><span className="legend-label"><i style={{background:d.color||colors[i%colors.length]}}/>{d.name}</span><b>{total?Math.round(d.value/total*100):0}%</b></div>)}</div></div>;}
function download(filename:string,content:string,type='text/csv;charset=utf-8'){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function csvCell(v:unknown){let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function exportCSV(rows:unknown[][],filename:string){download(filename,'\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n'));}

export default function CRM(){
  const [state,setState]=useState<State|null>(null),[actor,setActor]=useState<Actor|null>(null),[revision,setRevision]=useState(0),[demo,setDemo]=useState(false),[ready,setReady]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[auth,setAuth]=useState(false),[busy,setBusy]=useState(false),[page,setCurrentPage]=useState<Page>('dashboard'),[modal,setModal]=useState<Modal>(null),[selected,setSelected]=useState<string|null>(null),[search,setSearch]=useState(''),[light,setLight]=useState(false),[sidebar,setSidebar]=useState(false),[notice,setNotice]=useState<{text:string;error:boolean;desfazer?:()=>void}|null>(null),[filters,setFilters]=useState<Filters>({funnel:'',period:'mes',project:'',owner:'',source:'',sdr:'',closer:'',from:'',to:'',score:'',ordem:''}),[extraFilters,setExtraFilters]=useState(false),[notifications,setNotifications]=useState(false);
  const experience=useExperience();const[maisAberto,setMaisAberto]=useState('');
  // A sondagem de venda nova só roda depois do login: antes disso o endpoint
  // responderia 401 a cada 30 segundos.
  //
  // O sinal de "logado" é o `actor`, que só existe quando /api/crm respondeu.
  // Não é o `auth`: esse flag quer dizer "precisa autenticar" (é o que decide
  // mostrar a tela de login), e nasce `false` — usá-lo aqui deixava as duas
  // chamadas saindo justamente na tela de login.
  const logado=ready&&!!actor;
  const minhaFoto=useMinhaFoto();
  /* A chave Operação | Meu desempenho não é uma tela nova: ela troca a FONTE
     dos números da Visão geral, que continua a mesma. O período quem manda é
     o filtro de Período que já existia. */
  const[escopo,setEscopo]=useState<'operacao'|'pessoa'>('operacao');
  const[quemVejo,setQuemVejo]=useState('');
  const push=usePushDoAparelho(logado);
  /* Sem login também: quem está preso numa versão velha pode estar preso na
     TELA DE LOGIN velha, e aí nem chega ao resto. */
  const novaVersao=useNovaVersao();
  const aviso=useAvisoDeVenda(logado,experience.tocarVenda);
  /* O aviso de call sai do documento que a tela já tem, não de rota nova: o
     `state` é relido de 15 em 15 segundos e as calls do dia estão nele. */
  const callsAviso=useAvisoDeCall(state,actor?.id??'',experience.avisoCall,experience.tocarCall);
  const abrirCard=(id:string)=>{setPage('pipeline');setSelected(id);};
  // Quem manda no "Ver como" é o servidor: ele devolve o papel que aceitou. O
  // cookie é só o pedido — se a opção estiver desligada, nada acontece aqui.
  const[verComo,setVerComo]=useState<string|null>(null);
  const pedirVerComo=(papel:string)=>{
    document.cookie=`nexo_ver_como=${papel?encodeURIComponent(papel):''}; path=/; SameSite=Lax${papel?'':'; Max-Age=0'}`;
    window.location.reload();
  };
  const changeTheme=(v:boolean)=>{setLight(v);localStorage.setItem('nexo-theme',v?'light':'dark');};
  const [syncError,setSyncError]=useState(false),[syncedAt,setSyncedAt]=useState('');
  const loadedMode=useRef<boolean|null>(null);
  const guard=useRef(new SyncGuard()),readController=useRef<AbortController|null>(null);
  const busyRef=useRef(false);const noticeTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);const initialized=useRef(false);
  // Só venda ganha toca. O resto é silencioso: o aviso na tela já informa.
  const {confirmar,dialogo:dialogoDeConfirmacao}=useConfirmacao();
  /* Link direto para um card: `?lead=<id>`.
     O e-mail de call marcada manda o closer para o lead em questão, e sem
     isto o botão só conseguia levar até o pipeline inteiro — com cinco calls
     no dia, achar o card certo vira caça ao tesouro. O endereço é limpo
     depois de abrir para o F5 não reabrir a ficha sozinho. */
  useEffect(()=>{
    if(!state)return;
    const ps=new URLSearchParams(window.location.search),id=ps.get('lead'),tela=ps.get('tela');
    /* `?tela=forms`: o aviso de candidatura nova leva direto para os candidatos. */
    if(!id&&tela!=='forms')return;
    if(id&&state.deals.some(d=>d.id===id)){setPage('pipeline');setSelected(id);}
    else if(tela==='forms'&&actor&&podeVerTela('forms',actor))setPage('forms');
    const limpo=new URL(window.location.href);
    limpo.searchParams.delete('lead');limpo.searchParams.delete('tela');
    window.history.replaceState(null,'',limpo.pathname+limpo.search+limpo.hash);
  },[state]);
  const notify=(text:string,error=false,sound:'success'|'error'|'win'=error?'error':'success',desfazer?:()=>void)=>{if(sound==='win')experience.play('win');setNotice({text,error,desfazer});clearTimeout(noticeTimer.current);noticeTimer.current=setTimeout(()=>setNotice(null),desfazer?10000:5000);};
  const setPage=(p:Page)=>{setCurrentPage(p);setSearch('');setSidebar(false);window.location.hash=p;window.scrollTo({top:0,behavior:'instant'});};
  /* Com a gaveta aberta, o que está atrás não rola: rolar o conteúdo por
     baixo do menu faz a pessoa perder o lugar onde estava. */
  useEffect(()=>{
    const app=document.querySelector('.app');
    if(!app)return;
    app.classList.toggle('menu-aberto',sidebar);
    /* Gaveta fechada continua no DOM (é o que permite animar o deslizamento),
       então ela sai do teclado e do leitor de tela por `inert` — senão o Tab
       entraria num menu que ninguém está vendo. No PC a barra está sempre à
       vista e nunca recebe `inert`. */
    const aside=document.querySelector('aside.sidebar');
    const gaveta=window.matchMedia('(max-width: 1023px)').matches;
    if(aside){
      if(gaveta&&!sidebar)aside.setAttribute('inert','');
      else aside.removeAttribute('inert');
    }
    /* TRAVAR O FUNDO DE VERDADE NO iOS.
       `overflow:hidden` no container não segura o documento no WebKit: com a
       gaveta aberta, arrastar para baixo movia O APP TODO e a lista do menu
       não rolava — então não havia como chegar em Follow-ups e nos itens de
       baixo. O que segura é `position:fixed` no body, guardando a rolagem e
       repondo exatamente onde estava ao fechar (sem isso a tela volta para o
       topo e a pessoa perde o lugar, que é o que esta trava existe para
       evitar). */
    const body=document.body;
    if(gaveta&&sidebar){
      const y=window.scrollY;
      body.dataset.rolagem=String(y);
      body.style.position='fixed';
      body.style.top=`-${y}px`;
      body.style.left='0';
      body.style.right='0';
      body.style.width='100%';
    }
    const soltar=()=>{
      if(!body.style.position)return;
      const y=Number(body.dataset.rolagem||0);
      body.style.position='';body.style.top='';body.style.left='';body.style.right='';body.style.width='';
      delete body.dataset.rolagem;
      window.scrollTo({top:y,behavior:'instant'});
    };
    if(!(gaveta&&sidebar))soltar();
    return()=>{app.classList.remove('menu-aberto');aside?.removeAttribute('inert');soltar();};
  },[sidebar]);
  /* O arrasto que fecha a gaveta. Guarda só o começo do toque; o resto é
     conta no `touchend`. */
  const toqueGaveta=useRef<{x:number;y:number}|null>(null);
  const [arrastoGaveta,setArrastoGaveta]=useState(0);
  const gavetaGestos={
    onTouchStart:(e:React.TouchEvent)=>{const t=e.touches[0];toqueGaveta.current={x:t.clientX,y:t.clientY};},
    onTouchMove:(e:React.TouchEvent)=>{
      const ini=toqueGaveta.current;
      if(!ini)return;
      const t=e.touches[0];
      const dx=t.clientX-ini.x,dy=Math.abs(t.clientY-ini.y);
      /* A gaveta acompanha o dedo, e só para a esquerda. Movimento mais
         vertical do que horizontal é rolagem da lista do menu: aí ela fica
         parada. */
      if(dx<0&&Math.abs(dx)>dy)setArrastoGaveta(dx);
    },
    onTouchEnd:(e:React.TouchEvent)=>{
      const ini=toqueGaveta.current;toqueGaveta.current=null;
      setArrastoGaveta(0);
      if(!ini)return;
      const t=e.changedTouches[0];
      const dx=t.clientX-ini.x,dy=Math.abs(t.clientY-ini.y);
      // Um terço da largura já conta como "quis fechar".
      if(dx<-70&&Math.abs(dx)>dy)setSidebar(false);
    },
  };
  useEffect(()=>{setDemo(localStorage.getItem('nexo-mode')==='demo');setLight(localStorage.getItem('nexo-theme')==='light');const p=location.hash.slice(1) as Page;if(nav.some(n=>n.page===p))setCurrentPage(p);setReady(true);const handler=()=>{const p=location.hash.slice(1) as Page;if(nav.some(n=>n.page===p))setCurrentPage(p);};window.addEventListener('hashchange',handler);return()=>window.removeEventListener('hashchange',handler);},[]);
  // Esconder o item do menu nao impede ninguem de digitar #finance no endereco.
  useEffect(()=>{if(actor&&!podeVerTela(page as Tela,actor))setPage(telaInicial(actor));},[actor,page]);
  const refresh=async(quiet=false)=>{
    const ticket=guard.current.start();readController.current?.abort();const controller=new AbortController();readController.current=controller;
    const timeout=setTimeout(()=>controller.abort(),12000);
    if(!quiet)setError('');
    try{
      // Na busca automática manda a revisão que já está na tela: se o servidor
      // responder que continua igual, não há nada para baixar nem re-renderizar.
      const atalho=quiet&&revision>0?`&rev=${revision}`:'';
      const r=await fetch(`/api/crm?demo=${demo?1:0}${atalho}`,{cache:'no-store',signal:controller.signal}),data=await r.json() as {state:State;actor:Actor;revision:number;error?:string;semMudanca?:boolean;verComo?:string|null};
      if(!data.semMudanca)setVerComo(data.verComo??null);
      if(!guard.current.current(ticket))return;
      if(!r.ok){if(r.status===401)setAuth(true);throw new Error(data.error||'Não foi possível atualizar os dados.');}
      if(data.semMudanca){setSyncError(false);setSyncedAt(new Date().toLocaleTimeString('pt-BR'));return;}
      if(!guard.current.accept(ticket,data.revision))return;
      loadedMode.current=demo;setState(data.state);setActor(data.actor);setRevision(data.revision);setSyncError(false);setSyncedAt(new Date().toLocaleTimeString('pt-BR'));
      if(!data.actor.isOwner)setFilters(f=>({...f,project:data.state.projects.includes(f.project)?f.project:data.state.projects[0]||''}));setAuth(false);
    }catch(e){if(guard.current.current(ticket)){setSyncError(true);if(!quiet)setError((e as Error).name==='AbortError'?'A conexão demorou. Tente novamente.':(e as Error).message);}}
    finally{clearTimeout(timeout);if(guard.current.current(ticket))setLoading(false);}
  };
  useEffect(()=>{if(ready){loadedMode.current=null;guard.current.invalidate(true);setLoading(true);setState(null);setActor(null);setSelected(null);setSyncedAt('');setSyncError(false);initialized.current=false;void refresh();}return()=>{guard.current.invalidate(true);readController.current?.abort();};},[ready,demo]);
  const background=useRef({refresh,run:()=>mutate('automation.run',{},true),canRead:():boolean=>false,canRun:():boolean=>false});
  const idle=()=>loadedMode.current===demo&&!loading&&!busyRef.current&&!modal&&document.visibilityState==='visible'&&!document.querySelector('[data-dragging="true"]')&&!document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
  background.current={refresh,run:()=>mutate('automation.run',{},true),canRead:()=>!!state&&!!actor&&idle(),canRun:()=>!!state&&!!actor&&['Administrador','Gestor'].includes(actor.role)&&idle()};
  useEffect(()=>{if(!ready)return;const poll=()=>{if(background.current.canRead())void background.current.refresh(true);};/* CINCO SEGUNDOS para a busca automática, e 10 min para as regras.

   Eram 30 segundos, e meio minuto é tempo suficiente para duas pessoas
   discordarem sobre o que está na tela: o SDR marca a call, avisa o closer no
   WhatsApp, e o closer olha a agenda e não vê nada.

   Cinco segundos cabem porque esta busca é CONDICIONAL. Ela manda a revisão
   que a aba já tem; o servidor compara com a coluna `revision` — UMA linha
   indexada — e devolve `semMudanca` sem abrir o documento. O meio megabyte só
   atravessa quando alguém gravou mesmo algo. Em leitura barata o D1 não é o
   gargalo: o que derrubou o banco em 19/11 foram ESCRITAS repetidas, e o que
   o derrubou em 20/11 foi ler o documento inteiro em laço.

   Um Durable Object com SSE pouparia até esses dois registros por aba, e foi
   descartado de propósito: traz binding novo, estado novo e um caminho de
   reconexão para manter, contra uma economia que não existe no gargalo real.

   As travas de antes continuam valendo, e é por elas que isto não vira carga:
   aba escondida, modal aberto, arrasto em curso ou campo em foco não buscam
   (`idle()`), e `focus`/`visibilitychange` buscam na hora — quem volta para a
   aba não espera o próximo tique. */
const interval=setInterval(poll,5000);const rules=setInterval(()=>{if(background.current.canRun())void background.current.run();},600000);window.addEventListener('online',poll);window.addEventListener('focus',poll);document.addEventListener('visibilitychange',poll);return()=>{clearInterval(interval);clearInterval(rules);window.removeEventListener('online',poll);window.removeEventListener('focus',poll);document.removeEventListener('visibilitychange',poll);};},[ready,demo]);
  useEffect(()=>{if(loading||loadedMode.current!==demo||!state||!actor||initialized.current)return;initialized.current=true;if(['Administrador','Gestor'].includes(actor.role))void mutate('automation.run',{},true);},[state,actor,loading,demo]);
  /* TROCAR DE TELA É MOMENTO SEGURO para a atualização obrigatória: a pessoa
     acabou de sair do que estava fazendo e ainda não começou o próximo. O
     hook decide se recarrega — aqui só se avisa que a tela mudou. A função é
     tirada do objeto porque ele é novo a cada render: com `novaVersao` na
     lista, isto rodaria sempre, e "momento seguro" viraria "qualquer um". */
  const aoTrocarDeTela=novaVersao.aoTrocarDeTela;
  useEffect(()=>{aoTrocarDeTela();},[page,aoTrocarDeTela]);
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();document.getElementById('global-search')?.focus();}if(e.key==='Escape'){setSidebar(false);setModal(null);setSelected(null);setNotifications(false);}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[]);
  async function mutate(type:string,payload:Record<string,any>,quiet=false):Promise<State|null>{if(busyRef.current||loadedMode.current!==demo)return null;busyRef.current=true;guard.current.invalidate();readController.current?.abort();setBusy(true);try{const r=await fetch(`/api/crm?demo=${demo?1:0}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,payload,revision})});const data=await r.json() as {state:State;actor:Actor;revision:number;error?:string};if(!r.ok){if(r.status===409)await refresh();throw new Error(data.error);}guard.current.commit(data.revision);setState(data.state);setActor(data.actor);setRevision(data.revision);setSyncError(false);setSyncedAt(new Date().toLocaleTimeString('pt-BR'));if(!quiet){notify(type==='lead.move'&&payload.stage==='followup'?'Lead adicionado ao Follow-up Infinito.':'Alterações salvas.',false,type==='lead.move'&&payload.stage==='won'?'win':'success');}return data.state;}catch(e){if(quiet)setSyncError(true);else notify((e as Error).message,true);return null;}finally{busyRef.current=false;setBusy(false);}}
  const sair=async()=>{try{await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});}finally{guard.current.invalidate(true);readController.current?.abort();setState(null);setActor(null);setAuth(true);}};
  const toggleDemo=()=>{if(busyRef.current)return;loadedMode.current=null;setLoading(true);guard.current.invalidate(true);readController.current?.abort();localStorage.setItem('nexo-mode',demo?'live':'demo');setModal(null);setDemo(!demo);};
  function move(d:Deal,stage:Stage){if(d.stage===stage)return;if(busyRef.current){notify('Aguarde o salvamento atual e tente novamente.',true);return;}if(stage==='scheduled')setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.ownerId}});else if(['won','lost','followup'].includes(stage))setModal({kind:'resultado',data:{dealId:d.id,resultado:stage}});else void mutate('lead.move',{dealId:d.id,stage});}
  const filtered=useMemo(()=>{if(!state)return[];let lista=state.deals.filter(d=>{const c=contactOf(state,d);return (!search||`${c.name} ${c.company} ${c.email} ${c.phone} ${d.product} ${d.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase()))&&(!filters.project||d.project===filters.project)&&(!filters.funnel||d.funnelId===filters.funnel)&&(!filters.owner||d.ownerId===filters.owner)&&(!filters.source||d.source===filters.source)&&(!filters.funnel||d.funnelId===filters.funnel)&&(!filters.sdr||d.sdrId===filters.sdr)&&(!filters.closer||d.closerId===filters.closer)&&withinPeriod(d.createdAt,filters)&&passaNoScore(d,filters.score,state.scorePesos);});
    // Sem score escolhido a ordem é a de sempre (mais novo primeiro). Lead sem
    // pré-qualificação vai para o fim nas duas direções: ele não é "zero", é
    // desconhecido, e misturá-lo com os piores esconderia quem falta perguntar.
    if(filters.ordem==='score-desc'||filters.ordem==='score-asc'){
      const nota=(d:Deal)=>calcularScore(d.prequal,state.scorePesos)?.valor;
      const sentido=filters.ordem==='score-desc'?-1:1;
      lista=[...lista].sort((a,b)=>{const x=nota(a),y=nota(b);if(x===undefined&&y===undefined)return 0;if(x===undefined)return 1;if(y===undefined)return -1;return (x-y)*sentido;});
    }
    return lista;},[state,search,filters]);
  if(!ready||loading)return <div className="boot"><img className="marca-axo" src={`/marca-axo.png?v=${ICONE_V}`} srcSet={`/marca-axo.png?v=${ICONE_V} 1x, /marca-axo-2x.png?v=${ICONE_V} 2x`} alt="AXO" width={241} height={64}/><strong>Preparando seu espaço</strong><span><LoaderCircle className="spin" size={15}/> Conectando seus próximos negócios…</span></div>;
  // A identidade é da sessão própria (lib/auth), não dos cabeçalhos da
  // hospedagem: numa instalação fora do Sites eles aceitariam qualquer visitante.
  if(auth)return <Login onEntrou={()=>{setAuth(false);setLoading(true);void refresh();}}/>;
  if(!state||!actor)return <div className="boot"><img className="marca-axo" src={`/marca-axo.png?v=${ICONE_V}`} srcSet={`/marca-axo.png?v=${ICONE_V} 1x, /marca-axo-2x.png?v=${ICONE_V} 2x`} alt="AXO" width={241} height={64}/><h1>Bem-vindo ao AXO CRM</h1><p>{error||'Seu comercial, em um só lugar.'}</p><Button onClick={()=>void refresh()}>Tentar novamente</Button></div>;
  const setProject=(project:string)=>{setFilters(f=>({...f,project,funnel:''}));setSelected(null);setSearch('');};const scoped=scopeOperation(state,filters.project);
  // Remover é reversível por alguns segundos: o toast segura o desfazer e a
  // gente só precisa chamar o comando inverso. Confirmação curta antes, porque
  // um clique sem querer no card errado some com o lead da vista de todo mundo.
  const estadoAtual=state;
  async function mandarPraLixeira(d:Deal){
   const nome=contactOf(estadoAtual,d).name;
   if(!await confirmar({titulo:`Excluir ${nome}?`,texto:'Dá pra restaurar depois.',acao:'Excluir',perigo:true}))return;
   const r=await mutate('lead.lixeira',{dealId:d.id});
   if(r)notify('Lead excluído.',false,'success',()=>void mutate('lead.restaurar',{dealId:d.id}));
  }
  const ctx:ContextType={escopo,setEscopo,quemVejo,setQuemVejo,allState:state,setProject,state:scoped,actor,demo,busy,page,setPage,modal,setModal,openDeal:setSelected,mutate,notify,refresh,filters,filtered,search,setSearch,setSelected,move,mandarPraLixeira,confirmar,toggleDemo,revision,verComoPapel:pedirVerComo};
  // Quantas conversas esperam alguém: DM sem lead é o que importa no contador.
  const navVisivel=nav.filter(n=>podeVerTela(n.page as Tela,actor));const currentNav=nav.find(n=>n.page===page)??nav[0];
  /* Closer não marca call, ele recebe: quem agenda é o SDR (ou o dono). Os
     botões de agendar saem da tela dele em vez de abrirem um modal que ele não
     tem por que preencher. */
  const souCloser=!actor.isOwner&&funcaoDe(state.members.find(m=>m.id===actor.id)??{role:actor.role})==='Closer';const successAlerts=state.success.notices.filter(n=>!n.read&&state.success.cases.some(c=>c.id===n.caseId&&c.assignees[c.proofs.length]===actor.id&&c.proofs.length===n.step&&c.status!=='completed'));const followupAlerts=state.followupNotices.filter(n=>!n.read);const overdue=state.tasks.filter(t=>!t.done&&new Date(t.due).getTime()<Date.now());
  // O CSV é gerado no servidor: aqui vai só a lista filtrada, e quem não for
  // admin leva 403 de lá, sem caminho alternativo pelo navegador.
  const exportLeads=async()=>{
    if(!actor.isOwner)return notify('Só o administrador exporta.',true);
    try{
      const r=await fetch('/api/exportar',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ids:filtered.map(d=>d.id)})});
      if(!r.ok){const d=await r.json().catch(()=>({}))as{error?:string};throw new Error(d.error||'Não foi possível exportar.');}
      download(`leads-${today()}.csv`,await r.text());
    }catch(e){notify((e as Error).message,true);}
  };
  /* As ações de cada tela, numa lista só.
     O cabeçalho as desenha no desktop e o botão flutuante no celular — e, por
     serem a mesma lista, nunca divergem. A ordem importa: a primária é a que o
     botão dispara quando a tela tem uma ação só. */
  const acoesDaTela:AcaoDaTela[]=[
    ...(['pipeline','leads'].includes(page)?[
      {id:'novo-lead',rotulo:'Novo lead',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'lead'})},
      {id:'exportar',rotulo:'Exportar',icone:<ArrowDownToLine size={15}/>,onClick:()=>exportLeads()},
    ]:[]),
    ...(page==='agenda'&&!souCloser?[{id:'call',rotulo:'Agendar call',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'meeting'})}]:[]),
    ...(page==='tasks'?[{id:'tarefa',rotulo:'Nova tarefa',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'task'})}]:[]),
    ...(page==='team'&&actor.isOwner?[{id:'pessoa',rotulo:'Adicionar pessoa',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'member'})}]:[]),
    ...(page==='automations'&&['Administrador','Gestor'].includes(actor.role)?[{id:'regra',rotulo:'Nova automação',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'rule'})}]:[]),
    ...(page==='operations'&&actor.isOwner?[{id:'projeto',rotulo:'Nova operação',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'project'})}]:[]),
    /* A Visão geral guarda as dela no alto da tela, ao lado do título. No
       celular elas saíam dali e sumiam: entram aqui para o botão flutuante. */
    ...(page==='dashboard'?[
      ...(souCloser?[]:[{id:'chamada',rotulo:'Agendar chamada',icone:<Plus size={17}/>,primaria:true,onClick:()=>setModal({kind:'meeting'})}]),
      {id:'tarefa',rotulo:'Criar tarefa',icone:<CheckSquare size={16}/>,onClick:()=>setModal({kind:'task'})},
    ]:[]),
  ];
  return <Ctx.Provider value={ctx}><div className={`app ${page==='dashboard'?'overview-layout':''} ${light?'light':''} ${experience.compact?'compact-nav':''} glass-${experience.glass}`}>
    {/* Arrastar para a esquerda fecha a gaveta, que é o gesto que todo app
        de celular tem. Só o eixo X conta, e só a partir de 40px: um toque
        trêmulo não pode fechar o menu de quem ia clicar num item. */}
    {dialogoDeConfirmacao}
    {/* A tela de ativação do primeiro acesso pelo celular. Vem antes de
        tudo de propósito: é um toque, e sai da frente para sempre. */}
    {logado&&<TelaDeAtivacao push={push}/>}
    {sidebar&&<div className="sidebar-backdrop" onClick={()=>setSidebar(false)}/>}
    <aside className={`sidebar ${sidebar?'expanded':''}${arrastoGaveta?' arrastando':''}`}
      style={arrastoGaveta?{transform:`translateX(${arrastoGaveta}px)`}:undefined} {...gavetaGestos}>
      {/* O X da gaveta. Só existe no celular, por CSS: no PC a barra é fixa
          e quem recolhe é o outro botão. */}
      <button className="icon-btn sidebar-fechar" aria-label="Fechar menu" onClick={()=>setSidebar(false)}><X size={20}/></button>
      <a href="#dashboard" className="brand" onClick={()=>setPage('dashboard')}><img className="marca-axo" src={`/marca-axo.png?v=${ICONE_V}`} srcSet={`/marca-axo.png?v=${ICONE_V} 1x, /marca-axo-2x.png?v=${ICONE_V} 2x`} alt="AXO" width={241} height={64}/><span className="brand-pro">CRM</span></a>
      <div className="workspace operation-picker" title="Operação ativa"><span className="workspace-icon"><BriefcaseBusiness size={17}/></span><div><small>{actor.isOwner?'PROPRIETÁRIO':'OPERAÇÃO AUTORIZADA'}</small><Select label="Operação ativa" value={filters.project} onChange={setProject}>{actor.isOwner&&<option value="">Todas as operações</option>}{state.projects.map(p=><option key={p}>{p}</option>)}</Select></div></div>
      <button className="sidebar-collapse icon-btn" aria-label={experience.compact?'Expandir menu':'Recolher menu'} onClick={()=>experience.setCompact(!experience.compact)}><PanelLeftClose size={16}/></button><div className="nav-scroll"><div className="nav-caption">SEU ESPAÇO</div>
      {experience.enxuto?<nav>{BLOCOS.map(bloco=>{const acha=(ids:readonly string[])=>ids.map(id=>navVisivel.find(n=>n.page===id)).filter(Boolean) as typeof navVisivel;const principais=acha(bloco.telas),extras=acha(bloco.mais);if(!principais.length&&!extras.length)return null;const aberto=maisAberto===bloco.nome||extras.some(n=>n.page===page);return <React.Fragment key={bloco.nome}><div className="nav-caption section">{bloco.nome.toUpperCase()}</div>{principais.map(n=><button key={n.page} className={`nav-item ${page===n.page?'active':''}`} title={n.label} onMouseEnter={()=>prefetch(n.page)} onTouchStart={()=>prefetch(n.page)} onFocus={()=>prefetch(n.page)} onClick={()=>setPage(n.page)}><n.icon size={18}/><span>{n.label}</span></button>)}{!!extras.length&&<><button className="nav-item" onClick={()=>setMaisAberto(aberto?'':bloco.nome)}><MoreHorizontal size={18}/><span>{aberto?'Menos':`Mais (${extras.length})`}</span></button>{aberto&&extras.map(n=><button key={n.page} className={`nav-item ${page===n.page?'active':''}`} title={n.label} onMouseEnter={()=>prefetch(n.page)} onTouchStart={()=>prefetch(n.page)} onClick={()=>setPage(n.page)} style={{paddingLeft:28,opacity:.85}}><n.icon size={16}/><span>{n.label}</span></button>)}</>}</React.Fragment>;})}</nav>:<nav>{navVisivel.filter(n=>!('oculta' in n&&n.oculta)).map(n=><React.Fragment key={n.page}>{SECOES[n.page]&&<div className="nav-caption section">{SECOES[n.page]}</div>}<button className={`nav-item ${page===n.page?'active':''}`} title={n.label} aria-label={n.label} onMouseEnter={()=>prefetch(n.page)} onTouchStart={()=>prefetch(n.page)} onFocus={()=>prefetch(n.page)} onClick={()=>setPage(n.page)}><n.icon size={18}/><span>{n.label}</span></button></React.Fragment>)}</nav>}</div>
      <div className="sidebar-bottom"><div className="connect-card"><span className="connect-symbol"><Zap size={16}/></span><b>Conecte suas conversas</b><p>Mais relacionamento.<br/>Menos abas abertas.</p><button onClick={()=>setPage('integrations')}>Explorar integrações <ArrowUpRight size={14}/></button></div><button className="user-profile" title={actor.name} onClick={()=>setPage('team')}><Avatar name={actor.name}/><span><b>{actor.name}</b><small>{actor.isOwner?'Proprietário':actor.role}</small></span><ChevronsUpDown size={14}/></button><button className="text-btn" title="Sair" aria-label="Sair" onClick={()=>void sair()}><LogOut size={14}/> Sair</button></div>
    </aside>
    <div className="shell"><header className="topbar"><div className="breadcrumbs"><button className="icon-btn mobile-menu" aria-label="Abrir menu" onClick={()=>setSidebar(true)}><Menu size={21}/></button><>{page==='dashboard'?<h1 className="overview-title">Visão geral</h1>:<><span>AXO</span><ChevronRight size={13}/><strong>{currentNav.label}</strong></>}</></div>{page==='dashboard'&&<div className="overview-header-actions"><Button onClick={()=>setModal({kind:'task'})}><CheckSquare size={16}/>Criar tarefa</Button>{!souCloser&&<Button primary onClick={()=>setModal({kind:'meeting'})}><Plus size={17}/>Agendar chamada</Button>}</div>}<div className="top-actions"><span className={`live-sync ${syncError?'sync-offline':''}`} role="status" title={syncError?'Não foi possível atualizar. A tentativa será repetida automaticamente.':`Busca automática a cada 5 segundos · última atualização ${syncedAt||'pendente'}`}><i/>{busy?'Salvando…':syncError?'Reconectando…':'Sincronizado'}</span><div className="mode-dot live"/>{actor.isOwner&&<label className="ver-como"><Eye size={13}/><span className="sr-only">Ver o CRM como</span><select aria-label="Ver o CRM como" value="" onChange={e=>pedirVerComo(e.target.value)}><option value="">Admin</option><option value="Closer">Closer</option><option value="SDR">SDR</option></select></label>}<span className="divider"/><button className="icon-btn tema-toggle" title={light?'Modo escuro':'Modo claro'} aria-label="Alternar tema" onClick={()=>changeTheme(!light)}>{light?<Moon size={18}/>:<Sun size={18}/>}</button><button className="icon-btn sound-toggle" aria-label={experience.enabled?'Silenciar sons':'Ativar sons'} title="Sons da interface" onClick={()=>experience.setEnabled(!experience.enabled)}>{experience.enabled?<Volume2 size={18}/>:<VolumeX size={18}/>}</button><div className="notification-wrap"><button className="icon-btn bell" aria-label="Notificações" onClick={()=>setNotifications(!notifications)}><Bell size={18}/>{(overdue.length>0||followupAlerts.length>0||successAlerts.length>0||callsAviso.pendentes>0)&&<i/>}</button>{notifications&&<div className="notification-popover"><h3>Central de atenção <Badge color="orange">{overdue.length+followupAlerts.length+successAlerts.length+callsAviso.pendentes}</Badge></h3>{callsAviso.calls.filter(c=>c.meeting.status==='Agendada'&&c.fim>callsAviso.agora).slice(0,5).map(c=><button key={c.meeting.id} onClick={()=>{setNotifications(false);if(c.deal)abrirCard(c.deal.id);else setPage('agenda');}}><Phone size={16}/><span>{c.papel==='sdr'?'Call que você marcou':'Sua call'}: {c.nome}<small>{horaDe(c.meeting.start)} · {Math.round((c.fim-c.inicio)/60_000)} min</small></span></button>)}{successAlerts.slice(0,8).map(n=><button key={n.id} onClick={()=>{setProject(n.project);setPage('success');setNotifications(false);void mutate('success.notice.read',{id:n.id},true);}}><CheckCircle2 size={16}/><span>Sua vez: {n.name}<small>Etapa {n.step+1} liberada · {n.project}</small></span></button>)}{followupAlerts.slice(0,5).map(n=><button key={n.id} onClick={()=>{setProject(n.project);setPage('followupInfinite');setNotifications(false);void mutate('followup.notice.read',{id:n.id},true);}}><MessageCircle size={16}/><span>Pra falar hoje: {n.count} leads<small>{n.project} · {n.date.split('-').reverse().join('/')}</small></span></button>)}{overdue.slice(0,5).map(t=><button key={t.id} onClick={()=>{setPage('tasks');setNotifications(false);}}><Clock size={16}/><span>{t.title}<small>{stamp(t.due,true)}</small></span></button>)}{overdue.length===0&&followupAlerts.length===0&&successAlerts.length===0&&callsAviso.pendentes===0&&<p>Tudo em dia por aqui.</p>}</div>}</div><MenuDoPerfil actor={actor} membro={state.members.find(m=>m.id===actor.id)} foto={minhaFoto.foto} setFoto={minhaFoto.setFoto} onAparencia={()=>setPage('appearance')} onSair={()=>void sair()} notify={notify} onSalvo={()=>void refresh()} claro={light} onTema={changeTheme} verComo={verComo??''} onVerComo={pedirVerComo}/></div></header>
    {/* `key={page}`: a cada troca o conteúdo é remontado e o fade curto
        roda de novo. É o que dá a sensação de que a tela trocou mesmo quando
        ela é quase instantânea. */}
    <main className={`main page-${page}`} key={page}>
      {/* As ações desta tela, num lugar só. O cabeçalho usa no desktop; o
          botão flutuante usa no celular, onde elas não cabem no topo. */}
      {page!=='dashboard'&&<div className="page-heading"><div><div className="eyebrow">{page==='pipeline'?'CADA CONVERSA É UMA OPORTUNIDADE':'NEXO · SEU ESPAÇO DE TRABALHO'}</div><h1>{currentNav.label}</h1><p>{({success:'Um aluno por vez. Cada etapa com dono e prova.',followupInfinite:'Uma conversa de cada vez. Nenhum lead esquecido.',training:'Aprender hoje. Vender melhor amanhã.',operationMap:'Veja cada passo e quem cuida dele.',metricas:'Quem trouxe, quem fechou e quanto ficou de pé.',forms:'Cada entrada com sua origem. Cada pessoa com seu contexto.',courses:'Do produto de entrada ao próximo passo da sua audiência.',appearance:'Ajuste o visual, a transparência e os sons do seu ambiente.',dashboard:'Uma visão clara do que acontece. E do que vem pela frente.',pipeline:'Acompanhe cada oportunidade, do primeiro contato ao próximo sim.',leads:'Pessoas, contexto e oportunidades. Tudo no lugar certo.',inbox:'Continue boas conversas e transforme interesse em negócio.',agenda:'Seu próximo encontro pode ser o próximo grande negócio.',tasks:'Pequenos próximos passos. Grandes resultados.',finance:'Entenda o que vendeu, o que recebeu e o que ficou.',compradores:'Quem já comprou de você, em qual produto e quanto já deixou.',automations:'Deixe o processo fluir. Foque nas pessoas.',integrations:'Traga seus canais para mais perto do seu comercial.',team:'Gente boa, trabalhando na mesma direção.',pagamentos:'Quem recebe o quê, quando, e o que já saiu.',iscas:'Qual post trouxe gente que compra.',lixeira:'O que saiu do quadro continua aqui, até você decidir.',admin:'Seu processo. Suas regras. Seu jeito de vender.',operations:'Cada operação no seu espaço. Só você tem a visão completa.',experiments:'Como cada pessoa está indo, e o que os testes A/B já mostraram.',funnels:'Entenda de onde veio cada lead e como conduzir o próximo passo.'})[page]}</p></div><div className="heading-actions">{acoesDaTela.map(a=><Button key={a.id} primary={a.primaria} onClick={a.onClick}>{a.icone} {a.rotulo}</Button>)}</div></div>}
      
      <FaixaDaCall call={callsAviso.proxima} agora={callsAviso.agora} onAbrir={abrirCard} onAgenda={()=>setPage('agenda')}/>
      {/* O convite para ligar o aviso no aparelho. Só no celular, e some
          depois de ligar ou de duas dispensas. Fica ANTES do conteúdo da
          tela de propósito: o interruptor existia em Aparência e sons desde
          sempre, e em 30/11 `push_subscriptions` tinha zero linhas. */}
      <FaixaDeNovaVersao nova={novaVersao}/>
      <ConviteDeAviso push={push}/>
      {verComo&&<div className="ver-como-faixa" role="status"><Eye size={15}/><span>Vendo como <strong>{verComo}</strong> — acesso, telas e dados são os desse papel. Sua permissão não mudou.</span><button onClick={()=>pedirVerComo('')}>voltar pra Admin <ArrowRight size={14}/></button></div>}
      {page==='dashboard'&&<OverviewFilters filters={filters} onChange={setFilters} onProject={setProject} state={state} actor={actor}/>}
      {page==='dashboard'&&<CallsDeHoje calls={callsAviso.calls} agora={callsAviso.agora} onAbrir={abrirCard} onAgenda={()=>setPage('agenda')}/>}
      {['pipeline','leads','finance'].includes(page)&&<FiltrosDeLista syncError={syncError} onChange={setFilters}/>}
      {/* Cada tela chega em seu próprio pedaço de código: a primeira carga
          deixou de trazer a Agenda, o Desempenho, as Métricas, o Growth e o
          Success de uma vez. Enquanto o pedaço vem, o esqueleto mostra o
          formato do que vai aparecer — não uma tela branca. */}
      <Suspense fallback={<><span className="barra-espera" aria-hidden="true"/><Esqueleto forma={FORMA_DA_TELA[page] ?? 'painel'}/></>}>
      {['success','followupInfinite','training','operationMap'].includes(page)&&<EngagementWorkspace page={page}/>}
      {page==='forms'&&<Formularios operacao={filters.project} abrirLead={id=>{setPage('pipeline');setSelected(id);}} notify={notify}/>}
      {page==='courses'&&<GrowthWorkspace page={page} actor={actor} projects={state.projects} activeProject={filters.project} demo={demo} notify={notify}/>}
      {page==='appearance'&&<ExperienceSettings experience={experience} light={light} onTheme={changeTheme} push={push}/>} {page==='operations'&&<Operations/>}{page==='experiments'&&<TestesEDesempenho/>}{page==='funnels'&&<Funnels/>}{page==='dashboard'&&<Dashboard/>}{page==='pipeline'&&<Pipeline/>}{page==='leads'&&<Leads/>}{page==='inbox'&&<Conversations/>}{page==='agenda'&&<Agenda/>}{page==='tasks'&&<Tasks/>}{page==='finance'&&<Finance/>}{page==='compradores'&&<Compradores projetos={state.projects} notify={notify} onPipeline={()=>void refresh()}/>}{page==='automations'&&<Automations/>}{page==='integrations'&&<Integrations/>}{page==='team'&&<Team/>}{page==='pagamentos'&&<Pagamentos notify={notify}/>}{page==='iscas'&&<Iscas state={state} project={filters.project} busy={busy} abrirLead={setSelected} salvar={(payload)=>mutate('isca.salvar',payload)}/>}{page==='metricas'&&<Metricas/>}{page==='admin'&&<Admin/>}{page==='lixeira'&&<Lixeira/>}
      </Suspense>
      <AcoesFlutuantes acoes={acoesDaTela}/>
      <footer className="footer"><span>AXO CRM</span><span>Feito para conectar pessoas e oportunidades.</span><span>Horário de Brasília · BRL</span></footer>
    </main></div><AvisosDeVenda fila={aviso.fila} fechar={aviso.fechar}/><AvisosDeCall fila={callsAviso.fila} fechar={callsAviso.fechar} onAbrir={abrirCard} onAgenda={()=>setPage('agenda')}/>{selected&&<LeadDrawer id={selected} onClose={()=>setSelected(null)}/>} {modal&&<ModalForm key={modal.kind+JSON.stringify(modal.data||{})}/>} {notice&&<div role="status" className={`toast ${notice.error?'error':''}`}>{notice.error?<Flag size={18}/>:<CheckCircle2 size={18}/>}<span>{notice.text}</span>{notice.desfazer&&<button className="text-btn toast-desfazer" onClick={()=>{notice.desfazer!();setNotice(null);}}><Undo2 size={14}/>Desfazer</button>}<button className="icon-btn" onClick={()=>setNotice(null)}><X size={15}/></button></div>}
  {experience.audio}</div></Ctx.Provider>;
}
function EngagementWorkspace({page}:{page:Page}){const{state,actor,filters,busy,demo,mutate,notify,refresh,setModal}=useCRM();const props={state,actor,project:filters.project,busy,demo,mutate,notify,refresh};return page==='success'?<SuccessWorkspace {...props}/>:page==='followupInfinite'?<FollowupPanel {...props} buy={f=>setModal({kind:'won',data:{followupId:f.id,project:f.project,gross:(state.deals.find(d=>d.id===f.dealId)?.value||0)/100,dealId:f.dealId||undefined}})}/>:page==='training'?<TrainingPanel {...props}/>:<OperationMapPanel {...props}/>;}
/**
 * A barra de filtros das listas (Pipeline, Leads, Financeiro).
 *
 * No desktop é a linha de sempre. No celular ela vira uma linha só — busca
 * fora, um botão "Filtros" com o contador e os chips do que está ligado —, e
 * os controles passam a morar na folha de baixo. São os MESMOS controles: o
 * JSX é escrito uma vez e usado nos dois lugares.
 */
function FiltrosDeLista({syncError,onChange}:{syncError:boolean;onChange:(f:Filters)=>void}){
 const{state,actor,filters,setProject,busy,refresh}=useCRM();
 const[extraFilters,setExtraFilters]=useState(false);
 const[folha,setFolha]=useState(false);
 const limpar=()=>onChange({funnel:'',period:'mes',project:actor.isOwner?'':filters.project,owner:'',source:'',sdr:'',closer:'',from:'',to:'',score:'',ordem:''});
 const nomeDe=(id:string)=>state.members.find(m=>m.id===id)?.name||'';
 const chips:Chip[]=[
  ...(filters.period&&filters.period!=='mes'?[{id:'periodo',texto:PERIODO_CURTO[filters.period]||'Período',limpar:()=>onChange({...filters,period:'mes',from:'',to:''})}]:[]),
  ...(filters.project?[{id:'project',texto:filters.project,limpar:()=>setProject('')}]:[]),
  ...(filters.owner?[{id:'owner',texto:`Resp.: ${nomeDe(filters.owner)}`,limpar:()=>onChange({...filters,owner:''})}]:[]),
  ...(filters.source?[{id:'source',texto:filters.source,limpar:()=>onChange({...filters,source:''})}]:[]),
  ...(filters.funnel?[{id:'funnel',texto:state.funnels.find(x=>x.id===filters.funnel)?.name||'Funil',limpar:()=>onChange({...filters,funnel:''})}]:[]),
  ...(filters.sdr?[{id:'sdr',texto:`SDR: ${nomeDe(filters.sdr)}`,limpar:()=>onChange({...filters,sdr:''})}]:[]),
  ...(filters.closer?[{id:'closer',texto:`Closer: ${nomeDe(filters.closer)}`,limpar:()=>onChange({...filters,closer:''})}]:[]),
  ...(filters.score?[{id:'score',texto:FAIXAS_FILTRO.find(x=>x.valor===filters.score)?.rotulo||'Score',limpar:()=>onChange({...filters,score:''})}]:[]),
  ...(filters.ordem?[{id:'ordem',texto:'Ordenado por score',limpar:()=>onChange({...filters,ordem:''})}]:[]),
 ];
 const principais=<>
  <DateRangePicker value={filters} onChange={period=>onChange({...filters,...period})}/>
  <div className="filter-group"><Folder size={18}/><Select label="Projeto" value={filters.project} onChange={setProject}>{actor.isOwner&&<option value="">Todas as operações</option>}{state.projects.map(p=><option key={p}>{p}</option>)}</Select></div>
  <div className="filter-group"><Users size={18}/><Select label="Responsável" value={filters.owner} onChange={v=>onChange({...filters,owner:v})}><option value="">Todos os responsáveis</option>{state.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select></div>
 </>;
 /* Cada filtro extra com seu rótulo: na folha do celular eles ficam um
    embaixo do outro, e caixas seguidas dizendo "Todos os canais", "Todos os
    funis" não contam o que filtram. */
 const extras=<>
  <div className="overview-filter"><span>Canal de contato</span><div className="overview-filter-input"><Select label="Canal de contato" value={filters.source} onChange={v=>onChange({...filters,source:v})}><option value="">Todos os canais</option>{channels.map(c=><option key={c}>{c}</option>)}</Select></div></div>
  <div className="overview-filter"><span>Funil de origem</span><div className="overview-filter-input"><Select label="Funil de origem" value={filters.funnel} onChange={v=>onChange({...filters,funnel:v})}><option value="">Todos os funis de origem</option>{state.funnels.map(f=><option key={f.id} value={f.id}>{f.name}{!filters.project?' · '+f.project:''}</option>)}</Select></div></div>
  <div className="overview-filter"><span>SDR</span><div className="overview-filter-input"><Select label="SDR" value={filters.sdr} onChange={v=>onChange({...filters,sdr:v})}><option value="">Todos os SDRs</option>{state.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select></div></div>
  <div className="overview-filter"><span>Closer</span><div className="overview-filter-input"><Select label="Closer" value={filters.closer} onChange={v=>onChange({...filters,closer:v})}><option value="">Todos os closers</option>{state.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select></div></div>
  <div className="overview-filter"><span>Lead score</span><div className="overview-filter-input"><Select label="Lead score" value={filters.score} onChange={v=>onChange({...filters,score:v})}><option value="">Todos os scores</option>{FAIXAS_FILTRO.map(f=><option key={f.valor} value={f.valor}>{f.rotulo}</option>)}</Select></div></div>
  <div className="overview-filter"><span>Ordenar por</span><div className="overview-filter-input"><Select label="Ordenar por" value={filters.ordem} onChange={v=>onChange({...filters,ordem:v})}><option value="">Ordem padrão</option><option value="score-desc">Maior score primeiro</option><option value="score-asc">Menor score primeiro</option></Select></div></div>
 </>;
 return <>
  <div className="filterbar so-desktop">{principais}
   <button className={`btn filter-button ${extraFilters?'selected':''}`} onClick={()=>setExtraFilters(!extraFilters)}><SlidersHorizontal size={15}/> Filtros{(filters.source||filters.sdr||filters.closer||filters.funnel||filters.score||filters.ordem)&&<i className="blue-dot"/>}</button>
   <div className="filter-spacer"/>
   <span className="sync-status"><i/>{busy?'Salvando…':syncError?'Reconectando…':'Sincronizado · 15s'}</span>
   <button className="icon-btn" title="Atualizar" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={14} className={busy?'spin':''}/></button>
  </div>
  {extraFilters&&<div className="extra-filters so-desktop">{extras}<button className="text-btn" onClick={limpar}>Limpar filtros</button></div>}
  <div className="filtros-linha so-celular">
   <BotaoFiltros quantos={chips.length} onAbrir={()=>setFolha(true)}/>
   <button className="icon-btn" aria-label="Atualizar" title="Atualizar" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={18} className={busy?'spin':''}/></button>
  </div>
  <div className="so-celular"><ChipsDeFiltro chips={chips}/></div>
  <FolhaDeFiltros titulo="Filtros" aberto={folha} onFechar={()=>setFolha(false)} onLimpar={limpar}>
   <div className="folha-campos">{principais}{extras}</div>
  </FolhaDeFiltros>
 </>;
}
function OverviewFilters({filters:f,onChange,onProject,state,actor}:{filters:Filters;onChange:(f:Filters)=>void;onProject:(p:string)=>void;state:State;actor:Actor}){
 const {escopo,setEscopo,quemVejo,setQuemVejo,allState}=useCRM();
 const [more,setMore]=useState(false);
 const [folha,setFolha]=useState(false);
 /* Quem tem número próprio: SDR, closer — e SÓCIO.
    O sócio ficava de fora porque "o dono não é SDR nem closer e o desempenho
    dele seria o da empresa inteira". Isso deixou de ser verdade quando a
    Divisão passou a valer: o desempenho dele é a FATIA dele da operação, que
    não é nem o número da empresa nem zero. E, sendo sócio, ele abre em si
    mesmo — é o próprio número que a pessoa procura primeiro. */
 const pessoasComFuncao=allState.members.filter(m=>m.active&&(funcaoDe(m)||percentDoSocio(m,allState.divisao)!=null));
 useEffect(()=>{
  if(escopo==='pessoa'&&actor.isOwner&&!quemVejo&&pessoasComFuncao.length){
   const eu=pessoasComFuncao.find(m=>m.id===actor.id);
   const primeiro=eu??pessoasComFuncao.find(m=>funcaoDe(m)==='Closer')??pessoasComFuncao[0];
   setQuemVejo(primeiro.id);
  }
 },[escopo,actor.isOwner,actor.id,quemVejo,pessoasComFuncao,setQuemVejo]);
 const reset=()=>onChange({funnel:'',period:'mes',project:actor.isOwner?'':f.project,owner:'',source:'',sdr:'',closer:'',from:'',to:'',score:'',ordem:''});
 const sdrs=state.members.filter(m=>m.role==='SDR'||state.deals.some(d=>d.sdrId===m.id)),closers=state.members.filter(m=>m.role==='Closer'||state.deals.some(d=>d.closerId===m.id));
 /* Em Meu desempenho os números já são de UMA pessoa: oferecer "Closers: todos
    os closers" para um closer é um filtro que só pode dar em lista vazia. O de
    quem está sendo visto fica de fora; o outro continua, porque cruzar o
    próprio resultado com um SDR específico é pergunta legítima. */
 const vendoAlguem=allState.members.find(m=>m.id===(actor.isOwner?quemVejo:actor.id));
 const vendoFuncao=escopo!=='pessoa'||!vendoAlguem?'':funcaoDe(vendoAlguem)||'';
 const nomeDe=(id:string)=>state.members.find(m=>m.id===id)?.name||'';
 /* Os filtros ligados, em texto curto. É o que o celular mostra como chip e o
    que o contador do botão "Filtros" conta: a pergunta que a tela tem de
    responder sem abrir nada é "por que estou vendo pouca coisa?". */
 const chips:Chip[]=[
  ...(f.period&&f.period!=='mes'?[{id:'periodo',texto:PERIODO_CURTO[f.period]||'Período',limpar:()=>onChange({...f,period:'mes',from:'',to:''})}]:[]),
  ...(f.project?[{id:'project',texto:f.project,limpar:()=>onProject('')}]:[]),
  ...(f.sdr?[{id:'sdr',texto:`SDR: ${nomeDe(f.sdr)}`,limpar:()=>onChange({...f,sdr:''})}]:[]),
  ...(f.closer?[{id:'closer',texto:`Closer: ${nomeDe(f.closer)}`,limpar:()=>onChange({...f,closer:''})}]:[]),
  ...(f.owner?[{id:'owner',texto:`Resp.: ${nomeDe(f.owner)}`,limpar:()=>onChange({...f,owner:''})}]:[]),
  ...(f.source?[{id:'source',texto:f.source,limpar:()=>onChange({...f,source:''})}]:[]),
  ...(f.funnel?[{id:'funnel',texto:state.funnels.find(x=>x.id===f.funnel)?.name||'Funil',limpar:()=>onChange({...f,funnel:''})}]:[]),
 ];
 /* A chave e os campos são escritos UMA vez e usados em dois lugares: a grade
    do desktop e a folha do celular. Dois blocos separados divergiriam no
    primeiro filtro novo — e é o mesmo filtro, não dois. */
 const chave=<div className="escopo-switch" role="group" aria-label="De quem são os números">
   <button className={escopo==='operacao'?'ativo':''} aria-pressed={escopo==='operacao'} onClick={()=>setEscopo('operacao')}>Operação</button>
   {/* "Meu desempenho" não cabe em meia tela de 390px e era cortado na borda:
       no celular ele é "Meu", com o nome inteiro no rótulo acessível. */}
   <button className={escopo==='pessoa'?'ativo':''} aria-pressed={escopo==='pessoa'} aria-label="Meu desempenho" onClick={()=>setEscopo('pessoa')}>
    <span className="so-desktop">Meu desempenho</span><span className="so-celular">Meu</span>
   </button>
  </div>;
 const campos=<>
  {/* A grade de filtros tem o MESMO número de caixas nos dois modos. Antes a
      caixa "Pessoa" nascia ao entrar em Meu desempenho e a de SDR (ou de
      Closer) desaparecia: a barra inteira mudava de altura e tudo o que estava
      embaixo pulava. Aqui a caixa continua no lugar, desligada, dizendo o que
      vale naquele modo. */}
  {actor.isOwner&&<div className="overview-filter"><span>Pessoa</span><div className="overview-filter-input">{escopo==='pessoa'
    ?<Select label="Pessoa" value={quemVejo} onChange={setQuemVejo}>{pessoasComFuncao.map(m=><option key={m.id} value={m.id}>{m.name} · {funcaoDe(m)}</option>)}</Select>
    :<Select label="Pessoa" value="" disabled onChange={()=>{}}><option value="">Operação inteira</option></Select>}</div></div>}
  <div className="overview-filter"><span>Período</span><DateRangePicker value={f} onChange={period=>onChange({...f,...period})}/></div>
  <div className="overview-filter"><span>Projetos</span><div className="overview-filter-input"><Select label="Projeto" value={f.project} onChange={onProject}>{actor.isOwner&&<option value="">Todos os projetos</option>}{state.projects.map(p=><option key={p}>{p}</option>)}</Select></div></div>
  <div className="overview-filter"><span>SDRs</span><div className="overview-filter-input">{vendoFuncao==='SDR'
    /* Vendo o número de UM SDR, filtrar por SDR só pode dar lista vazia: a
       caixa fica com o nome dele, desligada. */
    ?<Select label="SDR" value="" disabled onChange={()=>{}}><option value="">{vendoAlguem?.name||'SDR'}</option></Select>
    :<Select label="SDR" value={f.sdr} onChange={sdr=>onChange({...f,sdr})}><option value="">Todos os SDRs</option>{sdrs.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select>}</div></div>
  <div className="overview-filter"><span>Closers</span><div className="overview-filter-input">{vendoFuncao==='Closer'
    ?<Select label="Closer" value="" disabled onChange={()=>{}}><option value="">{vendoAlguem?.name||'Closer'}</option></Select>
    :<Select label="Closer" value={f.closer} onChange={closer=>onChange({...f,closer})}><option value="">Todos os closers</option>{closers.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select>}</div></div>
 </>;
 /* Os de "mais filtros" levam rótulo como os outros: na folha do celular eles
    ficam um embaixo do outro, e três caixas seguidas sem nome ("Todos os
    responsáveis", "Todos os canais", "Todos os funis") não dizem o que
    filtram. */
 const maisCampos=<>
  <div className="overview-filter"><span>Responsável</span><div className="overview-filter-input"><Select label="Responsável" value={f.owner} onChange={owner=>onChange({...f,owner})}><option value="">Todos os responsáveis</option>{state.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select></div></div>
  <div className="overview-filter"><span>Canal de contato</span><div className="overview-filter-input"><Select label="Canal de contato" value={f.source} onChange={source=>onChange({...f,source})}><option value="">Todos os canais</option>{channels.map(c=><option key={c}>{c}</option>)}</Select></div></div>
  <div className="overview-filter"><span>Funil de origem</span><div className="overview-filter-input"><Select label="Funil de origem" value={f.funnel} onChange={funnel=>onChange({...f,funnel})}><option value="">Todos os funis de origem</option>{state.funnels.map(fn=><option key={fn.id} value={fn.id}>{fn.name}</option>)}</Select></div></div>
 </>;

 return <section className="overview-filters" aria-label="Filtros da visão geral">
 <div className="overview-filter-grid so-desktop">
  {/* Troca a fonte dos números da Visão geral — é um recorte, como os outros
      filtros, e por isso mora na mesma linha deles. */}
  <div className="overview-filter"><span>Números de</span>{chave}</div>
  {campos}
  <div className="overview-filter-actions">
   <button className="text-btn" onClick={reset}><Filter size={15}/>Limpar filtros</button><button className={`text-btn ${more?'selected':''}`} aria-expanded={more} onClick={()=>setMore(!more)}><SlidersHorizontal size={14}/>Mais filtros{(f.owner||f.source||f.funnel)&&<i className="blue-dot"/>}</button></div>
 </div>

 {/* No celular a mesma barra é uma linha só: o recorte principal e o botão
     que abre o resto. */}
 <div className="filtros-linha so-celular">{chave}<BotaoFiltros quantos={chips.length} onAbrir={()=>setFolha(true)}/></div>
 <div className="so-celular"><ChipsDeFiltro chips={chips}/></div>

 {more&&<div className="overview-more so-desktop">{maisCampos}</div>}
 <FolhaDeFiltros titulo="Filtros da visão geral" aberto={folha} onFechar={()=>setFolha(false)} onLimpar={reset}>
  <div className="folha-campos">{campos}{maisCampos}</div>
 </FolhaDeFiltros>
 </section>;
}
function useFinancials(){const {state,filters,search}=useCRM();const within=(at:string)=>withinPeriod(at,filters);const ids=new Set(state.deals.filter(d=>{const c=contactOf(state,d);return(!filters.project||d.project===filters.project)&&(!filters.owner||d.ownerId===filters.owner)&&(!filters.source||d.source===filters.source)&&(!filters.funnel||d.funnelId===filters.funnel)&&(!filters.sdr||d.sdrId===filters.sdr)&&(!filters.closer||d.closerId===filters.closer)&&(!search||`${c.name} ${c.company}`.toLowerCase().includes(search.toLowerCase()));}).map(d=>d.id));const all=state.sales.filter(s=>ids.has(s.dealId)),sales=all.filter(s=>within(s.createdAt)),active=sales.filter(s=>s.status==='Ativa'),receipts=all.filter(s=>s.status==='Ativa').flatMap(s=>s.receipts.filter(r=>within(r.at)));return{byProject:projectFinancials(state.projects.filter(p=>!filters.project||p===filters.project),state.deals,all,within),sales,active,receipts,revenue:active.reduce((v,s)=>v+s.amount,0),received:receipts.reduce((v,r)=>v+r.gross,0),net:receipts.reduce((v,r)=>v+r.net,0),fees:receipts.reduce((v,r)=>v+r.fee,0),pending:active.reduce((v,s)=>v+s.amount-s.receipts.reduce((v,r)=>v+r.gross,0),0)};}
/**
 * Os números da Visão geral, vindos do servidor.
 *
 * O dinheiro sai da TABELA DE VENDAS, não dos cards do pipeline. O dashboard
 * somava `state.sales`, que só existe para card de lead: quando os 116 cards
 * que a importação tinha criado sozinha foram para a lixeira, a receita do mês
 * virou R$ 0,00 na tela enquanto a empresa tinha faturado oitenta e oito mil.
 *
 * `escopo` troca a fonte sem trocar a tela: a empresa inteira, ou só quem está
 * olhando.
 */
type VisaoGeral={escopo:string;de:string;ate:string;souDono:boolean;pessoa:{id:string;nome:string;funcao:string}|null;
  financeiro:{receitaCents:number;liquidoCents:number;entrouCents:number;aReceberCents:number;estimadoCents:number;taxasCents:number;fatiaDeSocio:number|null;parcelasPagas:number;vendas:number;ticketCents:number;porProjeto:{name:string;revenue:number;net:number}[];porPlataforma:{name:string;entrou:number;liquido:number;vendas:number}[];serie:{label:string;vendasCents:number;recebidoCents:number}[]};
  funil:{leads:number;conversa:number;marcando:number;agendada:number;feita:number;followup:number;won:number;lost:number;emAndamento:number;callsAgendadas:number;callsFeitas:number};
  semFuncao:boolean;
  comissao:{percent:number|null;valorCents:number|null}|null;
  pessoas?:{id:string;nome:string;funcao:string}[]};

function useVisaoGeral(escopo:string,memberId:string){
  const {filters}=useCRM();
  const [dados,setDados]=useState<VisaoGeral|null>(null),[carregando,setCarregando]=useState(true),[atualizando,setAtualizando]=useState(false);
  const {from,to}=periodRange(filters);
  const chave=`${escopo}|${memberId||''}|${from||''}|${to||''}`;
  useEffect(()=>{
    let vivo=true;
    /* O que já foi visto aparece na hora. A resposta leva mais de um segundo
       (o dashboard lê o documento inteiro), e trocar de "Operação" para "Meu
       desempenho" não mudava nada na tela nesse tempo — o botão acendia e os
       números ficavam os mesmos, com cara de travado. Agora o ida e volta
       entre as duas abas é instantâneo, e a primeira busca avisa que está
       acontecendo. */
    /* Sem pessoa escolhida, "Meu desempenho" não tem o que buscar — e o
       seletor preenche quem é no render seguinte. Buscar aqui gastava uma
       requisição de um segundo cujo resultado era descartado: a troca de aba
       fazia DUAS chamadas, e a primeira sempre voltava vazia. */
    if(escopo==='pessoa'&&!memberId){setAtualizando(false);return;}
    const guardado=CACHE_VISAO.get(chave);
    if(guardado){setDados(guardado);setCarregando(false);}
    setAtualizando(true);
    const q=new URLSearchParams({escopo});
    if(from)q.set('de',from); if(to)q.set('ate',to);
    if(memberId)q.set('memberId',memberId);
    void fetch(`/api/dashboard?${q}`,{credentials:'same-origin'})
      .then(r=>r.ok?r.json() as Promise<VisaoGeral>:null)
      .then(j=>{if(!vivo)return;if(j)CACHE_VISAO.set(chave,j);setDados(j);setCarregando(false);setAtualizando(false);})
      .catch(()=>{if(vivo){setCarregando(false);setAtualizando(false);}});
    return()=>{vivo=false;};
  },[chave,escopo,memberId,from,to]);
  return {dados,carregando,atualizando};
}
/* Vive no módulo, e não no componente: a Visão geral é desmontada quando a
   pessoa troca de tela, e sem isso voltar para ela pagaria o segundo de
   espera de novo. Esvazia sozinho ao recarregar a página. */
const CACHE_VISAO=new Map<string,VisaoGeral>();

function Dashboard(){
  const {state,filtered,actor,filters,escopo,quemVejo,setPage,setModal,openDeal,mutate,demo}=useCRM();
  const {dados,atualizando}=useVisaoGeral(escopo,quemVejo);
  const fin=dados?.financeiro;
  const responses=useMemo(()=>responseMetrics(state.messages,new Set(filtered.map(d=>d.id))),[state.messages,filtered]);const won=filtered.filter(d=>d.stage==='won'),lost=filtered.filter(d=>d.stage==='lost');const canFinance=actor.finance||actor.isOwner;
  // A série do gráfico vem junto com o resto: mesmo período, mesma fonte.
  const chart=(fin?.serie??[]).map((p)=>({date:p.label,vendas:p.vendasCents/100,recebido:p.recebidoCents/100}));
  const tasks=state.tasks.filter(t=>!t.done&&(!t.dealId||filtered.some(d=>d.id===t.dealId))).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,4);
  const nextMeetings=state.meetings.filter(m=>m.status==='Agendada'&&new Date(m.start).getTime()>Date.now()&&filtered.some(d=>d.id===m.dealId)).sort((a,b)=>a.start.localeCompare(b.start)).slice(0,3);
  
  /* Em Operação o número é da empresa e todo mundo vê: a permissão de
     financeiro deixou de esconder o cartão, porque cartão vazio com "acesso
     necessário" não informa nada e ocupava a primeira linha da tela. */
  /* O aviso de "sem função" era uma CAIXA que aparecia e desaparecia no topo
     da tela ao trocar de aba — e empurrava todo o resto para baixo. Agora ele
     é o rodapé dos próprios cartões, que existem nos dois modos: o valor vira
     "—" e a explicação fica na linha de baixo, sem nenhum elemento novo na
     página. */
  const semFuncao=!!dados?.semFuncao;
  const SEM_FUNCAO='Seu cadastro não tem função de SDR nem de closer. Escolha uma pessoa no filtro, ou volte para Operação.';
  const valor=(v:string)=>semFuncao?'—':v;
  return <>
  <div className={`metrics-grid overview-summary${atualizando?' atualizando':''}`} aria-busy={atualizando} aria-label="Síntese da operação">
    {/* UM número manda nesta tela: o faturamento depois das taxas, que é o
        bolo que a equipe reparte. Tinha também "Entrou no período" e "A
        receber", separando o que já caiu do que ainda vai cair — informação
        verdadeira, mas que não é a pergunta desta tela e empurrava a conta
        para o lado de quem olha, e não da operação. Quem quiser o caixa tem o
        Financeiro.

        A conta, igual nas três plataformas: o que a oferta vendeu, menos a
        taxa da plataforma. Fora dela ficam o ágio do parcelamento da TMB e o
        juro do parcelamento da Cakto — dinheiro que o cliente paga, que a
        plataforma fica, e que nunca entra aqui. */}
    <MoneyTrend label={fin?.fatiaDeSocio!=null?'Faturamento · sua parte':'Faturamento'}
      value={valor(money(fin?.liquidoCents??0))} icon={Wallet} accent="green"
      sub={semFuncao?SEM_FUNCAO:fin?.fatiaDeSocio!=null
        ? `${fin.fatiaDeSocio.toLocaleString('pt-BR')}% do que a equipe reparte`
        : `${fin?.vendas??0} ${fin?.vendas===1?'venda aprovada':'vendas aprovadas'} no período`}/>
    <MoneyTrend label="Ticket médio" value={valor(money(fin?.ticketCents??0))} icon={CreditCard}
      sub="Faturamento dividido pelas vendas"/>
    <MoneyTrend label="Taxa de conversão" value={valor(won.length+lost.length?`${(won.length/(won.length+lost.length)*100).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})}%`:'—')} icon={Target} accent="purple" sub={`${(dados?.funil?.leads??filtered.length).toLocaleString('pt-BR')} leads no período · ${won.length+lost.length?`${won.length} de ${won.length+lost.length} encerrados`:'nenhum encerrado'}`}/>
  
    </div>
  <div className="overview-pies">
   {/* Por PLATAFORMA, e não por operação. TMB e Cakto vendem a mesma
       mentoria, então o corte por operação desenhava uma fatia só — os dois
       donuts da tela mostravam o mesmo círculo azul, e a Cakto, que estava
       dentro do número, não aparecia em lugar nenhum. */}
   <Panel title="Por plataforma" subtitle="Faturamento depois das taxas, por onde a venda passou." className="project-chart" action={<span className="chart-unit">BRL</span>}><ProjectDonut data={(fin?.porPlataforma??[]).map((p,i:number)=>({name:p.name,value:p.liquido,color:colors[i%colors.length]}))} label="depois das taxas"/><div className="panel-bottom"><span>{(fin?.porPlataforma??[]).map(p=>`${p.name}: ${p.vendas} ${p.vendas===1?'venda':'vendas'}`).join(' · ')||'Sem vendas no período'}</span><strong className="green">{money(fin?.liquidoCents??0)}</strong></div></Panel>
   <Panel title="Líquido por operação" subtitle="Seu ticket menos as taxas, inclusive parcela a vencer." className="project-chart" action={<span className="chart-unit">BRL</span>}><ProjectDonut data={(fin?.porProjeto??[]).map((p,i:number)=>({name:p.name,value:p.net,color:colors[i%colors.length]}))} label="líquido vendido"/><div className="panel-bottom"><span>{/* Mesmo erro do cartão: bruto menos líquido NÃO é taxa — traz junto a
      parte dos sócios. */}
      Taxa da plataforma: {money(fin?.taxasCents??0)}</span><strong className="green">{money(fin?.liquidoCents??0)}</strong></div></Panel>
  </div>
    <div className="dashboard-middle"><Panel title="O ritmo das suas vendas" subtitle="Vendas fechadas e caixa líquido no período." action={<span className="chart-period">{rotuloPeriodo(filters)}</span>}><div className="chart-heading"><strong>{money(fin?.receitaCents??0)}</strong><div className="chart-key"><span><i/> Vendas</span><span><i/> Caixa líquido</span></div></div><div className="area-chart"><GraficoRitmo dados={canFinance?chart:[]} money={money}/></div></Panel>
    <Panel title="Seu funil, agora" subtitle="Cada etapa conta uma parte da história." action={<button className="icon-btn" aria-label="Abrir pipeline" onClick={()=>setPage('pipeline')}><ArrowUpRight size={18}/></button>}><div className="funnel">{STAGES.map(s=>{const ds=filtered.filter(d=>d.stage===s.id);return <button key={s.id} onClick={()=>setPage('pipeline')} className="funnel-row"><div><span><i style={{background:s.color}}/>{s.short}</span><b>{ds.length}<small>{filtered.length?Math.round(ds.length/filtered.length*100):0}%</small></b></div><div className="funnel-track"><i style={{width:`${filtered.length?ds.length/filtered.length*100:0}%`,background:s.color}}/></div></button>;})}</div><div className="panel-bottom">{filtered.filter(d=>!['won','lost'].includes(d.stage)).length} oportunidades em andamento <ArrowRight size={14}/></div></Panel></div>
    <AcquisitionInsights deals={filtered} funnels={state.funnels} manage={()=>setPage('funnels')}/><div className="overview-meetings"><Panel title="Próximos encontros" subtitle="Prepare-se para boas conversas." action={<button className="icon-btn" aria-label="Ver agenda" onClick={()=>setPage('agenda')}><ArrowUpRight size={17}/></button>}><div className="meeting-preview">{nextMeetings.length?nextMeetings.map(m=>{const d=state.deals.find(d=>d.id===m.dealId);return <button key={m.id} onClick={()=>d&&openDeal(d.id)}><div className="meeting-date"><b>{new Date(m.start).toLocaleDateString('pt-BR',{day:'2-digit',timeZone:'America/Sao_Paulo'})}</b><span>{new Date(m.start).toLocaleDateString('pt-BR',{month:'short',timeZone:'America/Sao_Paulo'}).replace('.','')}</span></div><div><strong>{d?contactOf(state,d).name:m.title}</strong><span>{m.title}</span><small><Clock size={11}/>{new Date(m.start).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'})} · {m.duration} min</small></div><Video size={15}/></button>;}):<div className="compact-empty">Sua agenda está livre.<br/>Que tal marcar a próxima conversa?</div>}</div><button className="panel-bottom link" onClick={()=>setModal({kind:'meeting'})}><Plus size={14}/> Agendar uma call <ArrowRight size={14}/></button></Panel></div>
    <FollowupOverview rows={state.followups.filter(f=>(!filters.owner||f.ownerId===filters.owner)&&withinPeriod(f.createdAt,filters))} open={()=>setPage('followupInfinite')}/>
    <Panel className="response-panel" title="Ritmo do atendimento" subtitle={demo?'Métricas demonstrativas das conversas de exemplo.':'Respostas registradas nas conversas dos leads filtrados.'} action={<Badge color="blue">{demo?'Demonstração':'Conversas'}</Badge>}><div className="response-body"><div><strong>{responses.rate===null?'—':`${responses.rate}%`}</strong><small>taxa de resposta</small></div><div><p><b>{responses.answered} de {responses.total} conversas</b> com uma resposta após o primeiro contato. Notas internas e rascunhos não entram no cálculo.</p><div className="response-bar"><i style={{width:`${responses.rate||0}%`}}/></div><small>Primeira resposta · mediana: {responses.medianMinutes===null?'sem dados':`${Math.round(responses.medianMinutes)} min`}</small></div></div></Panel>
    <div className="dashboard-final"><Panel title="Próximas ações" subtitle="O que precisa da sua atenção." action={<button className="text-btn" onClick={()=>setPage('tasks')}>Ver todas <ArrowRight size={14}/></button>}><div className="task-preview">{tasks.map(t=><div key={t.id}><button className="task-check" disabled={t.ownerId!==actor.id} title={t.ownerId!==actor.id?'Somente o responsável pode concluir':undefined} aria-label={`Concluir ${t.title}`} onClick={()=>void mutate('task.toggle',{id:t.id,done:true})}><Check size={12}/></button><span><b>{t.title}</b><small>{state.deals.find(d=>d.id===t.dealId)?contactOf(state,state.deals.find(d=>d.id===t.dealId)!).name:'Tarefa interna'}</small></span><Badge color={new Date(t.due).getTime()<Date.now()?'red':'gray'}>{stamp(t.due)}</Badge><Avatar name={state.members.find(m=>m.id===t.ownerId)?.name||'?'} size="tiny"/></div>)}{tasks.length===0&&<div className="compact-empty">Tudo em dia. Seu próximo passo pode começar aqui.</div>}</div></Panel><div className="insight-card"><div className="insight-icon"><Sparkles size={21}/></div><span>ESPAÇO PARA CRESCER</span><h3>Boas relações.<br/>Grandes resultados.</h3><p>{filtered.filter(d=>d.stage==='followup').length} leads aguardam um follow-up. Uma conversa pode fazer a diferença.</p><button onClick={()=>setPage('pipeline')}>Olhar meu pipeline <ArrowUpRight size={16}/></button><div className="orbit orbit-one"/><div className="orbit orbit-two"/></div></div>
  </>;
}
function SearchBox({placeholder='Buscar por nome, empresa ou contato…'}:{placeholder?:string}){const{search,setSearch}=useCRM();return <div className="search-box"><Search size={16}/><input id="global-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={placeholder}/><kbd>⌘ K</kbd></div>;}
// Estado da liberação de acesso da mentoria, por e-mail do comprador.
//
// Uma chamada por abertura do pipeline, e não por card: a rota devolve a
// tabela inteira (algumas dezenas de linhas) e NÃO lê o documento do CRM.
// Pedir card a card, ou mandar a lista de e-mails a cada render, era leitura
// de D1 que não se paga.
type SeloLiberacao={estado:string;quando:string;erro:string|null;passoEm:string|null};
function useLiberacoes(){
  const [mapa,setMapa]=useState<Record<string,SeloLiberacao>>({});
  useEffect(()=>{let vivo=true;
    fetch('/api/liberacoes').then(r=>r.ok?r.json() as Promise<{liberacoes?:Record<string,SeloLiberacao>}>:null)
      .then(d=>{if(vivo&&d?.liberacoes)setMapa(d.liberacoes);}).catch(()=>{/* o card só fica sem o selo */});
    return()=>{vivo=false;};},[]);
  return mapa;
}
/** HH:MM no fuso de Brasília. O card não tem espaço para a data inteira. */
const horaCurta=(iso:string|null)=>{
  if(!iso)return'';
  const t=Date.parse(iso);
  return Number.isFinite(t)?new Date(t).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}):'';
};
const ACESSO_OK=['liberado','ja_tinha_acesso','repetido'];
function SeloDeAcesso({lib}:{lib:SeloLiberacao}){
  const ok=ACESSO_OK.includes(lib.estado);
  const rotuloFalha=lib.estado==='manual'?'liberar na mão':lib.estado==='desistiu'?'falhou':lib.estado==='teste'?'teste':'pendente';
  return <>
    {ok
      ? <span className="tag cool" title={`Acesso enviado automaticamente: mentoria, LTA e RatoAds${lib.erro?` (${lib.erro})`:''}`}><Mail size={10}/> Acesso enviado {horaCurta(lib.quando)}</span>
      : <span className="tag warm" title={lib.erro??'liberação de acesso pendente'}><Mail size={10}/> Acesso {rotuloFalha}</span>}
    {lib.passoEm&&<span className="tag cool" title="Roteiro pós-compra enviado para o aluno"><CheckCheck size={10}/> Passo a passo {horaCurta(lib.passoEm)}</span>}
  </>;
}

function Pipeline(){
  const {state,filtered,filters,setModal,openDeal,move,mandarPraLixeira,busy,setPage,mutate,notify,confirmar}=useCRM();
  /* O relógio só bate enquanto existe um no-show desfazível na tela: é o
     contador do "Desfazer (9:58)", e ele é inútil quando não há o que
     desfazer. */
  const temNoShowRecente=filtered.some(d=>!!d.noShow);
  const relogio=useRelogioDoNoShow(temNoShowRecente);
  /* O contador de contato anda de minuto em minuto, e so enquanto houver card
     na coluna No-show: fora dela nao ha o que contar. */
  const relogioMinuto=useRelogioDeMinuto(filtered.some(d=>d.stage==='noShow'));
  /* Marcar no-show PERGUNTA antes: o botão fica ao lado de "Registrar
     resultado" no card, e ele move o lead de coluna, solta o horário do closer
     e dispara um push para o SDR. O desfazer existe para o dedo que erra, mas
     um aviso já entregue não volta. */
  const marcarNoShow=async(d:Deal)=>{
    const nome=contactOf(state,d).name;
    if(!await confirmar({titulo:`${nome} não apareceu na call?`,texto:'O lead volta para Marcando call, o horário do closer fica livre e o SDR recebe um aviso para remarcar. Dá para desfazer por 10 minutos.',acao:'Marcar no-show'}))return;
    const r=await mutate('call.noshow',{dealId:d.id});
    if(r)notify(`No-show de ${nome} registrado. O SDR foi avisado.`);
  };
  const desfazerNoShow=async(d:Deal)=>{
    const r=await mutate('call.noshow.desfazer',{dealId:d.id});
    if(r)notify(`No-show desfeito: a call de ${contactOf(state,d).name} voltou a valer.`);
  };
  const liberacoes=useLiberacoes();
  const board=useRef<HTMLDivElement>(null);
  const {dragging,over,begin,preventClickAfterDrag}=usePipelineDrag(board,busy,(id,stage)=>{const d=state.deals.find(d=>d.id===id);if(d)move(d,stage);});
  const dragged=state.deals.find(d=>d.id===dragging?.id);
  const notes=(filters.project?state.projectDetails[filters.project]?.stageNotes:undefined)||DEFAULT_STAGES;
  return <><div className="content-toolbar"><div className="view-switch"><button className="active"><Columns3 size={15}/> Kanban</button></div><span className="toolbar-meta">{filtered.length} oportunidades <i/> {money(filtered.filter(d=>!['won','lost'].includes(d.stage)).reduce((v,d)=>v+d.value,0))} em aberto</span><SearchBox placeholder="Buscar oportunidade…"/></div>
   <div className="kanban" ref={board}>{COLUNAS_PIPELINE.map(id=>STAGES.find(s=>s.id===id)!).map(stage=>{const ds=filtered.filter(d=>colunaDe(d.stage)===stage.id);return <section data-pipeline-stage={stage.id} key={stage.id} className={`kanban-column ${over===stage.id?'drag-over':''}`}>
    <div className="column-top"><div><i style={{background:stage.color}}/><h3 title={notes[stage.id]?.description}>{stage.name}</h3><span>{ds.length}</span></div><button className="icon-btn" aria-label={`Adicionar lead em ${stage.name}`} onClick={()=>setModal({kind:'lead',data:{targetStage:stage.id}})}><Plus size={15}/></button></div>
    <p className="stage-description">{notes[stage.id]?.description}</p><div className="column-total">{money(ds.reduce((n,d)=>n+d.value,0))}<span>valor total</span></div><div className="column-line" style={{background:stage.color}}/>
    <div className="column-cards">{ds.map(d=>{const c=contactOf(state,d),owner=state.members.find(m=>m.id===d.ownerId),task=state.tasks.filter(t=>t.dealId===d.id&&!t.done).sort((a,b)=>a.due.localeCompare(b.due))[0],late=task&&new Date(task.due).getTime()<Date.now();const sdr=state.members.find(m=>m.id===d.sdrId),closer=state.members.find(m=>m.id===d.closerId);
    // Quem manda na cor é quem responde pelo momento do lead: no fim do funil
    // é o closer; antes dele, o SDR que marcou; sem nenhum dos dois, o dono.
    const donoDaVez=(['won','lost','callDone'].includes(d.stage)&&closer)||sdr||closer||owner;
    const cor=donoDaVez?corDoMembro(donoDaVez.id,state.members):'';
    // Casa pelo e-mail normalizado, que é a chave com que a liberação grava.
    const lib=c.email?liberacoes[c.email.trim().toLowerCase()]:undefined;
    const callDoCard=callParaNoShow(d,state.meetings);
    return <article className={`lead-card ${dragging?.id===d.id?'dragging':''} ${cor?'com-dono':''}`} key={d.id} style={cor?{'--dono-cor':cor} as React.CSSProperties:undefined} onPointerDown={e=>begin(e,d.id)} onClickCapture={preventClickAfterDrag} onDragStart={e=>e.preventDefault()}>
     <button className="lead-card-main" aria-label={`Abrir lead ${c.name}`} onClick={()=>openDeal(d.id)}><div className="card-head"><Avatar name={c.name} index={state.contacts.indexOf(c)} size="small"/><span><strong>{c.name}</strong><small>{d.temperature&&<i className={`temp temp-${d.temperature}`} title={`Lead ${d.temperature}`}>{d.temperature==='quente'?<Flame size={11}/>:d.temperature==='aquecido'?<CloudSun size={11}/>:<Snowflake size={11}/>}</i>}{c.company||d.product||'Novo contato'}</small></span></div><div className="card-tag-row"><SeloScore prequal={d.prequal} pesos={state.scorePesos}/>{d.stage==='followup'&&d.followupAt&&<span className="tag fup"><RefreshCw size={10}/>FUP {new Date(d.followupAt).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'})}</span>}{vendaPendente(d,state.sales)&&<SeloDoValor deal={d}/>}{lib&&<SeloDeAcesso lib={lib}/>}<EtiquetaNoShow deal={d} timeZone={state.settings.timezone}/>{d.tags.slice(0,2).map(t=><span className={`tag ${t==='Alta intenção'?'warm':t==='Qualificado'?'cool':''}`} key={t}>{t==='Alta intenção'&&<Zap size={10}/>} {t}</span>)}</div><strong className="card-value">{money(d.value)}</strong><span className="card-project">{d.project}</span><span className="card-origin"><Target size={10}/>{state.funnels.find(f=>f.id===d.funnelId)?.name||'Origem não informada'}</span>{d.lossReason&&d.stage==='lost'&&<span className="loss-note"><Flag size={11}/>{d.lossReason}</span>}{task&&<span className={`card-task ${late?'late':''}`}><Clock size={12}/>{late?'Atrasado · ':''}{task.title}</span>}<div className="card-foot"><span className={`channel channel-${d.source.toLowerCase()}`}><ChannelIcon channel={d.source}/>{d.source}</span>{sdr||closer?<span className="card-donos">{sdr&&<i className="dono" style={{'--c':corDoMembro(sdr.id,state.members)} as React.CSSProperties} title={`SDR: ${sdr.name}`}>SDR {sdr.name.split(' ')[0]}</i>}{closer&&<i className="dono" style={{'--c':corDoMembro(closer.id,state.members)} as React.CSSProperties} title={`Closer: ${closer.name}`}>Closer {closer.name.split(' ')[0]}</i>}</span>:<Avatar name={owner?.name||'?'} size="tiny" index={state.members.indexOf(owner!)}/>}</div></button>
     {/* Irmão do botão do card, e não filho: botão dentro de botão é HTML
         inválido, e era por isso que o clique nos pontinhos abria a ficha. */}
     <MenuDoCard deal={d} nome={c.name}
       onAbrir={()=>openDeal(d.id)}
       onAgendar={()=>setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.ownerId}})}
       onMover={etapa=>move(d,etapa)}
       onNoShow={callDoCard?()=>void marcarNoShow(d):undefined}
       onRemarcar={d.stage==='noShow'?()=>setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.closerId||d.ownerId}}):undefined}
       onExcluir={()=>void mandarPraLixeira(d)}/>
     {d.stage==='callDone'&&<button className="card-resultado" onClick={()=>setModal({kind:'resultado',data:{dealId:d.id}})}><ClipboardCheck size={13}/>Registrar resultado</button>}{callDoCard&&<BotaoNoShow call={callDoCard} agora={relogio} busy={busy} onMarcar={()=>void marcarNoShow(d)}/>}{d.stage==='noShow'&&<ContadorDeContato deal={d} mensagens={state.messages} agora={relogioMinuto} timeZone={state.settings.timezone}/>}<AcoesPosNoShow deal={d} agora={relogio} busy={busy} onRemarcar={()=>setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.closerId||d.ownerId}})} onDesfazer={()=>void desfazerNoShow(d)}/><div className="card-move"><button className="icon-btn card-lixeira" aria-label={`Mandar ${c.name} para a lixeira`} title="Mandar para a lixeira" disabled={busy} onClick={()=>void mandarPraLixeira(d)}><Trash2 size={15}/></button><button data-drag-handle className="pipeline-drag-handle" aria-label={`Arrastar ${c.name}`} title="Arraste para outra coluna. Use Mover para com o teclado." disabled={busy}><GripVertical size={17}/></button><label>Mover para<select aria-label={`Mover ${c.name} para etapa`} value={d.stage} onChange={e=>move(d,e.target.value as Stage)} disabled={busy}>{STAGES.map(s=><option key={s.id} value={s.id}>{s.short}</option>)}</select></label></div>
    </article>;})}<button className="add-card" onClick={()=>setModal({kind:'lead',data:{targetStage:stage.id}})}><Plus size={15}/> Adicionar lead</button></div></section>;})}</div>
    {dragging&&dragged&&<div className="drag-preview" style={{left:Math.min(dragging.x+16,window.innerWidth-235),top:Math.min(dragging.y+12,window.innerHeight-90)}}><GripVertical size={18}/><div><b>{contactOf(state,dragged).name}</b><small>{over?`Soltar em ${stageName(over)}`:'Escolha uma etapa'}</small></div></div>}
    <p className="interaction-hint"><GripVertical size={13}/> Arraste o card ou use “Mover para”. No celular, arraste pelo ícone de pontos.</p></>;
}

function Leads(){const{state,allState,filtered,openDeal,setModal,actor,refresh,notify}=useCRM();const[stage,setStage]=useState('');const rows=filtered.filter(d=>!stage||d.stage===stage);
 // Lançar venda na mão é do dono e dos closers: o servidor repete a regra.
 const meuMembro=state.members.find(m=>m.id===actor.id);
 const podeLancar=actor.isOwner||(!!meuMembro&&funcaoDe(meuMembro)==='Closer');
 return <Panel title="Todos os leads" subtitle={`${rows.length} oportunidades encontradas`} action={<div className="inline-actions"><BotaoVendaManual state={allState} closers={closersDaOperacao(allState)} podeLancar={podeLancar} onPronto={()=>void refresh()} notify={notify}/><SearchBox/><Select label="Etapa" value={stage} onChange={setStage}><option value="">Todas as etapas</option>{STAGES.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>}><div className="table-scroll"><table><thead><tr><th>Lead / empresa</th><th>Origem / canal</th><th>Etapa</th><th>Projeto</th><th>Valor</th><th>Responsável</th><th>Última interação</th><th/></tr></thead><tbody>{rows.map(d=>{const c=contactOf(state,d);return <tr key={d.id} onClick={()=>openDeal(d.id)}><td><div className="person-cell"><Avatar name={c.name} size="small" index={state.contacts.indexOf(c)}/><div><b>{c.name}</b><small>{c.company||c.email}</small></div></div></td><td><span className="inline"><ChannelIcon channel={d.source}/>{d.source}</span><small>{state.funnels.find(f=>f.id===d.funnelId)?.name}</small></td><td><StageBadge stage={d.stage}/></td><td>{d.project}</td><td className="number">{money(d.value)}</td><td>{state.members.find(m=>m.id===d.ownerId)?.name}</td><td>{stamp(d.updatedAt)}</td><td><button className="icon-btn" aria-label={`Abrir ${c.name}`}><ChevronRight size={16}/></button></td></tr>;})}</tbody></table></div>{rows.length===0&&<Empty title="Seu próximo lead começa aqui" text="Cadastre uma oportunidade ou ajuste os filtros para encontrar seus contatos." action={<Button primary onClick={()=>setModal({kind:'lead'})}><Plus size={16}/> Novo lead</Button>}/>}</Panel>;}
function Conversations(){const{state,demo,mutate,openDeal,setPage,busy,notify,refresh}=useCRM();const[channel,setChannel]=useState(''),[query,setQuery]=useState(''),[selected,setSelected]=useState(''),[text,setText]=useState(''),[note,setNote]=useState(false);
 // Duas origens na mesma caixa: a DM que ainda não é lead (state.dms) e a
 // conversa de quem já virou lead (state.messages). O id começa com "dm:" para
 // os dois nunca se confundirem.
 const dmsAbertas=(state.dms||[]).filter(x=>!x.dealId);
 const nomeDaDm=(x:NonNullable<State['dms']>[number])=>x.instagram?`@${x.instagram.replace(/^@/,'')}`:x.nome||`Contato ${x.channel} · ${x.externalContactId.slice(-6)}`;
 const itens=[
  ...dmsAbertas.map(x=>({id:`dm:${x.id}`,nome:nomeDaDm(x),canal:x.channel,quando:x.ultimaEm,ultima:x.mensagens.at(-1)?.text||'',dm:x,deal:null as Deal|null})),
  // Só entra lead que tem conversa. Venda importada da Cakto/TMB vira lead sem
  // nenhuma mensagem, e listar os 114 aqui enterrava as DMs que precisam de
  // resposta debaixo de "Iniciar acompanhamento".
  ...state.deals.filter(d=>state.messages.some(m=>m.dealId===d.id)).map(d=>({id:d.id,nome:contactOf(state,d).name,canal:d.source,quando:state.messages.filter(m=>m.dealId===d.id).at(-1)!.at,ultima:state.messages.filter(m=>m.dealId===d.id).at(-1)!.text,dm:null,deal:d})),
 ].sort((a,b)=>String(b.quando).localeCompare(String(a.quando)));
 const list=itens.filter(i=>(!channel||i.canal===channel)&&i.nome.toLowerCase().includes(query.toLowerCase()));
 const atual=list.find(i=>i.id===selected)||list[0];
 const dm=atual?.dm||null;
 const d=atual?.deal||null,c=d?contactOf(state,d):null;
 const messages=dm?dm.mensagens.map(m=>({...m,dealId:''})):state.messages.filter(m=>m.dealId===atual?.id);const bottom=useRef<HTMLDivElement>(null);useEffect(()=>{bottom.current?.scrollIntoView({block:'nearest'});},[selected,messages.length]);/* Instagram tem caminho próprio: a mensagem sai pela Graph e só depois entra
   na conversa. Rascunho e nota continuam no comando de sempre. */
  const [janela,setJanela]=useState<{aviso?:string;pronta?:boolean;falta?:string;janela?:{aberta:boolean}}|null>(null);
  useEffect(()=>{let vivo=true;setJanela(null);
    if(!d||d.source!=='Instagram')return;
    fetch(`/api/instagram/enviar?dealId=${encodeURIComponent(d.id)}`,{cache:'no-store'})
      .then(r=>r.json()).then(j=>{if(vivo)setJanela(j as {aviso?:string;pronta?:boolean;falta?:string;janela?:{aberta:boolean}})}).catch(()=>{});
    return()=>{vivo=false};},[d?.id,d?.source,messages.length]);
  const podeEnviarDm=!!janela?.pronta&&janela?.janela?.aberta===true&&!note;
  async function send(){if(!d)return;
    if(d.source==='Instagram'&&podeEnviarDm){
      const r=await fetch('/api/instagram/enviar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dealId:d.id,texto:text})});
      const j=await r.json() as {error?:string};
      if(!r.ok){notify(j.error||'Não foi possível enviar.',true);return;}
      setText('');await refresh();return;}
    const result=await mutate('message.send',{dealId:d.id,text,note,draft:!demo&&!note});if(result)setText('');}return <div className="inbox-layout"><aside className="inbox-sidebar"><div className="inbox-heading"><h3>Caixa de entrada <span>{list.length}</span></h3><div className="search-box"><Search size={15}/><input placeholder="Buscar conversa…" value={query} onChange={e=>setQuery(e.target.value)}/></div><Select label="Canal" value={channel} onChange={setChannel}><option value="">Todos os canais</option>{channels.map(c=><option key={c}>{c}</option>)}</Select></div><div className="inbox-list">{list.map((i,n)=><button key={i.id} className={atual?.id===i.id?'active':''} onClick={()=>setSelected(i.id)}><Avatar name={i.nome} index={n}/><span><strong>{i.nome}</strong><small>{i.ultima}</small><i><ChannelIcon channel={i.canal} size={11}/>{i.canal}{i.dm&&' · não cadastrado'}</i></span><time>{stamp(i.quando)}</time></button>)}{!list.length&&<Empty text="Nenhuma conversa por aqui ainda."/>}</div></aside><section className="chat-panel">{dm?<><div className="chat-header"><Avatar name={atual!.nome}/><div><h3>{atual!.nome}</h3><span><ChannelIcon channel={dm.channel} size={12}/> {dm.channel} <i/> conversa ainda não cadastrada</span></div><Button small primary disabled={busy} onClick={()=>void mutate('dm.cadastrarLead',{dmId:dm.id}).then(r=>{if(r)notify('Lead cadastrado a partir da conversa.');})}><Plus size={14}/>Cadastrar lead</Button></div>
     <div className="chat-messages"><div className="chat-date">Caixa de entrada · {dm.channel}</div>{messages.map(m=><div key={m.id} className={`message ${m.direction==='out'?'out':m.direction==='note'?'note':''}`}><p>{m.text}</p><span>{new Date(m.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'})}</span></div>)}<div ref={bottom}/></div>
     <div className="composer"><div><small>Esta conversa ainda não é um lead. Cadastre para responder, anotar e levar ao pipeline.</small></div></div></>:d&&c?<><div className="chat-header"><Avatar name={c.name}/><div><h3>{c.name}</h3><span><ChannelIcon channel={d.source} size={12}/> {d.source} <i/> {demo?'Conversa de demonstração':'Conta não conectada'}</span></div><StageBadge stage={d.stage}/><button className="icon-btn" aria-label="Abrir ficha" onClick={()=>openDeal(d.id)}><ArrowUpRight size={19}/></button></div><div className="chat-messages"><div className="chat-date">Histórico de relacionamento</div>{messages.map(m=><div key={m.id} className={`message ${m.direction==='out'?'out':m.direction==='note'?'note':''}`}><p>{m.text}</p><span>{m.status==='draft'?'Rascunho · não enviado':m.status==='demo'?'Demonstração':m.status==='note'?'Nota interna':''} {new Date(m.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'})}{m.direction==='out'&&<CheckCheck size={12}/>}</span></div>)}{!messages.length&&<Empty title="O contexto faz a diferença" text="Adicione uma nota interna ou prepare um rascunho para este lead."/>}<div ref={bottom}/></div><div className="composer"><div className="composer-tabs"><button className={!note?'active':''} onClick={()=>setNote(false)}><MessageCircle size={13}/>{demo?'Mensagem de teste':podeEnviarDm?'Responder no Instagram':'Rascunho'}</button><button className={note?'active':''} onClick={()=>setNote(true)}><FileText size={13}/>Nota interna</button><button onClick={()=>setText(`Olá, ${c.name.split(' ')[0]}! Tudo bem? Podemos marcar uma conversa para entender melhor seus objetivos?`)}><Zap size={13}/>Resposta rápida</button></div>{d?.source==='Instagram'&&janela&&!note&&<div className={`tiny ${janela.janela?.aberta?'muted':'form-error'}`} style={{padding:'6px 12px'}}>{janela.pronta?janela.aviso:`Instagram ainda não conectado: ${janela.falta}. Dá para salvar rascunho.`}</div>}<textarea value={text} onChange={e=>setText(e.target.value)} placeholder={note?'Uma anotação visível para sua equipe…':podeEnviarDm?'Sua resposta vai direto para a DM…':'Escreva sua mensagem…'} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();void send();}}}/><div><small>{demo?'As mensagens de teste ficam apenas neste ambiente.':'Conecte uma conta oficial para enviar e receber mensagens.'}</small><Button primary disabled={!text.trim()||busy} onClick={()=>void send()}>{note?'Salvar nota':demo?'Enviar teste':'Salvar rascunho'}<Send size={14}/></Button></div></div></>:<Empty title="Selecione uma conversa" text="Seu histórico aparecerá aqui."/>}</section><aside className="chat-context"><h4>CONTEXTO DO LEAD</h4>{dm&&<><Avatar name={atual!.nome} size="large"/><h3>{atual!.nome}</h3><p>Conversa recebida no {dm.channel}</p><dl><dt>Operação</dt><dd>{dm.project}</dd><dt>Instagram</dt><dd>{dm.instagram?`@${dm.instagram.replace(/^@/,'')}`:'Não informado'}</dd><dt>Telefone</dt><dd>{dm.phone||'Não informado'}</dd><dt>Mensagens</dt><dd>{dm.mensagens.length}</dd><dt>Última</dt><dd>{stamp(dm.ultimaEm,true)}</dd></dl><Button primary disabled={busy} onClick={()=>void mutate('dm.cadastrarLead',{dmId:dm.id}).then(r=>{if(r)notify('Lead cadastrado a partir da conversa.');})}><Plus size={14}/>Cadastrar lead</Button></>}{!dm&&d&&c&&<><Avatar name={c.name} size="large"/><h3>{c.name}</h3><p>{c.company}</p><StageBadge stage={d.stage}/><dl><dt>Oportunidade</dt><dd>{money(d.value)}</dd><dt>Projeto</dt><dd>{d.project}</dd><dt>Responsável</dt><dd>{state.members.find(m=>m.id===d.ownerId)?.name}</dd><dt>Telefone</dt><dd>{c.phone||'Não informado'}</dd><dt>Produto de interesse</dt><dd>{d.product||'Não informado'}</dd></dl><Button onClick={()=>openDeal(d.id)}>Ver ficha completa <ArrowUpRight size={14}/></Button></>}<button className="integration-link" onClick={()=>setPage('integrations')}><Link2 size={15}/>Gerenciar integrações</button></aside></div>;}
/**
 * As janelas que a pessoa atende toda semana. É daqui que sai a lista de
 * horários que o SDR vê na hora de marcar.
 */
function MinhaDisponibilidade({memberId}:{memberId?:string}){
 const{state,actor,mutate,busy,notify}=useCRM();
 const[quem,setQuem]=useState(memberId||actor.id);
 const podeOutros=actor.isOwner||['Administrador','Gestor'].includes(actor.role);
 // Quando a Agenda já diz de quem é a janela, o seletor sai de cena: ele só
 // confundiria, porque a tela inteira já está no contexto daquela pessoa.
 const alvo=memberId||(podeOutros?quem:actor.id);
 const janelas=(state.disponibilidade||[]).filter(j=>j.memberId===alvo).sort((a,b)=>a.dia-b.dia||a.inicio.localeCompare(b.inicio));
 const[dia,setDia]=useState('2'),[inicio,setInicio]=useState('09:00'),[fim,setFim]=useState('12:00');
 const salvar=async()=>{const r=await mutate('disponibilidade.save',{memberId:alvo,dia:Number(dia),inicio,fim});if(r)notify('Horário cadastrado.');};
 return <Panel title={memberId&&memberId!==actor.id?`Horários que ${state.members.find(m=>m.id===memberId)?.name||'esta pessoa'} atende`:'Horários que eu atendo'} subtitle="O SDR só consegue marcar call dentro destas janelas." action={podeOutros&&!memberId?<Select label="Pessoa" value={quem} onChange={setQuem}>{state.members.filter(m=>m.active).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</Select>:undefined}>
  <div className="disponibilidade-lista">{janelas.map(j=><span className="janela" key={j.id}><b>{DIAS[j.dia]}</b>{j.inicio} às {j.fim}<button className="icon-btn" aria-label={`Remover ${DIAS[j.dia]} ${j.inicio}`} disabled={busy} onClick={()=>void mutate('disponibilidade.remover',{id:j.id})}><X size={13}/></button></span>)}
   {!janelas.length&&<p className="tiny muted">Nenhuma janela cadastrada. Sem isso, quem marca a call precisa digitar a data na mão.</p>}</div>
  <div className="disponibilidade-form">
   <Select label="Dia da semana" value={dia} onChange={setDia}>{DIAS.map((d,i)=><option key={d} value={String(i)}>{d}</option>)}</Select>
   <label className="tiny">Das<input type="time" value={inicio} onChange={e=>setInicio(e.target.value)}/></label>
   <label className="tiny">às<input type="time" value={fim} onChange={e=>setFim(e.target.value)}/></label>
   <Button small primary disabled={busy} onClick={()=>void salvar()}><Plus size={14}/>Adicionar janela</Button>
  </div>
 </Panel>;
}
/* AGENDA
 *
 * Três telas, uma por papel, porque a pergunta de cada um é diferente:
 *  - SDR: "em qual horário de qual closer eu encaixo este lead?"
 *  - closer: "o que marcaram pra mim, e quais horários eu atendo?"
 *  - gestão: as duas coisas, para qualquer closer.
 *
 * O SDR nunca digita data. Ele escolhe um horário que está livre de verdade:
 * dentro de uma janela cadastrada, sem colidir com outra call e no futuro. As
 * três regras são conferidas de novo no servidor (`meeting.save`) — aqui elas
 * existem para o horário impossível nem aparecer.
 */
/* Série por pessoa: azul-luz primeiro, depois a escala de prata. Precisa de
   matiz suficiente para distinguir seis linhas, sem sair da identidade. */
const CORES_CLOSER=['#7fa6ff','#c9ced6','#8fb8c9','#aeb3bb','#e6bd7e','#7fd3ab'];
const horaBR=(iso:string)=>new Date(iso).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});
const diaBR=(data:string)=>{const d=new Date(data+'T12:00:00-03:00');return{semana:d.toLocaleDateString('pt-BR',{weekday:'short',timeZone:'America/Sao_Paulo'}).replace('.',''),numero:d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'})};};
const closersDaOperacao=(state:State)=>state.members.filter(m=>m.active&&funcaoDe(m)==='Closer').sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));

/**
 * Em que pé está o dinheiro de um card em WIN.
 *
 * Era um selo só, "Venda a registrar", e ele dizia a mesma coisa no primeiro
 * minuto e no décimo dia. Agora a frase acompanha o relógio do provisório: o
 * closer declarou o valor na call, a plataforma ainda não confirmou, e passada
 * uma semana isso deixa de ser espera e passa a ser pergunta.
 *
 * `vendaPendente` continua sendo quem decide se o selo aparece — ele é o que
 * funciona na tela de quem NÃO vê dinheiro, porque a lista de vendas chega
 * vazia para essas pessoas (`visibleState`).
 */
function SeloDoValor({deal}:{deal:Deal}){
 const estado=estadoDoValor({declaradoCents:deal.valorDeclarado,declaradoEm:deal.valorDeclaradoEm,vendaCents:0});
 if(estado.tipo==='nao-confirmada')return <span className="tag nao-confirmada" title={`Declarado na call há ${estado.dias} dias e nenhuma venda chegou. Lance a venda na mão ou confira o fechamento.`}><AlertTriangle size={10}/>Venda não confirmada</span>;
 if(estado.tipo==='aguardando')return <span className="tag pendente" title="Valor declarado na call. Aguardando a venda da TMB ou da Cakto se vincular a este lead."><Wallet size={10}/>Aguardando plataforma</span>;
 return <span className="tag pendente"><Wallet size={10}/>Venda a registrar</span>;
}

/* LEAD SCORE
 *
 * O selo responde "vale a pena ligar agora?" em um número. A cor é a leitura
 * rápida; o número é a comparação. Lead sem nenhuma resposta não ganha selo:
 * não perguntamos ainda, e isso é diferente de ter perguntado e ser ruim.
 */
const FAIXAS_FILTRO=[
 {valor:'quente',rotulo:'Quente · 81 a 100'},{valor:'bom',rotulo:'Bom · 66 a 80'},
 {valor:'atencao',rotulo:'Atenção · 51 a 65'},{valor:'morno',rotulo:'Morno · 36 a 50'},
 {valor:'frio',rotulo:'Frio · 21 a 35'},{valor:'muito-frio',rotulo:'Muito frio · 0 a 20'},
 {valor:'incompleto',rotulo:'Pré-qualificação incompleta'},{valor:'sem',rotulo:'Sem pré-qualificação'},
];
const LIMITES:Record<string,[number,number]>={quente:[81,100],bom:[66,80],atencao:[51,65],morno:[36,50],frio:[21,35],'muito-frio':[0,20]};

function passaNoScore(d:Deal,faixa:string,pesos?:PesosScore){
 if(!faixa)return true;
 const s=calcularScore(d.prequal,pesos);
 if(faixa==='sem')return !s;
 if(faixa==='incompleto')return !!s&&!s.completo;
 if(!s)return false;
 const [min,max]=LIMITES[faixa]||[0,100];
 return s.valor>=min&&s.valor<=max;
}

function SeloScore({prequal,pesos,tamanho='normal'}:{prequal?:Prequal;pesos?:PesosScore;tamanho?:'normal'|'grande'}){
 const s=calcularScore(prequal,pesos);
 if(!s)return null;
 const f=faixaDoScore(s.valor);
 const titulo=s.completo?`${f.nome} · pré-qualificação completa`:`Pré-qualificação incompleta: ${s.respondidas} de ${s.total} respostas`;
 return <span className={`score-selo ${tamanho==='grande'?'grande':''} ${s.completo?'':'incompleto'}`} style={{background:f.cor,color:f.texto}} title={titulo}>
  <b>{s.valor}</b>{!s.completo&&<i>incompleto</i>}
 </span>;
}

/** As cinco perguntas, o campo de anotação e o selo que muda enquanto responde. */
function BlocoPrequalificacao({valor,pesos,onChange}:{valor?:Prequal;pesos?:PesosScore;onChange:(p:Prequal)=>void}){
 const atual=valor||{};
 const mudar=(campo:string,escolha:string)=>{const proximo={...atual,[campo]:escolha};if(!escolha)delete (proximo as Record<string,unknown>)[campo];onChange(proximo);};
 return <div className="prequal full">
  <div className="prequal-topo"><div><span className="eyebrow">PRÉ-QUALIFICAÇÃO</span><p>Cinco perguntas fechadas. O score é calculado sozinho.</p></div><SeloScore prequal={atual} pesos={pesos} tamanho="grande"/></div>
  <div className="prequal-grid">{PERGUNTAS.map(q=><label className="form-field" key={q.id}>
   <span>{q.titulo}</span>
   <div className="select-wrap"><select aria-label={q.titulo} value={(atual as Record<string,string|undefined>)[q.id]||''} onChange={e=>mudar(q.id,e.target.value)}>
    <option value="">Sem resposta</option>
    {q.opcoes.map(o=><option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
   </select><ChevronDown size={14}/></div>
  </label>)}</div>
  <label className="form-field full"><span>Anotações da pré-qualificação</span><textarea value={atual.notas||''} onChange={e=>onChange({...atual,notas:e.target.value})} placeholder="O que ele falou que não cabe nas opções acima…"/></label>
 </div>;
}

/** Os pesos do score. Precisam somar 100 — o botão só liga quando somam. */
/* A data em que a operação passou a contar.
   O comando `reset.metricas` já existia e já era só do dono, mas só se chegava
   nele por `scripts/reset-metricas.mjs` — ou seja, pelo PC de quem tem o
   repositório. Aqui ele vira tela: a data é o que Métricas, Desempenho, o
   ranking e o resumo das 22h usam como piso.
   NADA É APAGADO. Lead, call e venda antigos continuam no banco, no histórico
   do lead e no Financeiro; o que muda é de onde a contagem começa. Por isso o
   botão de voltar atrás fica do lado: é um campo só no documento. */
function MetricasDesde(){
 const{state,mutate,busy,notify,actor}=useCRM();
 const fuso=state.settings.timezone||'America/Sao_Paulo';
 const atual=resetDe(state);
 const[quando,setQuando]=useState(()=>atual?isoParaLocal(atual.em,fuso):'');
 if(!actor.isOwner)return null;
 const salvar=async()=>{
  if(!quando)return notify('Escolha a data e a hora.');
  const em=localParaIso(quando,fuso);
  if(Date.parse(em)>Date.now()+86400000&&!confirm('Essa data está no futuro: a partir dela o painel fica zerado até lá chegar. Confirma?'))return;
  /* Listas vazias de propósito: mover a data NÃO arquiva nada de novo, e o
     comando junta com o que já estava arquivado em vez de substituir. */
  const r=await mutate('reset.metricas',{em,cards:[],calls:[],tasks:[],followups:[]});
  if(r)notify('Métricas passam a contar a partir de '+new Date(em).toLocaleString('pt-BR',{timeZone:fuso,dateStyle:'short',timeStyle:'short'})+'.');
 };
 const desfazer=async()=>{
  if(!confirm('Isso devolve a contagem inteira, desde o começo, e traz de volta o que o reset tirou da tela. Confirma?'))return;
  const r=await mutate('reset.desfazer',{});
  if(r){setQuando('');notify('Contagem devolvida ao início.');}
 };
 return <Panel title="Métricas a partir de" subtitle="O painel, o ranking e o resumo das 22h contam só o que aconteceu depois desta data.">
  <div className="settings-export">
   <p>{atual
     ?<>Contando desde <b>{new Date(atual.em).toLocaleString('pt-BR',{timeZone:fuso,dateStyle:'long',timeStyle:'short'})}</b>{atual.por?<> · definido por {atual.por}</>:null}.</>
     :<>Sem corte: o painel conta <b>desde o primeiro registro</b>.</>}</p>
   <p><small>Nada é apagado. Lead, call e venda de antes continuam no banco, no histórico do lead e no Financeiro — dinheiro que entrou segue contado no mês dele. O corte vale pela <b>data de criação do lead</b>: lead aberto antes da data não volta para a contagem nem se fechar depois.</small></p>
   <label className="form-field">
    <span>Começar a contar em</span>
    <input type="datetime-local" value={quando} onChange={e=>setQuando(e.target.value)} disabled={busy}/>
    <small>Horário de {fuso==='America/Sao_Paulo'?'Brasília':fuso}.</small>
   </label>
   <div className="pesos-rodape">
    <Button onClick={salvar} disabled={busy||!quando}>Salvar data</Button>
    {atual&&<Button small onClick={desfazer} disabled={busy}>Voltar a contar desde o início</Button>}
   </div>
  </div>
 </Panel>;
}

function PesosDoScore(){
 const{state,mutate,busy,notify,actor}=useCRM();
 const[pesos,setPesos]=useState<PesosScore>(()=>pesosDe(state.scorePesos));
 const soma=PERGUNTAS.reduce((v,q)=>v+(Number(pesos[q.id])||0),0);
 const salvar=async()=>{const r=await mutate('score.pesos',{pesos});if(r)notify('Pesos do score atualizados.');};
 if(!actor.isOwner)return null;
 return <Panel title="Pesos do lead score" subtitle="Quanto cada pergunta da pré-qualificação vale no total de 100.">
  <div className="pesos-grid">{PERGUNTAS.map(q=><label className="form-field" key={q.id}>
   <span>{q.titulo}</span>
   <input type="number" min={0} max={100} value={pesos[q.id]} onChange={e=>setPesos({...pesos,[q.id]:Number(e.target.value)})}/>
   <small>{q.opcoes.map(o=>`${o.rotulo} ${Math.round((Number(pesos[q.id])||0)*o.fator)}`).join(' · ')}</small>
  </label>)}</div>
  <div className="pesos-rodape">
   <span className={soma===100?'ok':'erro'}>Soma: {soma} de 100</span>
   <div className="inline-actions"><Button small onClick={()=>setPesos(PESOS_PADRAO)}>Voltar ao padrão</Button><Button small primary disabled={busy||!pesosValidos(pesos)} onClick={()=>void salvar()}>Salvar pesos</Button></div>
  </div>
  <div className="note-box">Mudar o peso muda o score de todo mundo na hora: o número é calculado a partir das respostas, não guardado no lead. Respostas continuam as mesmas.</div>
 </Panel>;
}

/** O título é sempre o mesmo, então ninguém digita: sai do nome do lead. */
function tituloDaCall(state:State,dealId:string){
 const d=state.deals.find(x=>x.id===dealId);
 return `Call AdsBorba · ${d?contactOf(state,d).name:'lead'}`;
}

/**
 * A agenda do closer dentro do modal.
 *
 * Mesma regra da tela Agenda — Brasília, sem passado, sem conflito —, só que
 * compacta: os próximos dias que têm horário, cada um com seus horários.
 */
/**
 * Os horários livres do closer, dentro do modal de agendar.
 *
 * Lê a MESMA fonte da Agenda (`/api/agenda`), e não mais as janelas antigas do
 * documento: o closer marca a disponibilidade na grade, e o que ele marcou é o
 * que o SDR vê aqui — inclusive fora de 09–18, que era o limite que o modal
 * tinha herdado do expediente do workspace.
 *
 * Mostra uma semana por vez, com setas para trocar. Era uma faixa de catorze
 * dias com rolagem lateral, e a primeira coluna aparecia cortada pela metade.
 */
type AgendaLivre={janelasPorDia:Record<string,Record<string,{inicio:string;fim:string}[]>>;
 ocupacao:{ownerId:string;start:string;duration:number}[];
 /* Os closers vêm na mesma resposta: é o que a visão somada precisa para
    dizer QUEM está livre em cada horário. */
 closers:{id:string;nome:string}[]};

function MiniAgenda({closerId,closerNome,valor,onEscolher,onEscolherCloser}:{closerId:string;closerNome:string;valor:string;onEscolher:(iso:string)=>void;
 /** Escolher o closer DAQUI, a partir do horário. Sem isto o modal só sabe
  *  responder "escolha o closer primeiro". */
 onEscolherCloser?:(id:string)=>void}){
 const[semana,setSemana]=useState(0);
 const[dados,setDados]=useState<AgendaLivre|null>(null);
 const[carregando,setCarregando]=useState(false);
 const[erro,setErro]=useState('');
 const[diaAberto,setDiaAberto]=useState('');
 const hoje=new Date(Date.now()-3*3_600_000).toISOString().slice(0,10);
 const soma=(d:string,n:number)=>new Date(Date.parse(`${d}T12:00:00Z`)+n*86_400_000).toISOString().slice(0,10);
 const de=soma(hoje,semana*7),ate=soma(de,6);
 useEffect(()=>{
  /* SEM CLOSER ESCOLHIDO A PERGUNTA MUDA, e passa a ter resposta: em vez de
     "escolha o closer primeiro", a busca vem SEM `closerId` e traz todo mundo
     — é a mesma resposta que a Agenda usa para a visão somada. */
  if(!closerId&&!onEscolherCloser){setDados(null);return;}
  let vivo=true;setCarregando(true);setErro('');
  void fetch(`/api/agenda?de=${de}&ate=${ate}${closerId?`&closerId=${encodeURIComponent(closerId)}`:''}`,{credentials:'same-origin'})
   .then(async r=>{const j=await r.json() as AgendaLivre&{error?:string};if(!r.ok)throw new Error(j.error||'não carregou');return j;})
   .then(j=>{if(vivo){setDados(j);setCarregando(false);}})
   .catch(e=>{if(vivo){setErro((e as Error).message);setCarregando(false);}});
  return()=>{vivo=false;};
 },[closerId,de,ate,onEscolherCloser]);

 const dias=Array.from({length:7},(_,i)=>soma(de,i));
 /* Os horários que cabem: passo de meia hora dentro do que o closer abriu,
    sem encostar em call já marcada e sem oferecer o que já passou. */
 /* A MESMA FUNÇÃO DAS PÍLULAS DA AGENDA, e não uma conta parecida.
    Esta aqui andava de MEIA em meia hora a partir do início da faixa, e a da
    Agenda de hora em hora: o mesmo closer oferecia 04:00, 04:30, 05:00, 05:30,
    06:00 no modal do pipeline e 04:00, 05:00, 06:00 na tela da Agenda. Dois
    números para a mesma pergunta é o que faz o SDR desconfiar dos dois. */
 const livresDoDia=(dia:string)=>horariosQueCabem({
  data:dia,
  porMembro:[{memberId:closerId,janelas:dados?.janelasPorDia?.[dia]?.[closerId]??[]}],
  ocupacao:dados?.ocupacao??[],
  duracao:DURACAO_CALL,instante,agora:Date.now(),folgaMinutos:0,
 });
 const porDia=dias.map(dia=>({dia,livres:livresDoDia(dia)}));
 const comHorario=porDia.filter(x=>x.livres.length);
 const escolhido=diaAberto&&porDia.some(x=>x.dia===diaAberto)?diaAberto:(comHorario[0]?.dia??dias[0]);

 /* SEM CLOSER: a mesma lista somada da Agenda, dentro do modal. Escolher o
    horário escolhe a pessoa junto — o `select` de cima é preenchido pelo
    clique, e não o contrário. Era aqui que o modal parava, dizendo "escolha o
    closer para ver os horários livres dele" a quem ainda não sabe de quem é. */
 if(!closerId){
  if(!onEscolherCloser)return <div className="note-box full">Escolha o closer para ver os horários livres dele.</div>;
  const todos=horariosDeTodos({
   dias,closers:dados?.closers??[],janelasPorDia:dados?.janelasPorDia??{},
   ocupacao:dados?.ocupacao??[],duracao:DURACAO_CALL,instante,agora:Date.now(),
  });
  return <div className="mini-agenda full">
   <div className="mini-agenda-topo">
    <span className="eyebrow">HORÁRIOS LIVRES DE TODOS · BRASÍLIA</span>
    <div className="mini-agenda-nav">
     <button type="button" className="icon-btn" aria-label="Semana anterior" disabled={semana===0} onClick={()=>setSemana(x=>Math.max(0,x-1))}><ChevronLeft size={16}/></button>
     <span>{diaBR(de).numero} a {diaBR(ate).numero}</span>
     <button type="button" className="icon-btn" aria-label="Semana seguinte" onClick={()=>setSemana(x=>x+1)}><ChevronRight size={16}/></button>
    </div>
   </div>
   {erro&&<p className="form-help">{erro}</p>}
   {carregando&&!dados?<p className="form-help">buscando horários…</p>
    :<TodosJuntos todos={todos} hoje={hoje} onMarcar={(id,iso)=>{onEscolherCloser(id);onEscolher(iso);}}/>}
  </div>;
 }
 return <div className="mini-agenda full">
  <div className="mini-agenda-topo">
   <span className="eyebrow">HORÁRIOS LIVRES · BRASÍLIA</span>
   <div className="mini-agenda-nav">
    <button type="button" className="icon-btn" aria-label="Semana anterior" disabled={semana===0} onClick={()=>setSemana(x=>Math.max(0,x-1))}><ChevronLeft size={16}/></button>
    <span>{diaBR(de).numero} a {diaBR(ate).numero}</span>
    <button type="button" className="icon-btn" aria-label="Semana seguinte" onClick={()=>setSemana(x=>x+1)}><ChevronRight size={16}/></button>
   </div>
  </div>
  {erro&&<p className="form-help">{erro}</p>}
  {/* Enquanto os horários não chegam, o formato deles — e não a palavra
      "buscando" sobre sete colunas de traços. */}
  {carregando&&!dados&&<div className="mini-agenda-dias" aria-busy="true" aria-label="Carregando os horários">
   {Array.from({length:7},(_,i)=><div className="mini-agenda-dia esq" key={i}>
    <div className="mini-agenda-cabeca"><span className="esq-linha"/></div>
    <div className="mini-agenda-slots">{Array.from({length:3},(_,j)=><span className="esq-linha esq-slot" key={j}/>)}</div>
   </div>)}
  </div>}
  {/* COM O NOME DE QUEM: "nenhum horário aberto" não diz de quem é a agenda,
      e o SDR com quatro closers não sabe para quem pedir. */}
  {dados&&!comHorario.length&&<p className="form-help">{closerNome||'Este closer'} não liberou horários nesta semana. Use a seta para ver a próxima, ou peça para abrir horário na Agenda.</p>}
  {/* No PC, os sete dias inteiros, um do lado do outro. */}
  <div className="mini-agenda-dias">{porDia.map(({dia,livres})=>{const d=diaBR(dia);return <div className="mini-agenda-dia" key={dia}>
   <div className="mini-agenda-cabeca"><b>{d.semana}</b><span>{d.numero}</span></div>
   <div className="mini-agenda-slots">
    {livres.map(h=><button type="button" key={h.inicioISO} className={`slot ${valor===h.inicioISO?'escolhido':''}`} onClick={()=>onEscolher(h.inicioISO)}>{h.hora}</button>)}
    {!livres.length&&<span className="mini-agenda-vazio">—</span>}
   </div>
  </div>;})}</div>
  {/* No celular, uma tira de dias e os horários do dia escolhido embaixo. */}
  <div className="mini-agenda-tira" role="tablist" aria-label="Dia">{porDia.map(({dia,livres})=>{const d=diaBR(dia);return <button type="button" key={dia} role="tab"
   aria-selected={dia===escolhido} className={`mini-agenda-chip${dia===escolhido?' ativo':''}${livres.length?'':' vazio'}`}
   onClick={()=>setDiaAberto(dia)}><b>{d.semana}</b><span>{d.numero}</span>{!!livres.length&&<i aria-hidden="true"/>}</button>;})}</div>
  <div className="mini-agenda-slots-dia">
   {(porDia.find(x=>x.dia===escolhido)?.livres??[]).map(h=>
    <button type="button" key={h.inicioISO} className={`slot ${valor===h.inicioISO?'escolhido':''}`} onClick={()=>onEscolher(h.inicioISO)}>{h.hora}</button>)}
   {!(porDia.find(x=>x.dia===escolhido)?.livres??[]).length&&<span className="mini-agenda-vazio">Sem horário neste dia.</span>}
  </div>
 </div>;
}

/**
 * A lixeira.
 *
 * Remover um lead some com ele do quadro, das buscas, das métricas e do
 * rodízio — mas o card continua inteiro aqui, com a etapa em que estava, até
 * alguém restaurar ou o dono apagar de vez. Apagar é o único caminho sem volta
 * do CRM, então ele pede confirmação escrita e só aparece para o dono.
 */
function Lixeira(){
 const{state,actor,mutate,busy,notify,openDeal,confirmar}=useCRM();
 const itens=[...(state.lixeira||[])].sort((a,b)=>(b.deletedAt||'').localeCompare(a.deletedAt||''));
 const quem=(id?:string)=>state.members.find(m=>m.id===id)?.name||'alguém';
 const restaurar=async(d:Deal)=>{const r=await mutate('lead.restaurar',{dealId:d.id});if(r)notify(`${contactOf(state,d).name} voltou para ${stageName(d.stageAntes||'conversation')}.`);};
 const apagar=async(d:Deal)=>{
  const nome=contactOf(state,d).name;
  if(!await confirmar({titulo:`Apagar ${nome} de vez?`,texto:'Some o lead, as tarefas, as calls e o histórico dele. Esta não dá para desfazer.',acao:'Apagar de vez',perigo:true}))return;
  const r=await mutate('lead.apagar',{dealId:d.id});if(r)notify(`${nome} foi apagado definitivamente.`);
 };
 return <><div className="agenda-summary"><span><Trash2 size={14}/>{itens.length} {itens.length===1?'lead removido':'leads removidos'}</span><span><ShieldCheck size={14}/>Fora das métricas e do rodízio</span></div>
  <Panel title="Leads na lixeira" subtitle="Restaurar devolve o lead para a mesma etapa em que ele estava.">
   {itens.map(d=><div className="lixo-row" key={d.id}>
    <button className="cell-link" onClick={()=>openDeal(d.id)}>{contactOf(state,d).name}<small>estava em {stageName(d.stageAntes||'conversation')} · removido por {quem(d.deletedBy)} em {stamp(d.deletedAt||'',true)}</small></button>
    <Badge color="gray">{d.project}</Badge>
    <div className="inline-actions">
     <Button small disabled={busy} onClick={()=>void restaurar(d)}><Undo2 size={14}/>Restaurar</Button>
     {actor.isOwner&&<button className="text-btn muted" disabled={busy} onClick={()=>void apagar(d)}><Trash2 size={13}/>Apagar de vez</button>}
    </div>
   </div>)}
   {!itens.length&&<Empty title="Lixeira vazia" text="Leads removidos do quadro aparecem aqui e podem voltar."/>}
   {!actor.isOwner&&!!itens.length&&<div className="note-box">Apagar definitivamente é só do proprietário.</div>}
  </Panel>
 </>;
}

/**
 * A Agenda é o calendário. As visões antigas (lista de marcação e lista do
 * closer) saíram: a mesma grade serve os três papéis, e o que muda é o que é
 * clicável — o closer edita os horários dele, o SDR clica num horário livre
 * para marcar, e o dono vê todo mundo com uma cor por closer.
 */
function Agenda(){
 const{state,setModal,openDeal,notify,revision,mutate}=useCRM();
 /* Os leads que esta pessoa pode marcar. O estado já vem filtrado pelo papel,
    então aqui é só tirar os que estão na lixeira e os que já fecharam. */
 const leads=useMemo(()=>state.deals
   .filter(d=>!d.deletedAt&&!['won','lost'].includes(d.stage))
   .map(d=>{const c=contactOf(state,d);return{id:d.id,nome:c.name,contato:c.phone||c.email||c.instagram||d.source};})
   .sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')),[state]);
 /* Quando o SDR cadastra um lead de dentro da confirmação, o cartão precisa
    voltar com ele escolhido. O callback fica guardado até o lead nascer. */
 const aoNascerLead=useRef<((dealId:string)=>void)|null>(null);
 const antesDeCadastrar=useRef<Set<string>>(new Set());
 useEffect(()=>{
   if(!aoNascerLead.current)return;
   const novo=state.deals.find(d=>!antesDeCadastrar.current.has(d.id));
   if(!novo)return;
   const avisar=aoNascerLead.current;
   aoNascerLead.current=null;
   avisar(novo.id);
 },[state.deals]);
 return <AgendaCalendario
   onAbrirLead={openDeal}
   onAgendar={({closerId,start})=>setModal({kind:'meeting',data:closerId?{ownerId:closerId,start,closerFixo:true}:{start}})}
   notify={notify}
   leads={leads}
   onMarcarCall={async({dealId,closerId,start,notes})=>{
     const r=await mutate('meeting.save',{dealId,ownerId:closerId,start,duration:DURACAO_CALL,notes});
     return !!r;
   }}
   onNovoLead={aoCriar=>{
     antesDeCadastrar.current=new Set(state.deals.map(d=>d.id));
     aoNascerLead.current=aoCriar;
     setModal({kind:'lead'});
   }}
   /* A call é marcada fora da Agenda em alguns caminhos (o card do lead, por
      exemplo): é a revisão que avisa a grade de que ela mudou. */
   revisao={revision}/>;
}

/** O cabeçalho que repete em todas as visões: fuso e regras, ditos uma vez. */
function AvisoDaAgenda(){const{state}=useCRM();return <div className="agenda-summary"><span><i className="blue-dot"/>Agenda interna do CRM</span><span><Clock size={14}/>{state.settings.workingStart}–{state.settings.workingEnd} · Brasília</span><span><ShieldCheck size={14}/>Sem horário no passado e sem conflito</span></div>;}

function AgendaDeMarcacao({gestao=false}:{gestao?:boolean}){
 const{state,mutate,busy,notify}=useCRM();
 const[aberto,setAberto]=useState('');
 const[horario,setHorario]=useState('');
 const[lead,setLead]=useState('');
 const closers=closersDaOperacao(state);
 const closer=closers.find(m=>m.id===aberto);
 const cor=(id:string)=>CORES_CLOSER[Math.max(0,closers.findIndex(m=>m.id===id))%CORES_CLOSER.length];
 const livres=closer?horariosLivres(state,closer.id,DURACAO_CALL,{dias:7,limite:200}):[];
 const dias=[...new Set(livres.map(h=>h.dia))];
 const leads=state.deals.filter(d=>!['won','lost'].includes(d.stage)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
 const temJanela=(id:string)=>(state.disponibilidade||[]).some(j=>j.memberId===id);
 const marcar=async()=>{
  if(!closer||!horario||!lead)return;
  const r=await mutate('meeting.save',{dealId:lead,ownerId:closer.id,start:horario,duration:DURACAO_CALL,title:tituloDaCall(state,lead)});
  if(r){notify(`Call marcada para ${rotuloDoHorario(horario)}.`);setHorario('');setLead('');}
 };
 const fechar=()=>{setAberto('');setHorario('');setLead('');};
 return <><AvisoDaAgenda/>
  {!aberto&&<>
   <div className="closer-grid">{closers.map(m=>{const proximo=horariosLivres(state,m.id,DURACAO_CALL,{dias:14,limite:1})[0];const marcadas=state.meetings.filter(x=>x.ownerId===m.id&&x.status==='Agendada').length;return <button className="panel closer-card" key={m.id} onClick={()=>setAberto(m.id)}>
    <span className="closer-dot" style={{background:cor(m.id)}}/>
    <Avatar name={m.name} index={closers.indexOf(m)} size="large"/>
    <h3>{m.name}</h3>
    <p className="closer-next">{!temJanela(m.id)?'Ainda não cadastrou horários':proximo?`Próximo livre · ${rotuloDoHorario(proximo.inicio)}`:'Sem horário livre nos próximos 14 dias'}</p>
    <span className="closer-count">{marcadas} {marcadas===1?'call agendada':'calls agendadas'}</span>
    <span className="closer-open">Ver horários <ArrowRight size={13}/></span>
   </button>;})}</div>
   {!closers.length&&<Empty title="Nenhum closer na operação" text="Cadastre alguém com a função Closer em Equipe para marcar calls."/>}
  </>}
  {closer&&<>
   <div className="agenda-voltar"><button className="text-btn" onClick={fechar}><ArrowLeft size={14}/>Todos os closers</button><h3><span className="closer-dot" style={{background:cor(closer.id)}}/>{closer.name}</h3></div>
   <Panel title="Horários livres desta semana" subtitle="Horário de Brasília · calls de 45 minutos">
    {!temJanela(closer.id)
     ?<Empty title="Sem horários cadastrados" text={gestao?'Cadastre abaixo as janelas em que esta pessoa atende.':'Peça para o closer cadastrar os horários dele na Agenda.'}/>
     :!dias.length?<Empty title="Semana cheia" text="Nenhum horário livre nos próximos 7 dias."/>
     :<div className="semana-grid">{dias.map(dia=>{const d=diaBR(dia);return <div className="semana-dia" key={dia}>
       <div className="semana-cabeca"><b>{d.semana}</b><span>{d.numero}</span></div>
       <div className="semana-slots">{livres.filter(h=>h.dia===dia).map(h=><button key={h.inicio} className={`slot ${horario===h.inicio?'escolhido':''}`} onClick={()=>setHorario(h.inicio)}>{horaBR(h.inicio)}</button>)}</div>
      </div>;})}</div>}
    {horario&&<div className="marcar-call">
     <div><span className="eyebrow">HORÁRIO ESCOLHIDO</span><strong>{rotuloDoHorario(horario)}</strong></div>
     <label className="form-field"><span>Lead *</span><div className="select-wrap"><select aria-label="Lead da call" value={lead} onChange={e=>setLead(e.target.value)}><option value="">Escolha o lead</option>{leads.map(d=><option key={d.id} value={d.id}>{contactOf(state,d).name} · {stageName(d.stage)}</option>)}</select><ChevronDown size={14}/></div></label>
     <Button primary disabled={busy||!lead} onClick={()=>void marcar()}><Video size={15}/>Confirmar call</Button>
     <button className="text-btn muted" onClick={()=>{setHorario('');setLead('');}}>Cancelar</button>
    </div>}
    {!leads.length&&!!horario&&<div className="note-box">Nenhum lead em aberto para marcar. Cadastre um lead antes.</div>}
   </Panel>
   <AgendaDoCloser closerId={closer.id} titulo={`Calls de ${closer.name}`} semDisponibilidade={!gestao}/>
   {gestao&&<MinhaDisponibilidade memberId={closer.id}/>}
  </>}
 </>;
}

/** O campo de link da call, editável por quem vai conduzi-la. */
function LinkDaCall({meeting}:{meeting:Meeting}){
 const{mutate,busy,notify}=useCRM();
 const[valor,setValor]=useState(meeting.link||'');
 const[editando,setEditando]=useState(false);
 const salvar=async()=>{const r=await mutate('meeting.link',{id:meeting.id,link:valor.trim()});if(r){setEditando(false);notify(valor.trim()?'Link salvo.':'Link removido.');}};
 if(!editando)return meeting.link
  ? <span className="call-link"><a href={meeting.link} target="_blank" rel="noreferrer">Entrar na call <ExternalLink size={12}/></a><button className="text-btn muted" onClick={()=>setEditando(true)}>trocar</button></span>
  : <button className="text-btn" onClick={()=>setEditando(true)}><Link2 size={13}/>Adicionar link</button>;
 return <span className="call-link-form">
  <input type="url" aria-label="Link da chamada" placeholder="https://meet.google.com/…" value={valor} onChange={e=>setValor(e.target.value)}/>
  <Button small primary disabled={busy} onClick={()=>void salvar()}>Salvar</Button>
  <button className="text-btn muted" onClick={()=>{setValor(meeting.link||'');setEditando(false);}}>cancelar</button>
 </span>;
}

function AgendaDoCloser({closerId,titulo,semDisponibilidade=false,cabecalho=false}:{closerId:string;titulo:string;semDisponibilidade?:boolean;cabecalho?:boolean}){
 const{state,openDeal,mutate,setModal,busy,confirmar,notify}=useCRM();
 /* A call com no-show CONTINUA na lista, de propósito: ela conta a história do
    horário que foi reservado e queimado. Só a cancelada sai, porque dela não
    sobrou compromisso nenhum. */
 const calls=state.meetings.filter(m=>m.ownerId===closerId&&m.status!=='Cancelada').sort((a,b)=>a.start.localeCompare(b.start));
 const futuras=calls.filter(m=>new Date(m.start).getTime()>=Date.now());
 const passadas=calls.filter(m=>new Date(m.start).getTime()<Date.now()).reverse();
 const quemMarcou=(dealId:string)=>{const d=state.deals.find(x=>x.id===dealId);const sdr=state.members.find(m=>m.id===d?.sdrId);return sdr?.name||'não registrado';};
 const relogioAgenda=useRelogioDoNoShow(state.deals.some(x=>!!x.noShow));
 const noShowDaAgenda=async(m:Meeting)=>{const d=state.deals.find(x=>x.id===m.dealId);if(!d)return;const nome=contactOf(state,d).name;
  if(!await confirmar({titulo:`${nome} não apareceu na call?`,texto:'O lead volta para Marcando call, o horário fica livre e o SDR recebe um aviso para remarcar. Dá para desfazer por 10 minutos.',acao:'Marcar no-show'}))return;
  const r=await mutate('call.noshow',{dealId:d.id,meetingId:m.id});if(r)notify(`No-show de ${nome} registrado. O SDR foi avisado.`);};
 const linha=(m:Meeting)=>{const d=state.deals.find(x=>x.id===m.dealId);return <div className="call-row" key={m.id}>
  <span className="call-hora"><b>{horaBR(m.start)}</b><small>{new Date(m.start).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'})}</small></span>
  <div className="call-lead"><button className="cell-link" onClick={()=>d&&openDeal(d.id)}>{d?contactOf(state,d).name:'Lead removido'}</button><small>marcada por {quemMarcou(m.dealId)} · {m.duration} min</small></div>
  <Badge color={m.status==='No-show'?'red':m.status==='Agendada'?'blue':'green'}>{m.status}</Badge>
  <div className="call-acoes"><LinkDaCall meeting={m}/><Button small onClick={()=>exportMeeting(m)}>.ics</Button>{m.status==='Agendada'&&<><button className="text-btn" onClick={()=>setModal({kind:'feedback',data:{dealId:m.dealId,meetingId:m.id,kind:'Closer'}})}>Registrar resultado</button><BotaoNoShow call={m} agora={relogioAgenda} busy={busy} compacto onMarcar={()=>void noShowDaAgenda(m)}/><button className="text-btn muted" disabled={busy} onClick={()=>void mutate('meeting.status',{id:m.id,status:'Cancelada'})}>Cancelar</button></>}{m.status==='No-show'&&d&&<AcoesPosNoShow deal={d} agora={relogioAgenda} busy={busy} onRemarcar={()=>setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.closerId||d.ownerId}})} onDesfazer={()=>void mutate('call.noshow.desfazer',{dealId:d.id})}/>}</div>
 </div>;};
 return <>{cabecalho&&<AvisoDaAgenda/>}
  <Panel title={titulo} subtitle={`${futuras.length} ${futuras.length===1?'call pela frente':'calls pela frente'}`}>
   {futuras.map(linha)}
   {!futuras.length&&<Empty title="Nenhuma call marcada" text="Quando um SDR marcar um horário, ela aparece aqui."/>}
   {!!passadas.length&&<><div className="call-divisor">JÁ ACONTECERAM</div>{passadas.slice(0,10).map(linha)}</>}
  </Panel>
  {!semDisponibilidade&&<MinhaDisponibilidade memberId={closerId}/>}
 </>;
}

function exportMeeting(m:Meeting){const escape=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');const fmt=(s:Date)=>s.toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';download('nexo-reuniao.ics',['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//AXO CRM//Agenda//PT-BR','BEGIN:VEVENT',`UID:${m.id}@nexo-crm`,`DTSTAMP:${fmt(new Date())}`,`DTSTART:${fmt(new Date(m.start))}`,`DTEND:${fmt(new Date(new Date(m.start).getTime()+m.duration*60000))}`,`SUMMARY:${escape(m.title)}`,`DESCRIPTION:${escape(m.notes)}`,`LOCATION:${escape(m.link)}`,'END:VEVENT','END:VCALENDAR'].join('\r\n'),'text/calendar;charset=utf-8');}
function Tasks(){const{state,actor,mutate,setModal,openDeal,busy}=useCRM();return <TaskBoard state={state} actor={actor} busy={busy} mutate={mutate} edit={t=>setModal({kind:'task',data:t})} openDeal={openDeal}/>;}
function Finance(){const{state,actor,setModal,openDeal}=useCRM();const f=useFinancials();const[status,setStatus]=useState('all');if(!actor.finance&&actor.role!=='Administrador')return <Empty title="Acesso restrito" text="Solicite ao administrador a permissão para visualizar o financeiro."/>;const sales=f.sales.filter(s=>status==='all'||saleStatus(s)===status);const exportSales=()=>exportCSV([['Lead','Bruto','Desconto','Total','Forma','Taxa prevista','Líquido previsto','Recebido','Status'],...sales.map(s=>[state.contacts.find(c=>c.id===state.deals.find(d=>d.id===s.dealId)?.contactId)?.name,s.gross/100,s.discount/100,s.amount/100,s.method,s.estimatedFee/100,s.estimatedNet/100,s.receipts.reduce((v,r)=>v+r.gross,0)/100,saleStatus(s)])],'nexo-financeiro.csv');const pendentes=state.deals.filter(d=>vendaPendente(d,state.sales));
  return <>{!!pendentes.length&&<Panel className="vendas-pendentes" title="Venda a registrar" subtitle="Fechamentos marcados na call que ainda não têm venda lançada. Venda da Cakto ou da TMB se vincula sozinha; Pix e venda por fora entram aqui.">
   <div className="pendente-lista">{pendentes.map(d=><div key={d.id}>
    <button className="cell-link" onClick={()=>openDeal(d.id)}>{contactOf(state,d).name}<small>{d.winReason||'Fechado na call'} · {stamp(d.wonAt||d.updatedAt,true)}</small></button>
    <span className="pendente-valor">{d.value?money(d.value):'valor não informado'}</span>
    <Button small primary onClick={()=>setModal({kind:'won',data:{dealId:d.id,gross:(d.value||0)/100}})}>Lançar venda</Button>
   </div>)}</div>
  </Panel>}
  <div className="metrics-grid"><MoneyTrend label="Vendas fechadas" value={money(f.revenue)} icon={TrendingUp} sub={`${f.active.length} vendas ativas no período`}/><MoneyTrend label="A receber dessas vendas" value={money(f.pending)} icon={Clock} accent="orange" sub="Saldo das vendas fechadas no período"/><MoneyTrend label="Recebido no período" value={money(f.received)} icon={ArrowDownLeft} accent="purple" sub={`Taxas efetivas: ${money(f.fees)}`}/><MoneyTrend label="Caixa líquido recebido" value={money(f.net)} icon={Wallet} accent="green" sub="Recebimentos menos taxas registradas"/></div><Panel title="Vendas e recebimentos" subtitle="Uma venda ganha é o começo. Acompanhe até o dinheiro entrar." action={<div className="inline-actions"><Select label="Status financeiro" value={status} onChange={setStatus}><option value="all">Todos os status</option>{['Pendente','Parcial','Pago','Vencido','Cancelada','Estornada'].map(s=><option key={s}>{s}</option>)}</Select>{actor.export&&<Button small onClick={exportSales}><Download size={14}/>Exportar</Button>}</div>}><div className="table-scroll"><table><thead><tr><th>Cliente</th><th>Venda</th><th>Pagamento</th><th>Taxas previstas</th><th>Líquido previsto</th><th>Recebido</th><th>Status</th><th/></tr></thead><tbody>{sales.map(s=>{const d=state.deals.find(d=>d.id===s.dealId),status=saleStatus(s);return <tr key={s.id}><td><button className="cell-link" onClick={()=>d&&openDeal(d.id)}>{d?contactOf(state,d).name:'Oportunidade'}<small>{s.platform}</small></button></td><td className="number">{money(s.amount)}<small>{stamp(s.createdAt)}</small></td><td><span className="inline"><CreditCard size={13}/>{s.method}</span><small>{s.installments}x · vence {stamp(s.due+'T12:00:00-03:00')}</small></td><td>{money(s.estimatedFee)}<small>{s.feeSnapshot?`${s.feeSnapshot.percent}% + ${money(s.feeSnapshot.fixed)}`:'Sem taxa cadastrada'}</small></td><td className="number">{money(s.estimatedNet)}</td><td className="number">{money(s.receipts.reduce((v,r)=>v+r.gross,0))}</td><td><Badge color={status==='Pago'?'green':status==='Vencido'?'red':status==='Parcial'?'blue':'orange'}>{status}</Badge></td><td><Button small onClick={()=>setModal({kind:'receipt',data:s})}>{status==='Pago'||s.status!=='Ativa'?'Ver detalhes':'Registrar recebimento'}<ArrowUpRight size={12}/></Button></td></tr>;})}</tbody></table></div>{!sales.length&&<Empty title="Suas vendas aparecem aqui" text="Mova uma oportunidade para WIN para registrar uma venda."/>}</Panel><div className="finance-bottom"><Panel title="Formas de pagamento" subtitle="Distribuição do valor das vendas ativas."><Donut data={['Pix','Boleto','Cartão'].map(name=>({name,value:f.active.filter(s=>s.method===name).reduce((v,s)=>v+s.amount,0)}))} center={String(f.active.length)} label="vendas"/></Panel><Panel title="Resultado por responsável" subtitle="Receita de vendas fechadas no período."><Donut data={state.members.map(m=>({name:m.name,value:f.active.filter(s=>state.deals.find(d=>d.id===s.dealId)?.ownerId===m.id).reduce((v,s)=>v+s.amount,0)}))} center={money(f.revenue)} label="receita"/></Panel><Panel title="Motivos de perda" subtitle="Aprendizados para a próxima oportunidade."><LossChart/></Panel></div></>;}
function LossChart(){const{filtered,state}=useCRM();const lost=filtered.filter(d=>d.stage==='lost');return <Donut data={state.lossReasons.map(name=>({name,value:lost.filter(d=>d.lossReason===name).length})).filter(x=>x.value)} center={String(lost.length)} label="perdas"/>;}
function Automations(){const{state,mutate,busy,actor,setModal,demo}=useCRM();const canEdit=['Administrador','Gestor'].includes(actor.role);const labels={lead_created:'Novo lead cadastrado',stage_changed:'Etapa alterada',no_reply:'Lead sem interação',sla:'Prazo de tarefa vencido'};return <><AutomationStatus demo={demo}/><div className="automation-banner"><span className="automation-banner-icon"><Zap size={26}/></span><div><h3>Seu processo continua, sem esquecer ninguém.</h3><p>Ative as regras da operação ou crie uma automação com o prazo desejado. Você também pode verificar os gatilhos manualmente a qualquer momento.</p></div>{canEdit&&<Button onClick={()=>void mutate('automation.run',{})} disabled={busy}><Play size={14}/>Verificar agora</Button>}</div><div className="rules-grid">{state.rules.map(r=><article className="panel rule-card" key={r.id}><div className="rule-top"><span className={`rule-icon ${r.enabled?'':'paused'}`}><Zap size={20}/></span><Toggle checked={r.enabled} label={`Ativar ${r.name} · ${r.project}`} disabled={!canEdit||busy} onChange={()=>void mutate('rule.toggle',{id:r.id,enabled:!r.enabled})}/></div><h3>{r.name}</h3><small className="muted">{r.project}</small><p>{r.description}</p><div className="rule-flow"><span><Activity size={13}/>{labels[r.event]}</span><ArrowDownLeft size={13}/><span><CheckSquare size={13}/>{r.action==='followup'?'Criar tarefa e mover para FUP':r.event==='sla'?'Registrar alerta de atraso':'Criar tarefa de acompanhamento'}</span></div><div className="rule-footer"><Badge color={r.enabled?'green':'gray'}>{r.enabled?'Ativa':'Pausada'}</Badge><span>{r.runs} execuções · {r.hours}h</span></div></article>)}{canEdit&&<button className="new-rule" onClick={()=>setModal({kind:'rule'})}><div><Plus size={24}/></div><h3>Desenhe seu próximo fluxo</h3><p>Escolha um gatilho e automatize uma ação.</p></button>}</div><Panel title="Histórico de execuções" subtitle="Transparência em cada passo automatizado."><div className="log-list">{state.logs.slice(0,15).map(l=><div key={l.id}><span className="log-icon"><Check size={14}/></span><span><b>{l.text}</b><small>{state.contacts.find(c=>c.id===state.deals.find(d=>d.id===l.dealId)?.contactId)?.name||'Workspace'}</small></span><time>{stamp(l.at,true)}</time><Badge color="green">Executado</Badge></div>)}</div>{!state.logs.length&&<Empty title="Tudo pronto para o primeiro gatilho" text="As execuções das suas automações serão registradas aqui."/>}</Panel></>;}
const integrationInfo=[{name:'Instagram',label:'Conversas que viram oportunidades.',description:'Receba DMs, identifique contatos e encaminhe novos leads ao pipeline.',color:'#dd7eb6',requirements:'Conta profissional, aplicativo Meta com as permissões e o nível de acesso necessários, autorização oficial e recepção de eventos configurada.'},{name:'WhatsApp',label:'Seu atendimento, mais próximo.',description:'Centralize mensagens, mantenha o contexto e acompanhe cada negociação.',color:'#58caa1',requirements:'Conta WhatsApp Business Platform, número habilitado e aplicativo Meta.'},{name:'E-mail',label:'Continue a conversa.',description:'Organize e-mails de acompanhamento ao lado do histórico comercial.',color:'#789dff',requirements:'Provedor de e-mail e autorização de envio e leitura.'},{name:'Google Agenda',label:'Encontre o melhor horário.',description:'Sincronize disponibilidade e crie reuniões no seu calendário.',color:'#f1bd6c',requirements:'Autorização da conta Google e integração de calendário.'},{name:'TikTok',label:'Descubra novos começos.',description:'Prepare a captura de leads de campanhas e formulários, conforme acesso da conta.',color:'#ae8af6',requirements:'Conta comercial e acesso às APIs aplicáveis. DMs dependem dos recursos autorizados.'}];
/**
 * A tela Integrações.
 *
 * O conteúdo mora em `components/integracoes.tsx`: uma grade de cartões, um
 * por app. O bloco grande do Instagram virou conteúdo do modal daquele app —
 * ele só interessa a quem foi mexer no Instagram.
 */
function Integrations(){const{state,setModal,actor,filters,demo}=useCRM();const operation=filters.project||state.projects[0]||'';
 const ig=state.integrations[`${operation}::Instagram`];
 return <Integracoes extraInstagram={
   <InstagramConnection project={operation} demo={demo} isOwner={actor.isOwner}
     dmsLigadas={state.settings.instagramDms===true} reference={ig?.account}
     onConfigure={()=>setModal({kind:'integration',data:{channel:'Instagram',project:operation,...ig}})}/>
 }/>;}
function Team(){const{allState:state,setModal,actor,filters,mutate,busy,notify,setPage,verComoPapel}=useCRM();
  /* A tela Equipe é o painel de administração, e só admin entra. O gate da
     tela já filtra, mas quem tem o endereço na mão chega aqui: o painel some
     para quem não é dono nem Administrador, e a API recusa de qualquer forma. */
  const souAdmin=actor.isOwner||actor.role==='Administrador';
  return <>{souAdmin&&<Acessos notify={notify} operacoes={state.projects} state={state}
    onVerComo={m=>verComoPapel(funcaoDe(m)||m.role)}
    onEditar={m=>setModal({kind:'member',data:m})}
    onHorarios={m=>{try{localStorage.setItem('nexo-agenda-closer',m.id);}catch{/* sem storage */}setPage('agenda');}}/>}<TeamGroups key={filters.project} state={state} actor={actor} project={filters.project} mutate={mutate} busy={busy}/><div className="team-summary"><div className="avatar-stack">{state.members.slice(0,4).map((m,i)=><Avatar key={m.id} name={m.name} index={i}/>)}</div><div><strong>{state.members.filter(m=>m.active).length} pessoas no seu time</strong><p>Cada pessoa com seu papel. Todo mundo na mesma página.</p></div></div><div className="team-grid">{state.members.map((m,i)=><article className="panel team-card" key={m.id}><div className="team-top"><Avatar name={m.name} size="large" index={i}/>{actor.isOwner&&<button className="icon-btn" aria-label={`Editar ${m.name}`} onClick={()=>setModal({kind:'member',data:m})}><MoreHorizontal size={19}/></button>}</div><h3>{m.name}</h3><p>{m.email}</p><div className="team-role"><Badge color={m.role==='Administrador'?'purple':m.role==='SDR'?'blue':'green'}>{m.role}</Badge>{funcaoDe(m)&&funcaoDe(m)!==m.role&&<Badge color={funcaoDe(m)==='SDR'?'blue':'green'}>{funcaoDe(m)}</Badge>}<span className={m.active?'green':'muted'}><i/>{m.active?'Ativo':'Inativo'}</span></div><div className="member-projects">{m.id===state.ownerId?<Badge color="purple">Proprietário · todas as operações</Badge>:(m.projects||[]).length?(m.projects||[]).map(p=><Badge key={p} color="blue">{p}</Badge>):<Badge color="orange">Sem operação liberada</Badge>}</div><div className="team-numbers"><span><b>{state.deals.filter(d=>d.ownerId===m.id&&!['won','lost'].includes(d.stage)).length}</b>Oportunidades</span><span><b>{state.deals.filter(d=>d.ownerId===m.id&&d.stage==='won').length}</b>Vendas ganhas</span><span><b>{state.tasks.filter(t=>t.ownerId===m.id&&!t.done).length}</b>Tarefas</span></div></article>)}</div><div className="note-box wide"><ShieldCheck size={20}/><div><b>Permissões de verdade, aplicadas no servidor</b><p>Somente o proprietário define operações e libera acessos. Os demais perfis veem exclusivamente os projetos marcados no seu cadastro, inclusive em buscas, anexos e relatórios. O site está privado: para outra pessoa entrar, também será necessário liberar o acesso ao site. O cadastro de equipe não envia convites.</p></div></div></>;}
function PaymentSettings(){
  const {allState:state,filters,setProject,setModal,mutate,busy}=useCRM();
  const [localProject,setLocalProject]=useState(''),[simulation,setSimulation]=useState('1000');
  const preferred=filters.project||localProject;
  const project=state.projects.includes(preferred)?preferred:state.projects[0]||'';
  const fees=state.fees.filter(f=>f.project===project);
  const order=['Pix','Cartão','Boleto'];
  const sorted=[...fees].sort((a,b)=>order.indexOf(a.method)-order.indexOf(b.method)||a.installments-b.installments);
  const add=()=>setModal({kind:'fee',data:{project}});
  return <section className="payment-settings" aria-label="Taxas da operação">
    <div className="fees-toolbar"><div><h3>Taxas por operação</h3><p>Escolha o projeto para consultar e editar suas taxas.</p></div><div className="fees-toolbar-actions"><Select label="Operação das taxas" value={project} onChange={value=>filters.project?setProject(value):setLocalProject(value)}>{state.projects.map(p=><option key={p}>{p}</option>)}</Select><Button primary disabled={busy||!project} onClick={add}><Plus size={15}/>Adicionar taxa</Button></div></div>
    <div className="fees-project-label"><Folder size={14}/><strong>{project}</strong><span>{fees.length} {fees.length===1?'regra de pagamento':'regras de pagamento'}</span></div>
    <div className="payment-fee-grid">{sorted.map(f=>{
      const label=f.method==='Cartão'?`${f.method} · ${f.installments}x`:f.method;
      return <article className={`panel payment-fee-card ${f.active?'':'fee-paused'}`} key={f.id} aria-label={`${label} · ${f.platform}`}>
        <div className="payment-fee-heading"><span className="payment-fee-icon"><CreditCard size={21}/></span><div><h3>{label}</h3><p>{f.platform}</p></div><Toggle checked={f.active} disabled={busy} label={`Ativar ${label} · ${f.platform} · ${project}`} onChange={()=>void mutate('fee.toggle',{id:f.id,active:!f.active})}/></div>
        <div className="payment-fee-value"><strong>{f.percent.toLocaleString('pt-BR')}<small>%</small></strong><span>{f.fixed>0?`+ ${money(f.fixed)} por transação`:'Sem tarifa fixa'}</span></div>
        <dl><div><dt>Recebimento</dt><dd>{f.days===0?'No mesmo dia':`Em ${f.days} ${f.days===1?'dia':'dias'}`}</dd></div>{f.anticipation>0&&<div><dt>Antecipação adicional</dt><dd>{f.anticipation.toLocaleString('pt-BR')}%</dd></div>}<div><dt>Vigente desde</dt><dd>{new Date(f.effectiveAt+'T12:00:00-03:00').toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})}</dd></div></dl>
        <div className="payment-fee-footer"><Badge color={f.active?'green':'gray'}>{f.active?'Ativa':'Pausada'}</Badge><Button small disabled={busy} onClick={()=>setModal({kind:'fee',data:{...f,fixed:f.fixed/100}})}>Editar {label}</Button></div>
      </article>;
    })}</div>
    {!fees.length&&<Empty title="Nenhuma taxa nesta operação" text="Use Adicionar taxa para cadastrar os percentuais de Pix, cartão ou boleto."/>}
    <p className="fees-help">As alterações valem para novas vendas. Vendas anteriores mantêm as taxas originais.</p>
    {fees.some(f=>f.active)&&<details className="fees-simulator-toggle"><summary><DollarSign size={16}/><span>Simular valor líquido</span><ChevronDown size={16}/></summary><Panel title="Valor a receber" subtitle={`Simulação para ${project}.`} className="fee-simulator" action={<label className="simulation-input">Venda de R$<input aria-label="Valor da simulação" type="number" min="0" step="0.01" value={simulation} onChange={e=>setSimulation(e.target.value)}/></label>}><div className="simulation-cards">{sorted.filter(f=>f.active).map(f=>{const value=Math.max(0,Math.round(Number(simulation||0)*100)),r=estimate(value,f);return <div key={f.id}><span><CreditCard size={15}/>{f.method}{f.method==='Cartão'?` · ${f.installments}x`:''}</span><small>{f.platform}</small><strong>{money(r.net)}</strong><p>Líquido previsto <b>−{money(r.fee)} em taxas</b></p></div>;})}</div></Panel></details>}
  </section>;
}
/**
 * Quem já ligou o aviso de venda no celular.
 *
 * A pergunta que esta tela responde é "por que o aviso não chega em ninguém",
 * e a resposta quase nunca é o envio. Em 30/11 as chaves VAPID estavam nos
 * segredos do worker, a cifragem passava byte a byte contra o vetor da RFC
 * 8291, e `push_subscriptions` tinha ZERO linhas: nenhum aparelho da equipe
 * tinha assinado, e não existia nenhum lugar no CRM que dissesse isso.
 */
function AvisosNoCelular(){
  const{state}=useCRM();
  const[linhas,setLinhas]=useState<{nome:string;email:string;aparelho:string;desde:string;ultimoOk:string|null;falhas:number}[]|null>(null);
  const[erro,setErro]=useState('');
  useEffect(()=>{void(async()=>{
    try{
      const r=await fetch('/api/push?aparelhos=1',{credentials:'same-origin'});
      const j=await r.json() as{aparelhos?:typeof linhas;error?:string};
      if(!r.ok)throw new Error(j.error||'não consegui ler a lista');
      setLinhas(j.aparelhos??[]);
    }catch(e){setErro(e instanceof Error?e.message:'falha ao ler');setLinhas([]);}
  })();},[]);

  const comAviso=new Set((linhas??[]).map(l=>l.email.toLowerCase()));
  /* Quem trabalha com o CRM e ainda NÃO ligou. É a metade útil da tela: a
     lista de quem está por fora, com nome, para o Gui pedir. */
  const faltando=state.members.filter(m=>m.active&&m.email&&!comAviso.has(m.email.toLowerCase()));

  return <div className="settings-grid">
    <Panel title="Avisos no celular" subtitle="Quem recebe venda e call com o CRM fechado.">
      {linhas===null?<p className="form-help">Carregando…</p>:<>
        {!!erro&&<p className="form-help">{erro}</p>}
        {!linhas.length
          ?<Empty title="Nenhum aparelho ativado" text="Enquanto ninguém ligar o aviso, nenhuma venda e nenhuma call chegam no celular — por mais que o envio esteja certo. Cada pessoa liga pelo card no topo da tela, abrindo o CRM pelo próprio celular."/>
          :<div className="log-list">{linhas.map(l=><div key={l.email+l.desde}>
            <BellRing size={16}/>
            <span><b>{l.nome}</b><small>{l.aparelho} · desde {stamp(l.desde,true)}{l.ultimoOk?` · último aviso ${stamp(l.ultimoOk,true)}`:' · nenhum aviso entregue ainda'}</small></span>
            {l.falhas>0&&<Badge color="orange">{l.falhas} falha{l.falhas>1?'s':''}</Badge>}
          </div>)}</div>}
      </>}
    </Panel>
    <Panel title="Ainda não recebem" subtitle="Quem precisa abrir o CRM pelo celular e tocar em Ativar.">
      {!faltando.length
        ?<Empty title="A equipe inteira recebe" text="Todo mundo com e-mail no CRM já ligou o aviso em pelo menos um aparelho."/>
        :<div className="log-list">{faltando.map(m=><div key={m.id}>
          <Users size={16}/><span><b>{m.name}</b><small>{m.email}</small></span>
        </div>)}</div>}
      <p className="form-help">No iPhone o aviso só funciona depois de instalar o AXO na Tela de Início: Compartilhar, Adicionar à Tela de Início, e abrir por lá.</p>
    </Panel>
  </div>;
}

function Admin(){const{state,setModal,actor,notify,mutate,busy}=useCRM();const[tab,setTab]=useState('fees');if(!actor.isOwner)return <Empty title="Área do proprietário" text="Somente o proprietário gerencia taxas e configurações globais."/>;return <><div className="admin-tabs tabs"><button className={tab==='fees'?'active':''} onClick={()=>setTab('fees')}><CreditCard size={15}/>Taxas e pagamentos</button><button className={tab==='workspace'?'active':''} onClick={()=>setTab('workspace')}><Settings2 size={15}/>Espaço de trabalho</button><button className={tab==='audit'?'active':''} onClick={()=>setTab('audit')}><History size={15}/>Histórico de alterações</button><button className={tab==='divisao'?'active':''} onClick={()=>setTab('divisao')}><Percent size={15}/>Divisão e comissões</button><button className={tab==='dados'?'active':''} onClick={()=>setTab('dados')}><Download size={15}/>Vendas e plataformas</button><button className={tab==='produtos'?'active':''} onClick={()=>setTab('produtos')}><Package size={15}/>Produtos e operações</button><button className={tab==='avisos'?'active':''} onClick={()=>setTab('avisos')}><BellRing size={15}/>Avisos no celular</button></div>{tab==='avisos'&&<AvisosNoCelular/>}{tab==='divisao'&&<DivisaoEComissoes divisao={state.divisao!} rodizioLeads={state.rodizioLeads} seniores={state.members.filter(m=>m.senior&&m.active).map(m=>({id:m.id,nome:m.name})).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'))} busy={busy} salvar={(payload)=>mutate('divisao.save',payload)}/>}{tab==='dados'&&<Dados notify={notify}/>}{tab==='produtos'&&<MapaDeProdutos notify={notify}/>}{tab==='fees'&&<PaymentSettings/>}{tab==='workspace'&&<div className="settings-grid"><Panel title="Identidade e operação" action={<Button small onClick={()=>setModal({kind:'workspace'})}>Editar</Button>}><dl className="settings-list"><dt>Nome do workspace</dt><dd>{state.settings.name}</dd><dt>Fuso horário</dt><dd>América / São Paulo</dd><dt>Expediente</dt><dd>{state.settings.workingStart} às {state.settings.workingEnd}</dd><dt>SLA de atendimento</dt><dd>{state.settings.slaHours} horas</dd><dt>DMs do Instagram</dt><dd>{state.settings.instagramDms?'Ligadas — o CRM grava cada direct recebido':'Desligadas — o relay recebe, o CRM não grava'}</dd></dl></Panel><Panel title="Projetos" subtitle="Organize diferentes ofertas e operações." action={<Button small onClick={()=>setModal({kind:'project'})}><Plus size={14}/>Adicionar</Button>}><div className="settings-projects">{state.projects.map(p=><div key={p}><Folder size={17}/><b>{p}</b><Badge color="gray">{state.deals.filter(d=>d.project===p).length} leads</Badge></div>)}</div></Panel><MetricasDesde/><PesosDoScore/><Panel title="Motivos de perda" subtitle="Entenda por que as oportunidades não avançaram." action={<Button small onClick={()=>setModal({kind:'workspace'})}>Editar</Button>}><div className="reasons-list">{state.lossReasons.map(r=><Badge color="gray" key={r}>{r}</Badge>)}</div></Panel><Panel title="Dados do workspace" subtitle="Exporte uma cópia dos registros que você pode acessar."><div className="settings-export"><p>O arquivo contém cadastros, vendas, tarefas, configurações e históricos em formato JSON.</p><Button onClick={()=>download('nexo-workspace.json',JSON.stringify(state,null,2),'application/json')}><Download size={15}/>Exportar backup</Button></div></Panel></div>}{tab==='audit'&&<Panel title="Trilha de auditoria" subtitle="Últimas 500 alterações, com data e responsável."><div className="log-list">{state.audit.slice(0,100).map(a=><div key={a.id}><History size={16}/><span><b>{a.text}</b><small>{a.actor}</small></span><time>{stamp(a.at,true)}</time></div>)}</div>{!state.audit.length&&<Empty text="As alterações feitas no CRM aparecerão aqui."/>}</Panel>}</>;}
function useDialog(ref:React.RefObject<HTMLDivElement|null>){useEffect(()=>{const previous=document.activeElement as HTMLElement|null;const el=ref.current;if(!el)return;const query='button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]';(el.querySelector(query) as HTMLElement)?.focus();const trap=(e:KeyboardEvent)=>{if(e.key!=='Tab')return;const list=Array.from(el.querySelectorAll<HTMLElement>(query)).filter(x=>x.offsetParent!==null),first=list[0],last=list.at(-1);if(!first)return;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}};el.addEventListener('keydown',trap);return()=>{el.removeEventListener('keydown',trap);previous?.focus();};},[ref]);}
function LeadDrawer({id,onClose}:{id:string;onClose:()=>void}){const{state,openDeal,setModal,mutate,move,mandarPraLixeira,demo,refresh,notify,actor,busy,confirmar}=useCRM();const[tab,setTab]=useState('overview'),[note,setNote]=useState(''),[uploading,setUploading]=useState(false);const ref=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null);useDialog(ref);const d=state.deals.find(d=>d.id===id);if(!d)return null;const callAgendada=callParaNoShow(d,state.meetings);const relogio=useRelogioDoNoShow(!!d.noShow);
 const marcarNoShow=async()=>{if(!d)return;const nome=contactOf(state,d).name;
  if(!await confirmar({titulo:`${nome} não apareceu na call?`,texto:'O lead volta para Marcando call, o horário do closer fica livre e o SDR recebe um aviso para remarcar. Dá para desfazer por 10 minutos.',acao:'Marcar no-show'}))return;
  const r=await mutate('call.noshow',{dealId:d.id});if(r)notify(`No-show de ${nome} registrado. O SDR foi avisado.`);};
 const desfazerNoShow=async()=>{if(!d)return;const r=await mutate('call.noshow.desfazer',{dealId:d.id});if(r)notify('No-show desfeito: a call voltou a valer.');};
 const c=contactOf(state,d),tasks=state.tasks.filter(t=>t.dealId===id),sales=state.sales.filter(s=>s.dealId===id),meetings=state.meetings.filter(m=>m.dealId===id),siblings=state.deals.filter(x=>x.contactId===d.contactId&&x.id!==d.id);async function upload(file:File){if(!d)return;setUploading(true);try{const data=new FormData();data.set('file',file);data.set('dealId',d.id);const r=await fetch(`/api/files?demo=${demo?1:0}`,{method:'POST',body:data}),j=await r.json() as {error?:string};if(!r.ok)throw new Error(j.error);await refresh();notify('Arquivo anexado.');}catch(e){notify((e as Error).message,true);}finally{setUploading(false);}}return <div className="drawer-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="drawer" ref={ref} role="dialog" aria-modal="true" aria-label={`Ficha de ${c.name}`}><div className="drawer-top"><span><Users size={15}/>FICHA DO LEAD</span><div className="inline-actions"><button className="text-btn" onClick={()=>setModal({kind:'lead',data:{...d,...c,id:d.id,value:d.value/100,tags:d.tags.join(', ')}})}>Editar cadastro</button><button className="text-btn muted" onClick={()=>{void mandarPraLixeira(d);onClose();}}><Trash2 size={13}/>Lixeira</button><button className="icon-btn" aria-label="Fechar ficha" onClick={onClose}><X size={21}/></button></div></div><div className="drawer-identity"><Avatar name={c.name} size="large" index={state.contacts.indexOf(c)}/><div><h2>{c.name}</h2><p className="identity-score"><SeloScore prequal={d.prequal} pesos={state.scorePesos}/>{c.company||'Contato comercial'}</p><span className="inline"><ChannelIcon channel={d.source} size={13}/>{d.source}</span></div><strong>{money(d.value)}</strong></div><div className="drawer-stage"><StageBadge stage={d.stage}/><Select label="Mover etapa" value={d.stage} onChange={v=>move(d,v as Stage)}>{STAGES.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select><Select label="Temperatura" value={d.temperature||''} onChange={v=>void mutate('lead.temperatura',{dealId:d.id,temperatura:v})}>{!d.temperature&&<option value="" disabled>Temperatura</option>}<option value="frio">Frio</option><option value="aquecido">Aquecido</option><option value="quente">Quente</option></Select></div><div className="drawer-actions"><Button small onClick={()=>setModal({kind:'feedback',data:{dealId:d.id,kind:actor.role==='SDR'?'SDR':'Closer'}})}><BarChart3 size={14}/>Registrar abordagem</Button><Button small onClick={()=>setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.ownerId}})}><Video size={14}/>Agendar call</Button><Button small onClick={()=>setModal({kind:'task',data:{dealId:d.id,ownerId:d.ownerId}})}><CheckSquare size={14}/>Criar tarefa</Button><Button small onClick={()=>setModal({kind:'followup',data:{dealId:d.id}})}><Clock size={14}/>Follow-up</Button>{!!d.sdrId&&(actor.isOwner||['Administrador','Gestor'].includes(actor.role)||d.closerId===actor.id)&&<Button small onClick={()=>setModal({kind:'devolver',data:{dealId:d.id}})}><Undo2 size={14}/>Devolver call</Button>}{callAgendada&&<BotaoNoShow call={callAgendada} agora={relogio} busy={busy} onMarcar={()=>void marcarNoShow()}/>}<AcoesPosNoShow deal={d} agora={relogio} busy={busy} onRemarcar={()=>setModal({kind:'meeting',data:{dealId:d.id,ownerId:d.closerId||d.ownerId}})} onDesfazer={()=>void desfazerNoShow()}/></div><div className="tabs drawer-tabs">{[['overview','Visão geral'],['activity','Histórico'],['performance','SDR & Closer'],['tasks','Tarefas'],['finance','Financeiro'],['files','Arquivos']].map(([key,label])=><button key={key} className={tab===key?'active':''} onClick={()=>setTab(key)}>{label}</button>)}</div><div className="drawer-body">{tab==='overview'&&<><div className="drawer-section"><h4>CONTATO</h4><dl><dt><Mail size={14}/>E-mail</dt><dd>{c.email||'Não informado'}</dd><dt><Phone size={14}/>Telefone</dt><dd>{c.phone||'Não informado'}</dd><dt><Instagram size={14}/>Instagram</dt><dd>{c.instagram?'@'+c.instagram.replace(/^@/,''):'Não informado'}</dd></dl></div><div className="drawer-section"><h4>OPORTUNIDADE</h4><dl><dt>Responsável</dt><dd>{state.members.find(m=>m.id===d.ownerId)?.name}</dd><dt>Projeto</dt><dd>{d.project}</dd><dt>Produto</dt><dd>{d.product||'Não informado'}</dd><dt>Funil de origem</dt><dd>{state.funnels.find(f=>f.id===d.funnelId)?.name||'Não informado'}</dd><dt>Consciência atual</dt><dd>{d.awareness||'Não identificado'}</dd><dt>Campanha</dt><dd>{d.campaign||'Não informado'}</dd><dt>SDR</dt><dd>{state.members.find(m=>m.id===d.sdrId)?.name||'Não definido'}</dd><dt>Closer</dt><dd>{state.members.find(m=>m.id===d.closerId)?.name||'Não definido'}</dd><dt>Criado em</dt><dd>{stamp(d.createdAt,true)}</dd>{d.followupAt&&<><dt>Próximo follow-up</dt><dd>{stamp(d.followupAt,true)}</dd></>}{d.lossReason&&<><dt>Motivo de perda</dt><dd>{d.lossReason}</dd></>}</dl><div className="reasons-list">{d.tags.map(t=><Badge key={t} color="purple">{t}</Badge>)}</div></div><div className="drawer-section"><h4>ANOTAÇÕES</h4><p className="notes-text">{d.notes||'Nenhuma anotação adicionada.'}</p></div><div className="drawer-section"><div className="inline-between"><h4>CAMPOS PERSONALIZADOS</h4><button className="text-btn" onClick={()=>setModal({kind:'field',data:{dealId:d.id}})}><Plus size={12}/>Adicionar</button></div><dl>{Object.entries(d.fields).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></div>{meetings.length>0&&<div className="drawer-section"><h4>REUNIÕES</h4>{meetings.map(m=><div className="detail-event" key={m.id}><Video size={17}/><span><b>{m.title}</b><small>{stamp(m.start,true)} · {m.duration} min{m.status==='No-show'&&d.noShow?.meetingId===m.id?` · marcado por ${d.noShow.porNome}`:''}</small></span><Badge color={m.status==='No-show'?'red':m.status==='Realizada'?'green':m.status==='Cancelada'?'purple':'blue'}>{m.status}</Badge></div>)}</div>}{siblings.length>0&&<div className="drawer-section"><h4>OUTRAS OPORTUNIDADES DESTE CONTATO</h4>{siblings.map(x=><button className="sibling" key={x.id} onClick={()=>openDeal(x.id)}>{x.product||x.project}<StageBadge stage={x.stage}/></button>)}</div>}</>}{tab==='activity'&&<><form className="note-form" onSubmit={async e=>{e.preventDefault();const r=await mutate('lead.note',{dealId:id,text:note});if(r)setNote('');}}><textarea placeholder="Registre um contexto importante…" value={note} onChange={e=>setNote(e.target.value)} required/><Button type="submit" small primary>Adicionar anotação</Button></form><div className="timeline">{[...d.history].sort((a,b)=>b.at.localeCompare(a.at)).map(a=><div key={a.id}><i/><strong>{a.actor}</strong><p>{a.text}</p><small>{stamp(a.at,true)}</small></div>)}</div></>}{tab==='performance'&&<LeadPerformance deal={d}/>} {tab==='tasks'&&<>{tasks.map(t=><div className="detail-task" key={t.id}><button className={`task-check ${t.done?'checked':''}`} aria-label="Alterar conclusão" disabled={t.ownerId!==actor.id} title="Somente o responsável pode concluir" onClick={()=>void mutate('task.toggle',{id:t.id,done:!t.done})}><Check size={12}/></button><span><b>{t.title}</b><small>{stamp(t.due,true)}</small></span><Badge color={t.priority==='Alta'?'red':'blue'}>{t.priority}</Badge></div>)}{tasks.length===0&&<Empty text="Crie uma tarefa para definir o próximo passo."/>}</>}{tab==='finance'&&<>{sales.map(s=><div className="detail-sale" key={s.id}><div><strong>{money(s.amount)}</strong><Badge color="green">{saleStatus(s)}</Badge></div><p>{s.method} · {s.installments}x · {s.platform}</p><dl><dt>Taxas previstas</dt><dd>{money(s.estimatedFee)}</dd><dt>Líquido previsto</dt><dd>{money(s.estimatedNet)}</dd><dt>Recebido</dt><dd>{money(s.receipts.reduce((v,r)=>v+r.gross,0))}</dd></dl><Button small onClick={()=>setModal({kind:'receipt',data:s})}>Ver recebimentos <ArrowRight size={13}/></Button></div>)}{sales.length===0&&<Empty title="Nenhuma venda registrada" text={actor.finance?'Ao mover para WIN, você poderá registrar os dados da venda.':'O financeiro depende da permissão do seu perfil.'}/>}</>}{tab==='files'&&<><input ref={input} hidden type="file" onChange={e=>{if(e.target.files?.[0])void upload(e.target.files[0]);}}/><Button onClick={()=>input.current?.click()} disabled={uploading}>{uploading?<LoaderCircle className="spin" size={15}/>:<Paperclip size={15}/>}Anexar arquivo</Button><p className="form-help">Até 10 MB por arquivo. Propostas, documentos e materiais do lead.</p>{d.attachments.map(a=><a className="file-row" key={a.id} href={`/api/files?demo=${demo?1:0}&id=${encodeURIComponent(a.id)}`}><FileText size={22}/><span><b>{a.name}</b><small>{(a.size/1024).toFixed(0)} KB</small></span><Download size={15}/></a>)}{d.attachments.length===0&&<Empty text="Seus arquivos anexados aparecerão aqui."/>}</>}</div></div></div>;}
function FormField({name,label,form,set,type='text',options,required=false,full=false,placeholder='',help,min,max,step}:{name:string;label:string;form:Record<string,any>;set:(name:string,value:any)=>void;type?:string;options?:{value:string;label:string}[];required?:boolean;full?:boolean;placeholder?:string;help?:string;min?:string|number;max?:string|number;step?:string|number}){return <label className={`form-field ${full?'full':''}`}><span>{label}{required&&<b> *</b>}</span>{options?<div className="select-wrap"><select name={name} required={required} value={form[name]??''} onChange={e=>set(name,e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select><ChevronDown size={14}/></div>:type==='textarea'?<textarea name={name} value={form[name]??''} onChange={e=>set(name,e.target.value)} placeholder={placeholder} required={required}/>:<input name={name} type={type} min={min} max={max} step={step} value={form[name]??''} onChange={e=>set(name,e.target.value)} placeholder={placeholder} required={required}/>} {help&&<small>{help}</small>}</label>;}
function ModalForm(){
  const{modal,setModal,state,allState,actor,mutate,busy,move,notify,filters,openDeal,setPage}=useCRM();const{kind,data={}}=modal!;
  /* Quem é closer não escolhe closer na hora de marcar: a call é dele. E quem
     chegou aqui clicando num horário da agenda de alguém também não — o closer
     veio junto com o clique. */
  const souCloserAgora=!actor.isOwner&&funcaoDe(state.members.find(m=>m.id===actor.id)??{role:actor.role})==='Closer';
  const closerTravado=kind==='meeting'&&(souCloserAgora||data.closerFixo===true);
  const initial=()=>{const tomorrow=new Date(Date.now()+86400000);const defaults:Record<string,any>={ownerId:actor.id,source:'Instagram',project:filters.project||state.deals.find(d=>d.id===data.dealId)?.project||state.projects[0],stage:'conversation',value:'',method:'Pix',installments:1,percent:0,fixed:0,anticipation:0,days:0,effectiveAt:today(),due:today(),followupAt:dateInput(tomorrow),start:dateInput(tomorrow).slice(0,11)+'10:00',duration:30,priority:'Média',event:'lead_created',action:'task',hours:2,role:'SDR',active:true,allLeads:false,finance:false,export:false,...data};
    if(kind==='task'){defaults.due=data.due?dateInput(new Date(data.due)):dateInput(tomorrow);defaults.ownerIds=[data.ownerId||actor.id];}
    /* Marcar call nasce sem horário: quem escolhe é o clique na mini agenda.
       Quando o clique vem da Agenda, o horário JÁ veio escolhido e não pode
       ser limpo aqui. */
    if(kind==='meeting'){defaults.start=data.start?String(data.start):'';defaults.duration=DURACAO_CALL;
      // O closer que vai fazer a call é quem está logado, quando ele é closer.
      if(souCloserAgora)defaults.ownerId=actor.id;
      /* O CLOSER DA CALL NÃO É O RESPONSÁVEL DO CARD.
         `defaults.ownerId` nasce `actor.id` e o card manda o `ownerId` dele —
         e os dois são, quase sempre, um SDR ou o dono. A mini agenda pergunta
         `/api/agenda` pela pessoa que está em `ownerId`: com um não-closer ali
         a rota responde com os closers de verdade, `janelasPorDia[dia][sdr]`
         vem vazio e o modal dizia "nenhum horário aberto nesta semana" em TODA
         semana — com a agenda do closer cheia do outro lado. Era isso que
         fazia "não consigo marcar pelo card do pipeline".
         Sem closer conhecido o campo abre VAZIO, que é o que faz o SDR
         escolher em vez de marcar no nome de quem o CRM chutou. */
      else{
        const ehCloser=(id:unknown)=>{const m=state.members.find(x=>x.id===id&&x.active);return !!m&&funcaoDe(m)==='Closer';};
        const doCard=state.deals.find(d=>d.id===data.dealId)?.closerId;
        defaults.ownerId=ehCloser(data.ownerId)?String(data.ownerId):ehCloser(doCard)?String(doCard):'';
      }
      delete defaults.closerFixo;}
    if(kind==='workspace')Object.assign(defaults,state.settings,{lossReasons:state.lossReasons.join('\n')});
    // Cadastrar lead: responsável é o SDR. Quem está logado já vem escolhido se
    // for SDR; senão cai no primeiro SDR da operação, para o campo nunca abrir
    // vazio e travar o envio.
    /* A isca do lead que esta sendo editado. Ela mora em `deal.isca.iscaId`, e
       o formulario trabalha com um campo plano: sem esta linha, abrir e salvar
       um lead ja atribuido apagaria a atribuicao. */
    if(kind==='lead')defaults.iscaId=data.iscaId??(data.isca as {iscaId?:string}|undefined)?.iscaId??'';
    if(kind==='lead'&&!data.id){
      // Quem não é dono cadastra sempre no próprio nome: é o que o servidor
      // grava de qualquer jeito, e mandar o id de outra pessoa faria o comando
      // recusar com "só pode cadastrar oportunidades sob sua responsabilidade".
      const naOperacao=state.members.filter(m=>m.active&&(m.id===state.ownerId||(m.projects||[]).includes(defaults.project)));
      const sdrs=naOperacao.filter(m=>funcaoDe(m)==='SDR');
      defaults.ownerId=actor.isOwner?(sdrs.some(m=>m.id===actor.id)?actor.id:(sdrs[0]?.id||defaults.ownerId)):actor.id;
    }
    if(kind==='receipt'){const remaining=data.amount-data.receipts.reduce((v:number,r:any)=>v+r.gross,0);defaults.gross=remaining/100;defaults.fee=Math.max(0,Math.round(data.estimatedFee*remaining/data.amount))/100;defaults.at=dateInput(new Date());}
    if(kind==='lost'){defaults.followupStop='';defaults.followupObjection='';defaults.lastContact=today();}if(kind==='won'){defaults.discount=0;defaults.feeId='';}if(kind==='feedback'){defaults.action='';defaults.kind=data.kind||'SDR';defaults.outcome='qualified';defaults.awarenessBefore=state.deals.find(d=>d.id===data.dealId)?.awareness||'Não identificado';defaults.awarenessAfter=defaults.awarenessBefore;defaults.experimentId='';}if(kind==='experiment'){defaults.kind='SDR';defaults.funnelId='';}if(kind==='projectDetails'){const detail=allState.projectDetails[data.project];defaults.description=detail.description;for(const st of STAGES){defaults['desc_'+st.id]=detail.stageNotes[st.id].description;defaults['exit_'+st.id]=detail.stageNotes[st.id].exit;}}
    return defaults;};
  const[form,setForm]=useState<Record<string,any>>(initial),[formError,setFormError]=useState('');const ref=useRef<HTMLDivElement>(null);useDialog(ref);const set=(name:string,value:any)=>{setForm(f=>{const next:Record<string,any>={...f,[name]:value,...(name==='project'?{funnelId:'',feeId:'',sdrId:'',closerId:'',ownerId:actor.id,...(kind==='task'?{dealId:'',ownerIds:[]}: {})}:name==='method'?{installments:1,feeId:''}:name==='installments'?{feeId:''}:{})};if(kind==='task'&&name==='dealId'){const d=state.deals.find(d=>d.id===value),eligible=eligibleRecipients(state,f.project,actor,d);next.ownerIds=(f.ownerIds||[]).filter((id:string)=>eligible.some(m=>m.id===id));}return next;});setFormError('');};
  // Os horários livres do closer escolhido, recalculados a cada troca.
  const livres=form.ownerId?horariosLivres(state,String(form.ownerId),DURACAO_CALL,{dias:14,limite:200}):[];
  const opts=(values:string[])=>values.map(value=>({value,label:value}));const selectedProject=state.deals.find(d=>d.id===form.dealId)?.project||form.project;const owners=state.members.filter(m=>m.active&&(m.id===state.ownerId||(m.projects||[]).includes(selectedProject))).map(m=>({value:m.id,label:m.name}));const sdrsDaOperacao=state.members.filter(m=>m.active&&(m.id===state.ownerId||(m.projects||[]).includes(selectedProject))&&funcaoDe(m)==='SDR').map(m=>({value:m.id,label:m.name}));
  // Sem nenhum SDR cadastrado o campo ficaria vazio e ninguém conseguiria
  // salvar: aí vale a equipe inteira da operação.
  const responsaveis=sdrsDaOperacao.length?sdrsDaOperacao:owners;
  // Quem faz call é closer. Sem nenhum cadastrado a lista fica vazia e o
  // modal diz isso, em vez de oferecer gente que não atende.
  const closersParaCall=[{value:'',label:'Escolha o closer'},...state.members.filter(m=>m.active&&(m.id===state.ownerId||(m.projects||[]).includes(selectedProject))&&funcaoDe(m)==='Closer').sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(m=>({value:m.id,label:m.name}))];
  const deals=[{value:'',label:'Selecione um lead'},...state.deals.map(d=>({value:d.id,label:`${contactOf(state,d).name} · ${d.project}`}))];
  const field=(name:string,label:string,options:Partial<React.ComponentProps<typeof FormField>>={})=><FormField key={name} name={name} label={label} form={form} set={set} {...options}/>;
  /* Telefone já cadastrado. A conta roda a cada tecla e é barata: ela olha
     os contatos do documento que a tela já tem na memória. */
  const duplicado=kind==='lead'?telefoneJaCadastrado(allState,String(form.phone||''),data.id):null;
  /* As origens na ordem combinada, e não na ordem em que foram criadas no
     documento. O que não está na lista canônica (funil antigo, funil escrito
     à mão) vai para o fim, para o lead antigo continuar mostrando a origem
     dele. Arquivado só aparece se for o que está selecionado. */
  /* As iscas ATIVAS da operacao, para o SDR escolher no cadastro. E o quarto
     e ultimo caminho de atribuicao (ver lib/iscas.ts): os tres de cima sao
     automaticos, e este e o que cobre o resto. */
  const iscasDaOperacao=(state.iscas||[])
    .filter(i=>i.project===form.project&&(i.ativa||i.id===data.iscaId))
    .sort((a,b)=>b.data.localeCompare(a.data))
    .map(i=>({value:i.id,label:`${i.titulo} (${new Date(i.data).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'})})`}));
  const origensDaOperacao=state.funnels
    .filter(f=>f.project===form.project&&(f.active||f.id===data.funnelId))
    .map(f=>({value:f.id,label:f.name+(f.active?'':' (arquivado)'),peso:ORIGENS_EM_ORDEM.indexOf(f.name)}))
    .sort((a,b)=>(a.peso<0?99:a.peso)-(b.peso<0?99:b.peso)||a.label.localeCompare(b.label,'pt-BR'))
    .map(({value,label})=>({value,label}));
  const title:Record<string,string>={lead:data.id?'Editar lead':'Uma nova oportunidade',devolver:'Devolver a call para o SDR',meeting:'Agendar uma boa conversa',task:data.id?'Editar tarefa':'Qual é o próximo passo?',won:'Mais uma venda ganha',lost:'O que aprendemos com esta perda?',followup:'Não deixe a conversa esfriar',fee:data.id?'Editar taxa de pagamento':'Nova taxa de pagamento',receipt:'Recebimentos da venda',member:data.id?'Editar pessoa':'Uma nova pessoa no time',resultado:'Como foi a call?',workspace:'Seu workspace, do seu jeito',project:'Adicionar projeto',rule:'Desenhe sua automação',integration:`Configurar ${data.channel}`,field:'Adicionar campo personalizado',saleStatus:'Encerrar registro financeiro',experiment:'Criar teste A/B',feedback:data.kind==='SDR'?'Registrar abordagem do SDR':'Registrar pitch e resultado da call',assign:'Incluir lead em teste A/B',funnel:data.id?'Editar funil de origem':'Novo funil de origem',projectDetails:'Documentar operação e etapas'};
  async function submit(e:React.FormEvent){e.preventDefault();setFormError('');let type='',p={...form};try{
    if(kind==='lead'){type='lead.save';
      // Lead sem nenhuma forma de contato não serve para nada: ninguém
      // consegue falar com ele. A regra vale no cadastro; a importação de
      // venda continua livre, porque lá o contato vem da plataforma.
      /* 15/12: nenhum campo trava o cadastro. O SDR escreve do jeito que
         tiver, e o servidor dá nome ao card se faltar. */
      /* O duplicado que bloqueia é só o lead VIVO: o resto é aviso. Esta é a
         segunda barreira — a primeira é o botão desabilitado —, porque Enter
         no formulário envia sem passar pelo botão. */
      if(duplicado?.bloqueia)throw new Error(duplicado.mensagem);
      p.value=Math.round(Number(p.value||0)*100);if(!data.id)p.sdrId=p.ownerId;p.tags=String(p.tags||'').split(',').map((v:string)=>v.trim()).filter(Boolean);p.stage=['conversation','booking','followup'].includes(data.targetStage)?data.targetStage:(data.id?data.stage:form.stage);}
    if(kind==='task'){type='task.save';if(!p.ownerIds?.length)throw new Error('Selecione ao menos uma pessoa para a tarefa.');p.due=iso(p.due);}
    if(kind==='resultado'){type='call.resultado';if(!p.produto)p.produto=PRODUTO_PADRAO;
      if(!p.resultado)throw new Error('Escolha WIN, LOSS ou FUP.');
      if(p.resultado==='followup')p.followupAt=iso(p.followupAt);
      /* O VALOR vai em CENTAVOS, e a conta é feita aqui porque o campo mostra
         reais. `Math.round` depois de multiplicar, e não antes: 4590,99 em
         ponto flutuante é 459098,99999, e `Math.trunc` perderia um centavo em
         cada venda com centavo quebrado. */
      if(p.resultado==='won'){
        const reais=Number(String(p.valor??'').replace(',','.'));
        if(!Number.isFinite(reais)||reais<=0)throw new Error('Informe o valor da venda.');
        p.valor=Math.round(reais*100);
      }}
    if(kind==='meeting'){type='meeting.save';
      if(!p.dealId)throw new Error('Escolha o lead da call.');
      if(!p.ownerId)throw new Error('Escolha o closer que vai fazer a call.');
      if(!p.start)throw new Error('Escolha um horário livre do closer.');
      p.start=iso(p.start);p.duration=DURACAO_CALL;p.title=tituloDaCall(state,String(p.dealId));p.link='';}
    if(['won','lost','followup'].includes(kind)){const jaGanho=kind==='won'&&state.deals.find(d=>d.id===p.dealId)?.stage==='won';type=jaGanho?'venda.registrar':'lead.move';p.stage=kind;if(kind==='won'){p.gross=Math.round(Number(p.gross)*100);p.discount=Math.round(Number(p.discount||0)*100);}if(kind==='followup')p.followupAt=iso(p.followupAt);}
    if(kind==='won'&&data.followupId){type='followup.win';p.id=data.followupId;}
    if(kind==='fee'){type='fee.save';p.fixed=Math.round(Number(p.fixed||0)*100);}
    if(kind==='receipt'){type='sale.receive';p.id=data.id;p.gross=Math.round(Number(p.gross)*100);p.fee=Math.round(Number(p.fee||0)*100);p.at=iso(p.at);}
    if(kind==='devolver')type='call.devolver';if(kind==='member')type='member.save';
    if(kind==='workspace'){type='settings.save';p.lossReasons=String(p.lossReasons).split('\n').map((v:string)=>v.trim()).filter(Boolean);}
    if(kind==='project')type='project.add';if(kind==='rule')type='rule.save';if(kind==='integration')type='integration.save';if(kind==='field')type='lead.field';if(kind==='saleStatus')type='sale.status';if(kind==='experiment')type='experiment.save';if(kind==='feedback')type='feedback.save';if(kind==='assign')type='experiment.assign';if(kind==='funnel')type='funnel.save';if(kind==='projectDetails'){type='project.save';p.stageNotes=Object.fromEntries(STAGES.map(st=>[st.id,{description:p['desc_'+st.id],exit:p['exit_'+st.id]}]));}
    const result=await mutate(type,p);if(result){if(kind==='lead'&&!data.id&&data.targetStage&&['won','lost','scheduled'].includes(data.targetStage)){const d=result.deals.find(d=>!state.deals.some(x=>x.id===d.id));if(d){setModal({kind:data.targetStage==='scheduled'?'meeting':data.targetStage,data:{dealId:d.id,ownerId:d.ownerId,gross:d.value/100}});return;}}setModal(null);}else setFormError('Não foi possível salvar. Confira o aviso e ajuste os dados.');
  }catch(e){setFormError((e as Error).message);}}
  const matchingFees=state.fees.filter(f=>f.active&&f.project===selectedProject&&f.method===form.method&&f.installments===Number(form.installments)&&f.effectiveAt<=today());const fee=state.fees.find(f=>f.id===form.feeId)||null;const total=Math.max(0,Math.round((Number(form.gross||0)-Number(form.discount||0))*100));const calculation=estimate(total,fee);const receiptClosed=kind==='receipt'&&(data.status!=='Ativa'||data.receipts.reduce((v:number,r:any)=>v+r.gross,0)>=data.amount);
  /* O molde do modal é o componente único: cabeçalho e rodapé fixos, só o
     corpo rolando, e centralização que não come o topo em tela baixa. */
  return <Modal titulo={title[kind]} onFechar={()=>{if(!busy)setModal(null);}} onSubmit={submit} largo={LARGOS.includes(kind)}
    rodape={<><Button onClick={()=>setModal(null)} disabled={busy}>{receiptClosed?'Fechar':'Cancelar'}</Button>{!receiptClosed&&!(kind==='integration'&&!actor.isOwner)&&<Button type="submit" primary disabled={busy}>{busy?<LoaderCircle className="spin" size={15}/>:kind==='won'?<Check size={15}/>:<Plus size={15}/>} {busy?'Salvando…':kind==='integration'?'Salvar configuração':kind==='won'?'Registrar venda':kind==='receipt'?'Confirmar recebimento':kind==='meeting'?'Agendar call':'Salvar'}</Button>}</>}>
    <div className="form-grid">
    {/* Cadastrar e editar divergem de propósito. Cadastrar é o que o SDR faz
        no meio da conversa: nome, como falar com a pessoa, de onde ela veio.
        Valor, produto, closer e etiquetas aparecem depois, na edição, quando
        já se sabe o que responder. "Operação" saiu porque só existe uma, e
        "Empresa" porque o lead aqui é pessoa, não empresa. */}
    {kind==='lead'&&<>{field('name','Nome do lead',{full:true,placeholder:'Como podemos chamar essa pessoa?'})}{field('phone','Telefone / WhatsApp',{type:'tel',placeholder:'(11) 99999-9999'})}
      {/* O aviso de telefone repetido fica DEBAIXO do campo, enquanto se
          digita — e não num alerta depois de clicar em salvar, quando o SDR já
          preencheu a ficha inteira. Lead vivo no pipeline tranca o cadastro
          (dois cards para a mesma pessoa é duas ligações e dois SDRs na mesma
          conversa); cliente, perdido e excluído só avisam. */}
      {!!duplicado&&<div className={`aviso-telefone full ${duplicado.bloqueia?'bloqueia':''}`}>
        <AlertTriangle size={16}/>
        <div><p>{duplicado.mensagem}</p>
          <div className="aviso-telefone-acoes">
            <button type="button" className="text-btn" onClick={()=>{setModal(null);if(duplicado.caso==='lixeira')setPage('lixeira');else openDeal(duplicado.deal.id);}}>
              {duplicado.caso==='lixeira'?'Abrir a lixeira':'Abrir o card de '+duplicado.nome}
            </button>
          </div>
        </div>
      </div>}
      {field('email','E-mail',{placeholder:'Se tiver'})}{field('instagram','Instagram',{placeholder:'@perfil'})}{field('source','Canal de contato',{options:opts(channels),help:'Por onde a conversa está acontecendo.'})}{/* Só o dono escolhe o SDR. Para o resto o lead nasce no nome de quem
         cadastra — o servidor faz isso de qualquer forma, e deixar um select
         aqui seria oferecer uma escolha que vai ser ignorada. */}
      {actor.isOwner&&field('ownerId','Responsável (SDR)',{options:responsaveis,required:true,help:sdrsDaOperacao.length?undefined:'Nenhum SDR cadastrado na operação: a lista mostra a equipe toda.'})}{field('funnelId','Origem do funil',{options:[{value:'',label:'Selecione a origem'},...origensDaOperacao],full:true,help:'De onde esse lead veio. Se não souber, deixe em Outro e escreva nas anotações.'})}{field('iscaId','Isca (o post que trouxe)',{options:[{value:'',label:'Não sei / não veio de isca'},...iscasDaOperacao],full:true,help:iscasDaOperacao.length?'Qual post trouxe esta pessoa. Quem responde a palavra-chave entra sozinho; aqui é para quando ninguém entrou.':'Nenhuma isca cadastrada nesta operação ainda — cadastre na aba Iscas.'})}<BlocoPrequalificacao valor={form.prequal as Prequal|undefined} pesos={state.scorePesos} onChange={v=>set('prequal',v)}/>{data.id&&<>{field('tags','Etiquetas',{full:true,placeholder:'Novo contato, Qualificado',help:'Separe as etiquetas por vírgula.'})}{field('notes','Anotações',{type:'textarea',full:true})}</>}{!data.id&&<label className="checkbox-field full"><input type="checkbox" checked={!!form.reuseContact} onChange={e=>set('reuseContact',e.target.checked)}/>Usar contato existente se telefone, e-mail ou Instagram já estiver cadastrado.</label>}{data.targetStage&&['won','lost','scheduled'].includes(data.targetStage)&&<div className="note-box full">Depois do cadastro, vamos completar os dados necessários para {stageName(data.targetStage)}.</div>}</>}
    {kind==='resultado'&&<>
     <div className="resultado-opcoes full">{RESULTADOS.map(r=><button type="button" key={r.id}
       className={`resultado-opcao ${r.id} ${form.resultado===r.id?'escolhido':''}`}
       onClick={()=>set('resultado',r.id)}>
       <strong>{r.rotulo}</strong><small>{r.descricao}</small>
      </button>)}</div>
     {!!form.resultado&&<>
      {form.resultado!=='followup'&&field('motivo',form.resultado==='won'?'Motivo do win':'Motivo da perda',
        {options:[{value:'',label:'Escolha o motivo'},...motivosDe(form.resultado as ResultadoCall).map(m=>({value:m,label:m}))],required:true,full:true})}
      {form.motivo==='Outro'&&field('motivoOutro','Qual?',{required:true,full:true,placeholder:'Em poucas palavras'})}
      {/* O VALOR VOLTOU em 03/12, e é obrigatório. Ele saiu em 20/11 para não
          criar um segundo número divergindo da plataforma — e o preço disso
          apareceu em 02/12: um lead fechou com valor zero, e a comissão de
          todo mundo naquele card deu zero porque a venda nunca chegou.
          Agora o número entra como PROVISÓRIO e a venda da plataforma tem a
          última palavra quando chegar. */}
      {form.resultado==='won'&&<>
        {field('produto','Produto',{options:PRODUTOS_CALL.map(x=>({value:x,label:x})),full:true})}
        {field('valor','Valor da venda (R$)',{type:'number',min:1,step:'0.01',required:true,full:true,
          help:'O líquido que entra. Vale como provisório até a venda da plataforma se vincular a este lead.'})}
        <div className="note-box full">Este valor já conta nas métricas e no ticket médio. Quando a venda da TMB ou da Cakto for vinculada ao lead, ela passa a valer — e se os dois números forem diferentes, o card mostra a diferença. Venda fora das plataformas se registra em Leads, no botão Adicionar venda.</div>
      </>}
      {form.resultado==='followup'&&<>{field('followupAt','Próximo contato · Brasília',{type:'datetime-local',required:true,full:true})}{field('falta','O que falta pra fechar',{type:'textarea',full:true,placeholder:'O que ficou pendente e o que ele precisa ver antes do sim…'})}</>}
      {field('resumo','O que o lead demonstrou',{type:'textarea',full:true,placeholder:'Resumo curto da call: o que ele falou, o que pesou, o que travou.'})}
      <div className="note-box full">{form.resultado==='won'
        ?'O card vai para WIN e entra em "venda a registrar" no Financeiro. Se a venda vier da Cakto ou da TMB, ela se vincula sozinha a este lead.'
        :form.resultado==='lost'?'O card vai para LOSS. O motivo entra no ranking de perdas por closer nas Métricas.'
        :'O card vai para a coluna FUP com o selo da data e aparece em Follow-ups.'}</div>
     </>}
     {!form.resultado&&<div className="note-box full">Escolha como a call terminou para continuar.</div>}
    </>}
    {kind==='meeting'&&<>{field('dealId','Lead',{options:deals,required:true,full:true})}{closerTravado
      /* O closer não escolhe closer: é ele. E o SDR que clicou num horário na
         agenda de alguém já disse de quem é a call — repetir a pergunta num
         dropdown só dá chance de marcar na agenda errada. */
      ? <div className="horario-escolhido full"><UsersRound size={15}/><span>Call com <strong>{state.members.find(m=>m.id===String(form.ownerId))?.name||'o closer escolhido'}</strong></span></div>
      : field('ownerId','Closer que vai fazer a call',{options:closersParaCall,required:true,full:true,help:closersParaCall.length>1?undefined:'Nenhum membro com função Closer na operação.'})}<MiniAgenda closerId={String(form.ownerId||'')} closerNome={state.members.find(m=>m.id===form.ownerId)?.name||''} valor={String(form.start||'')} onEscolher={v=>set('start',v)} onEscolherCloser={v=>set('ownerId',v)}/>{!!form.start&&<div className="horario-escolhido full"><Clock size={15}/><span>Call marcada para <strong>{rotuloDoHorario(String(form.start))}</strong></span><button type="button" className="text-btn muted" onClick={()=>set('start','')}>trocar</button></div>}{field('notes','Pauta e observações',{type:'textarea',full:true})}<div className="note-box full">O título sai pronto como "Call AdsBorba · nome do lead". O link da chamada é o closer quem coloca, na agenda dele. A oportunidade avança para Call agendada.</div></>}
    {kind==='task'&&<><label className="form-field full"><span>Operação *</span><select aria-label="Operação da tarefa" required disabled={!!data.id} value={form.project} onChange={e=>set('project',e.target.value)}>{state.projects.map(p=><option key={p}>{p}</option>)}</select></label>{field('title','O que precisa ser feito?',{required:true,full:true,placeholder:'Ex.: retomar os leads da campanha de novembro'})}{field('description','Instruções e contexto',{type:'textarea',full:true,placeholder:'Objetivo, materiais de apoio e o que significa concluir essa tarefa…'})}{field('dealId','Lead relacionado',{options:[{value:'',label:'Tarefa interna'},...state.deals.filter(d=>d.project===form.project).map(d=>({value:d.id,label:contactOf(state,d).name}))],full:true})}<RecipientPicker key={form.project} members={eligibleRecipients(state,form.project,actor,state.deals.find(d=>d.id===form.dealId))} teams={state.teams.filter(t=>t.project===form.project)} selected={form.ownerIds||[]} onChange={ids=>set('ownerIds',ids)} single={!!data.id}/>{field('priority','Prioridade',{options:opts(['Alta','Média','Baixa'])})}{field('due','Prazo · Brasília',{type:'datetime-local',required:true})}<div className="note-box full">{data.id?'A edição altera somente esta tarefa individual.':`${form.ownerIds?.length||0} tarefa(s) serão criadas, uma para cada pessoa selecionada.`} Você e os gestores da operação acompanham o andamento; somente o responsável pode concluir.</div></>}
    {kind==='won'&&<><div className="win-banner full"><CheckCircle2 size={25}/><div><strong>Um novo sim para a sua história.</strong><p>Registre a venda e acompanhe o recebimento no financeiro.</p></div></div>{field('gross','Valor bruto (R$)',{type:'number',min:0.01,step:'0.01',required:true})}{field('discount','Desconto (R$)',{type:'number',min:0,step:'0.01'})}{field('method','Forma de pagamento',{options:opts(['Pix','Boleto','Cartão']),required:true})}{field('installments','Parcelas',{options:(form.method==='Cartão'?Array.from({length:24},(_,i)=>i+1):[1]).map(n=>({value:String(n),label:n+'x'}))})}{field('feeId','Plataforma e regra de taxa',{full:true,options:[{value:'',label:'Sem taxa cadastrada'},...matchingFees.map(f=>({value:f.id,label:`${f.platform} · ${f.percent}% + ${money(f.fixed)}${f.anticipation?` + ${f.anticipation}% antecipação`:''}`}))]})}{field('reason','Por que o lead fechou?',{type:'textarea',required:true,full:true,placeholder:'O que pesou na decisão e qual objeção foi resolvida?'})}{field('due','Vencimento / previsão de recebimento',{type:'date',required:true,full:true})}<div className="calculation full"><span>Total da venda <b>{money(total)}</b></span><span>Taxas previstas <b>− {money(calculation.fee)}</b></span><span className="total">Líquido previsto <strong>{money(calculation.net)}</strong></span></div><div className="note-box full">A venda será registrada como pendente. O recebimento é confirmado separadamente, inclusive para entrada ou pagamentos parciais.</div></>}
    {kind==='lost'&&<>{field('lossReason','Motivo da perda',{options:[{value:'',label:'Selecione um motivo'},...opts(state.lossReasons)],full:true,required:true})}{field('notes','Por que não fechou?',{type:'textarea',required:true,full:true,placeholder:'Detalhes que ajudem na próxima negociação…'})}<div className="note-box full">Este lead vai para Follow-up Infinito. Confirme o contexto para a próxima conversa.</div>{field('followupStop','Onde a conversa parou?',{required:true,full:true,options:[{value:'',label:'Escolha'},...FOLLOWUP_STOPS.map(s=>({value:s.id,label:s.label}))]})}{field('followupObjection','Objeção do follow-up',{required:true,full:true,options:[{value:'',label:'Escolha'},...OBJECTIONS.map(o=>({value:o,label:o}))]})}{form.followupObjection==='Outra'&&field('followupOther','Qual foi a objeção?',{required:true,full:true})}{field('lastContact','Data do último contato',{type:'date',required:true,full:true,max:today()})}<div className="note-box full">O histórico será preservado. Você pode reabrir esta oportunidade a qualquer momento.</div></>}
    {kind==='followup'&&<>{field('followupAt','Quando vamos retomar? · Brasília',{type:'datetime-local',full:true,required:true})}{field('notes','Contexto do próximo contato',{type:'textarea',full:true})}<div className="note-box full">O lead também aparece no Follow-up Infinito, com o responsável e o retorno combinado.</div></>}
    {kind==='fee'&&<>{field('project','Operação',{options:opts(state.projects),required:true,full:true})}{field('platform','Nome da plataforma',{full:true,required:true,placeholder:'Ex.: minha plataforma de pagamento'})}{field('method','Forma de pagamento',{options:opts(['Pix','Boleto','Cartão'])})}{field('installments','Quantidade de parcelas',{options:(form.method==='Cartão'?Array.from({length:24},(_,i)=>i+1):[1]).map(n=>({value:String(n),label:n+'x'}))})}{field('percent','Taxa percentual (%)',{type:'number',step:'0.01',min:0,max:100,required:true})}{field('fixed','Tarifa fixa (R$)',{type:'number',step:'0.01',min:0})}{field('anticipation','Taxa adicional de antecipação (%)',{type:'number',step:'0.01',min:0,max:100,help:'Percentual total efetivo cobrado na transação.'})}{field('days','Prazo de recebimento (dias)',{type:'number',min:0,max:365})}{field('effectiveAt','Início da vigência',{type:'date',full:true,required:true})}<div className="note-box full">A alteração vale para novas vendas. As vendas já registradas mantêm uma cópia das taxas originais.</div></>}
    {kind==='receipt'&&<><div className="calculation full"><span>Valor da venda<b>{money(data.amount)}</b></span><span>Já recebido<b>{money(data.receipts.reduce((v:number,r:any)=>v+r.gross,0))}</b></span><span className="total">Saldo<strong>{money(data.amount-data.receipts.reduce((v:number,r:any)=>v+r.gross,0))}</strong></span></div>{data.receipts.length>0&&<div className="receipt-history full"><h4>RECEBIMENTOS REGISTRADOS</h4>{data.receipts.map((r:any)=><div key={r.id}><span>{stamp(r.at,true)}<small>{r.note}</small></span><b>{money(r.gross)}<small>Líquido {money(r.net)}</small></b></div>)}</div>}{!receiptClosed&&<>{field('gross','Valor recebido (R$)',{type:'number',min:0.01,step:'0.01',required:true})}{field('fee','Taxa efetiva (R$)',{type:'number',min:0,step:'0.01',required:true})}{field('at','Data do recebimento · Brasília',{type:'datetime-local',required:true,full:true})}{field('note','Observação',{type:'textarea',full:true})}</>}{data.status==='Ativa'&&<button type="button" className="text-btn red-text full" onClick={()=>setModal({kind:'saleStatus',data:{id:data.id,status:data.receipts.length?'Estornada':'Cancelada'}})}>{data.receipts.length?'Registrar estorno integral':'Cancelar venda'}</button>}{data.status!=='Ativa'&&<Badge color="red">{data.status}</Badge>}</>}
    {kind==='member'&&<><div className="project-grants full"><h4>OPERAÇÕES LIBERADAS</h4><p>Esta pessoa só acessa os projetos selecionados abaixo.</p>{allState.projects.map(project=><label className="checkbox-field" key={project}><input type="checkbox" checked={(form.projects||[]).includes(project)} disabled={data.id===allState.ownerId} onChange={e=>set('projects',e.target.checked?[...(form.projects||[]),project]:(form.projects||[]).filter((p:string)=>p!==project))}/>{project}</label>)}</div>{field('name','Nome',{required:true,full:true})}{field('email','E-mail usado para entrar',{type:'email',required:true,full:true})}{field('role','Nível de acesso',{options:opts(['Administrador','Gestor','SDR','Closer','Suporte/CS','Editor']),full:true})}{field('funcao','Função na operação',{options:[{value:'',label:'Sem função definida'},{value:'SDR',label:'SDR'},{value:'Closer',label:'Closer'}],full:true})}{[['allLeads','Pode visualizar todos os leads das operações liberadas'],['finance','Pode acessar o financeiro'],['export','Pode exportar dados'],['active','Cadastro ativo']].map(([key,label])=><label className="checkbox-field full" key={key}><input type="checkbox" checked={!!form[key]} onChange={e=>set(key,e.target.checked)}/>{label}</label>)}
      {/* COMISSÃO. Aqui fica só a MARCA de sênior: desde 28/11 a regra é a
          divisão de um bolo só (dono 50%, papel comum 5% e 10%, e o que sobra
          dividido igualmente entre os sêniores), e os percentuais moram em
          Administração > Divisão e comissões. Percentual por pessoa nessa
          regra faria uma venda fechar diferente da outra. */}
      <div className="project-grants full"><h4>COMISSÃO</h4><p>Sênior não recebe pelo papel: a parte dele é o que sobra dos {'{'}100 - (state.divisao?.donoPercent ?? 50){'}'}% da equipe, dividido igualmente com os outros sêniores. Os percentuais ficam em Administração &gt; Divisão e comissões.</p></div>
      <label className="checkbox-field full"><input type="checkbox" checked={!!form.senior} onChange={e=>set('senior',e.target.checked)}/>Sênior — divide o que sobra da parte da equipe, participando da venda ou não</label>
      <div className="note-box full">O cadastro define as permissões internas. Compartilhe o acesso ao site separadamente para permitir a entrada dessa pessoa.</div></>}
    {kind==='workspace'&&<>{field('name','Nome do workspace',{full:true,required:true})}{field('workingStart','Início do expediente',{type:'time',required:true})}{field('workingEnd','Fim do expediente',{type:'time',required:true})}{field('slaHours','SLA de atendimento (horas)',{type:'number',min:1,max:168,full:true})}{field('lossReasons','Motivos de perda',{type:'textarea',full:true,help:'Um motivo por linha.'})}<label className="checkbox-field full"><input type="checkbox" checked={form.verComo!==false} onChange={e=>set('verComo',e.target.checked)}/>Permitir que o Administrador use o "Ver como" (olhar o CRM pelos olhos de um SDR ou Closer)</label><label className="checkbox-field full"><input type="checkbox" checked={form.instagramDms===true} onChange={e=>set('instagramDms',e.target.checked)}/>Gravar as DMs do Instagram no CRM (desligado, o relay continua recebendo e nada novo é gravado; as conversas já guardadas não somem)</label></>}
    {kind==='project'&&<>{field('name','Nome da operação',{required:true,full:true})}{field('description','Descreva a operação',{type:'textarea',full:true,placeholder:'Oferta, público e objetivo comercial…'})}<div className="note-box full">A nova operação nasce com acesso exclusivo do proprietário. Libere a equipe depois, em Equipe.</div></>}
    {kind==='field'&&<>{field('key','Nome do campo',{required:true,full:true})}{field('value','Valor',{full:true})}</>}
    {kind==='rule'&&<>{field('project','Operação',{options:opts(state.projects),required:true,full:true})}{field('name','Nome da automação',{required:true,full:true})}{field('description','Descrição',{full:true})}{field('event','Quando acontecer…',{full:true,options:[{value:'lead_created',label:'Um lead for cadastrado'},{value:'stage_changed',label:'A etapa for alterada'},{value:'no_reply',label:'Um lead ficar sem interação'},{value:'sla',label:'Uma tarefa vencer o prazo'}]})}{field('stage','Se estiver nesta etapa…',{options:[{value:'',label:'Qualquer etapa'},...STAGES.map(s=>({value:s.id,label:s.name}))],full:true})}{field('action','Executar ação…',{options:[{value:'task',label:'Criar tarefa / registrar alerta'},{value:'followup',label:'Criar tarefa e mover para FUP'}],full:true})}{field('hours',form.event==='no_reply'?'Após quantas horas sem interação?':'Prazo da nova tarefa (horas)',{type:'number',min:1,max:720,full:true,required:true})}<div className="note-box full">A regra de SLA registra alertas sobre tarefas vencidas. O acompanhamento de tempo executa enquanto o CRM estiver aberto; o envio externo requer integração ativa.</div></>}
    {kind==='integration'&&<>{field('project','Operação',{options:opts(state.projects),required:true,full:true})}<div className="integration-modal-status full"><Badge color="orange">Aguardando conexão</Badge><p>{integrationInfo.find(x=>x.name===data.channel)?.requirements}</p></div>{field('account','Conta / identificação de referência',{full:true,placeholder:data.channel==='Instagram'?'@seuperfil':'Nome ou identificação da conta'})}{field('notes','Observações de configuração',{type:'textarea',full:true,help:'Não cole senhas ou tokens neste campo.'})}<div className="note-box full">Esta etapa salva a identificação do canal. Para ativar a integração, será necessário configurar a autenticação oficial e validar o recebimento de eventos. Este site privado também precisa de uma entrada autenticada apropriada para webhooks externos.</div></>}
    {kind==='experiment'&&<>{field('project','Operação',{options:opts(state.projects),required:true,full:true})}{field('name','Nome do teste',{required:true,full:true})}{field('kind','O que vamos testar?',{options:[{value:'SDR',label:'Abordagem / aquecimento de SDR'},{value:'Closer',label:'Pitch de closer'}],full:true})}{field('funnelId','Público de origem',{options:[{value:'',label:'Todos os funis desta operação'},...state.funnels.filter(f=>f.project===form.project).map(f=>({value:f.id,label:f.name}))],full:true})}{field('hypothesis','Hipótese',{type:'textarea',full:true,required:true,placeholder:'Ex.: enviar o vídeo antes da call aumenta a taxa de agendamento.'})}{field('variantA','Versão A · controle',{type:'textarea',full:true,required:true})}{field('variantB','Versão B · alternativa',{type:'textarea',full:true,required:true})}<div className="note-box full">Novos leads elegíveis recebem A ou B por sorteio 50/50. A versão fica registrada e não pode ser trocada. O indicador principal será {form.kind==='SDR'?'agendamento de call':'venda ganha'}. Leads abertos continuam no denominador.</div></>}
    {kind==='assign'&&<>{field('experimentId','Teste ativo',{required:true,full:true,options:[{value:'',label:'Selecione um teste'},...state.experiments.filter(e=>e.status==='Ativo'&&e.project===selectedProject&&(!e.funnelId||e.funnelId===state.deals.find(d=>d.id===form.dealId)?.funnelId)).map(e=>({value:e.id,label:e.name}))]})}{field('variant','Forma de atribuição',{options:[{value:'',label:'Sortear A/B (recomendado)'},...(['Administrador','Gestor'].includes(actor.role)?[{value:'A',label:'Manual · versão A'},{value:'B',label:'Manual · versão B'}]:[])],full:true})}<div className="note-box full">Atribuições manuais ficam identificadas e são excluídas do comparativo aleatório.</div></>}
    {kind==='devolver'&&<>{field('motivo','Por que está devolvendo?',{options:MOTIVOS_DEVOLUCAO,required:true,full:true,help:'O motivo vira ranking na tela de Métricas, então escolha o que mais se aproxima.'})}{field('detalhe','O que aconteceu (opcional)',{type:'textarea',full:true,placeholder:'Fica no histórico do lead.'})}</>}
    {kind==='feedback'&&<>{field('dealId','Lead',{options:deals,required:true,full:true})}{field('experimentId','Teste A/B utilizado',{full:true,options:[{value:'',label:'Sem teste vinculado'},...(state.deals.find(d=>d.id===form.dealId)?.experimentAssignments||[]).flatMap(a=>{const e=state.experiments.find(e=>e.id===a.experimentId&&e.kind===form.kind);return e?[{value:e.id,label:`${e.name} · versão ${a.variant}`}]:[];})]})}{field('pitch',form.kind==='Closer'?'Pitch realizado':'Abordagem utilizada',{type:'textarea',required:true,full:true,placeholder:'Registre o que realmente foi apresentado ao lead.'})}{form.kind==='SDR'&&<>{field('action','Ação para elevar a consciência',{required:true,full:true,placeholder:'Ex.: elevei o nível de consciência com vídeo no YouTube'})}{field('resourceUrl','Link do vídeo ou material',{type:'url',full:true,placeholder:'https://www.youtube.com/…'})}</>}{field('awarenessBefore','Consciência antes',{options:opts(AWARENESS),required:true})}{field('awarenessAfter','Consciência depois',{options:opts(AWARENESS),required:true})}{field('outcome','Resultado observado',{full:true,options:[{value:'qualified',label:'Qualificado / avançou'},{value:'followup',label:'Precisa de follow-up'},{value:'won',label:'Fechou a compra'},{value:'lost',label:'Não fechou'}]})}{field('reason','Por que avançou, fechou ou não fechou?',{type:'textarea',required:true,full:true})}{field('objections','Objeções levantadas',{type:'textarea',full:true})}<div className="note-box full">O nível de consciência é uma avaliação registrada pela equipe. Salvar este relato preserva o aprendizado; a venda e a etapa são atualizadas separadamente no pipeline.</div></>}
    {kind==='funnel'&&<>{field('project','Operação',{required:true,full:true,options:opts(state.projects)})}{field('name','Nome do funil de origem',{required:true,full:true})}{field('description','Descrição',{type:'textarea',required:true,full:true})}{field('entry','Como o lead entra',{type:'textarea',full:true})}{field('qualification','O que o SDR precisa identificar',{type:'textarea',full:true})}{field('nextStep','Próximo passo esperado',{type:'textarea',full:true})}</>}
    {kind==='projectDetails'&&<>{field('description','Sobre esta operação',{type:'textarea',full:true})}{STAGES.map(st=><React.Fragment key={st.id}><div className="full"><StageBadge stage={st.id}/></div>{field('desc_'+st.id,'Objetivo da etapa',{type:'textarea',required:true,full:true})}{field('exit_'+st.id,'Critério de saída',{type:'textarea',required:true,full:true})}</React.Fragment>)}</>}
    {kind==='saleStatus'&&<><div className="note-box full">{data.status==='Estornada'?'Registrar estorno integral remove esta venda e seus recebimentos dos totais ativos. O histórico permanece disponível.':'Cancelar a venda remove o valor dos totais ativos. O histórico permanece disponível.'} Esta ação registra o estado no CRM; não movimenta dinheiro na plataforma de pagamento.</div>{field('note','Motivo',{type:'textarea',full:true,required:true})}</>}
  </div>{formError&&<div className="form-error" role="alert">{formError}</div>}</Modal>;
}
function Operations(){const{allState:state,actor,setProject,setPage,setModal}=useCRM();return <><div className="owner-banner"><span className="owner-symbol"><ShieldCheck size={25}/></span><div><h3>{actor.isOwner?'Uma visão completa, só sua.':'Seu acesso acompanha sua operação.'}</h3><p>{actor.isOwner?'Você é o proprietário. Novos projetos começam privados; cada pessoa só vê as operações que você marcar em Equipe.':'Seu perfil tem acesso apenas aos projetos liberados pelo proprietário. Dados de outras operações não são enviados para sua sessão.'}</p></div><Badge color="purple">{actor.isOwner?'Acesso global exclusivo':`${state.projects.length} operações liberadas`}</Badge></div><div className="operations-grid">{state.projects.map((project,i)=>{const deals=state.deals.filter(d=>d.project===project),members=state.members.filter(m=>(m.projects||[]).includes(project)||m.id===state.ownerId),sales=state.sales.filter(s=>s.status==='Ativa'&&deals.some(d=>d.id===s.dealId));return <article className="panel operation-card" key={project}><div className="operation-card-top"><span className="operation-letter" style={{color:colors[i%colors.length],background:colors[i%colors.length]+'14'}}>{initials(project)}</span><Badge color="gray"><ShieldCheck size={10}/>Acesso restrito</Badge></div><h2>{project}</h2><p>{state.projectDetails[project]?.description}</p><div className="operation-stats"><span><b>{deals.length}</b>Oportunidades</span><span><b>{deals.filter(d=>d.stage==='won').length}</b>Vendas ganhas</span><span><b>{members.length}</b>Pessoas</span></div>{(actor.isOwner||actor.finance)&&<div className="operation-revenue"><span>Receita da operação</span><strong>{money(sales.reduce((v,s)=>v+s.amount,0))}</strong></div>}<div className="operation-team"><div className="avatar-stack">{members.slice(0,4).map((m,j)=><Avatar key={m.id} name={m.name} index={j} size="tiny"/>)}</div><span>{members.length===1?'Somente o proprietário':'Equipe autorizada'}</span></div><div className="operation-actions"><Button primary onClick={()=>{setProject(project);setPage('dashboard');}}>Abrir operação <ArrowRight size={14}/></Button>{actor.isOwner&&<button className="icon-btn" title="Descrever operação e etapas" onClick={()=>setModal({kind:'projectDetails',data:{project}})}><Settings2 size={17}/></button>}</div></article>;})}{actor.isOwner&&<button className="new-rule" onClick={()=>setModal({kind:'project'})}><div><Plus size={24}/></div><h3>Uma nova operação</h3><p>Separe público, equipe, funis e resultados.</p></button>}</div><Panel title="Como o acesso funciona" subtitle="O projeto é a fronteira de acesso, mesmo entre pessoas com o mesmo cargo." className="access-explanation"><div className="access-grid"><div><ShieldCheck size={19}/><h4>Proprietário</h4><p>Vê todas as operações, cria projetos e define exatamente quem entra em cada um.</p></div><div><Users size={19}/><h4>Equipe da operação</h4><p>Vê somente os projetos liberados. SDR, closer e gestor seguem as permissões internas desses projetos.</p></div><div><Folder size={19}/><h4>Dados separados</h4><p>Leads, conversas, arquivos, taxas, relatórios e testes A/B ficam vinculados à sua operação.</p></div></div></Panel></>;}
function Funnels(){const{state,actor,filters,mutate,setModal,busy}=useCRM();return <FunnelWorkspace state={state} actor={actor} project={filters.project} busy={busy} mutate={mutate} edit={f=>setModal({kind:'funnel',data:f})} editStages={project=>setModal({kind:'projectDetails',data:{project}})}/>;}
/**
 * Testes A/B virou duas telas numa: Desempenho na frente, Experimentos atrás.
 *
 * A troca é de 21/11. O que o dono abre todo dia é o número de cada pessoa;
 * o teste A/B é consulta de vez em quando. Quem abre primeiro é o que se usa
 * mais — e em 23/11 o menu passou a chamar a tela de Desempenho, porque era
 * isso que a equipe estava procurando ali. A rota segue `experiments`: mudar
 * o id da página invalidaria o endereço que cada um tem guardado.
 *
 * O Desempenho é SÓ do dono e de quem tem papel de Administrador — é a única
 * tela onde uma pessoa vê o número de todas as outras. Gestor continua
 * entrando na tela e cai direto em Experimentos; a aba nem aparece para ele, e
 * `/api/desempenho` recusa de todo jeito.
 */
function TestesEDesempenho(){
  const{actor,state,setModal}=useCRM();
  const podeVerDesempenho=ehAdmin(actor);
  const[aba,setAba]=useState<'desempenho'|'experimentos'>(podeVerDesempenho?'desempenho':'experimentos');
  const mostrando=podeVerDesempenho?aba:'experimentos';
  return <>
    {podeVerDesempenho&&<div className="tabs">
      <button className={mostrando==='desempenho'?'active':''} onClick={()=>setAba('desempenho')}>Desempenho</button>
      <button className={mostrando==='experimentos'?'active':''} onClick={()=>setAba('experimentos')}>Experimentos</button>
    </div>}
    {mostrando==='desempenho'
      ? <Desempenho projetos={state.projects}/>
      : <><div className="section-toolbar"><span className="toolbar-meta">Um teste por vez, atribuição 50/50, resultado por lead.</span>{['Administrador','Gestor'].includes(actor.role)&&<Button primary onClick={()=>setModal({kind:'experiment'})}><Plus size={17}/>Novo teste A/B</Button>}</div><Experiments/></>}
  </>;
}

function Experiments(){const{state,setModal,mutate,actor}=useCRM();const[role,setRole]=useState(''),[feedbackRole,setFeedbackRole]=useState('');const tests=state.experiments.filter(e=>!role||e.kind===role);return <><div className="experiment-intro"><span className="experiment-intro-icon"><BarChart3 size={27}/></span><div><span className="eyebrow">APRENDA COM CADA CONVERSA</span><h2>Menos achismo. Mais aprendizado.</h2><p>Teste uma abordagem por vez, acompanhe a versão de cada lead e registre o que aconteceu.</p></div><div className="ab-symbol"><span>A</span><i>vs</i><span>B</span></div></div><div className="section-toolbar"><div className="view-switch"><button className={!role?'active':''} onClick={()=>setRole('')}>Todos</button><button className={role==='SDR'?'active':''} onClick={()=>setRole('SDR')}>Abordagens SDR</button><button className={role==='Closer'?'active':''} onClick={()=>setRole('Closer')}>Pitches Closer</button></div><span className="toolbar-meta">Atribuição aleatória 50/50 · resultado por lead</span></div><div className="experiment-list">{tests.map(e=>{const stats=experimentStats(state,e),[a,b]=stats;const signal=a.total>=30&&b.total>=30&&(a.low>b.high||b.low>a.high);return <article className="panel experiment-card" key={e.id}><div className="experiment-heading"><div><div className="inline-actions"><Badge color={e.kind==='SDR'?'blue':'purple'}>{e.kind}</Badge><span className="operation-label">{e.project}</span></div><h3>{e.name}</h3><p>{e.hypothesis}</p></div><div className="inline-actions"><Badge color={e.status==='Ativo'?'green':e.status==='Pausado'?'orange':'gray'}>{e.status}</Badge>{['Administrador','Gestor'].includes(actor.role)&&<button className="icon-btn" title={e.status==='Ativo'?'Pausar teste':'Ativar teste'} onClick={()=>void mutate('experiment.status',{id:e.id,status:e.status==='Ativo'?'Pausado':'Ativo'})}>{e.status==='Ativo'?<Pause size={16}/>:<Play size={16}/>}</button>}</div></div><div className="experiment-variants">{stats.map((r,i)=><div key={r.variant} className={`variant variant-${r.variant.toLowerCase()}`}><div className="variant-title"><span>{r.variant}</span><strong>{i===0?'Controle':'Alternativa'}</strong><small>{r.total} leads sorteados</small></div><p>{i===0?e.variantA:e.variantB}</p><div className="variant-measure"><strong>{(r.rate*100).toLocaleString('pt-BR',{maximumFractionDigits:1})}%</strong><span>{e.metric==='won'?'conversão em venda':'agendamento de call'}<small>{r.success} de {r.total} leads</small></span></div><div className="variant-track"><i style={{width:r.rate*100+'%'}}/></div><div className="variant-meta"><span>{r.open} ainda em aberto</span><span>{r.manual} manuais, fora da comparação</span></div><small className="confidence">Intervalo de 95%: {(r.low*100).toFixed(1)}%–{(r.high*100).toFixed(1)}%</small></div>)}</div><div className="experiment-foot"><span><Activity size={14}/>{signal?`Sinal favorável à versão ${a.low>b.high?'A':'B'}; revise os relatos antes de decidir.`:'Em aprendizado · ainda sem evidência suficiente para declarar uma vencedora.'}</span><small>O indicador considera oportunidades sorteadas visíveis para seu perfil. Registros manuais são separados.</small></div></article>;})}</div>{tests.length===0&&<Panel title="Seu primeiro experimento"><Empty title="O que você quer descobrir?" text="Compare dois pitches ou duas ações de SDR dentro de uma operação." action={['Administrador','Gestor'].includes(actor.role)?<Button primary onClick={()=>setModal({kind:'experiment'})}><Plus size={15}/>Criar teste A/B</Button>:undefined}/></Panel>}<Panel title="Aprendizados do comercial" subtitle="Pitch, motivo do resultado e evolução de consciência registrados pela equipe." className="feedback-panel" action={<Select label="Perfil do relato" value={feedbackRole} onChange={setFeedbackRole}><option value="">SDR e Closer</option><option>SDR</option><option>Closer</option></Select>}><FeedbackList feedback={state.feedback.filter(f=>!feedbackRole||f.kind===feedbackRole).slice(0,30)}/></Panel><div className="note-box wide"><BarChart3 size={18}/><div><b>O que o teste mede</b><p>SDR: calls agendadas depois da atribuição. Closer: vendas registradas depois da atribuição. Leads ainda em aberto permanecem na amostra. Os intervalos mostram a incerteza; uma diferença pequena em poucos leads não define uma versão vencedora.</p></div></div></>;}
function FeedbackList({feedback}:{feedback:Feedback[]}){const{state,openDeal}=useCRM();return <div className="feedback-list">{feedback.map(f=>{const d=state.deals.find(d=>d.id===f.dealId);return <article key={f.id}><div className="feedback-heading"><Avatar name={f.actorName} size="small"/><div><b>{f.actorName}</b><small>{f.kind} · {stamp(f.at,true)}</small></div><Badge color={f.outcome==='won'?'green':f.outcome==='lost'?'red':'blue'}>{{won:'Fechou',lost:'Não fechou',followup:'Follow-up',qualified:'Qualificado'}[f.outcome]}</Badge></div>{d&&<button className="text-btn feedback-lead" onClick={()=>openDeal(d.id)}>{contactOf(state,d).name} <ArrowUpRight size={12}/></button>}<div className="feedback-text"><b>{f.kind==='Closer'?'Pitch realizado':'Abordagem'}</b><p>{f.pitch}</p><b>Motivo do resultado</b><p>{f.reason}</p>{f.action&&<><b>Ação de consciência</b><p>{f.action}</p></>}{f.objections&&<><b>Objeções</b><p>{f.objections}</p></>}</div>{f.resourceUrl&&<a className="resource-link" href={f.resourceUrl} target="_blank" rel="noreferrer"><Play size={13}/>Abrir material utilizado <ExternalLink size={12}/></a>}<div className="awareness-change"><span>{f.awarenessBefore}</span><ArrowRight size={12}/><span>{f.awarenessAfter}</span></div>{f.experimentId&&<Badge color="purple">{state.experiments.find(e=>e.id===f.experimentId)?.name} · versão {f.variant}</Badge>}</article>;})}{feedback.length===0&&<Empty title="As conversas vão gerar aprendizados" text="Na ficha do lead, use Registrar abordagem para documentar ações do SDR e pitches do closer."/>}</div>;}
function LeadPerformance({deal}:{deal:Deal}){const{state,setModal,actor}=useCRM();const entries=state.feedback.filter(f=>f.dealId===deal.id);return <div className="lead-performance"><div className="awareness-summary"><Sparkles size={20}/><div><small>NÍVEL DE CONSCIÊNCIA ATUAL</small><b>{deal.awareness||'Não identificado'}</b></div></div><div className="performance-actions">{(actor.isOwner||['SDR','Gestor','Administrador'].includes(actor.role))&&<Button small onClick={()=>setModal({kind:'feedback',data:{dealId:deal.id,kind:'SDR'}})}><MessageCircle size={14}/>Registrar ação SDR</Button>}{(actor.isOwner||['Closer','Gestor','Administrador'].includes(actor.role))&&<Button small onClick={()=>setModal({kind:'feedback',data:{dealId:deal.id,kind:'Closer'}})}><Video size={14}/>Registrar pitch</Button>}</div><div className="assigned-experiments"><div className="inline-between"><h4>TESTES DESTE LEAD</h4><button className="text-btn" onClick={()=>setModal({kind:'assign',data:{dealId:deal.id}})}><Plus size={12}/>Incluir em teste</button></div>{(deal.experimentAssignments||[]).map(a=>{const e=state.experiments.find(e=>e.id===a.experimentId);return e?<div className="assigned-test" key={e.id}><Badge color={a.variant==='A'?'blue':'purple'}>Versão {a.variant}</Badge><strong>{e.name}</strong><small>{a.method==='random'?'Sorteio 50/50':'Atribuição manual'} · {stamp(a.at)}</small><p>{a.variant==='A'?e.variantA:e.variantB}</p></div>:null;})}{!deal.experimentAssignments?.length&&<p className="form-help">Este lead ainda não participa de um teste.</p>}</div><FeedbackList feedback={entries}/></div>;}
