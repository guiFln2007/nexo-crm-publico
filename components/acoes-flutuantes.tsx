'use client';

// A ação da tela, no polegar.
//
// No desktop as ações moram no cabeçalho da tela ("Novo lead", "Agendar
// call", "Criar tarefa"). No celular elas empurravam o cabeçalho para três
// linhas e 170px de altura fixa — e, rolando, a barra semitransparente passava
// por cima dos cards. Aqui elas saem do topo e viram um botão redondo no canto
// inferior direito, no alcance do polegar.
//
// Uma ação só: o botão É a ação. Duas ou mais: ele abre uma folha com os
// nomes, porque ícone sozinho não diz qual é qual.
//
// Só existe no celular. No desktop o CSS o esconde e o cabeçalho continua
// sendo o lugar das ações — lá há espaço, e o botão flutuante taparia conteúdo
// sem precisar.

import {useEffect, useState} from 'react';
import {Plus, X} from 'lucide-react';

export type AcaoDaTela = {
  id: string;
  rotulo: string;
  icone: React.ReactNode;
  /** A ação principal da tela: é a que o botão dispara quando é a única. */
  primaria?: boolean;
  onClick: () => void;
};

export function AcoesFlutuantes({acoes}: {acoes: AcaoDaTela[]}) {
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') setAberto(false);};
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto]);

  // Tela sem ação nenhuma não ganha botão: um "+" que não faz nada é pior do
  // que nenhum botão.
  if (!acoes.length) return null;

  if (acoes.length === 1) {
    const unica = acoes[0];
    return <button className="fab" aria-label={unica.rotulo} title={unica.rotulo}
      onClick={unica.onClick}>{unica.icone}</button>;
  }

  return <>
    {aberto && <button className="fab-fundo" aria-label="Fechar ações" onClick={() => setAberto(false)} />}
    {aberto && <div className="fab-folha" role="menu">
      {acoes.map(a => <button key={a.id} role="menuitem" className={a.primaria ? 'primaria' : ''}
        onClick={() => {setAberto(false); a.onClick();}}>{a.icone}<span>{a.rotulo}</span></button>)}
    </div>}
    <button className={`fab${aberto ? ' aberto' : ''}`} aria-haspopup="menu" aria-expanded={aberto}
      aria-label={aberto ? 'Fechar ações' : 'Ações desta tela'} onClick={() => setAberto(v => !v)}>
      {aberto ? <X size={22} /> : <Plus size={24} />}
    </button>
  </>;
}
