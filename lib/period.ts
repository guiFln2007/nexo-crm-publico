export type PeriodFilter = {period:string;from:string;to:string};
export const businessDay = (at:Date|string = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',
}).format(new Date(at));

export function shiftDay(day:string, amount:number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}

/**
 * O menu do seletor de período, na ordem em que aparece. O valor é o que fica
 * gravado no filtro; o rótulo é o que o botão mostra quando está ativo.
 *
 * `30`, `90` e `all` continuam valendo (filtro antigo, chamada da IA, teste),
 * só não aparecem mais no menu.
 */
export const PERIODOS = [
  {valor:'hoje', rotulo:'Hoje'},
  {valor:'ontem', rotulo:'Ontem'},
  {valor:'7', rotulo:'Últimos 7 dias'},
  {valor:'mes', rotulo:'Este mês'},
  {valor:'mesPassado', rotulo:'Mês passado'},
] as const;

const ROTULOS:Record<string,string> = {
  ...Object.fromEntries(PERIODOS.map(p=>[p.valor,p.rotulo])),
  30:'Últimos 30 dias', 90:'Últimos 90 dias', all:'Todo o período',
};

/** O primeiro dia do mês a que `day` pertence. */
const primeiroDoMes = (day:string) => `${day.slice(0,7)}-01`;

export function periodRange(filter:PeriodFilter, now = new Date()) {
  if(filter.period==='all') return {from:'',to:''};
  if(filter.period==='custom') return {from:filter.from,to:filter.to};
  // Hoje, este mês e mês passado saem do dia comercial, que já é calculado no
  // fuso de Brasília. Usar `new Date()` direto erraria o dia das 21h à meia
  // noite, quando aqui ainda é hoje e em UTC já é amanhã.
  const hoje=businessDay(now);
  if(filter.period==='hoje') return {from:hoje,to:hoje};
  if(filter.period==='ontem'){const d=shiftDay(hoje,-1);return {from:d,to:d};}
  if(filter.period==='mes') return {from:primeiroDoMes(hoje),to:hoje};
  if(filter.period==='mesPassado'){
    const fim=shiftDay(primeiroDoMes(hoje),-1);
    return {from:primeiroDoMes(fim),to:fim};
  }
  const days=Number(filter.period)||30;
  return {from:shiftDay(hoje,1-days),to:hoje};
}

/** O que o botão do período mostra. Personalizado vira "01/11 – 15/11". */
export function rotuloPeriodo(filter:PeriodFilter) {
  if(ROTULOS[filter.period]) return ROTULOS[filter.period];
  const {from,to}=periodRange(filter);
  if(!from||!to) return 'Selecionar período';
  const curto=(day:string)=>`${day.slice(8)}/${day.slice(5,7)}`;
  return from===to?curto(from):`${curto(from)} – ${curto(to)}`;
}

export function withinPeriod(at:string, filter:PeriodFilter, now = new Date()) {
  const time=Date.parse(at), {from,to}=periodRange(filter,now);
  return Number.isFinite(time)
    && (!from||time>=Date.parse(`${from}T00:00:00-03:00`))
    && (!to||time<Date.parse(`${shiftDay(to,1)}T00:00:00-03:00`));
}

// Daily points for short periods; monthly buckets keep long ranges readable.
export function periodBuckets(filter:PeriodFilter, earliest:string, now = new Date()) {
  const range=periodRange(filter,now), to=range.to||businessDay(now), from=range.from||earliest||to;
  const days=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
  if(days<=0)return [];
  if(days<=90)return Array.from({length:days},(_,i)=>{const day=shiftDay(from,i);return {from:day,to:day,label:`${day.slice(8)}/${day.slice(5,7)}`};});
  const buckets=[];
  for(let start=from;start<=to;){
    const next=new Date(`${start.slice(0,7)}-01T12:00:00Z`);
    next.setUTCMonth(next.getUTCMonth()+1);
    const nextDay=next.toISOString().slice(0,10),end=shiftDay(nextDay,-1);
    buckets.push({from:start,to:end<to?end:to,label:`${start.slice(5,7)}/${start.slice(2,4)}`});
    start=nextDay;
  }
  return buckets;
}
