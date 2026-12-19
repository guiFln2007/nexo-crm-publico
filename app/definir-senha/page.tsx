'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';

/** Página do link de convite e de redefinição. A pessoa escolhe a própria senha. */
export default function DefinirSenha() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [tipo, setTipo] = useState<string | null>(null);
  const [checando, setChecando] = useState(true);
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [pronto, setPronto] = useState(false);
  const [verSenha, setVerSenha] = useState(false);
  const [verConfirma, setVerConfirma] = useState(false);

  useEffect(() => {
    void (async () => {
      const t = new URLSearchParams(window.location.search).get('token') || '';
      setToken(t);
      if (!t) { setChecando(false); return; }
      try {
        const r = await fetch('/api/auth', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'checar-token', token: t }),
        });
        const d = await r.json() as { valido?: boolean; tipo?: string | null };
        if (d.valido) setTipo(d.tipo ?? 'invite');
      } finally { setChecando(false); }
    })();
  }, []);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setErro('');
    if (senha !== confirma) { setErro('As duas senhas não são iguais.'); return; }
    setEnviando(true);
    try {
      const r = await fetch('/api/auth', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'definir-senha', token, password: senha }),
      });
      const d = await r.json() as { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível salvar a senha.');
      setPronto(true);
      // Definir a senha já abre a sessão: vai direto para o CRM.
      setTimeout(() => router.replace('/'), 1200);
    } catch (e) {
      // Erro técnico não vai para a tela: a pessoa não tem o que fazer com
      // "Pbkdf2 failed: iteration counts above 100000...". Fica no console
      // para quem for investigar.
      const bruto = (e as Error).message || '';
      console.error('definir-senha:', bruto);
      const amigavel = /inválido|expirado|iguais|caracteres|letras|números|administrador/i.test(bruto)
        ? bruto
        : 'Não consegui salvar sua senha agora. Tente de novo em instantes — se continuar, peça um link novo ao administrador.';
      setErro(amigavel);
    } finally { setEnviando(false); }
  }

  if (checando) {
    return (
      <div className="boot">
        <div className="logo-mark">n</div>
        <strong>Verificando seu link</strong>
        <span><LoaderCircle className="spin" size={15} /> Um instante…</span>
      </div>
    );
  }

  if (!tipo) {
    return (
      <div className="boot">
        <div className="logo-mark">n</div>
        <h1>Link inválido ou expirado</h1>
        <p>Cada pedido novo faz o anterior deixar de valer, e o Gmail agrupa os dois
          na mesma conversa: se você abriu a mensagem de cima, ela é a antiga. Confira a
          hora no assunto e use a mais recente. Se nenhuma servir, peça outro em
          “Esqueci minha senha” — o convite vale 72 horas e a redefinição, 2 horas.</p>
        <Link className="btn" href="/">Voltar</Link>
      </div>
    );
  }

  if (pronto) {
    return (
      <div className="boot">
        <div className="logo-mark">n</div>
        <h1>Senha salva</h1>
        <p>Entrando no seu CRM…</p>
      </div>
    );
  }

  return (
    <div className="boot">
      <div className="logo-mark">n</div>
      <h1>{tipo === 'invite' ? 'Crie sua senha' : 'Escolha uma nova senha'}</h1>
      <p>Pelo menos 10 caracteres, com letras e números.</p>

      {/* Um campo embaixo do outro, botão ocupando a largura: é o formato que
          todo mundo já conhece de banco e de e-mail, e some com a dúvida de
          onde clicar no celular. */}
      <form onSubmit={enviar} style={{ width: '100%', maxWidth: 360, marginTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-field" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="nova">Nova senha</label>
          <div style={{ position: 'relative' }}>
            <input id="nova" type={verSenha ? 'text' : 'password'} autoComplete="new-password" required minLength={10}
              style={{ width: '100%', paddingRight: 42 }}
              value={senha} onChange={(e) => setSenha(e.target.value)} />
            <button type="button" aria-label={verSenha ? 'Esconder senha' : 'Mostrar senha'}
              onClick={() => setVerSenha(!verSenha)}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 0, cursor: 'pointer', color: 'inherit', opacity: .7, padding: 4 }}>
              {verSenha ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>
        <div className="form-field" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="confirma">Repita a senha</label>
          <div style={{ position: 'relative' }}>
            <input id="confirma" type={verConfirma ? 'text' : 'password'} autoComplete="new-password" required minLength={10}
              style={{ width: '100%', paddingRight: 42 }}
              value={confirma} onChange={(e) => setConfirma(e.target.value)} />
            <button type="button" aria-label={verConfirma ? 'Esconder senha' : 'Mostrar senha'}
              onClick={() => setVerConfirma(!verConfirma)}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 0, cursor: 'pointer', color: 'inherit', opacity: .7, padding: 4 }}>
              {verConfirma ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>
        {erro && <div className="form-error">{erro}</div>}
        <button className="btn primary" type="submit" disabled={enviando}
          style={{ width: '100%', justifyContent: 'center', padding: '12px 16px' }}>
          {enviando ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />}
          Salvar senha
        </button>
      </form>
    </div>
  );
}
