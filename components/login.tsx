'use client';
import { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, FlaskConical, LoaderCircle, Lock } from 'lucide-react';
import { ICONE_V } from '@/lib/icones';

type Props = { onEntrou: () => void };

/** Tela de entrada. Não existe cadastro: só os e-mails da equipe entram. */
export default function Login({ onEntrou }: Props) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [aviso, setAviso] = useState('');
  const [link, setLink] = useState('');
  const [modo, setModo] = useState<'login' | 'esqueci'>('login');
  const [enviando, setEnviando] = useState(false);
  /* "Manter conectado": marcado por padrão no celular e no app instalado, onde
     o aparelho é de uma pessoa só. No desktop nasce desmarcado — ali a máquina
     pode ser compartilhada, e sessão que sobrevive a fechar o navegador num
     computador de terceiro é um problema, não uma comodidade. */
  const [manter, setManter] = useState(false);
  /* O BOTÃO DE UM CLIQUE SÓ EXISTE SE O SERVIDOR DISSER.
     Quem decide é `GET /api/auth`, que só devolve `devLogin` quando a
     variável da máquina está ligada, o host é local e este Worker não é o
     publicado (ver `lib/dev-login.ts`). A tela não tem opinião: em produção o
     campo não vem, o botão não é renderizado — e, se alguém chamar a rota na
     mão, ela responde 404. */
  const [devLogin, setDevLogin] = useState(false);
  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch('/api/auth');
        const d = await r.json() as { devLogin?: boolean };
        setDevLogin(d.devLogin === true);
      } catch { /* sem resposta, sem botão */ }
    })();
  }, []);
  useEffect(() => {
    const celular = matchMedia('(max-width: 900px)').matches;
    const instalado = matchMedia('(display-mode: standalone)').matches
      || (navigator as unknown as { standalone?: boolean }).standalone === true;
    setManter(celular || instalado);
  }, []);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setErro(''); setAviso(''); setLink(''); setEnviando(true);
    try {
      const corpo = modo === 'login'
        ? { action: 'login', email, password: senha, manter }
        : { action: 'esqueci', email };
      const r = await fetch('/api/auth', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
      });
      const data = await r.json() as { error?: string; mensagem?: string; link?: string };
      if (!r.ok) throw new Error(data.error || 'Não foi possível entrar.');
      if (modo === 'login') { onEntrou(); return; }
      setAviso(data.mensagem || 'Link enviado.');
      if (data.link) setLink(data.link);
    } catch (e) {
      // O que vai para a tela é sempre frase de gente. Mensagem técnica da
      // plataforma (tipo "Pbkdf2 failed: iteration counts above 100000") fica
      // no console: ela não ajuda quem está tentando entrar.
      const bruto = (e as Error).message || '';
      console.error('login:', bruto);
      const dele = /incorret|tentativas|redefinid|senha ainda|administrador|e-mail/i.test(bruto);
      setErro(dele ? bruto : 'Não consegui entrar agora. Tente de novo em instantes.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="boot">
      <img className="marca-axo" src={`/marca-axo.png?v=${ICONE_V}`} srcSet={`/marca-axo.png?v=${ICONE_V} 1x, /marca-axo-2x.png?v=${ICONE_V} 2x`} alt="AXO" width={241} height={64}/>
      <div className="marca-luz" aria-hidden="true"/>
      <h1>{modo === 'login' ? 'Bem-vindo ao AXO CRM' : 'Recuperar acesso'}</h1>
      <p>{modo === 'login' ? 'Seu comercial, em um só lugar.' : 'Informe o e-mail da sua conta.'}</p>

      {/* E-mail em cima, senha embaixo, botão da largura toda: o formato que
          todo mundo já conhece, e que não deixa dúvida no celular. */}
      <form onSubmit={enviar} style={{ width: '100%', maxWidth: 360, marginTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-field" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="login-email">E-mail</label>
          <input id="login-email" name="username" type="email" autoComplete="username" required value={email}
            style={{ width: '100%' }}
            onChange={(ev) => setEmail(ev.target.value)} placeholder="voce@exemplo.com" />
        </div>

        {modo === 'login' && (
          <div className="form-field" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="login-senha">Senha</label>
            <div style={{ position: 'relative' }}>
              <input id="login-senha" name="password" type={verSenha ? 'text' : 'password'} autoComplete="current-password" required value={senha}
                style={{ width: '100%', paddingRight: 42 }}
                onChange={(ev) => setSenha(ev.target.value)} placeholder="Sua senha" />
              <button type="button" aria-label={verSenha ? 'Esconder senha' : 'Mostrar senha'}
                onClick={() => setVerSenha(!verSenha)}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 0, cursor: 'pointer', color: 'inherit', opacity: .7, padding: 4 }}>
                {verSenha ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>
        )}

        {modo === 'login' && (
          <label className="checkbox-field" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={manter} onChange={(ev) => setManter(ev.target.checked)} />
            <span>Manter conectado neste aparelho</span>
          </label>
        )}

        {erro && <div className="form-error">{erro}</div>}
        {aviso && <div className="note-box">{aviso}</div>}
        {/* Sem provedor de e-mail configurado, o link aparece aqui mesmo. */}
        {link && (
          <div className="note-box" style={{ wordBreak: 'break-all' }}>
            <strong>Link de redefinição:</strong><br />
            <a className="link" href={link}>{link}</a>
          </div>
        )}

        <button className="btn primary" type="submit" disabled={enviando}
          style={{ width: '100%', justifyContent: 'center', padding: '12px 16px' }}>
          {enviando ? <LoaderCircle className="spin" size={16} /> : modo === 'login' ? <Lock size={16} /> : null}
          {modo === 'login' ? 'Entrar' : 'Enviar link'}
          {!enviando && modo === 'login' && <ArrowRight size={16} />}
        </button>

        <button className="text-btn" type="button" onClick={() => { setModo(modo === 'login' ? 'esqueci' : 'login'); setErro(''); setAviso(''); setLink(''); }}>
          {modo === 'login' ? 'Esqueci minha senha' : 'Voltar para o login'}
        </button>

        {devLogin && (
          <>
            <div className="dev-login-divisor"><span>ambiente local</span></div>
            <button className="btn dev-login-botao" type="button" disabled={enviando}
              style={{ width: '100%', justifyContent: 'center', padding: '12px 16px' }}
              onClick={async () => {
                setErro(''); setAviso(''); setEnviando(true);
                try {
                  const r = await fetch('/api/auth', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'dev-login' }),
                  });
                  if (!r.ok) throw new Error('O acesso de teste não está disponível aqui.');
                  onEntrou();
                } catch (e) {
                  setErro((e as Error).message);
                } finally { setEnviando(false); }
              }}>
              {enviando ? <LoaderCircle className="spin" size={16} /> : <FlaskConical size={16} />}
              Entrar como teste (local)
            </button>
            <span className="tiny muted" style={{ textAlign: 'center' }}>
              Só nesta máquina, como dev@nexo.local. Não existe em produção.
            </span>
          </>
        )}
      </form>

      <span className="tiny muted" style={{ marginTop: 14 }}>
        Acesso restrito à equipe. Novos acessos são criados pelo administrador.
      </span>
    </div>
  );
}
