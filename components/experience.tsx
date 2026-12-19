'use client';

import {useEffect,useRef,useState} from 'react';
import {Check,Globe,Moon,Play,Sun,Upload,Volume2,VolumeX,Sparkles} from 'lucide-react';
import {PushSettings,type usePushDoAparelho} from './aviso-venda';

// Três sons, e nada além deles: venda ganha marcada na mão, venda nova que
// entrou pela plataforma e call do closer. Clique, salvamento e erro são mudos
// — som a cada interação vira ruído, e o aviso visual já diz a mesma coisa.
// Cada um tem o seu interruptor, porque interromper por dinheiro, por
// compromisso e por confirmação de clique são três decisões diferentes.
type Sound='win'|'venda'|'call';

/**
 * As quatro opções de som de venda, sintetizadas em `scripts/gerar-sons.mjs`.
 *
 * Nenhuma é arquivo de terceiro. O som de caixa da Utmify, o da Hotmart e o da
 * Kiwify são deles, e "achei no YouTube" não é licença: "Caixa forte" foi
 * CONSTRUÍDO aqui, de ruído e seno, no estilo que o Gui pediu.
 *
 * A PRIMEIRA da lista é a padrão (ver `PADRAO_SOM`).
 */
export const SONS_DE_VENDA=[
  {id:'forte',nome:'Caixa forte',descricao:'A gaveta batendo e duas moedas agudas por cima. Alto, brilhante, um segundo.'},
  {id:'caixa',nome:'Caixa registradora',descricao:'As duas notas da gaveta abrindo, com o tilintar.'},
  {id:'moeda',nome:'Moeda na bancada',descricao:'Um toque agudo e curto. O mais discreto dos quatro com volume alto.'},
  {id:'sino',nome:'Sino suave',descricao:'Duas notas, sem metal. Para quem atende call com o CRM aberto.'},
] as const;
/* O som de quem nunca escolheu. Quem já escolheu continua com o dele: a
   escolha mora no `localStorage` e trocar o padrão não a desfaz. */
export const PADRAO_SOM='forte';
/** Teto do arquivo próprio. Ele vive no navegador, e o `localStorage` tem uns
 *  cinco megabytes no total — meio mega em base64 vira uns 680 kB guardados. */
export const TETO_SOM=500*1024;
export function useExperience(){
  // Desligado por padrão: só toca para quem ligar de propósito.
  const [enabled,setEnabled]=useState(false),[volume,setVolume]=useState(35),[glass,setGlass]=useState('full'),[compact,setCompact]=useState(false),[enxuto,setEnxuto]=useState(false),[status,setStatus]=useState('Pronto para testar');
  // O aviso de venda nova nasce LIGADO, diferente do resto: dinheiro entrando
  // é a única coisa que interrompe quem está trabalhando por merecimento.
  const [avisoVenda,setAvisoVenda]=useState(true);
  // Aviso de call do closer: card grande, som e banner. Também nasce ligado.
  const [avisoCall,setAvisoCall]=useState(true);
  /* A cor dos horários livres na Agenda. Azul da marca por padrão; a escolha
     é de cada pessoa, e vira variável CSS aplicada na hora. */
  const [corAgenda,setCorAgenda]=useState('azul');
  /* Qual som toca quando entra venda, e o arquivo que a pessoa subiu (guardado
     neste navegador como data URL — no documento do CRM ele somaria meio mega
     a uma leitura que já é cara). */
  const [somVenda,setSomVenda]=useState(PADRAO_SOM);
  const [meuSom,setMeuSom]=useState('');
  const [nomeDoMeuSom,setNomeDoMeuSom]=useState('');
  const audio=useRef<HTMLAudioElement|null>(null),last=useRef(0);
  useEffect(()=>{setEnabled(localStorage.getItem('nexo-sounds')==='on');setAvisoVenda(localStorage.getItem('nexo-aviso-venda')!=='off');setAvisoCall(localStorage.getItem('nexo-aviso-call')!=='off');setCorAgenda(localStorage.getItem('nexo-cor-agenda')||'azul');const v=Number(localStorage.getItem('nexo-volume')??35);setVolume(Number.isFinite(v)?Math.max(0,Math.min(100,v)):35);setEnxuto(localStorage.getItem('nexo-menu-enxuto')==='on');setGlass(localStorage.getItem('nexo-glass')==='soft'?'soft':'full');setCompact(localStorage.getItem('nexo-compact')==='true');
    setSomVenda(localStorage.getItem('nexo-som-venda')||PADRAO_SOM);
    try{setMeuSom(localStorage.getItem('nexo-som-arquivo')||'');setNomeDoMeuSom(localStorage.getItem('nexo-som-arquivo-nome')||'');}catch{/* navegador sem storage */}},[]);
  /* `qual` existe por causa da prévia: clicar em "Ouvir" escolhe a opção E
     toca, e o `play` leria o estado ANTERIOR — o React só confirma a troca no
     próximo render. O resultado era cada botão tocando o som de cima. */
  function play(kind:Sound='win',test=false,qual?:string){
    const el=audio.current;
    /* Cada aviso tem o seu interruptor. Venda usa o de venda; CALL usa o de
       call, que nasce ligado — perder uma call marcada custa mais caro do que
       um susto. O resto da interface segue mudo para quem desligou os sons. */
    const ligado=kind==='venda'?avisoVenda:kind==='call'?avisoCall:enabled;
    if(!el||(!ligado&&!test)||(!test&&performance.now()-last.current<80))return;
    last.current=performance.now();el.pause();
    /* A venda toca o som escolhido; "meu" só vale se o arquivo estiver mesmo
       guardado — senão cai no padrão em vez de ficar mudo sem explicação. */
    const escolha=qual??somVenda;
    el.src=kind==='venda'
      ?(escolha==='meu'&&meuSom?meuSom:`/sounds/venda-${SONS_DE_VENDA.some(s=>s.id===escolha)?escolha:PADRAO_SOM}.wav`)
      :`/sounds/${kind}.wav`;
    el.volume=volume/100;
    if(test)setStatus('Reproduzindo prévia…');
    void el.play().then(()=>{if(test)setStatus(volume===0?'Volume em zero. Aumente para ouvir.':'Prévia reproduzida');}).catch(()=>{if(test)setStatus('O navegador bloqueou o áudio. Clique em testar novamente.');});
  }
  /* A escolha vira atributo no `.app`, e o CSS faz o resto: trocar a cor não
     repinta componente nenhum, só muda a variável. */
  useEffect(()=>{document.querySelector('.app')?.setAttribute('data-cor-agenda',corAgenda);},[corAgenda]);
  /** Guarda o arquivo da pessoa. Devolve o motivo quando não dá. */
  async function usarMeuSom(arquivo:File){
    if(!/^audio\//.test(arquivo.type))return 'Esse arquivo não é de áudio.';
    if(arquivo.size>TETO_SOM)return `O arquivo tem ${(arquivo.size/1024).toFixed(0)} kB. O limite é ${TETO_SOM/1024} kB.`;
    const dados=await new Promise<string>((ok,falhou)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=()=>falhou(new Error('leitura'));r.readAsDataURL(arquivo);}).catch(()=>'');
    if(!dados)return 'Não consegui ler o arquivo.';
    try{localStorage.setItem('nexo-som-arquivo',dados);localStorage.setItem('nexo-som-arquivo-nome',arquivo.name);}
    catch{return 'Não coube no armazenamento deste navegador. Tente um arquivo menor.';}
    setMeuSom(dados);setNomeDoMeuSom(arquivo.name);
    setSomVenda('meu');localStorage.setItem('nexo-som-venda','meu');
    return '';
  }

  return {enabled,volume,glass,compact,enxuto,status,play,avisoVenda,corAgenda,somVenda,meuSom,nomeDoMeuSom,usarMeuSom,
    setSomVenda:(v:string)=>{setSomVenda(v);localStorage.setItem('nexo-som-venda',v);},
    tirarMeuSom:()=>{setMeuSom('');setNomeDoMeuSom('');try{localStorage.removeItem('nexo-som-arquivo');localStorage.removeItem('nexo-som-arquivo-nome');}catch{/* sem storage */}setSomVenda(PADRAO_SOM);localStorage.setItem('nexo-som-venda',PADRAO_SOM);},
    setCorAgenda:(v:string)=>{setCorAgenda(v);localStorage.setItem('nexo-cor-agenda',v);
      document.querySelector('.app')?.setAttribute('data-cor-agenda',v);},
    tocarVenda:()=>play('venda'),
    tocarCall:()=>play('call'),
    avisoCall,setAvisoCall:(v:boolean)=>{setAvisoCall(v);localStorage.setItem('nexo-aviso-call',v?'on':'off');},
    setAvisoVenda:(v:boolean)=>{setAvisoVenda(v);localStorage.setItem('nexo-aviso-venda',v?'on':'off');},
    setEnabled:(v:boolean)=>{setEnabled(v);localStorage.setItem('nexo-sounds',v?'on':'off');if(!v)audio.current?.pause();},
    setVolume:(v:number)=>{setVolume(v);localStorage.setItem('nexo-volume',String(v));},
    setGlass:(v:string)=>{setGlass(v);localStorage.setItem('nexo-glass',v);},
    setCompact:(v:boolean)=>{setCompact(v);localStorage.setItem('nexo-compact',String(v));},
    /* Menu em cinco blocos. Desligado por padrao: ninguem perde de vista um
       botao que ja sabia onde ficava sem ter pedido. */
    setEnxuto:(v:boolean)=>{setEnxuto(v);localStorage.setItem('nexo-menu-enxuto',v?'on':'off');},
    audio:<audio ref={audio} id="interface-audio" preload="none" aria-hidden="true"/>,
  };
}

/**
 * O arquivo de som da pessoa.
 *
 * Fica guardado NESTE NAVEGADOR: meio megabyte de áudio dentro do documento
 * do CRM seria meio megabyte a mais em cada leitura de uma rota que já é cara
 * — e som de aviso é gosto de cada um, não configuração da equipe.
 */
function SubirMeuSom({experience:e}:{experience:ReturnType<typeof useExperience>}){
 const [erro,setErro]=useState('');
 return <div className="som-upload">
  <label className="btn">
   <Upload size={14}/>{e.meuSom?'Trocar o meu arquivo':'Usar um arquivo meu'}
   <input type="file" accept="audio/*" hidden onChange={async ev=>{
     const f=ev.target.files?.[0];
     ev.target.value='';
     if(!f)return;
     setErro(await e.usarMeuSom(f));
   }}/>
  </label>
  <small>MP3, WAV ou OGG, até {TETO_SOM/1024} kB. Fica guardado neste navegador.</small>
  {erro&&<p className="form-error" role="alert">{erro}</p>}
 </div>;
}

/** As quatro cores oferecidas para o horário livre. O azul é o da marca. */
const CORES_AGENDA=[
  {id:'azul',nome:'Azul',cor:'#6796ff'},
  {id:'verde',nome:'Verde',cor:'#16a34a'},
  {id:'roxo',nome:'Roxo',cor:'#ad8bfa'},
  {id:'ciano',nome:'Ciano',cor:'#39b9c9'},
];

export function ExperienceSettings({experience:e,light,onTheme,push}:{experience:ReturnType<typeof useExperience>;light:boolean;onTheme:(v:boolean)=>void;push?:ReturnType<typeof usePushDoAparelho>}){
 return <div className="experience-settings">
  <section className="panel"><div className="panel-heading"><div><h3>Aparência</h3><p>Seu ambiente de trabalho, do seu jeito. Preferências salvas neste navegador.</p></div><Sparkles size={19}/></div>
   <div className="theme-choices">{[{light:false,name:'Noite orbital',text:'Azul profundo, luz e transparência.',Icon:Moon},{light:true,name:'Luz do dia',text:'Vidro claro com contraste suave.',Icon:Sun}].map(t=><button key={t.name} className={`theme-choice ${t.light?'day':'night'} ${light===t.light?'selected':''}`} aria-pressed={light===t.light} onClick={()=>onTheme(t.light)}><div className="theme-preview"><i/><div><b/><span/><span/><span/></div></div><strong><t.Icon size={16}/>{t.name}{light===t.light&&<Check size={16}/>}</strong><small>{t.text}</small></button>)}</div>
   <div className="preference-row"><div><b>Transparência dos painéis</b><p>Escolha a intensidade do efeito de vidro.</p></div><div className="view-switch">{[['soft','Suave'],['full','Imersiva']].map(([v,label])=><button key={v} className={e.glass===v?'active':''} aria-pressed={e.glass===v} onClick={()=>e.setGlass(v)}>{label}</button>)}</div></div>
   <div className="preference-row"><div><b>Menu enxuto</b><p>Agrupa as telas em cinco blocos — Vender, Conversas, Entregar, Dados e Config — e guarda o que se usa pouco atrás de “Mais”. Nenhuma tela some.</p></div><button className={`toggle ${e.enxuto?'on':''}`} role="switch" aria-checked={e.enxuto} onClick={()=>e.setEnxuto(!e.enxuto)}><span/></button></div>
   <div className="preference-row"><div><b>Menu compacto</b><p>Mais espaço para o seu trabalho em telas grandes.</p></div><button className={`toggle ${e.compact?'on':''}`} role="switch" aria-checked={e.compact} aria-label="Menu compacto" onClick={()=>e.setCompact(!e.compact)}><span/></button></div>
   {/* A cor dos horários livres é escolha de cada um: é a cor que ele olha o
       dia inteiro na Agenda. Vira variável CSS e muda na hora, sem recarregar. */}
   <div className="preference-row"><div><b>Cor dos horários disponíveis</b><p>Como o horário livre aparece na sua Agenda.</p></div>
    <div className="cores-agenda" role="radiogroup" aria-label="Cor dos horários disponíveis">
     {CORES_AGENDA.map(c=><button key={c.id} type="button" role="radio" aria-checked={e.corAgenda===c.id} aria-label={c.nome} title={c.nome}
       className={`cor-bolinha${e.corAgenda===c.id?' ativa':''}`} style={{'--bolinha':c.cor} as React.CSSProperties}
       onClick={()=>e.setCorAgenda(c.id)}/>)}
    </div>
   </div>
  </section>
  <section className="panel"><div className="panel-heading"><div><h3>Sons da interface</h3><p>Retornos discretos ao navegar, salvar e concluir uma venda.</p></div>{e.enabled?<Volume2 size={19}/>:<VolumeX size={19}/>}</div>
   <div className="preference-row"><div><b>Aviso de venda nova</b><p>Card no canto e som quando entra venda pela Cakto ou pela TMB, com o CRM aberto. Ligado por padrão.</p></div><button className={`toggle ${e.avisoVenda?'on':''}`} role="switch" aria-checked={e.avisoVenda} aria-label="Aviso de venda nova" onClick={()=>e.setAvisoVenda(!e.avisoVenda)}><span/></button></div>
   {push&&<PushSettings push={push}/>}
   <div className="preference-row"><div><b>Aviso de call</b><p>Card grande, som e faixa no topo quando uma call é marcada pra você e nos avisos de 30 e de 5 minutos. Vale também pro SDR que marcou. Ligado por padrão.</p></div><button className={`toggle ${e.avisoCall?'on':''}`} role="switch" aria-checked={e.avisoCall} aria-label="Aviso de call" onClick={()=>e.setAvisoCall(!e.avisoCall)}><span/></button></div>

   <div className="preference-row"><div><b>Som de venda ganha</b><p>Toca só quando uma venda é marcada como ganha na mão. Clique e salvamento não têm som. Desligado por padrão.</p></div><button className={`toggle ${e.enabled?'on':''}`} role="switch" aria-checked={e.enabled} aria-label="Ativar sons" onClick={()=>e.setEnabled(!e.enabled)}><span/></button></div>
   <div className="preference-row"><label htmlFor="sound-volume"><b>Volume</b><p>{e.volume}%</p></label><input id="sound-volume" type="range" min="0" max="100" value={e.volume} onChange={ev=>e.setVolume(Number(ev.target.value))}/></div>
   {/* As três opções, cada uma com a própria prévia: escolher som sem ouvir
       é escolher no escuro. O arquivo próprio fica neste navegador. */}
   <div className="som-escolhas" role="radiogroup" aria-label="Som da venda">
    {SONS_DE_VENDA.map(op=><div key={op.id} className={`som-opcao ${e.somVenda===op.id?'ativa':''}`}>
     <label>
      <input type="radio" name="som-venda" checked={e.somVenda===op.id} onChange={()=>e.setSomVenda(op.id)} />
      <span><b>{op.nome}</b><small>{op.descricao}</small></span>
     </label>
     <button type="button" className="btn" aria-label={`Ouvir ${op.nome}`}
      onClick={()=>{e.setSomVenda(op.id); e.play('venda',true,op.id);}}><Play size={14}/>Ouvir</button>
    </div>)}
    {!!e.meuSom&&<div className={`som-opcao ${e.somVenda==='meu'?'ativa':''}`}>
     <label>
      <input type="radio" name="som-venda" checked={e.somVenda==='meu'} onChange={()=>e.setSomVenda('meu')} />
      <span><b>O meu arquivo</b><small>{e.nomeDoMeuSom}</small></span>
     </label>
     <button type="button" className="btn" aria-label="Ouvir o meu arquivo"
      onClick={()=>{e.setSomVenda('meu'); e.play('venda',true,'meu');}}><Play size={14}/>Ouvir</button>
     <button type="button" className="text-btn" onClick={()=>e.tirarMeuSom()}>Remover</button>
    </div>}
   </div>
   <SubirMeuSom experience={e} />

   <div className="sound-tests">{[['venda','Venda nova'],['call','Call marcada'],['win','Venda ganha']].map(([kind,label])=><button key={kind} className="btn" onClick={()=>e.play(kind as Sound,true)}><Play size={14}/>Testar {label.toLowerCase()}</button>)}</div><p className="sound-status" role="status">{e.status}</p>
  </section>
  <section className="panel locale-panel"><Globe size={23}/><div><h3>Português do Brasil</h3><p>Datas em dia/mês/ano · Valores em real (R$) · Horário de Brasília.</p></div><span className="badge green">Padrão</span></section>
 </div>;
}
