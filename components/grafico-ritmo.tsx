'use client';

// O gráfico de área da Visão geral.
//
// Mora num arquivo só dele porque a biblioteca de gráficos é grande e entra
// em UMA tela: deixá-la no pacote principal fazia todo mundo baixar os
// gráficos para abrir o Pipeline. Aqui ela chega quando a Visão geral abre.

import {Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';

type Ponto = {date: string; vendas: number; recebido: number};

export default function GraficoRitmo({dados, money}: {dados: Ponto[]; money: (v: number) => string}) {
  return <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width: 600, height: 260}}>
    <AreaChart data={dados} margin={{top: 10, right: 12, bottom: 0, left: -20}}>
      <defs>
        <linearGradient id="saleGradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6695ff" stopOpacity={.28} />
          <stop offset="100%" stopColor="#6695ff" stopOpacity={0} />
        </linearGradient>
      </defs>
      <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
      <XAxis dataKey="date" stroke="var(--muted)" tickLine={false} axisLine={false} fontSize={10} minTickGap={40} />
      <YAxis stroke="var(--muted)" tickLine={false} axisLine={false} fontSize={10}
        tickFormatter={v => v >= 1000 ? `${v / 1000} mil` : String(v)} />
      <Tooltip contentStyle={{background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 10, fontSize: 12}}
        formatter={(v: unknown, name: unknown) => [money(Number(v) * 100), name === 'vendas' ? 'Vendas' : 'Caixa líquido']} />
      <Area type="monotone" dataKey="vendas" stroke="#729cff" strokeWidth={2.5} fill="url(#saleGradient)" />
      <Area type="monotone" dataKey="recebido" stroke="#54bca6" strokeWidth={1.5} fill="transparent" strokeDasharray="4 4" />
    </AreaChart>
  </ResponsiveContainer>;
}
