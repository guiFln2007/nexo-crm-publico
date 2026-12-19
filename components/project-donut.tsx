import {money} from '@/lib/crm';

export type ProjectSlice={name:string;value:number;color:string};
export function ProjectDonut({data,label}:{data:ProjectSlice[];label:string}){
 const total=data.reduce((sum,d)=>sum+d.value,0);
 let position=0;
 const gradient=data.filter(d=>d.value>0).map(d=>{const from=position;position+=d.value/total*100;return `${d.color} ${from}% ${position}%`;}).join(',');
 return <div className="project-distribution">
  <div className={`project-ring ${total?'':'no-values'}`} role="img" aria-label={`${label}: ${money(total)}. ${data.map(d=>`${d.name}: ${money(d.value)}`).join('; ')}`} style={{background:total?`conic-gradient(from -90deg, ${gradient})`:'var(--line)'}}><div className="project-ring-center"><small>{total?'TOTAL NO PERÍODO':'SEM MOVIMENTO'}</small><strong>{money(total)}</strong><span>{label}</span></div></div>
  <div className="project-legend"><table><thead><tr><th>Projeto</th><th>Valor</th></tr></thead><tbody>{data.map(d=><tr key={d.name}><td><span className="project-legend-name"><i style={{background:d.color}}/>{d.name}</span></td><td><strong>{money(d.value)}</strong><small>{total?(d.value/total*100).toLocaleString('pt-BR',{maximumFractionDigits:1}):'0'}%</small></td></tr>)}</tbody></table>{/* Só UM aviso, e só quando não há nem linha para mostrar. O "nenhum valor
      registrado" saiu: ele aparecia e desaparecia na troca de Operação para
      Meu desempenho (a pessoa tem as mesmas plataformas, com zero), e isso
      mudava a altura da legenda e empurrava os painéis de baixo. O anel já
      escreve SEM MOVIMENTO no centro, e cada linha mostra R$ 0,00. */}
    {!data.length&&<p className="distribution-empty">Nenhuma venda no período deste filtro.</p>}</div>
 </div>;
}
