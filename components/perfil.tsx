'use client';

// Menu do avatar e a tela "Meu perfil".
//
// O avatar era só uma letra no canto. Virou a porta de tudo o que é da pessoa:
// quem ela é, o que ela edita em si mesma, e a saída.
//
// O que NÃO está aqui é proposital: função e cargo aparecem só para ler. Quem
// define papel é o dono, pela tela Equipe — deixar a pessoa editar isso aqui
// seria deixá-la escolher o próprio acesso.

import {useEffect, useRef, useState} from 'react';
import {Camera, Eye, KeyRound, LoaderCircle, LogOut, Moon, Palette, Sun, Trash2, User} from 'lucide-react';
import {Modal} from './modal';
import type {Actor, Member} from '@/lib/crm';
import {funcaoDe, initials} from '@/lib/crm';

/** Lado da foto depois de redimensionada, em pixels. */
const LADO = 160;

export function useMinhaFoto() {
  const [foto, setFoto] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void fetch('/api/perfil', {credentials: 'same-origin'})
      .then(r => r.ok ? r.json() as Promise<{foto: string | null}> : {foto: null})
      .then(j => {if (vivo) setFoto(j.foto);})
      .catch(() => {});
    return () => {vivo = false;};
  }, []);
  return {foto, setFoto};
}

export function AvatarPessoa({nome, foto, tamanho = 32}: {nome: string; foto?: string | null; tamanho?: number}) {
  // A foto é uma data URL de 160px já redimensionada no navegador: não há o
  // que o next/image otimize aqui, e ele não trabalha com data URL.
  // eslint-disable-next-line @next/next/no-img-element
  if (foto) return <img className="perfil-foto" src={foto} alt="" width={tamanho} height={tamanho} style={{width: tamanho, height: tamanho}} />;
  return <span className="perfil-iniciais" style={{width: tamanho, height: tamanho, fontSize: Math.round(tamanho / 2.9)}}>{initials(nome)}</span>;
}

/**
 * Redimensiona no navegador antes de enviar.
 *
 * Sem isso, a foto da galeria do celular chega com três megabytes e o servidor
 * recusa — ou pior, aceita e passa a trafegar isso em toda tela que mostra o
 * avatar.
 */
function encolher(file: File): Promise<string> {
  return new Promise((ok, falha) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const lado = Math.min(img.width, img.height);
      const tela = document.createElement('canvas');
      tela.width = LADO; tela.height = LADO;
      const ctx = tela.getContext('2d');
      if (!ctx) {falha(new Error('Não foi possível preparar a imagem.')); return;}
      // Corta o centro: foto de perfil é quadrada, e esticar deforma o rosto.
      ctx.drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, LADO, LADO);
      ok(tela.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {URL.revokeObjectURL(url); falha(new Error('Não foi possível ler a imagem.'));};
    img.src = url;
  });
}

type MenuProps = {
  actor: Actor;
  membro?: Member;
  foto: string | null;
  setFoto: (v: string | null) => void;
  onAparencia: () => void;
  onSair: () => void;
  /* Tema e "ver como" vivem no cabeçalho do desktop. No celular o cabeçalho
     tem uma linha só — menu, título, sino e avatar —, e os dois passam a
     morar aqui dentro, que é onde já está o que é da pessoa. O CSS mostra
     estes itens só no celular; no desktop eles continuam no topo. */
  claro: boolean;
  onTema: (claro: boolean) => void;
  verComo?: string;
  onVerComo?: (papel: string) => void;
  notify: (texto: string, erro?: boolean) => void;
  onSalvo: () => void;
};

export function MenuDoPerfil(props: MenuProps) {
  const {actor, membro, foto, onAparencia, onSair, claro, onTema, verComo, onVerComo} = props;
  const [aberto, setAberto] = useState(false);
  const [perfil, setPerfil] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);};
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') setAberto(false);};
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc);};
  }, [aberto]);

  const funcao = membro ? funcaoDe(membro) : '';
  const cargo = actor.isOwner ? 'Proprietário' : actor.role;

  return <div className="perfil-wrap" ref={caixa}>
    <button className="perfil-botao" aria-haspopup="menu" aria-expanded={aberto} aria-label="Sua conta" onClick={() => setAberto(v => !v)}>
      <AvatarPessoa nome={actor.name} foto={foto} tamanho={32} />
    </button>
    {aberto && <div className="perfil-menu" role="menu">
      <div className="perfil-cabeca">
        <AvatarPessoa nome={actor.name} foto={foto} tamanho={42} />
        <div>
          <strong>{actor.name}</strong>
          <small>{membro?.email || ''}</small>
          <span className="perfil-papeis">{cargo}{funcao && funcao !== cargo ? ` · ${funcao}` : ''}</span>
        </div>
      </div>
      <button role="menuitem" onClick={() => {setAberto(false); setPerfil(true);}}><User size={16} />Meu perfil</button>
      <button role="menuitem" className="so-celular" onClick={() => onTema(!claro)}>
        {claro ? <Moon size={16} /> : <Sun size={16} />}{claro ? 'Modo escuro' : 'Modo claro'}
      </button>
      {actor.isOwner && onVerComo && <label className="perfil-vercomo so-celular">
        <Eye size={16} />
        <span>Ver o CRM como</span>
        <select aria-label="Ver o CRM como" value={verComo ?? ''} onChange={e => {setAberto(false); onVerComo(e.target.value);}}>
          <option value="">Admin</option>
          <option value="Closer">Closer</option>
          <option value="SDR">SDR</option>
        </select>
      </label>}
      <button role="menuitem" onClick={() => {setAberto(false); onAparencia();}}><Palette size={16} />Aparência</button>
      <button role="menuitem" className="perfil-sair" onClick={() => {setAberto(false); onSair();}}><LogOut size={16} />Sair</button>
    </div>}
    {perfil && <TelaDoPerfil {...props} cargo={cargo} funcao={funcao} onFechar={() => setPerfil(false)} />}
  </div>;
}

function TelaDoPerfil({actor, membro, foto, setFoto, notify, onSalvo, cargo, funcao, onFechar}:
  MenuProps & {cargo: string; funcao: string; onFechar: () => void}) {
  const [nome, setNome] = useState(actor.name);
  const [telefone, setTelefone] = useState(membro?.phone ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [senhas, setSenhas] = useState({atual: '', nova: '', repete: ''});
  const [trocando, setTrocando] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  async function salvarDados(e: React.FormEvent) {
    e.preventDefault(); setSalvando(true); setErro('');
    try {
      const r = await fetch('/api/perfil', {
        method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
        body: JSON.stringify({nome, telefone}),
      });
      const j = await r.json() as {error?: string};
      if (!r.ok) throw new Error(j.error || 'Não foi possível salvar.');
      notify('Perfil atualizado.');
      onSalvo();
    } catch (e) {setErro((e as Error).message);}
    finally {setSalvando(false);}
  }

  async function enviarFoto(file: File) {
    setErro('');
    try {
      const dataUrl = await encolher(file);
      const r = await fetch('/api/perfil', {
        method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
        body: JSON.stringify({acao: 'foto', foto: dataUrl}),
      });
      const j = await r.json() as {error?: string};
      if (!r.ok) throw new Error(j.error || 'Não foi possível enviar a foto.');
      setFoto(dataUrl);
      notify('Foto atualizada.');
    } catch (e) {setErro((e as Error).message);}
  }

  async function tirarFoto() {
    try {
      await fetch('/api/perfil', {
        method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
        body: JSON.stringify({acao: 'foto', foto: null}),
      });
      setFoto(null);
      notify('Foto removida. Voltamos para as iniciais.');
    } catch {setErro('Não foi possível remover a foto.');}
  }

  async function trocarSenha(e: React.FormEvent) {
    e.preventDefault(); setErro('');
    if (senhas.nova !== senhas.repete) {setErro('A confirmação não é igual à senha nova.'); return;}
    setTrocando(true);
    try {
      const r = await fetch('/api/perfil', {
        method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
        body: JSON.stringify({acao: 'senha', atual: senhas.atual, nova: senhas.nova}),
      });
      const j = await r.json() as {error?: string};
      if (!r.ok) throw new Error(j.error || 'Não foi possível trocar a senha.');
      notify('Senha trocada. Entre de novo com a senha nova.');
      // Trocar a senha derruba as sessões, inclusive esta.
      setTimeout(() => location.reload(), 1200);
    } catch (e) {setErro((e as Error).message);}
    finally {setTrocando(false);}
  }

  /* SAIR DE TODOS OS APARELHOS. Derruba inclusive a sessão desta aba — é o que
     a pessoa quer quando perdeu o celular. Por isso a tela recarrega depois e
     cai no login: deixar a aba aberta falando com uma sessão que não existe
     mais pareceria um erro do CRM. */
  async function sairDeTudo() {
    if (saindo) return;
    setErro(''); setSaindo(true);
    try {
      const r = await fetch('/api/auth', {
        method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
        body: JSON.stringify({action: 'sair-de-tudo'}),
      });
      const j = await r.json() as {error?: string};
      if (!r.ok) throw new Error(j.error || 'Não foi possível encerrar as sessões.');
      notify('Saiu de todos os aparelhos.');
      setTimeout(() => location.reload(), 900);
    } catch (e) {setErro((e as Error).message); setSaindo(false);}
  }

  return <Modal titulo="Meu perfil" onFechar={onFechar}>
        <div className="perfil-topo">
          <AvatarPessoa nome={nome || actor.name} foto={foto} tamanho={78} />
          <div className="perfil-topo-acoes">
            <strong>{nome || actor.name}</strong>
            <span className="perfil-papeis">{cargo}{funcao && funcao !== cargo ? ` · ${funcao}` : ''}</span>
            <div className="inline-actions">
              <input ref={arquivo} hidden type="file" accept="image/png,image/jpeg,image/webp"
                onChange={e => {const f = e.target.files?.[0]; if (f) void enviarFoto(f); e.target.value = '';}} />
              <button className="btn" onClick={() => arquivo.current?.click()}><Camera size={14} />{foto ? 'Trocar foto' : 'Pôr foto'}</button>
              {foto && <button className="btn" onClick={() => void tirarFoto()}><Trash2 size={14} />Remover</button>}
            </div>
            <small className="perfil-dica">Sem foto, ficam suas iniciais.</small>
          </div>
        </div>

        <form onSubmit={salvarDados} className="perfil-bloco">
          <div className="form-grid">
            <label className="form-field full"><span>Nome</span>
              <input value={nome} onChange={e => setNome(e.target.value)} required minLength={2} />
            </label>
            <label className="form-field"><span>Telefone</span>
              <input type="tel" value={telefone} onChange={e => setTelefone(e.target.value)} placeholder="(11) 99999-9999" />
            </label>
            <label className="form-field"><span>E-mail</span>
              <input value={membro?.email || ''} readOnly disabled />
              <small>O e-mail é o seu acesso: quem muda é o dono.</small>
            </label>
            <label className="form-field"><span>Cargo</span><input value={cargo} readOnly disabled /></label>
            <label className="form-field"><span>Função</span><input value={funcao || 'Sem função na operação'} readOnly disabled /></label>
          </div>
          <div className="perfil-acoes">
            <button type="submit" className="btn primary" disabled={salvando}>
              {salvando ? <LoaderCircle className="spin" size={15} /> : null}Salvar
            </button>
          </div>
        </form>

        <form onSubmit={trocarSenha} className="perfil-bloco">
          <h3 className="perfil-titulo"><KeyRound size={15} />Trocar senha</h3>
          <div className="form-grid">
            <label className="form-field full"><span>Senha atual</span>
              <input type="password" autoComplete="current-password" value={senhas.atual}
                onChange={e => setSenhas(s => ({...s, atual: e.target.value}))} required />
            </label>
            <label className="form-field"><span>Senha nova</span>
              <input type="password" autoComplete="new-password" value={senhas.nova}
                onChange={e => setSenhas(s => ({...s, nova: e.target.value}))} required />
            </label>
            <label className="form-field"><span>Repita a nova</span>
              <input type="password" autoComplete="new-password" value={senhas.repete}
                onChange={e => setSenhas(s => ({...s, repete: e.target.value}))} required />
            </label>
          </div>
          <p className="form-help">Trocar a senha encerra as sessões abertas, inclusive esta: você entra de novo com a senha nova.</p>
          <div className="perfil-acoes">
            <button type="submit" className="btn" disabled={trocando}>
              {trocando ? <LoaderCircle className="spin" size={15} /> : <KeyRound size={14} />}Trocar senha
            </button>
          </div>
        </form>

        {/* Fica ao lado da senha porque é a mesma conversa: "perdi o celular" e
            "entrei no computador de alguém" se resolvem no mesmo lugar. */}
        <div className="perfil-bloco">
          <h3 className="perfil-titulo"><LogOut size={15} />Sessões abertas</h3>
          <p className="form-help">
            Encerra o acesso em todos os aparelhos onde você entrou, inclusive neste.
            Use se perdeu o celular ou entrou num computador que não é seu.
          </p>
          <div className="perfil-acoes">
            <button type="button" className="btn" disabled={saindo} onClick={() => void sairDeTudo()}>
              {saindo ? <LoaderCircle className="spin" size={15} /> : <LogOut size={14} />}Sair de todos os aparelhos
            </button>
          </div>
        </div>

        {erro && <p className="form-error" role="alert">{erro}</p>}
  </Modal>;
}
