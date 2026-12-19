'use client';

import {useEffect,useId,useRef,useState} from 'react';
import {CalendarDays,Check,ChevronRight,X} from 'lucide-react';
import {DayPicker,type DateRange} from 'react-day-picker';
import {ptBR} from 'react-day-picker/locale';
import {businessDay,periodRange,rotuloPeriodo,PERIODOS,type PeriodFilter} from '@/lib/period';

const dateOf=(day:string)=>new Date(`${day}T12:00:00`);
const dayOf=(date:Date)=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const longDate=(day:string)=>`${day.slice(8)}/${day.slice(5,7)}/${day.slice(0,4)}`;

/**
 * Seletor de período: menu de atalhos primeiro, calendário só em Personalizado.
 *
 * A regra que manda no desenho: atalho aplica na hora, personalizado NÃO.
 * Antes, escolher a segunda data no calendário já disparava o filtro — quem
 * errava o dia via a tela inteira recarregar com o período errado e tinha de
 * recomeçar. Agora o intervalo fica em rascunho, aparece escrito em cima e só
 * vale quando a pessoa confirma.
 */
export function DateRangePicker({value,onChange}:{value:PeriodFilter;onChange:(value:PeriodFilter)=>void}) {
  const range=periodRange(value), id=useId();
  const root=useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false),[narrow,setNarrow]=useState(false);
  // `vista` separa o menu do calendário: o calendário é um segundo passo, não
  // uma coisa que aparece junto.
  const [vista,setVista]=useState<'menu'|'calendario'>('menu');
  const [draft,setDraft]=useState<DateRange>(),[month,setMonth]=useState(new Date());
  const label=rotuloPeriodo(value);

  useEffect(()=>{
    const query=window.matchMedia('(max-width: 760px)');
    const update=()=>setNarrow(query.matches);
    update();query.addEventListener('change',update);
    return()=>query.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))fechar();};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){fechar();trigger.current?.focus();}};
    document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape);};
  },[open]);

  function fechar(){setOpen(false);setVista('menu');}
  function toggle() {
    if(open){fechar();return;}
    setVista('menu');setOpen(true);
  }
  function aplicar(next:PeriodFilter){onChange(next);fechar();trigger.current?.focus();}
  function abrirCalendario() {
    const from=range.from?dateOf(range.from):undefined,to=range.to?dateOf(range.to):undefined;
    setDraft(from?{from,to}:undefined);
    setMonth(from||dateOf(businessDay()));
    setVista('calendario');
  }

  const rascunho=draft?.from?{from:dayOf(draft.from),to:draft.to?dayOf(draft.to):''}:null;
  const completo=!!(rascunho&&rascunho.to);

  return <div className="date-range-picker" ref={root}>
    <button ref={trigger} type="button" className="date-range-trigger" aria-label={`Período: ${label}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id:undefined} onClick={toggle}>
      <CalendarDays size={17}/><span>{label}</span>
    </button>

    {open&&vista==='menu'&&<div className="date-range-popover menu" id={id} role="dialog" aria-label="Selecionar período">
      <div className="date-range-menu" role="menu">
        {PERIODOS.map(p=>
          <button type="button" role="menuitemradio" key={p.valor} aria-checked={value.period===p.valor}
            className={value.period===p.valor?'ativo':''}
            onClick={()=>aplicar({period:p.valor,from:'',to:''})}>
            <span>{p.rotulo}</span>{value.period===p.valor&&<Check size={15}/>}
          </button>)}
        <button type="button" role="menuitem" className={`personalizado ${value.period==='custom'?'ativo':''}`} onClick={abrirCalendario}>
          <span>Personalizado</span><ChevronRight size={15}/>
        </button>
      </div>
    </div>}

    {open&&vista==='calendario'&&<div className="date-range-popover" id={id} role="dialog" aria-label="Período personalizado">
      {/* O intervalo escrito antes do calendário: é ele que diz à pessoa o que
          ela está prestes a aplicar, e por isso vem em cima, não embaixo. */}
      <div className="date-range-resumo" role="status">
        {rascunho
          ? <strong>{longDate(rascunho.from)}{rascunho.to?` até ${longDate(rascunho.to)}`:''}</strong>
          : <strong>Escolha a data inicial</strong>}
        <span>{!rascunho?'Clique no primeiro dia do período.':!rascunho.to?'Agora clique na data final.':'Clique de novo para refazer a seleção.'}</span>
      </div>
      {/* `resetOnSelect`: com o intervalo já fechado, o próximo clique começa
          uma seleção nova em vez de esticar a que estava lá. É o que faz
          "corrigir clicando de novo" funcionar do jeito que se espera. */}
      <DayPicker mode="range" required resetOnSelect selected={draft} onSelect={setDraft}
        month={month} onMonthChange={setMonth} numberOfMonths={narrow?1:2} locale={ptBR} weekStartsOn={0} showOutsideDays autoFocus
        formatters={{formatCaption:date=>date.toLocaleDateString('pt-BR',{month:'long',year:'numeric'}).replace(' de ',' '),formatWeekdayName:date=>date.toLocaleDateString('pt-BR',{weekday:'short'}).slice(0,3)}}
        labels={{labelNext:()=> 'Próximo mês',labelPrevious:()=> 'Mês anterior',labelNav:()=> 'Navegar pelos meses',labelDayButton:(date,modifiers)=>`${date.toLocaleDateString('pt-BR',{dateStyle:'full'})}${modifiers.selected?', selecionado':''}`}}
      />
      <div className="date-range-acoes">
        {/* Cancelar fecha tudo e não muda nada — inclusive o rascunho, para o
            próximo "Personalizado" começar do período que está valendo. */}
        <button type="button" className="btn small" onClick={()=>{setDraft(undefined);fechar();trigger.current?.focus();}}><X size={14}/>Cancelar</button>
        <button type="button" className="btn primary small" disabled={!completo}
          onClick={()=>{if(rascunho?.to)aplicar({period:'custom',from:rascunho.from,to:rascunho.to});}}>
          <Check size={14}/>Confirmar
        </button>
      </div>
    </div>}
  </div>;
}
