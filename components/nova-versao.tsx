'use client';
/* "Nova versão, toque para atualizar" — e, quando a versão velha está
 * quebrada, a atualização que não espera ninguém tocar em nada.
 *
 * Existe por causa de 30/11: um SDR ficou preso na versão daquele dia, com os
 * dois defeitos de marcar call pelo celular que já estavam corrigidos no ar.
 * O CRM na tela de início do iPhone abria o HTML que o WebKit tinha guardado,
 * e o HTML velho aponta para os chunks velhos — que continuam sendo servidos,
 * porque o nome deles não mudou. Ele via o CRM de ontem e não tinha como
 * saber.
 *
 * O header `Cache-Control: no-cache` no documento (em `preparar-deploy.mjs`) é
 * o conserto da raiz; esta faixa é a rede de segurança para quem fica com o
 * app aberto por dias — no celular a aba não é fechada, ela é suspensa.
 *
 * EM 11/12 A FAIXA NÃO BASTOU. A grade da Agenda vinha vazia para o SDR, o
 * conserto subiu em minutos, e quem estava com o CRM aberto continuou sem
 * conseguir marcar call — porque a faixa pede um toque, e um toque depende de
 * alguém reparar nela. Daí a GERAÇÃO MÍNIMA: abaixo dela não há faixa, há
 * recarga automática.
 *
 * A versão NÃO vem do `sw.js`: ele só muda quando alguém edita o `sw.js`, e
 * deploy que troca apenas os chunks não mexe nele. Vem de `/versao.json`, que
 * `preparar-deploy.mjs` reescreve em todo deploy. É asset estático: não toca o
 * D1, e por isso pode ser relido sem o custo que derrubou o banco em 20/11.
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import {RefreshCw} from 'lucide-react';

/** De dez em dez minutos, e sempre que o app volta para o primeiro plano. */
const INTERVALO = 600_000;

type NoAr = {versao: string; geracao: number; minima: number; endereco: string};

async function versaoNoAr(): Promise<NoAr> {
  const r = await fetch('/versao.json', {cache: 'no-store'});
  if (!r.ok) throw new Error(String(r.status));
  const j = (await r.json()) as {versao?: string; geracao?: number; minima?: number; endereco?: string};
  /* A geração 1 é tudo o que foi publicado antes de ela existir: `versao.json`
     sem o campo é a geração 1, e não "zero" nem "inválido". */
  return {
    versao: String(j.versao ?? ''),
    geracao: Number(j.geracao ?? 1) || 1,
    minima: Number(j.minima ?? 1) || 1,
    endereco: String(j.endereco ?? ''),
  };
}

/**
 * ALGUÉM ESTÁ ESCREVENDO AGORA?
 *
 * Recarregar leva embora o que não foi gravado. O caso que importa é o campo
 * em foco COM texto dentro: a observação de uma call sendo digitada, o nome de
 * um lead pela metade. Campo em foco e vazio não é trabalho em risco — e tratar
 * como se fosse deixaria o CRM preso na versão quebrada só porque o cursor
 * parou numa busca.
 */
function escrevendo(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    /* Caixa de marcar e botão são `input` e não guardam texto nenhum. */
    if (el instanceof HTMLInputElement && ['checkbox', 'radio', 'button', 'submit', 'range'].includes(el.type)) return false;
    return (el.value ?? '').trim().length > 0;
  }
  if (el.isContentEditable) return (el.textContent ?? '').trim().length > 0;
  return false;
}

export function useNovaVersao() {
  const [temNova, setTemNova] = useState(false);
  const [obrigatoria, setObrigatoria] = useState(false);
  /* O CRM MUDOU DE ENDEREÇO (14/12, Nexo -> AXO). O `/versao.json` diz qual é
     o endereço de agora; aba aberta no endereço antigo mostra a faixa com o
     link, em vez de o app simplesmente sumir. PWA instalado e aviso no
     celular são presos ao endereço, então quem está no antigo precisa abrir o
     novo e instalar de novo. */
  const [mudouPara, setMudouPara] = useState('');
  const minha = useRef<NoAr | null>(null);
  /* A recarga obrigatória é pedida uma vez e cobrada depois, no primeiro
     momento seguro. O ref é o que os ouvintes leem — estado aqui faria cada
     um deles ser reinstalado a cada render. */
  const pendente = useRef(false);

  /* Recarregar com o service worker atualizado primeiro: sem o `update()` o
     navegador pode reabrir a mesma versão e a faixa voltaria no instante
     seguinte, o que parece que o botão não funciona. */
  const atualizar = useCallback(async () => {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        if (reg) await reg.update();
      }
    } catch { /* recarregar resolve mesmo sem isso */ }
    /* `reload()` pode servir o documento guardado; com a busca na URL o
       navegador é obrigado a ir buscar. O carimbo não fica na barra de
       endereço de ninguém: a recarga leva embora a página que o leu. */
    location.reload();
  }, []);

  /**
   * Cobra a recarga pendente, se for seguro agora.
   *
   * Os momentos seguros são três, e todos são "a pessoa acabou de mudar de
   * contexto": voltar para a aba ou abrir o app, trocar de tela, e sair de um
   * campo que estava segurando a recarga. Recarregar fora deles seria tirar a
   * tela de baixo de quem está no meio de uma frase.
   */
  const talvezAgora = useCallback(() => {
    if (!pendente.current) return;
    if (escrevendo()) return;
    pendente.current = false;
    void atualizar();
  }, [atualizar]);

  useEffect(() => {
    let vivo = true;

    const conferir = async () => {
      try {
        const agora = await versaoNoAr();
        if (!vivo || !agora.versao) return;
        if (agora.endereco && agora.endereco !== location.host) setMudouPara(agora.endereco);
        // A primeira leitura é a referência: é a versão que ESTA aba carregou.
        if (!minha.current) { minha.current = agora; return; }
        if (agora.geracao < minha.current.geracao) return;   // relógio para trás não existe
        if (agora.minima > minha.current.geracao) {
          /* ABAIXO DO MÍNIMO: não há o que a pessoa possa decidir. A faixa
             passa a avisar o que vai acontecer, e a recarga sai sozinha. */
          setObrigatoria(true);
          pendente.current = true;
          talvezAgora();
          return;
        }
        if (agora.versao !== minha.current.versao) setTemNova(true);
      } catch { /* offline no celular é o normal, não é novidade de versão */ }
    };

    void conferir();
    const timer = setInterval(() => { void conferir(); }, INTERVALO);
    /* O caso que mais importa: o celular que passou a noite com o CRM aberto.
       A aba não foi fechada, foi suspensa — o `setInterval` não rodou. */
    const aoVoltar = () => {
      if (document.visibilityState !== 'visible') return;
      /* Primeiro cobra o que já estava pendente (é o momento seguro mais
         comum), depois pergunta de novo: o app pode ter dormido dias. */
      talvezAgora();
      void conferir();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    /* Saiu do campo: o que segurava a recarga deixou de segurar. */
    const aoSairDoCampo = () => { setTimeout(talvezAgora, 0); };
    document.addEventListener('focusout', aoSairDoCampo);

    /* Se o próprio service worker for trocado, o navegador conta: o `sw.js`
       novo assume na hora (`skipWaiting` + `clients.claim`) e é o sinal mais
       rápido que existe de que o que está rodando não é mais o que está no ar. */
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (vivo) setTemNova(true); });
    }

    return () => {
      vivo = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
      document.removeEventListener('focusout', aoSairDoCampo);
    };
  }, [talvezAgora]);

  /** A tela mudou: momento seguro, e o mais frequente de todos. */
  const aoTrocarDeTela = useCallback(() => { talvezAgora(); }, [talvezAgora]);

  return {temNova, obrigatoria, atualizar, aoTrocarDeTela, mudouPara};
}

export function FaixaDeNovaVersao({nova}: {nova: ReturnType<typeof useNovaVersao>}) {
  if (nova.mudouPara) {
    /* Vem antes de tudo: atualizar aqui não adianta, o lugar é outro. */
    return <a className="faixa-nova-versao obrigatoria" href={`https://${nova.mudouPara}/`}>
      <RefreshCw size={15} />
      <span><strong>O CRM mudou de endereço.</strong> Toque para abrir o novo e instale de novo na tela de início.</span>
    </a>;
  }
  if (nova.obrigatoria) {
    /* Obrigatória não pergunta, INFORMA — e segue clicável para quem não quer
       esperar o próximo momento seguro. Sem isso a tela recarregaria do nada,
       e "o CRM fechou sozinho" é o que a pessoa contaria depois. */
    return <button type="button" className="faixa-nova-versao obrigatoria" onClick={() => void nova.atualizar()}>
      <RefreshCw size={15} />
      <span><strong>Atualização necessária.</strong> O CRM vai se atualizar sozinho. Toque para atualizar agora.</span>
    </button>;
  }
  if (!nova.temNova) return null;
  /* A faixa inteira é o botão: no celular, alvo pequeno dentro de aviso é o
     que faz a pessoa tocar três vezes e desistir. */
  return <button type="button" className="faixa-nova-versao" onClick={() => void nova.atualizar()}>
    <RefreshCw size={15} />
    <span><strong>Nova versão do CRM.</strong> Toque para atualizar.</span>
  </button>;
}
