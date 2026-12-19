# Nexo CRM

Para começar a mexer no projeto, leia o [HANDOFF.md](HANDOFF.md).

CRM comercial da mentoria: pipeline de leads, agenda de calls, métricas por SDR
e closer, e importação das vendas da Cakto e da TMB.

Roda inteiro num Worker da Cloudflare, com D1 como banco.

## Stack

- **Next.js** (App Router) compilado para Cloudflare Workers
- **D1** (SQLite da Cloudflare) + **Drizzle** para as migrations
- **React 19** no cliente, CSS escrito à mão (sem framework de UI)
- **Playwright** nos scripts de conferência visual
- Testes com o runner nativo do Node (`node --test`), sem Jest nem Vitest

## Rodar na sua máquina

```sh
npm install
cp .dev.vars.example .dev.vars    # preencha o que for usar
npm run build                     # obrigatório: o start roda o build, não o fonte
npm start                         # http://127.0.0.1:5173
```

O `npm start` sobe o **build**, não o código-fonte. Depois de mexer em
qualquer arquivo, rode `npm run build` de novo.

Para abrir num navegador de teste (Playwright, emulação de celular), suba com
HTTPS:

```sh
npm start -- --local-protocol https
```

O cookie de sessão é `Secure`, e o WebKit descarta cookie `Secure` vindo de
`http` mesmo em 127.0.0.1 — sem isso o login responde 200 e a tela seguinte
volta 401, parecendo senha errada.

O banco local fica em `.wrangler/state` e é independente da produção.

## Variáveis

Todas estão listadas em [`.dev.vars.example`](.dev.vars.example), com o que
cada uma é e onde se consegue. O arquivo real, `.dev.vars`, está no
`.gitignore` e nunca entra no repositório.

O CRM sobe sem a maioria delas: o que faltar aparece como "não configurada" na
tela Integrações e aquela integração fica parada. Sem `SESSAO_SECRET` ninguém
entra.

## Testes

```sh
npm test          # 379 testes, ~1s
npm run typecheck
npm run lint
```

Os testes são funções puras exercitadas com cenários montados — a conta de
cada métrica, a regra de quem vê o quê, a normalização de cada plataforma.
Nenhum deles toca em rede ou em banco, e é por isso que rodam em um segundo.

Rode também antes de qualquer push:

```sh
node scripts/varrer-segredos.mjs   # segredo e dado pessoal em TODOS os commits
```

Ele lê os blobs de todo o histórico, não só o que mudou. Os falsos positivos
conhecidos estão listados no `CLAUDE.md`, conferidos um a um.

### Conferência no navegador

Estes usam Playwright contra um CRM no ar. Todos criam e APAGAM as próprias
contas de auditoria (`comContasDeAuditoria`), então nada de teste fica no
banco — **mas elas são contas de verdade enquanto existem: nunca rode dois ao
mesmo tempo**, porque o que terminar primeiro apaga as do outro.

```sh
node scripts/auditoria-celular.mjs --base=https://...       # 21 telas x 2 motores: largura, estouro, arraste
node scripts/auditoria-area-segura.mjs --rodada=depois      # ilha/notch e redimensionamento, 7 perfis x 3 papéis
node scripts/teste-celular-call.mjs --base=https://...      # marcar uma call pelo iPhone, letra por letra
node scripts/teste-gaveta-celular.mjs --base=https://...    # o menu lateral e a tela de ativação
node scripts/teste-manter-conectado.mjs                     # sessão longa: fecha e reabre o app
node scripts/conferir-desempenho.mjs --base=https://...     # os números das telas contra o banco
```

Os prints saem em `auditoria-celular/`, que está no `.gitignore`: são telas do
CRM real, com nome de quem está na equipe e número de faturamento.

## Deploy e produção

**Quem decide publicar é o Gui, e os segredos de produção são só dele.** Não
há credencial de produção neste repositório, e não é para pedir por aqui: o
banco tem dado de cliente real (nome, e-mail, telefone, documento) e as contas
de acesso da equipe. Para desenvolver não é preciso nada disso — o banco local
resolve.

Os comandos ficam aqui para quem for ler o código, não como convite:

```sh
npm run build && node scripts/preparar-deploy.mjs
npx wrangler deploy --config dist/server/wrangler.deploy.json
```

Três coisas que já morderam, e estão detalhadas no `CLAUDE.md`:

- a config de deploy é **gerada** a partir da que o build produz. Config
  escrita à mão na raiz sobe o worker e ele responde "Not found" em tudo;
- `npm run build` limpa o `dist/`, então `preparar-deploy.mjs` roda **depois**
  de cada build — é ele que escreve os quatro crons e o envelope do worker.
  Com os crons vazios, o deploy desliga a importação de venda em silêncio;
- o publicado é https://nexo-crm.nexoborba.workers.dev, e o banco é o D1 de
  produção. O SQLite de `.wrangler/state` é só da sua máquina.

### Migrations

Em `drizzle/`, numeradas. O banco de produção é alterado com
`wrangler d1 execute nexo-crm --remote`, e o arquivo entra no repositório para
quem clonar aplicar no banco local.

## Onde ler antes de mexer

`CLAUDE.md`, na raiz, é o mapa do projeto: onde cada coisa mora, o que já
quebrou e por quê, e as regras que não são óbvias no código (o que entra no
CRM e o que não entra, como o dinheiro em dólar é convertido, por que a
contagem do painel de desempenho lê o histórico do card em vez da coluna
atual). Quase toda armadilha listada lá custou algumas horas para alguém.

---

As duas seções abaixo vieram do README original do projeto, escrito pelo
coprodutor. Continuam valendo como panorama; o que mudou desde então está no
`CLAUDE.md`, que é o documento vivo.

## O que funciona

- Dashboard calculado por período, projeto, responsável, origem, SDR e closer; receita, recebimentos, taxas, caixa líquido e gráficos.
- Kanban com Leads em conversa, Marcando call, Call agendada, FUP, WIN e LOSS. Regras de transição validadas no servidor.
- Contatos e oportunidades separados; detecção de duplicidade, notas, etiquetas, campos personalizados, arquivos e histórico.
- Agenda interna com validação de conflitos/expediente, cancelamento, conclusão e exportação de eventos `.ics`.
- Tarefas com prazo, prioridade, responsável, conclusão e alertas.
- Financeiro em centavos, desconto, parcelas de cartão, taxas congeladas por venda, pagamentos parciais e estorno integral registrado.
- Administração de taxas por plataforma, forma de pagamento e número de parcelas, com simulação do valor líquido.
- Múltiplas operações com isolamento no servidor. Apenas o proprietário tem acesso global; os demais membros recebem concessões explícitas por operação, independentemente do cargo.
- Equipe com permissão de financeiro, exportação e acesso aos leads da operação; novos projetos começam privados para o proprietário.
- Origens separadas dos canais: YouTube, story com isca para página de vendas, story com formulário, networking, tráfego pago e entrada direta. Descrições de entrada, qualificação e próximo passo editáveis, além de um guia das seis etapas comerciais.
- Testes A/B de SDR e closer, com sorteio 50/50 por lead elegível, versão estável, público por origem, pausa e métricas por lead. Atribuições manuais ficam fora da comparação aleatória; intervalos de Wilson mostram a incerteza.
- Registro de abordagem/pitch, resultado, motivo e objeções. SDR informa ação de consciência, material e avaliação antes/depois. Concluir uma call exige registro de closer.
- Automações imediatas ao cadastrar/mover um lead; verificação de prazos e SLAs ao abrir, a cada minuto enquanto a aba está visível e por rotina horária na nuvem quando ativada. A aba Automações mostra a última confirmação.
- Sincronização da equipe a cada 15 segundos, com pausa durante formulários e arrastes; respostas antigas não sobrescrevem salvamentos ou trocas de ambiente.
- Recepção de eventos normalizados com assinatura HMAC e deduplicação; mensagens entram no histórico e novos contatos vão para Leads em conversa.
- Ambiente demonstrativo por usuário e workspace real separado. Dados de exemplo não contaminam a operação real.

## Modelo e limites

`lib/crm.ts` define os tipos e os exemplos; `lib/commands.ts` aplica regras e permissões; `lib/operations.ts` migra o modelo, define funis e calcula A/B; `lib/inbound.ts` recebe eventos normalizados; `lib/server.ts` controla autenticação e persistência; `components/crm.tsx` contém as telas.

Cada workspace é armazenado como um documento versionado em D1. Atualizações usam comparação atômica de revisão para evitar perda de dados simultâneos. O limite configurado é 5.000 oportunidades e aproximadamente 4,5 MB por workspace. Essa estrutura é adequada para o início da operação; grandes volumes exigem migração para tabelas normalizadas, paginação e processamento de mensagens independente. O histórico de auditoria mantém as últimas 500 ações e cada oportunidade, as últimas 200 atividades.

Arquivos de até 10 MB são armazenados no R2, com acesso autenticado e download forçado. O frontend não recebe segredos. Exportações CSV neutralizam fórmulas. Conflitos de edição retornam 409 e pedem revisão da ação.

> Desatualizado num ponto: o R2 não está habilitado na conta, então anexo de
> arquivo não funciona no publicado.
