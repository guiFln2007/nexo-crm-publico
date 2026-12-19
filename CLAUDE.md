# Nexo CRM — onde as coisas estão

Atualizado em 27/11/2026 (depois da fonte única da duração da call e da leva de dezoito itens).

## Sistema AXO

Este repositório faz parte do sistema AXO. O mapa de todos os projetos, quem
publica o quê e o que está em aberto vivem em **`guiFln2007/axo-os`**
(`AXO-MAPA.md`, `ACESSOS.md`, `FILA-GUILHERME.md`).

**Você não publica.** Deploy é decisão do Guilherme, e sai do GitHub — nunca de
uma pasta local. Seu trabalho termina no push da branch e no PR.

**O banco de verdade é o D1 `nexo-crm`, na Cloudflare, e ele tem a base inteira
de compradores.** Desenvolva contra o SQLite de `.wrangler/state`, que é o que o
`npm start` usa. Nunca rode script com `--remote` sem ordem explícita, e cuidado
com os que mexem nos DOIS bancos — `cadastrar-equipe.mjs` é um deles, e diz isso
no próprio cabeçalho.

**Print de tela com dado real não entra no repositório**: é a mesma coisa que
dump de banco, e o `.gitignore` já barra `/auditoria-celular/` e `/e2e/` por
isso.

A identidade visual da AXO (Obsidian Chrome: preto e prata, azul só como luz)
está na branch **`axo-ui`**, ainda não aqui. O canônico é o repositório
`axo-ui`; a cópia fica em `app/axo/` e não se edita. Quem for mexer em cor
precisa do aviso que já está mais abaixo neste arquivo: **quem manda na paleta é
o `orbital.css`**, que redefine `.app` inteiro e carrega depois do
`globals.css`.

O resto deste arquivo é a documentação do projeto — grande, atualizada e cheia
de armadilha que já custou caro. Leia antes de mexer.

---


## Como rodar

    npm start          sobe o CRM compilado em 127.0.0.1:5173 com as credenciais do .dev.vars
    npm test           250 testes
    npm run build      obrigatório antes de subir: o `npm start` roda o build, não o código-fonte

O **agendador** (pm2, `nexo-agendador`) é quem dispara os crons enquanto o CRM
roda na máquina: relay a cada minuto, plataformas a cada 15, reconciliação às
09:00 UTC. Ele chama `POST /api/cron` com o token do `.dev.vars` — nunca
`/cdn-cgi/handler/scheduled`, que o `assets` do wrangler intercepta.

Para abrir o CRM local **num navegador de teste**, suba com HTTPS:

    npm start -- --local-protocol https

O cookie de sessão é `Secure` (`lib/auth.ts`), e o WebKit — o motor do iPhone —
descarta cookie `Secure` vindo de `http`, até em 127.0.0.1. Sem isso o login
responde 200 e a tela seguinte volta 401, com cara de senha errada.

## Onde o dado mora

| | |
|---|---|
| Banco de verdade | D1 `nexo-crm` na Cloudflare |
| SQLite de `.wrangler/state` | histórico de antes da virada; só para `npm start` local |
| URL publicada | https://nexo-crm.nexoborba.workers.dev — **é esta que a equipe usa** |

A virada já aconteceu: quem puxa a fila do relay é a Cloudflare, com os quatro
crons ligados no worker. O banco de verdade agora é o D1; o SQLite da máquina
virou histórico. Para voltar, `scripts/trazer-d1-para-local.mjs`.

## Publicar

    npm run build && node scripts/preparar-deploy.mjs
    npx wrangler deploy --config dist/server/wrangler.deploy.json

Config de deploy é **gerada a partir da que o build produz**. Config escrita à
mão na raiz sobe o worker e ele responde "Not found" em tudo. `APP_PUBLIC_HOST`
precisa bater com o host publicado: sem isso o worker só responde
`/api/webhooks/*`, que é a proteção que existe por causa do túnel.

**Build com erro não publica, e o `npm start` local segura o `dist`.** Em
19/12 um `npm start` esquecido travou o `dist` (EPERM): o build apagou os
assets do cliente, falhou no meio, e o deploy encadeado num `grep` seguiu com
o `dist` pela metade. O CRM abriu em branco para todo mundo (todo
`/_next/static` 404). Antes de publicar: nenhum servidor local desta pasta de
pé (o `node_modules` pode ser junção de outra pasta, então procure pela linha
de comando `wrangler dev --config dist/...`), `rm -rf dist`, build com código de
saída conferido, e depois do deploy abrir a página LOGADO e ver os assets 200.
E não volte versão no escuro: o documento do CRM pode já estar no formato novo,
e a versão antiga responde 500 em `/api/crm`.

Sem R2 (não habilitado na conta): anexo de arquivo não funciona no publicado.

## Recrutamento: /vagas e a base Candidatos

`/vagas` é a página pública de candidatura para SDR e Closer, no visual da
`/aplicacao` (o `<style>` dela é injetado em `app/vagas/route.ts`). As
perguntas moram em `lib/vagas.ts` e valem nas duas pontas: a página e a
validação de `/api/vagas`. **Candidato NÃO é lead**: vai para a tabela
`candidatos` do D1 (`lib/candidatos.ts`), fora do documento do CRM, do pipeline
e das métricas de venda. Só dono e Administrador veem (`/api/candidatos` exige
`ehAdmin`; o Gestor passa pelo gate da tela e para na rota). O aviso no celular
vai para os mesmos. Travas: isca, tempo mínimo de 8 s, Origin e 5 envios por
hora por IP (`lib/limite-envios.ts`, o mesmo da `/aplicacao`).

    node scripts/teste-no-ar-vagas.mjs --local --base=http://127.0.0.1:5173
    FORM_TOKEN_FILE=<arquivo> node scripts/teste-no-ar-vagas.mjs

## Status, 21/11

**O histórico inteiro das plataformas foi conferido contra o banco em 20/11**
(`scripts/conferir-historico.mjs`): 11.706 pedidos na API contra 1.825 vendas
aqui. A mentoria bate exato nos dois lados — Cakto 59/59 (R$ X bruto,
R$ X líquido) e TMB 106/106 (R$ X e R$ X) —, mês a
mês, por status, sem divergência de centavo em seis meses. Os 9.881 pedidos
que não estão aqui são low ticket que nunca foi deste CRM.

**Funcionando:** Cakto (webhook e API), TMB por API, Instagram recebendo DM,
pipeline de 5 colunas, métricas por SDR e closer, painel de desempenho da
equipe, mapa produto → operação, rodízio de leads (desligado), limite de 5
tentativas no login.

**Esperando o dono:** token do Instagram no cofre (clicar "Permitir"), webhook
da TMB (login no painel), bot do Telegram, chave da Anthropic para a IA,
percentuais da Divisão — e o e-mail de Acácio, Matheus e Felipe, que estão na
equipe mas não têm conta nem endereço (só Gui, Caio e Kaio entram hoje).

**E-mail LIGADO desde 25/11**, na conta Resend das operações.

**Aviso de venda no celular não chega em ninguém.** As chaves VAPID estão nos
segredos do worker, mas `push_subscriptions` tem zero linhas: nenhum aparelho
ativou a notificação no publicado. Não é código — é cadastro de aparelho.

**Horário dos closers:** Closer Sênior, Acácio, Matheus e Felipe têm janela
provisória de seg a sex, 09:00–12:00 e 14:00–19:00, cadastrada em 19/11 por
`scripts/horarios-closers.mjs`. Cada um edita a sua pela Agenda.

## Repositório

**https://github.com/guiFln2007/nexo-crm — PRIVADO, e sem ninguém convidado.**
O push saiu em 26/11, depois de o histórico ser reescrito.

O que havia ali: três dumps do D1 em `backups/`, dentro dos commits `d2830cc` e
`37c896f`. Cada um carregava a base inteira — 956 compradores com nome,
e-mail, telefone e documento, 1.779 vendas, o documento do CRM com os leads, o
hash de senha das contas da equipe e os `token_hash` de sessão e de convite.
Tirar do versionamento não bastava: quem clonasse receberia tudo, porque o
blob continua no commit. Foram embora com

    pip install git-filter-repo
    git filter-repo --path backups/ --invert-paths --force
    git gc --prune=now

e hoje `git log --all --name-only | grep backups/` não devolve nada.

`node scripts/varrer-segredos.mjs` lê todos os blobs de todos os commits e
acusa segredo e dado pessoal. **Roda antes de qualquer push.** Os falsos
positivos conhecidos, todos conferidos um por um:

| arquivo | por que acusa | por que é falso |
|---|---|---|
| `drizzle/*.sql` (6) | nome `.sql` | esquema, sem nenhum `INSERT` |
| `.dev.vars.example` | nome de arquivo de segredo | só nomes de variável, valores vazios |
| `docs/canais-meta.md` | `VAR=` com valor longo | é o exemplo de `INSTAGRAM_ACCOUNTS_JSON`, com id de conta fictício |
| `tests/instagram-api.test.ts`, `tests/integracoes.test.ts` | `TOKEN=`/`SECRET=` com valor | literais `token-de-mentira` e `segredo-de-teste` |
| `tests/endereco.test.ts` | e-mail e 11 dígitos | fixtures (`caio@equipe.com`, `11988776655`) |

**As senhas da equipe continuam valendo.** Elas nunca estiveram em texto no
repositório (só o hash PBKDF2, dentro dos dumps que saíram); se um dia o
repositório deixar de ser privado, o certo é trocá-las de qualquer forma.

## Virada para a Cloudflare

    node scripts/virada-cloudflare.mjs            ensaio: confere e mostra, não muda nada
    node scripts/virada-cloudflare.mjs --virar    executa
    node scripts/virada-cloudflare.mjs --voltar   desfaz

A ordem importa e por isso virou script: parar o agendador local ANTES de
sincronizar (senão o que entrar no meio fica só aqui), e só então ligar os
crons lá. Enquanto ninguém puxa, o relay acumula — ele guarda e entrega depois.

A volta tem script próprio: `scripts/trazer-d1-para-local.mjs` (ensaio por
padrão, faz cópia do banco local antes de escrever). Depois da virada o D1 é a
fonte, então copiar no sentido de sempre apagaria tudo o que entrou desde ela.

## Instagram

Está pronto e esperando só o token entrar no cofre do relay:

- `lib/integracoes/instagram-api.ts` — token do cofre (cache de 10 min),
  perfil por IGSID, envio de DM e a conta da janela de 24h.
- `lib/integracoes/instagram-nomes.ts` — troca "Contato Instagram · 1784…"
  pelo @. Roda no cron de 15 min, 25 por rodada para não queimar a cota.
- `app/api/instagram/enviar` — confere a janela, manda pela Graph e só depois
  grava na conversa. Nessa ordem: mensagem gravada que não saiu é pior do que
  mensagem não gravada.

A janela conta a partir da última mensagem **recebida**. O que a gente manda
não reabre nada.

## Dinheiro em outra moeda

As colunas de dinheiro de `sales` estão **sempre em real**. Venda que nasce em
dólar é convertida no `upsertSale` pela PTAX de compra do Banco Central do dia
da venda, e guarda ao lado `original_currency`, `original_gross_cents`,
`fx_rate` e `fx_date` — é o que a tela usa para mostrar
"US$ X (≈ R$ X)".

    node scripts/converter-dolar.mjs            ensaio
    node scripts/converter-dolar.mjs --gravar   remoto
    node scripts/converter-dolar.mjs --gravar --local

## Aviso de venda

Três caminhos para a mesma venda:

- **Card no canto + som**, com o CRM aberto. `components/aviso-venda.tsx`
  consulta `/api/vendas/recentes` a cada 30 s e compara com o último `paid_at`
  que a aba já viu (guardado no navegador). Interruptor próprio em Aparência,
  ligado por padrão.
- **Push no celular**, com o CRM fechado. `lib/push.ts` faz VAPID e a cifragem
  aes128gcm na mão, porque a `web-push` depende do `crypto` do Node. O par de
  chaves sai de `scripts/chaves-push.mjs` e já está nos segredos do worker.

  **Cada pessoa recebe a comissão DELA, e nunca a de ninguém** (01/12). Antes
  era `avisarTodos` com o mesmo texto para todo aparelho. O número sai de
  `repartirVenda`, a MESMA função da tela de Desempenho — não por economia de
  código, mas porque conversa sobre comissão não sobrevive a dois números
  diferentes. O texto depende do papel: dono e sênior veem o caixa da venda
  mais a parte deles; SDR e closer veem SÓ a comissão; quem não participou
  recebe "Nova venda na operação", sem número nenhum.

      node scripts/simular-aviso-comissao.mjs    quem receberia o quê, sem gravar nem enviar

  **O aviso sai DUAS vezes por venda, de propósito.** A venda nasce sem card: o
  pipeline é manual, e ela só é amarrada a um lead quando o closer marca WIN na
  mão. Enquanto não há card não há SDR nem closer, e a regra reparte entre o
  dono e os sêniores — que é o que o Desempenho mostra. Então o aviso roda no
  `upsertSale` e de novo em `gravarVinculos`, quando o SDR e o closer passam a
  ter fatia. `sale_commissions` guarda o que já foi avisado a quem, e o segundo
  disparo fala só com quem entrou ou mudou de valor.

  A tabela não é cache: é dela que `/api/vendas/recentes` tira o texto do card
  do canto, com um JOIN por (venda, e-mail). Repartir naquela rota exigiria o
  documento do CRM, que é justamente o que ela existe para não ler.

- **O convite para ligar o aviso**, no topo da tela, só no celular. Em 30/11 as
  chaves estavam no cofre, a cifragem passava byte a byte contra o vetor da RFC
  8291 e `push_subscriptions` tinha ZERO linhas: o interruptor morava em
  Aparência e sons, e ninguém abre Aparência. Some depois de ligar ou de duas
  dispensas (`nexo-convite-push-nao`). No iPhone fora do app instalado ele
  explica o Adicionar à Tela de Início, porque lá push sem instalar não existe.
  Quem já ligou aparece em **Administração > Avisos no celular**, ao lado da
  lista de quem ainda falta.
- **E-mail de venda de mentoria**, que é do relay e já existia.

**O FORMATO do aviso, desde 02/12:** título `Venda aprovada! | <produto>
<bandeira>` e UMA linha de corpo — `R$ X · Sua parte: R$ X` para
o dono e o sênior, `· Comissão:` para o SDR e o closer, e só o valor para quem
não participou. Duas linhas não servem: a bandeja do iPhone mostra duas e corta
o resto, então a comissão sumia atrás do "..." em aparelho com fonte grande.

A **bandeira do país** (🇧🇷 em real, 🇺🇸 em dólar, pela `original_currency` da
venda) é a ÚNICA exceção à regra de não usar emoji na interface, pedida assim —
e vale só no aviso de venda, no push e no card que repete o mesmo texto.

O VALOR da venda aparece para todo mundo; a COMISSÃO, só a de cada um. O
faturamento já é público no CRM desde 20/11; quanto o colega levou não é, e é
isso que `tests/comissao-aviso.test.ts` cobra sobre o texto final, e não sobre
a intenção.

**A tag é o que decide se o aviso chega com som.** O iOS IGNORA `renotify`:
aviso que cai numa tag já usada substitui o anterior na bandeja, e substituição
lá é calada. Por isso a venda usa `nexo-venda-<id da venda>` e o padrão do
`sw.js` virou `nexo-venda-<timestamp>` — a palavra fixa que havia ali fazia a
segunda venda seguida chegar muda. `silent: false` é explícito no
`showNotification` pelo mesmo motivo: é o campo que decide som e vibração.
O que NÃO dá para resolver em código: no iPhone o som é o do sistema, não há som
personalizado nem vibração por API, e "Entregar em Silêncio" nos Ajustes do
aparelho vence qualquer coisa que o servidor mande.

    node scripts/teste-push-venda.mjs --email=<pessoa>            manda UM aviso de venda de teste
    node scripts/teste-push-venda.mjs --email=<pessoa> --listar   só mostra os aparelhos dela

O disparo mora no `upsertSale`, que é por onde toda venda passa.

## Armadilhas que já custaram caro

- **O D1 cobra linha ESCRITA, e reescrever linha igual conta.** Em 19/11 o
  plano grátis (100 mil/dia) estourou e o CRM caiu inteiro: a TMB de 2 em 2
  minutos e a busca rápida de 15 em 15 regravavam venda, comprador e parcela
  que não tinham mudado — uns 76 mil por dia sem nenhuma venda nova. Todo
  upsert agora tem `WHERE` comparando campo a campo, e a sessão só carimba
  presença a cada 5 minutos. Conta no Workers Paid desde então.
- **O `/token/` da Cakto é limitado por IP, e Workers saem por IP
  compartilhado.** São 20 por minuto e 200 por hora, contados por endereço de
  origem e divididos com todo mundo que roda na Cloudflare. A memória de um
  isolate não sobrevive à rodada, então cada cron pedia token novo: a partir de
  19/11 03:00 UTC a Cakto respondeu 429 por dezenove horas e a reconciliação
  ficou parada em silêncio (o erro era "Cakto recusou as credenciais", que
  parecia credencial errada). O token agora mora na tabela `integration_cache`
  do D1, renova com uma hora de folga (quatro rodadas de tentativa antes de
  vencer) e, se a renovação falhar, segue com o que tem em vez de não importar
  nada. Da máquina local o mesmo `/token/` responde 200 — testar daqui não
  prova nada sobre o publicado.
- **`/orders/` da Cakto devolve só BRL, e esconde `scheduled`.** Sem
  `currency=USD` a venda em dólar é invisível para a API: foi assim que uma
  Mentoria de US$ X paga em 12/11 ficou fora do CRM, porque o webhook
  dela também não chegou. E `status=scheduled` não entra em nenhuma listagem
  sem ser pedido (eram 69 pedidos agendados, R$ X). A varredura faz um
  passe por moeda.
- **Reconciliar por data de criação não vê o que mudou depois.** Venda de
  setembro que virou chargeback hoje continuava "aprovada" aqui para sempre —
  eram 43 assim, somando faturamento que já tinha voltado. Agora a rotina
  diária roda `reconciliarEstornos`, que busca por **status** (reembolsado,
  chargeback, cancelado, em disputa) nos últimos 90 dias, e a busca rápida faz
  um passe por `paidAt__gte`, que pega o pedido pago hoje e criado mês passado.
- **`updated` nos totais de importação é escrita de verdade.** O upsert tem
  `WHERE` campo a campo, então passar por ele não é gravar. Quem passou e já
  estava igual conta em `unchanged`. Uma rodada de busca rápida saudável é
  `updated: 0, unchanged: ~78`; `updated` alto toda rodada significa que algum
  campo está sendo reescrito sem precisar, e é isso que cobra no D1.
- **DM do Instagram não cria contato nem lead.** Ela vai para `state.dms`, a
  caixa de entrada da tela Conversas, e só vira lead no botão Cadastrar lead
  (`dm.cadastrarLead`). Antes criava tudo sozinha e o CRM juntou 124 cards
  "Contato Instagram · 1784…" que ninguém pediu.
- **PBKDF2 no Workers para em 100.000 iterações.** Com 600.000 (que roda na
  máquina) o publicado derruba todo mundo: ninguém cria senha nem entra. O
  número fica em `lib/auth.ts`; senha antiga acima do teto cai no caminho
  `"incompativel"`, que devolve 409 e pede link novo.
- **A paleta de cores mora em `.app`, e as telas de login e de definir senha
  ficam fora dela.** Sem declarar as variáveis em `.boot` também, `var(--input)`
  e `var(--line)` não existem: o campo de senha fica transparente e sem borda,
  e o print da tela publicada mostra só o rótulo e o olhinho.
- **`scripts/preparar-deploy.mjs` manda nos crons.** Depois da virada ele grava
  os quatro; se alguém voltar isso para `[]`, o próximo deploy desliga a
  importação de venda em silêncio.
- **`wonAt` não é campo gravado.** É derivado da venda ativa do lead em
  `visibleState`. Quem lê o estado cru tem de refazer essa conta, ou todo
  fechamento feito na mão some das métricas.
- **O D1 tem teto de variáveis por statement.** Lista de ids vai em lotes
  (`emLotes`), senão a reconciliação de 30 dias morre com "too many SQL
  variables" — e só quebra quando a janela cresce.
- **`length()` do SQLite conta caractere, `.length` do JavaScript conta unidade
  UTF-16.** Emoji nas DMs fazem a conferência acusar divergência onde não tem.
- **Lead que nasce de compra entra já ganho**, sem call e sem closer. Ele conta
  como dinheiro e fica fora da conversão, senão a taxa da equipe vira ficção.
- **Chave estrangeira é cobrada no D1 e não no SQLite local.** Insert que passa
  aqui pode morrer lá.
- **O CRM usa revisão otimista.** Todo comando carrega a revisão que o cliente
  viu; quem escreve por fora tem de reler antes.
- **A config de deploy vive dentro de `dist`**, e `npm run build` limpa `dist`.
  Rode `scripts/preparar-deploy.mjs` depois de cada build.
- **Sondagem de plataforma tem de pedir POUCOS pedidos.** A primeira página da
  TMB pedia os 100 do teto, e cada pedido devolvido vira um SELECT mais um
  upsert no D1 — 200 consultas por rodada só para saber se entrou venda. Em
  20/11, depois que a sondagem passou de 2 em 2 minutos para a cada minuto (e
  continuou rodando também no cron de 2), a rodada passou de 120 segundos, as
  rodadas se empilharam e a Cloudflare começou a responder **"Your account is
  generating too much load on D1 DBs"**: o CRM caiu para todo mundo por volta
  das 22:50 de Brasília. Com `pageSize` 10 a rodada voltou para 20 segundos.
  O que escapar de uma rajada é pego pela busca rápida de 15 min (48 horas) e
  pela reconciliação diária.
- **`context()` carrega o documento inteiro — meio megabyte — a cada chamada.**
  Rota que roda em laço curto (a sondagem de venda nova é de 30 em 30 segundos
  POR ABA) não pode chamá-lo: com a equipe toda no CRM são megabytes por
  minuto lidos do D1 para nada. Quando só a permissão importa, ler o `users`,
  que é uma linha indexada.
- **O `auth` do `components/crm.tsx` quer dizer "precisa autenticar", e nasce
  `false`.** Quem quiser saber se a pessoa está logada tem de olhar o `actor`,
  que só existe depois que `/api/crm` respondeu. Usar `auth` fazia a sondagem
  de venda e a consulta da chave de push dispararem justo na tela de login.
- **Escrever no documento do CRM pelo `wrangler d1 execute` esbarra em dois
  tetos.** Ele tem meio megabyte: em `--command` o Windows recusa a chamada
  com `ENAMETOOLONG`, e por `--file` o SQLite responde `statement too long:
  SQLITE_TOOBIG`. Por isso `scripts/horarios-closers.mjs` grava só os campos
  que o comando tocou, com `json_set`, conferindo antes que ele não mexeu em
  mais nada. E `--file` no remoto serve para UPDATE, mas não para SELECT: ele
  faz upload do arquivo e devolve só o resumo, sem as linhas.
- **`toLocaleString('pt-BR')` separa o símbolo do número com espaço NÃO
  QUEBRÁVEL (U+00A0).** Comparar "R$ X" escrito com espaço comum falha
  num diff que parece idêntico na tela.
- **Todo erro de Web Push é silencioso.** O serviço de push responde 201 e o
  celular não mostra nada. Por isso o teste confere o corpo cifrado byte a
  byte contra o vetor de exemplo da RFC 8291 — é o único jeito de saber que a
  cifragem está certa sem um aparelho na mão.
- **O HTML saía SEM `Cache-Control`, e isso congelava a versão no iPhone.**
  Os chunks têm hash no nome e são `immutable` pelo `_headers` dos assets — mas
  o `_headers` NÃO alcança o documento, que vem do SSR, do worker. Sem o header
  o WebKit guarda pela heurística dele: com o CRM na tela de início, o HTML
  velho continuava apontando para os chunks velhos, que seguem servidos porque
  o nome não mudou. Foi assim que um SDR passou 01/12 preso na versão de 30/11,
  com os dois defeitos de marcar call pelo celular que já estavam corrigidos no
  ar — enquanto `teste-celular-call.mjs` passava, porque navegador de teste abre
  sem cache nenhum. Hoje o ENVELOPE (`scripts/preparar-deploy.mjs`) carimba
  `no-cache` em toda resposta `text/html` e responde `/versao.json` com a data
  do deploy. A faixa "Nova versão, toque para atualizar"
  (`components/nova-versao.tsx`) compara essa data de 10 em 10 minutos e quando
  o app volta ao primeiro plano.
- **`env(safe-area-inset-*)` não existia em lugar nenhum, com `viewport-fit=cover`
  ligado.** Os dois andam juntos: o `cover` é o que deixa o CRM usar a tela
  inteira, e o `env()` é o que devolve a margem da Dynamic Island e da barra de
  gestos. Sem ele, no iPhone 14 Pro instalado o cabeçalho ficava POR BAIXO da
  ilha (o hambúrguer começava em 17px, e a ilha vai até 59). Está em
  `app/area-segura.css`, que carrega por último. Motor headless não tem recorte
  e sempre devolve 0: `scripts/prints-paleta.mjs` injeta o inset nas mesmas
  propriedades e desenha uma faixa sobre a área da ilha, que é o que dá para
  provar sem um aparelho na mão.
- **O service worker não faz cache, de propósito.** CRM mostrando venda de
  ontem porque o cache serviu a tela é pior do que CRM que não abre.
- **Build consome memória.** Nunca rodar dois em paralelo nesta máquina: o
  sistema mata o CRM local e a importação para em silêncio.

- **O cookie de sessão é `Secure`, e o WebKit descarta cookie `Secure` vindo
  de http** — até em 127.0.0.1. O login responde 200, a tela seguinte volta
  401 "Entre para acessar seu CRM", e parece senha errada. Navegador de teste
  contra o local pede `npm start -- --local-protocol https`.
- **Campo com fonte menor que 16px faz o iPhone dar zoom ao tocar, e ele não
  volta.** Dali em diante toda tela fica ampliada, corta na direita e anda de
  lado quando se arrasta — o que parece "a tela inteira quebrada" é o zoom do
  login que nunca foi desfeito. `app/celular.css` põe 16px em todo campo até
  900px; é esse arquivo, e não o `maximum-scale`, que conserta.
- **`overflow-x: hidden` quebra `position: sticky` de dentro.** Os dois cortam
  igual, mas `hidden` transforma o elemento em caixa de rolagem e o cabeçalho
  da tabela e o topo do modal param de colar. Onde é para cortar, `clip`.
- **O "como foi a call" NÃO escreve "Movido" no histórico.** Ele grava
  `Call fechada:`, `Call perdida:` e `Follow-up marcado para`, e é o caminho
  principal do closer. Qualquer leitura de histórico que procure só por
  "Movido" perde quase todo WIN da operação (ver `lib/desempenho.ts`).
- **A API devolve o pedido na moeda em que ele foi pago; o banco guarda em
  real.** Comparar os dois direto acusa diferença onde não há: foi assim que a
  primeira conferência achou R$ X de buraco na mentoria de novembro com a
  mesma quantidade de vendas dos dois lados.

## O que entra no CRM

Este é o CRM da **mentoria**. A porta é uma só, o `upsertSale`, por onde toda
venda passa (webhook, sondagem, busca rápida, reconciliação e CSV):

- **`line = MENTORIA` entra sempre** — as ofertas da TMB (Mentoria LTA, 2.0,
  5.0, 8.0, 40.0) e as da Cakto (Mentoria - AdsBorba, Mentoria - LTA AdsBorba).
- **LTA, LTG e RATO_ADS só entram como DOWNSELL**: quando o comprador já é lead
  com card vivo no pipeline, casado por e-mail ou pelos dez últimos dígitos do
  telefone. Ou registrada na mão, pelo "Adicionar venda".
- O que não passa **não é gravado, não avisa e não soma**.

As chaves dos leads (`lib/integracoes/escopo.ts`) saem do documento do CRM com
cache de um minuto, e só são lidas quando a venda NÃO é de mentoria — a
sondagem roda a cada minuto e ler meio megabyte por venda seria a carga que
derrubou o D1 em 20/11.

`sales.archived_at` é exclusão suave: em 20/11 as 1.660 vendas de low ticket
sem lead foram arquivadas (o mês caiu de R$ X para R$ X de
receita). Dashboard, faturamento do dia e o aviso do canto filtram por
`archived_at IS NULL`. Para desfazer, tudo ou uma linha só:

    node scripts/arquivar-fora-de-escopo.mjs --desarquivar
    node scripts/arquivar-fora-de-escopo.mjs --desarquivar --linhas=RATO_ADS

**"Projeto" no dashboard é LINHA DE PRODUTO, não operação do CRM.** O mapa está
em `app/api/dashboard/route.ts`: MENTORIA → Mentoria AdsBorba, LTA → LTA (o
curso Low Ticket Automatizado), RATO_ADS → RatoAds (o SaaS), LTG → Low Ticket
Global.

## Desempenho da equipe

Mora dentro de **Testes A/B**, na aba que abre primeiro; o experimento foi para
a aba "Experimentos". É a única tela onde uma pessoa vê o número de todas as
outras, então é **só do dono e de quem tem papel de Administrador** — Gestor
passa pelo gate da tela e para no gate do painel, e `/api/desempenho` recusa.

A conta está em `lib/desempenho.ts` (função pura, 18 cenários em
`tests/desempenho.test.ts`) e a diferença para `lib/metricas` é a forma de
contar:

| | conta por |
|---|---|
| `lib/metricas` | a COLUNA ATUAL do card — serve para ver o quadro agora |
| `lib/desempenho` | o HISTÓRICO do card, na data do evento |

Card que passou por Call feita conta como call feita naquele dia, para sempre,
mesmo que depois vá para WIN, LOSS ou para a lixeira. Pela coluna atual, o
closer trabalha e o número dele diminui.

Os deals moram no documento JSON do CRM, não em tabela, então a agregação por
pessoa acontece no Worker; de SQL vem só o dinheiro (`net_cents` das vendas
amarradas a um lead, nunca o bruto — a mentoria da Cakto é dividida 50/25/25).

    node scripts/conferir-desempenho.mjs --base=https://...

abre a tela num navegador de verdade e conta o que viu. `curl 200` não prova
que a tela funciona: um `ReferenceError` no render derruba a árvore do React e
o servidor continua respondendo 200 com a casca da página.

## O valor do WIN é provisório

Desde 03/12 o "Como foi a call?" **pede o valor** no WIN, e ele é obrigatório.
A regra andou de um extremo ao outro e vale saber por quê antes de mexer nela:

1. no começo o WIN exigia o financeiro inteiro (forma de pagamento,
   vencimento), e isso empurrava o closer a inventar "Pix, vence hoje" só para
   mover o card;
2. em 20/11 o valor saiu de vez, para não criar um segundo número divergindo da
   plataforma;
3. em 02/12 a conta apareceu: um lead fechou com `value: 0`, a venda da
   plataforma nunca chegou, e a comissão de todo mundo naquele card deu zero.
   Fechamento sem número não serve para decidir nada.

Hoje o closer informa **só o valor**, que é o que ele sabe ao desligar:

- `deal.value` recebe o número e `deal.valorDeclarado` + `valorDeclaradoEm`
  guardam que ele é PROVISÓRIO e desde quando;
- ele **conta na hora nas métricas**: `valorDoWin` (`lib/metricas.ts`) usa o
  valor do card quando não há venda vinculada, e a venda quando há — é esta
  função que garante que **nada conta em dobro**;
- o card diz **"Aguardando plataforma"** e, passados `DIAS_PARA_CONFIRMAR`
  (sete) dias sem venda, **"Venda não confirmada"**;
- `estadoDoValor` (`lib/call-resultado.ts`) é a função pura que decide essa
  frase, e cobre também o caso **divergente**: venda vinculada com valor
  diferente do declarado guarda os dois e devolve a diferença.

**O valor provisório NÃO cria linha em `sales`**, e isso é decisão, não
esquecimento: `sales` é o dinheiro conferido pedido por pedido contra a TMB e a
Cakto, e injetar um provisório ali o faria aparecer no faturamento do dia, em
Compradores e no aviso de venda como se o dinheiro tivesse entrado. O preço
dessa escolha é que **Desempenho e comissão ainda não veem o provisório** — eles
leem a tabela `sales` —, e fechar isso é o passo que falta.

O resto do financeiro continua fora do WIN: forma de pagamento e vencimento se
registram em Leads, no "Adicionar venda", ou chegam da plataforma.

## Comissão

A conta está em `lib/comissao.ts` (função pura, 21 casos em
`tests/comissao.test.ts`) e aparece em dois lugares: a coluna **Comissão** nas
duas tabelas do Desempenho, e a visão **Comissões** ao lado dela, com o total
por pessoa e a lista venda por venda. As duas saem da MESMA resposta de
`/api/desempenho`.

**A base é o CAIXA DA OPERAÇÃO: `net_cents + partner_cents`** — o mesmo número
do card de caixa do dashboard (`daOperacao`). Não é `net_cents` sozinho, que é
a fatia do dono depois da divisão com os coprodutores; nem `gross_cents`, que
carrega a taxa da plataforma e o juro do parcelamento.

**A regra (28/11/2026) reparte o caixa inteiro de cada venda:**

1. o **dono** leva 50%, sempre, de toda venda;
2. os outros 50% são da equipe. Deles sai primeiro o papel de quem é **comum**:
   SDR 5% e closer 10%, só de quem participou;
3. o que sobrar é dividido **igualmente entre os sêniores** (Closer Sênior e Kaio
   Carvalho), participando da venda ou não.

**Sênior não recebe pelo papel.** Quando o Caio fecha, ele não leva os 10% de
closer: leva a parte de sênior, que é maior justamente porque o papel não foi
pago a ninguém.

| venda | SDR | closer | cada sênior |
|---|---|---|---|
| SDR comum + closer comum | 5% | 10% | 17,5% |
| só closer comum (ou SDR é sênior) | — | 10% | 20% |
| SDR comum + closer é o Caio | 5% | — | 22,5% |
| só os sêniores | — | — | 25% |
| a mesma pessoa comum nos dois papéis | 5% | 10% | 17,5% |

**O CENTAVO.** A soma tem de dar o caixa exato, e percentual em cima de centavo
não fecha sozinho (5% de R$ X é R$ X4). As fatias de percentual são
arredondadas e **os sêniores ficam com o que resta**, dividido em partes iguais
com o centavo que sobra indo para o primeiro em ordem alfabética. A tela mostra
o percentual nominal do sênior e o valor exato, e tem uma coluna **Soma** só
para provar isso linha a linha.

**Onde mora o quê:** o combinado (dono 50%, SDR 5%, closer 10%) em
`state.divisao`, porque é da operação; a **marca de sênior** na ficha da pessoa,
porque é dela. Percentual por pessoa saiu da ficha — numa regra que reparte um
bolo só, ele faria uma venda fechar diferente da outra.

**DOIS ESTADOS na rota, de propósito.** As contagens usam `depoisDoReset` — o
reset de 25/11 existe para o closer não abrir o painel e ver call de teste, e
ele corta o que nasceu antes do início da operação. A comissão usa
`semArquivados`: tira o card de teste e **não corta por data**. Com o corte do
reset, as 15 vendas de novembro amarradas a lead viravam R$ X na tela sem
dizer por quê. Reset de métrica não apaga pagamento.

A fatia do DONO não entra em nenhuma das duas tabelas do Desempenho: ele não é
avaliado como closer nem como SDR. A fatia de SÊNIOR segue a FUNÇÃO da pessoa —
o Caio aparece entre os closers, o Kaio entre os SDRs.

Venda que não fecha em 100% (nenhum sênior cadastrado, percentuais que passam
do caixa, card fora da operação filtrada) sai com `aviso`, com a linha marcada
em vermelho e no bloco do rodapé. O dono que também é closer do card **não
recebe duas vezes**: os 10% dele engordam a parte dos sêniores, e a venda avisa.

Em 28/11, novembro: R$ X de caixa repartidos inteiros — dono
R$ X, Caio R$ X, Kaio R$ X. **Nenhum dos 15 cards tem
SDR nem closer preenchido**, então os sêniores dividem os 50% da equipe.

    node scripts/comissoes-equipe.mjs              ensaio do combinado
    node scripts/comissoes-equipe.mjs --aplicar    grava
    node scripts/conferir-comissoes.mjs            a tela no ar, com print

## Auditoria de layout no celular

    node scripts/auditoria-celular.mjs --base=https://... --rodada=depois

**Teste no ar fica DENTRO das contas de auditoria — inclusive o responsável
pelo card.** O formulário de lead, quando é o dono que cadastra, já vem com o
PRIMEIRO SDR da operação selecionado, que é uma pessoa de verdade: preencher só
nome e telefone fez o card de conferência aparecer no nome do SDR real por dois
minutos, e quem estivesse com o CRM aberto veria um lead que ninguém cadastrou.
`conferir-leva.mjs` escolhe a conta de auditoria na mão e confere depois de
criar que o card ficou com ela. Pela mesma razão o closer da call de
conferência não tem fallback para `members[0]`: ele é o dono, e call no nome
dele dispara e-mail de call marcada e lembrete de 30 minutos para a caixa de
quem trabalha com o CRM. Sem conta de auditoria, o script para.

**Nunca rodar dois scripts de auditoria ao mesmo tempo.** Todos usam as MESMAS
contas (`AUDIT_*`) e todos as apagam no fim: o que terminar primeiro derruba o
login do outro no meio da passada, e o segundo relata "não entrou" em tudo.

Dois motores (WebKit em 390x844, Chromium em 412x915), três perfis, 21 telas e
8 modais: 120 estados por rodada, cada um com print, largura medida, elemento
culpado por estouro e teste de arrasto. As contas nascem e morrem dentro do
script, num `try/finally` (`com-auditoria.mjs`): são contas com acesso ao CRM
de verdade, e em 24/11 duas sobreviveram a um script que falhou no meio e
apareceram na lista de closers para a equipe ver.

## Quanto dura uma call

**`DURACAO_CALL`, em `lib/agenda.ts`. Uma hora, e é a ÚNICA fonte.** Quem
precisa de um padrão importa a constante; ninguém escreve o número.

Em 27/11 a simulação mandava um e-mail dizendo "45 minutos" para uma call que o
CRM marca de uma hora. Não era bug de e-mail: cada ponto tinha o seu palpite —
30 no `meeting.save`, no corpo do e-mail, no do lembrete, na Agenda enxuta e na
lista do closer; 45 no `horariosLivres`, nos dados de demonstração e nos dois
scripts; 60 na tela. Enquanto todo caminho mandava a duração explicitamente
ninguém via. Bastou um caminho esquecer de mandar para o closer ler no celular
um horário que não era o da call dele.

`tests/duracao-call.test.ts` cobra o padrão em cada caminho (horário livre,
`meeting.save`, e-mail, `.ics`, lembrete) e **varre `lib/` e `components/`
procurando número solto** — foi esse guarda que achou o que faltava no sino, que
o olho não tinha pegado. A conferência no ar marca a call **sem mandar
duração**, que é como ela prova o padrão.

## Agenda

A Agenda é um calendário (dia / semana / mês), e o que o clique faz depende de
quem está olhando:

- **Closer**: a agenda serve a uma coisa só, deixar horário disponível. Clicar
  num quadrinho de 30 min abre ou fecha aquela meia hora; arrastar marca a
  faixa; no celular, toque marca e toque longo + arrastar marca a faixa. A
  gravação é otimista. Ele não vê o filtro de closer nem os botões de agendar.
- **SDR**: vê o verde que o closer deixou e clica para marcar. O modal abre com
  o closer e o horário já definidos.
- **Dono**: com um closer no filtro, edita a agenda dele; com "todos", marca
  como o SDR.

A grade vai de **00:00 a 24:00** e abre rolada nas 07h. O expediente do
workspace não limita mais nada: foi tirado do `meeting.save` em 20/11.

Tirar horário tem freio: remover uma faixa que se repete abre uma pergunta
dentro do próprio cartão, dizendo até onde a remoção chega ("sai de toda
quarta, desta em diante"). Meia hora solta, sem repetição, sai direto — o
toast seguinte traz o Desfazer.

O que mudou fica em `agenda_historico` (botão na barra da Agenda). Cada linha
guarda o RETRATO do estado anterior — as regras daquele dia da semana e as
exceções daquela data, inteiras —, e desfazer é repor o retrato, não inverter
a operação. Só a mudança mais nova de cada dia pode ser desfeita; as de baixo
liberam conforme as de cima voltam. `node scripts/teste-agenda-historico.mjs`.

A disponibilidade mora em duas tabelas, `agenda_regras` (o que se repete toda
semana) e `agenda_excecoes` (o que vale num dia só). Um gesto na grade é UMA
requisição: `POST /api/agenda` com `acao: "disponibilidade.aplicar"`, e a conta
de conjuntos (unir/subtrair faixas, reescrever o dia da semana) é feita no
servidor.

## O CRM na máquina, com os dados de verdade

    node scripts/copiar-producao-local.mjs             o que vai fazer
    node scripts/copiar-producao-local.mjs --sim       copia
    node scripts/copiar-producao-local.mjs --ficticio  volta para o de exemplo

Uma CÓPIA de produção num SQLite da máquina (`.wrangler/state-real`), para
testar mudança contra a realidade em vez de contra 24 leads inventados. O
localhost **não fala com o D1 ao vivo**: ele lê um arquivo, e escrever nele
não chega em produção. A única chamada remota do script é `d1 export`, que é
leitura.

**A cópia tem uma segunda metade obrigatória: a HIGIENIZAÇÃO.** Exportar
produção traz junto o hash de senha de cada pessoa do time, as sessões
abertas, os convites que ainda valem, os endpoints de push dos celulares e o
token da Cakto em cache. Tudo isso é zerado ou apagado no local, e o que sobra
é o que interessa: lead, venda, call, agenda, comissão, número. Nenhuma conta
real tem senha válida aqui — quem entra é `dev@nexo.local`, pelo botão de um
clique.

Dois tropeços que custaram tempo, e que o script já resolve:

- **`wrangler d1 execute --local --file` com 8,5 MB falha EM SILÊNCIO.** Código
  de saída 0, nenhuma tabela criada, e o erro só aparece na etapa seguinte
  ("no such table"). O dump entra direto no SQLite do miniflare, com
  `node:sqlite`;
- **o export sai TABELA POR TABELA, em ordem alfabética**, e
  `buyer_identities` declara `REFERENCES buyers(id)` milhares de linhas antes
  de `buyers` existir. `PRAGMA defer_foreign_keys` não cobre isso — o que
  falta não é a linha, é a tabela. A importação usa `foreign_keys=OFF` e
  roda `foreign_key_check` DEPOIS, com tudo no lugar.

Qual banco o servidor sobe está em `work/banco-escolhido.txt`, e o padrão sem
o arquivo é o FICTÍCIO: um default que vaza dado real seria o default errado.

## Login de um clique, e por que ele não existe em produção

O botão "Entrar como teste (local)" na tela de login entra como
`dev@nexo.local` sem senha. Ele existe porque, na máquina, a alternativa era
copiar e colar uma senha sorteada a cada teste — e só por isso.

São **quatro travas independentes** (`lib/dev-login.ts`), e todas têm de
falhar junto para a porta abrir:

1. `DEV_LOGIN=1` na env. Ela vive em `work/dev-vars.local`, da máquina, e
   **nunca** deve virar segredo do Worker;
2. `APP_PUBLIC_HOST` AUSENTE. É o segredo que o deploy obriga a existir — sem
   ele o publicado só responde webhook (`lib/endereco.ts`). Esta é a trava que
   segura mesmo se alguém publicar a `DEV_LOGIN` por engano;
3. o host do pedido é local, conferido no SERVIDOR a partir da URL que o
   Worker recebeu — não de um cabeçalho que o cliente escolhe;
4. a conta `dev@nexo.local` existe e está ativa. Em produção ela não existe.

A resposta de tudo o que não passa é **404, e não 403**: 403 confirmaria que o
caminho existe, e para quem procura isso já é informação. O botão só é
desenhado quando `GET /api/auth` devolve `devLogin: true` — a tela não decide
nada, só reflete o servidor.

`tests/dev-login.test.ts` cobra cada trava sozinha, inclusive o cenário da
variável publicada por engano, e bate no Worker publicado para conferir que
lá não há sessão nem cookie. Conferido em 09/12 no próprio servidor local:
com o host forjado para o domínio publicado, a mesma rota responde 404.

## Pagamentos da equipe (a folha)

A aba com SALÁRIO e CHAVE PIX. É a tela mais sensível do CRM, e a regra de
acesso mora em **três lugares que param no mesmo ponto**:

1. `lib/telas.ts` — a tela é `soAdmin`, o que fecha o menu E a rota no
   servidor (`/api/pagamentos` → tela `pagamentos`, 403 antes de a rota rodar);
2. **`visibleState` APAGA `state.folha`** de quem não administra. Esconder a
   aba não bastaria: `/api/crm` manda o documento inteiro para o navegador, e
   quem abrisse as ferramentas leria o Pix de todo mundo. O campo é apagado, e
   não esvaziado — campo vazio ainda conta que ele existe;
3. a própria rota confere `podeVerFolha` de novo, porque é ela que carrega o
   dado.

Gestor **não entra**: gestor cuida de operação, não de folha.

O valor do mês tem duas partes: o **salário fixo** (cadastrado, pode ser zero —
o closer que vive de comissão) e a **comissão**, que vem de `lib/comissao.ts`,
a MESMA função do Desempenho. Nada ali recalcula divisão de venda: uma folha
que discorda do Desempenho é uma conversa difícil com quem trabalhou.

Quem recebe **não é só quem usa o CRM** — o editor e o suporte entram sem
login, e por isso a pessoa da folha tem id próprio e o vínculo com a conta
(`memberId`) é opcional. Sem vínculo não há comissão, e a tela diz isso.

**O valor pago é CONGELADO na marcação.** A comissão de um mês aberto ainda
sobe, e "já pago" não pode crescer sozinho depois de a transferência ter saído.

**Dia 31 em fevereiro paga no último dia**, e não em março: o dia cadastrado é
uma intenção e o mês decide (`diaDoPagamento`). Sem isso o rollover do `Date`
jogaria o pagamento para depois do combinado.

O **lembrete por e-mail** (no dia e dois dias antes) nasce DESLIGADO, e a
migração 3 → 4 o cria assim de propósito: uma feature que estreia mandando
salário e Pix sozinha no primeiro deploy seria a pior estreia possível. Ele vai
para os donos — nunca para quem recebe —, com uma chave por pessoa, mês,
gatilho e destinatário na `email_fila`. No local ele é inerte: sem
`RESEND_API_KEY`, a mensagem fica na fila e não sai.

O log de auditoria registra O QUE foi feito e por quem, **sem valor e sem Pix**:
quem lê o log não fica sabendo quanto alguém ganha.

## No-show: o lead não apareceu

**Desde 09/12 o no-show tem COLUNA PRÓPRIA no quadro**, logo depois de "Call
agendada" (`noShow` em `STAGES` e `COLUNAS_PIPELINE`). Antes o lead voltava
para "Marcando call" com uma etiqueta, e `booking` cai na coluna "Em conversa":
o lead ficava enterrado no meio da primeira coluna, com o horário queimado e
sem ninguém vendo que havia remarcação esperando.

Entrar na coluna tem DUAS portas, e elas deixam o MESMO estado: o botão
No-show e arrastar o card para lá. Se o arrasto só trocasse a coluna, o lead
ficaria em No-show com a call ainda `Agendada`, o horário do closer ocupado e o
SDR sem aviso — a tela diria uma coisa e a agenda, outra. Sem call agendada, o
arrasto só muda a etapa: aí não há call para marcar.

Sair da coluna limpa `deal.noShow` (a etiqueta e o desfazer não querem dizer
nada fora dela) e **remarcar devolve o lead para "Call agendada"**, fechando o
registro — desfazer, aí, devolveria uma call que foi substituída. A call furada
continua `No-show` no histórico nos dois casos: ela não aconteceu, e isso é o
registro.

**A migração mora em `upgradeState`** (`migrarNoShowParaColuna`, schemaVersion
2 → 3): quem estava em `booking` COM registro de no-show vai para a coluna. Ela
roda em toda leitura do documento, então a versão publicada migra sozinha na
primeira vez que alguém abrir o CRM — sem script e sem janela. O critério é
estreito de propósito: lead que alguém moveu para outra etapa depois de marcar
fica onde está, porque a intenção de quem mexeu vale mais que a arrumação.


O botão vive em quatro lugares — o card do pipeline, o menu dos três pontinhos
(que é o caminho do celular), a ficha do lead e a lista de calls da Agenda —, e
a regra de quando ele existe mora em `components/no-show.tsx`, num lugar só.
Duas contas parecidas em dois arquivos foi o que fez a grade da Agenda e a mini
agenda do modal oferecerem horários diferentes em 02/12.

Ele aparece com **call agendada** e GANHA DESTAQUE depois da hora da call: é aí
que a pergunta "apareceu?" fica em aberto. Antes da hora ele existe porque o
lead pode avisar que não vem.

O que acontece (`call.noshow`, em `lib/commands.ts`):

- a call fica **`No-show`** e NÃO é apagada: ela segue no histórico e na Agenda,
  com o horário em que era para acontecer;
- **o horário do closer volta a ficar livre sozinho.** Não existe passo nenhum
  de "liberar": a ocupação só conta `status === 'Agendada'`, então deixar de ser
  agendada é o que libera. É o mesmo mecanismo da call cancelada;
- o lead volta para **`booking`** ("Marcando call"), a MESMA etapa a que a call
  cancelada já levava — o fluxo de remarcação não é novo;
- quem pode é o **closer da call, o SDR do lead e a gestão** (`podeMarcarNoShow`);
- **push para o SDR**, nunca para quem marcou: "No-show: Fulano não apareceu na
  call das 14:00. Remarque." A hora é a do fuso da operação, porque o Worker
  roda em UTC e push com hora errada é a pior forma de errar num aviso que pede
  ação. Sai de `/api/crm` DEPOIS do save, como o aviso de call.

**`booking` não é etapa do closer**, e isso quase custou o desfazer: `veLead` só
mostra ao closer as etapas dele, então o lead desapareceria da tela no mesmo
clique, levando junto o botão de voltar. Por isso o closer continua vendo o lead
enquanto o registro do no-show existir — e só enquanto ele existir.

O **desfazer** vale 10 minutos (`JANELA_DESFAZER_MS`) e REPÕE o retrato guardado
em `deal.noShow` (etapa de origem e id da call), em vez de inverter a operação:
inverter erraria se outra pessoa mexesse no lead no meio do caminho. É o mesmo
princípio do histórico da Agenda. O contador no botão bate de segundo em
segundo, e só quando há no-show na tela.

**NO-SHOW VIROU FATO, E DEIXOU DE SER SUBTRAÇÃO.** `lib/desempenho.ts` fazia
`callsRecebidas - callsFeitas`, e essa conta chamava de falta toda call sem
resultado — inclusive a que ainda ia acontecer: um closer com cinco calls
futuras aparecia com cinco no-shows. Agora a fonte é `noShowDaCall`
(`lib/no-show.ts`), que lê o registro e, no histórico de antes de 08/12, ainda
reconhece a inferência que valia (call cancelada depois da hora, lead perdido
por não comparecer) — zerar novembro para estrear a coluna seria trocar um dado
ruim por nenhum dado. A **taxa** entrou no Desempenho e na Visão geral, para
closer e SDR: dois no-shows em três calls e dois em trinta são problemas
diferentes. No-show não conta como call feita nem como perda, e não gera
feedback.

A taxa do SDR conta na janela da call **MARCADA**, não na do no-show: a pergunta
é "de cada dez que eu marquei, quantas furaram", e numerador e denominador em
semanas diferentes dariam uma porcentagem sem significado.

    node scripts/teste-no-show.mjs --base=https://...
    node scripts/teste-no-show-tela.mjs --base=https://...

faz o caminho inteiro no publicado, com as contas de auditoria: marca a call
pelo SDR, confere o horário ocupado, recusa um closer de fora, marca o no-show,
confere a call preservada, a etapa, o horário livre, o histórico, o Desempenho,
o desfazer e a remarcação — e apaga o lead de teste num `finally`. O segundo
prova que tudo isso CHEGOU À TELA, no desktop e no celular: o botão no card, o
item no menu dos três pontinhos (o caminho do celular, onde o card esconde os
botões de baixo), a confirmação, a etiqueta, o Remarcar abrindo o modal com os
horários do closer e o Desfazer com a contagem. Ele precisa de duas coisas que
não são óbvias: dar agenda ao closer de auditoria (a conta nasce por SQL, sem
passar por `abrirAgendaSeVazia`, e o modal abre vazio com razão) e calar a tela
cheia de "Ativar avisos", que cobre o CRM em todo celular novo e faz o toque no
hambúrguer esperar 40 segundos com o botão visível e coberto.

## O closer nasce com a agenda ABERTA

Desde 08/12 todo closer tem **00:00–24:00 nos sete dias**: o SDR marca em
qualquer horário, madrugada e fim de semana inclusive, e quem fecha o que não
quer é o closer. Antes a pessoa entrava com a grade vazia e ninguém conseguia
marcar nada até ela abrir horário — sem erro em tela nenhuma.

    node scripts/abrir-agenda-24h.mjs                    ensaio
    node scripts/abrir-agenda-24h.mjs --aplicar          grava, com backup
    node scripts/abrir-agenda-24h.mjs --repor=<arquivo>  devolve a grade de antes

**São SETE REGRAS SEMANAIS, e nenhum cron.** Regra de `agenda_regras` não tem
prazo: `dia = 2, 00:00–24:00` vale toda terça, para sempre. "Preencher sempre
os próximos 30 dias e renovar" só faria sentido gravando exceções por DATA, e
ali a renovação reabriria toda semana o horário que o closer fechou — porque o
fechamento dele é a AUSÊNCIA da faixa, e ausência é o que a renovação preenche
de volta.

É também por isso que **não há como distinguir bloqueio manual de vazio** na
regra semanal, e por isso a abertura de 08/12 passou por pergunta antes de
gravar: os 4 closers tinham 43 regras montadas à mão (09–12 e 14–19 nos
quatro, o sábado 13–18 do Mateus, a sexta até 23h do Felipe, a quarta
22:30–23:30 do Caio) e abrir 24/7 apaga tudo junto. Duas redes de segurança
ficaram: o arquivo em `backups-local/` (`--repor`, com `--so=<nome>` para uma
pessoa) e **sete linhas de `agenda_historico` por closer**, com o retrato de
antes — esta é a que importa, porque o closer desfaz o dia sozinho, pela
própria Agenda.

Closer novo nasce aberto por `lib/agenda-padrao.ts`, nos TRÊS caminhos:
formulário da Equipe, liberar-acesso de quem já estava no CRM, e **promoção**
de SDR para closer (`member.save`, em `/api/crm`) — o caminho que escapa com
mais facilidade, porque a pessoa não é nova e ninguém pensa em agenda.
`abrirAgendaSeVazia` só semeia quem tem ZERO regra: quem já montou a grade dela
não é tocado, e closer que fechou tudo é um closer que fechou tudo, não um
closer sem agenda.

Para FECHAR em lote, o alcance do cartão tem quatro opções, e a que faltava é
**"Todo dia (dom a sáb)"**: é como se tira a madrugada, ou o almoço, de uma vez
— sem ela era repetir o mesmo gesto sete vezes, e quem para no quinto dia fica
com a agenda aberta no sábado achando que fechou. Quando a faixa é o dia
inteiro o botão diz **"Remover o dia inteiro"**, em vez de pedir que se leia
"00:00 – 24:00" para descobrir isso.

Call marcada não é tocada por nada disso: disponibilidade e `meetings` são
tabelas separadas, e a call segue ocupando o horário dela. Com as agendas
sobrepostas, oferecer as 14h com o Caio enquanto o Mateus está em call é o
comportamento CERTO — `teste-agenda-consistencia.mjs` comparava a pílula com
`ocupacao` sem olhar `ownerId` e passou a acusar defeito onde não havia.

    node scripts/teste-fechar-em-lote.mjs --base=https://...

prova isso na tela publicada: com a agenda aberta o clique num quadrinho SEMPRE
abre o cartão "Disponível para call" (nunca o de liberar), os quatro alcances
estão lá, e remover 03:00 com "todo dia" tirou a meia hora dos sete dias de uma
vez — conferido no banco, dia por dia.

    node scripts/limpar-sobras-de-teste.mjs              o que um teste deixou
    node scripts/limpar-sobras-de-teste.mjs --aplicar    apaga

Em 08/12 o `teste-agenda-madrugada` terminou verde e a **limpeza dele morreu**
num erro do D1 — contato de teste na tela de Leads da equipe e as seis contas
de auditoria ainda com acesso. Falha de limpeza não derruba o teste, que já
acabou; esse script é a varredura do documento (contato, card e call com nome
próprio, que o limpador das contas não reconhece). Ele lê o documento UMA vez e
escreve UMA vez, de propósito: a primeira versão perguntava ao banco com quatro
`json_each` aninhados por nome e respondeu **"D1 DB is overloaded"**, a mesma
sobrecarga de 20/11.

## E-mail

Tudo o que sai passa por `lib/email.ts`, e tudo entra numa fila (`email_fila`)
antes de sair. A mensagem é gravada, tenta sair na hora e, se não sair, o
cron de um minuto tenta de novo — 1, 4, 15, 60 minutos e depois de hora em
hora, até seis vezes. Nada se perde enquanto a chave não entra: quando ela
entrar, a fila esvazia sozinha.

**A CHAVE da mensagem é o que impede e-mail repetido.** `lembrete:<call>:<hora>`
existe uma vez só, por `INSERT OR IGNORE` — o único lugar onde dois isolates
concordam é o banco. Vale para o cron rodando duas vezes no mesmo minuto, que
acontece quando uma rodada passa de 60 segundos.

| e-mail | quando | chave |
|---|---|---|
| convite / redefinir senha | ao criar a pessoa ou reenviar | o próprio link |
| call marcada / remarcada / cancelada | no `meeting.save`, com `.ics` anexo | tipo + call + horário |
| lembrete de 30 min | cron de 1 min | call + horário |
| teste | botão em Integrações | quem pediu + instante |

**O e-mail de call é a tela que o closer lê antes de entrar na conversa**, quase
sempre no celular, a caminho. Por isso ele leva o que decide a call e não só
"fulano, 15h": telefone com botão de WhatsApp (`wa.me`), Instagram clicável,
e-mail, score com a cor da faixa, origem, canal, produto, link da reunião, a
pauta e as observações do SDR, quem marcou, e dois botões — **Abrir o card do
lead** (`/?lead=<id>`, o atalho que abre a ficha direto) e **Ver na agenda**.
Remarcada e cancelada usam o mesmo desenho, com o motivo numa linha e o horário
riscado. O corpo mora em `lib/email-call.ts`; o do lembrete, em
`lib/email-lembrete.ts` (separado de `lembretes.ts`, que fala com o D1, para o
corpo poder ser montado fora do Worker).

    npx tsx scripts/simular-emails-call.mjs --para=...

manda os três (marcada, lembrete, cancelada) com dados fictícios, pelas mesmas
funções que o CRM usa, e confere o `delivered` no Resend. **Nunca para o
endereço real de um closer**: simulação que cai na caixa de quem trabalha com o
CRM vira call fantasma na cabeça de alguém.

O `.ics` lembra **30 minutos** antes, o mesmo prazo do e-mail do CRM. Eram 15, e
dois lembretes em horários diferentes para a mesma call fazem a pessoa
desconfiar dos dois.

O lembrete NÃO lê o documento do CRM. A call deixa um bilhete em
`agenda_lembretes` quando é marcada, e o cron faz um SELECT indexado por hora
— no minuto normal, zero linha. Ler meio megabyte por minuto para descobrir
que não há call nenhuma é o que derrubou o D1 em 20/11.

O bilhete guarda, além da hora, o **telefone, o Instagram, o id do card e o
link** da call (colunas acrescentadas por `ALTER TABLE` dentro do `garantir()`):
é o que o lembrete precisa para ter o botão do WhatsApp sem voltar ao documento.
E são **dois passes** por rodada: aos 30 minutos sai e-mail para o closer mais
aviso no aparelho para ele **e para o SDR que marcou**; aos 5 minutos sai só o
aviso no aparelho, do closer (`aviso5_em`). E-mail a cinco minutos da call não
chega a tempo de servir para nada.

**O endereço de todo link de e-mail mora em `lib/endereco.ts`.** Em 26/11 o
"Esqueci minha senha" em produção mandou `http://127.0.0.1:5173/definir-senha`
para o dono do CRM: a rota tinha `base || "http://127.0.0.1:5173"` escrito no
código, e `APP_URL` nunca existiu nos segredos do Worker. Agora:

- produção se reconhece por `APP_PUBLIC_HOST`, e lá endereço local é
  descartado nas três pontas (`APP_URL`, o host publicado, a origem do pedido);
- `corrigirLinksLocais` é a última barreira: todo e-mail passa por ela antes de
  entrar na fila, e link local vira o endereço publicado;
- `tests/endereco.test.ts` cobra isso no caminho de verdade (a fila) e nos
  corpos de call marcada, remarcada, cancelada e lembrete.

**A conta Resend é a MESMA das operações** (a que manda o LTA): domínio
`mail.ratoads.com.br`, já verificado em sa-east-1. Não existe domínio novo nem
DNS novo para o CRM.

    RESEND_FROM      Nexo CRM <nexo@mail.exemplo.com.br>
    RESEND_REPLY_TO  dono@exemplo.com

O remetente é um endereço de envio e ninguém lê o que chega nele: a resposta
vai para uma caixa de verdade, que é o mesmo padrão do LTG.

    node scripts/ligar-resend.mjs --gravar --segredos

copia a chave do `.env.local` da operação para o `.dev.vars` e para os segredos
do Worker POR STDIN, sem ela passar por linha de comando nem por log.

**Endereço de teste nunca chega no Resend.** `@nexo.local` e parentes
(`localhost`, `example.com`, `.invalid`) são barrados antes do envio e ficam
registrados com estado `teste`. As contas de auditoria usam `@nexo.local` e o
fluxo ponta a ponta marca três calls por rodada: sem essa guarda, cada teste
viraria uma dezena de bounces, que é o jeito mais rápido de queimar a
reputação de um domínio de envio.

O estado fica em Integrações > Resend > Configurar: remetente, quantos saíram,
quantos esperam, o último erro do Resend e um botão que manda um teste para
quem está olhando. O selo sai da FILA, não da presença da chave — chave
cadastrada com domínio não verificado devolve 403 em todo envio e a tela
antiga mostrava "ok".

    node scripts/teste-entrega-email.mjs --para=...   convite + call, e confere `delivered`
    node scripts/teste-lembrete-30min.mjs --para=...  o lembrete pelo cron, de ponta a ponta
    node scripts/resend-dominio.mjs            o que existe no Resend
    node scripts/resend-dominio.mjs --criar    cria nexo.ratoads.com.br
    node scripts/resend-dominio.mjs --verificar
    node scripts/teste-email.mjs --base=https://...

Testes com dublê em `tests/email.test.ts` e `tests/lembretes.test.ts`: a fila e
o lembrete são exercitados contra um D1 de mentira (`tests/banco-de-mentira.mjs`)
e um entregador que responde o que o teste mandar. Os caminhos que importam —
chave ausente, Resend recusando, cron repetido — não dão para reproduzir
chamando o Resend de verdade.

## Equipe é o painel de administração

A tela Equipe é onde se administra gente, e **só dono e Administrador entram**
(`/api/equipe` recusa o resto, então o gate não é só visual). Uma linha por
pessoa, com as duas metades que antes viviam em telas que não se conversavam: o
**documento** dá avatar, cargo, função, operações e os números do mês (calls e
vendas), e a tabela **`users`** dá status, último acesso, sessões abertas e
convite pendente. A junção é por id OU por e-mail — conta criada pelo formulário
nasce com id próprio, e só o e-mail amarra as duas pontas.

Atrás do botão de ações, por pessoa: ver o CRM como aquela função, editar cargo
e função, ver e editar os horários dela (leva para a Agenda já com ela no
filtro), enviar ou reenviar convite, **gerar link de redefinir senha** (token de
`reset`; o link volta na resposta mesmo quando o e-mail sai, porque quem
redefine senha está no telefone com a pessoa), encerrar sessões e
desativar/reativar o acesso.

## Quem entra no CRM hoje

Em 27 e 28/11 entraram Closer Um, Closer Dois, SDR Um, Acácio e João
Dois. Felipe, Matheus e Acácio estavam no documento desde 19/11, com 10
regras de agenda cada e sem conta: eles foram pelo caminho de LIGAR
(`liberar-acesso`), que cria a conta com o MESMO id do cadastro. O nome vai ANTES da conta — `liberar-acesso` grava a conta com
`membro.name`, e conta criada com o nome velho fica "Felipe" na lista de acessos
enquanto a equipe mostra "Closer Um".

| pessoa | e-mail | cargo | função |
|---|---|---|---|
| Dono | dono@exemplo.com | Administrador | — |
| Closer Sênior | closer.senior.antigo@exemplo.com | Administrador | Closer (sênior) |
| SDR Sênior | sdr.senior@exemplo.com | Administrador | SDR (sênior) |
| Closer Um | closer1@exemplo.com | Closer | Closer |
| Closer Dois | closer2@exemplo.com | Closer | Closer |
| Acácio | closer3@exemplo.com | Closer | Closer |
| SDR Um | sdr1@exemplo.com | SDR | SDR |
| SDR Dois | sdr2@exemplo.com | SDR | SDR |

**Closer Sênior e SDR Sênior têm cargo Administrador no documento**, e é o cargo
que abre o Desempenho — a tela onde uma pessoa vê o número de todas as outras.
Na tabela `users` os dois são `member`, então a tela Equipe (`/api/equipe`,
que olha `users.role`) continua fechada para eles. São dois gates diferentes.

    node scripts/liberar-equipe.mjs              ensaio, não manda nada
    node scripts/liberar-equipe.mjs --aplicar    liga, cria e convida

O script é idempotente: quem já tem conta é PULADO, e não é falha — a lista
inteira passa por ele toda vez que entra gente nova, e criar de novo é o que a
API recusa (ela está certa). Quem foi pulado fica fora da conferência de
entrega, senão o Resend diria "delivered" sobre um e-mail que não saiu agora.

O ensaio é o que responde "nenhum convite sai com 127.0.0.1" ANTES de o primeiro
e-mail sair: ele cria uma pessoa com endereço `@nexo.local`, lê o link na
resposta da API e confere que ele aponta para o endereço publicado. Tem de ser
na resposta, e não na fila: **para endereço de teste a fila guarda a linha SEM O
CORPO**, justamente para o convite de um teste não ser reenviado. E
`enviado: true` num endereço de teste quer dizer "o caminho funcionou", não
"chegou" — quem diz se saiu é o `motivo` e o estado da linha.

## Trocar o e-mail de quem já entra

    node scripts/trocar-email.mjs              ensaio
    node scripts/trocar-email.mjs --aplicar    grava, com backup em backups-local/
    node scripts/mandar-primeiro-acesso.mjs --para=<email> --aplicar

Em 01/12 os dois sêniores passaram a usar outro endereço: Closer Sênior
(`closer.senior.antigo@exemplo.com`) e SDR Sênior (`sdr.senior.antigo@exemplo.com`).
Em 02/12 o do Kaio voltou para **`sdr.senior@exemplo.com`**, que é o que ele usa;
as duas trocas saíram pelo mesmo script, e a de volta também.
A conta, o id, o cargo, a função, o sênior, a agenda e o histórico são os
mesmos — **não se cria pessoa nova para trocar endereço**, que é o erro de
"Adicionar pessoa" descrito acima.

O e-mail mora em QUATRO lugares, e trocar só um estraga em silêncio:

- **`users.email`** — o login;
- **`members[].email`** no documento — a ficha;
- **`divisao.socios[].email`** — `percentDoSocio` (lib/crm.ts) casa a fatia de
  sócio **POR E-MAIL**. Trocar a ficha e esquecer o sócio faz o sênior perder
  os 25% dele sem nenhum erro: o número continua saindo, só que menor;
- **`ALLOWED` em `lib/auth.ts`** — e esta é a que morde. Ela é semente de
  `ensureUsers`, que roda em TODA autenticação com
  `INSERT ... ON CONFLICT(email)`. Trocar só o banco faz **renascer uma conta
  fantasma** com o endereço antigo, uuid novo e sem senha, no primeiro login de
  qualquer pessoa. O código vai junto, e o deploy sai LOGO DEPOIS da troca.

O mesmo endereço também está em `lib/operations.ts` (a divisão padrão de uma
operação nova) e em quatro scripts que listam a equipe por e-mail
(`comissoes-equipe`, `liberar-equipe`, `limpar-exemplo`, `cadastrar-equipe`).

`sale_commissions` guarda o e-mail de quem já foi avisado: o script migra essas
linhas junto, senão o segundo aviso da mesma venda sairia de novo.

E a rota de convite pede **`userId`**, não `id`: com `id` ela responde 404
"Membro não encontrado", que parece conta inexistente e é só parâmetro errado.

## Dar acesso a quem já está na equipe

Equipe > **Acesso ao sistema** tem dois caminhos, e eles não são
intercambiáveis:

- **Adicionar pessoa** (formulário) — alguém novo. Cria o cadastro no
  documento E a conta — as duas com o MESMO id novo.
- **"X pessoas da equipe ainda não entram"** (bloco amarelo) — quem JÁ está no
  CRM e nunca teve login. A conta nasce com o **mesmo id do cadastro**
  (`criarUsuario(..., idDesejado)`), e o e-mail entra na ficha que existe.

Usar o formulário para quem já está na equipe criaria uma SEGUNDA pessoa: a
antiga fica com a agenda, os leads e as vendas; a nova, com o login. O erro só
aparece dias depois, quando o número de ninguém bate. Foi o caso de Acácio,
Matheus e Felipe, que estavam no CRM com 40 regras de agenda e sem conta.

A lista do bloco amarelo sai do DOCUMENTO, não da tabela `users` — por isso
essas três pessoas não apareciam em lugar nenhum da tela de acessos.

    node scripts/teste-liberar-acesso.mjs --base=https://...

## Uma pessoa, UM id

Cada pessoa tem dois registros: o **cadastro** no documento (`members[].id`, que
é o `actor.id` — quem a agenda, os cards, as calls e a comissão citam) e a
**conta** (`users.id` — quem o login, a sessão, o convite e o push citam). Eles
têm de ser **o mesmo id**.

Até 30/11 não eram. O formulário "Adicionar pessoa" criava a conta com um uuid
e, logo depois, chamava `member.save` sem id — que sorteia outro. Nada quebrava
na hora, porque `atorDoPedido` casa as duas pontas **pelo e-mail**; o preço
viria depois, no dia em que alguém trocasse o e-mail da ficha ou em qualquer
consulta que junte por id. Quatro pessoas nasceram assim: Closer Sênior, Kaio
Carvalho, SDR Um e SDR Dois.

Está consertado na raiz: a rota cria o **cadastro primeiro** e passa o id dele
para `criarUsuario`, recusa e-mail que já seja de uma conta e confere o id que
voltou. `tests/equipe-ids.test.ts` cobra isso lendo o código da rota, e não o
comportamento — com dois ids o CRM **continua funcionando**, que é exatamente
por que a falha passou batido.

A `ALLOWED` de `lib/auth.ts` também parou de reafirmar o **nome** no
`ON CONFLICT`: o literal do código desfazia, a cada isolate, o nome que a ficha
define — a conta do Kaio dizia "Carvalho" para a equipe inteira e voltava a
dizer isso depois de qualquer acerto.

Para o que já estava gravado:

    node scripts/unificar-ids.mjs                 backup + inventário + ensaio
    node scripts/unificar-ids.mjs --aplicar       grava
    node scripts/unificar-ids.mjs --todos         toda pessoa com id duplicado
    node scripts/conferir-unificacao.mjs          antes/depois + as telas no ar
    node scripts/teste-criar-pessoa.mjs           cria uma pessoa no ar e confere

O `teste-criar-pessoa` é o que faltava no dia em que o defeito entrou: ele
cadastra alguém pelo formulário no CRM publicado e compara os dois registros
lado a lado. A pessoa nasce com e-mail `auditoria+…@nexo.local` — barrado antes
do Resend, então nenhum convite sai —, e o `--apagar` das contas de auditoria a
leva embora do banco e do documento.

Três coisas que esse script ensinou, e valem para qualquer acerto em massa:

- **Fica o id da CONTA.** Repontar o cadastro para ele não encerra sessão, não
  vence convite e não desassina aparelho de push — essas tabelas já falam o id
  da conta. O contrário derrubaria todo mundo.
- **O documento é reescrito DENTRO do banco, com `replace()` na coluna.** Ele
  tem meio megabyte e não cabe nem em `--command` (o Windows recusa com
  ENAMETOOLONG) nem em `--file` (SQLITE_TOOBIG). De quebra isso mata a corrida:
  a substituição vale sobre o que estiver gravado no instante da escrita, então
  gravação da equipe no meio do caminho não é perdida, é incluída. O uuid é
  único no documento inteiro — troca de texto é troca de referência.
- **Vários comandos num `--command` só são UMA transação.** O wrangler manda
  isso como um batch do D1; conferido na mão com um comando que falha de
  propósito no fim, e nenhum dos anteriores ficou. Separar em chamadas deixaria
  a pessoa com metade do histórico num id e metade no outro.

Em 30/11 saíram os dois sêniores: 24 referências do Caio (10 regras de agenda,
10 faixas de disponibilidade, cards, calls) e 25 do Kaio (cards, tarefa, call,
follow-ups, feedback). Os números não se mexeram — caixa de novembro
R$ X, dono R$ X, Caio R$ X, Kaio R$ X.
**SDR Um e SDR Dois continuam com dois ids**, à espera de ordem.

## Aviso de call do closer

Quem está com o CRM aberto não tinha nada que o avisasse: era possível perder
uma call estando dentro do sistema que a marcou. `components/calls-do-closer.tsx`
resolve isso com quatro peças, todas tiradas do `state` que a tela já carrega —
**nenhuma rota nova**, porque consultar o servidor de 20 em 20 segundos por aba
é o que derrubou o D1 em 20/11:

- **card grande no canto**, com som próprio (`public/sounds/call.wav`, três
  notas SUBINDO — o som de venda desce, e o closer tem de saber de costas se o
  que chegou é dinheiro ou compromisso). Não fecha sozinho.
- **faixa no topo** com a contagem, que só aparece na última hora e fica
  vermelha pulsando nos últimos 15 minutos;
- **"Suas calls de hoje"** na Visão geral;
- **a lista no sino**, com contador.

Os marcos são 30 e 5 minutos, os mesmos do e-mail e do push, e a memória do que
já foi avisado mora no `localStorage` (`nexo-calls-vistas`): sem isso um F5 às
14h55 traria de volta o card do marco de 5 minutos. A janela do marco é "do
marco até dois minutos depois" — aba que ficou suspensa (celular com a tela
apagada) não dispara um aviso de 30 minutos quando faltam 4.

Interruptor próprio em Aparência (`nexo-aviso-call`), ligado por padrão.

## Manter conectado neste aparelho

A caixinha fica na tela de login, **marcada por padrão no celular e no app
instalado** (`matchMedia('(max-width: 900px)')` ou `display-mode: standalone`)
e desmarcada no desktop, onde a máquina pode ser de outra pessoa.

As duas vidas da sessão estão em `sessions.persistente` (`drizzle/0006`):

| | banco | cookie |
|---|---|---|
| marcada | 90 dias, **deslizante** | com `Max-Age`: vai para o disco |
| desmarcada | 12 horas | sem `Max-Age`: o navegador descarta ao fechar |

**Deslizante** quer dizer que ela não vence em 90 dias: vence depois de 90 dias
SEM ABRIR. O vencimento é empurrado junto com `last_seen_at`, no MESMO UPDATE e
sob a mesma condição dos 5 minutos — então não custa nenhuma gravação a mais no
D1, que é o que derrubou o CRM em 19/11.

As duas trancas existem porque uma só não basta: sem a do banco, um cookie
copiado valeria para sempre; sem a do navegador, a sessão sobreviveria a fechar
o app num computador compartilhado.

Continuam derrubando TODAS as sessões: trocar a senha (por Meu perfil ou pelo
link), **Meu perfil > Sair de todos os aparelhos** (`action: "sair-de-tudo"`,
que derruba inclusive a aba que pediu) e **Equipe > encerrar sessões**, do
admin.

    node scripts/teste-manter-conectado.mjs

Ele faz login, SALVA o estado, FECHA o contexto e abre outro — que é fechar e
reabrir o app. Uma armadilha do teste, e ela dava falso "passou": o
`storageState()` do Playwright devolve TODOS os cookies, inclusive os de sessão
(`expires: -1`), e restaurá-lo os reinjeta. Fechar o navegador descarta esses;
por isso o teste filtra `expires > 0` antes de reabrir.

Os campos do login têm `name` e `autocomplete` (`username` e
`current-password`) para o Porta-chaves e o Chrome oferecerem salvar e
preencher. O CRM não guarda senha em lugar nenhum do navegador — só o cookie.

## Som de venda

Quatro opções, em Aparência e sons: **Caixa forte** (o padrão desde 01/12),
**Caixa registradora**, **Moeda na bancada** e **Sino suave**, cada uma com
prévia, mais o volume e a opção de subir um arquivo próprio (até 500 kB). Quem
já escolheu continua com o dele: a escolha mora no `localStorage`, e trocar o
padrão não a desfaz.

**Os quatro arquivos são sintetizados aqui**, em `scripts/gerar-sons.mjs`:
senos com parciais não inteiros (o que faz soar como sino e não como apito)
mais ruído curto filtrado. O som de caixa da Utmify, o da Hotmart e o da Kiwify
são deles, e "achei no YouTube" não é licença. Para mudar o timbre, mexer no
script e rodar `node scripts/gerar-sons.mjs`.

**Aviso não se mede pelo pico, se mede pelo RMS.** Todo arquivo sai normalizado
no mesmo pico (0,89), então pico não diferencia nada: quem decide se a pessoa
ouve o celular no bolso é a energia média e onde ela está no espectro —
alto-falante de celular não reproduz grave. O "Caixa forte" tem um baque grave
(ruído passa-BAIXA, que é madeira e mola; o `tilintar` é passa-alta e faz o
metal), duas moedas agudas com parciais altos e uma compressão `tanh` que
amassa o transiente e levanta a cauda. Deu **RMS 0,270 contra 0,118** do antigo,
com metade da energia no brilho de 2 a 6 kHz.

    node scripts/medir-som.mjs          RMS, pico e energia por banda de cada arquivo

O arquivo da pessoa fica no `localStorage` do navegador dela, como data URL.
Não vai para o documento do CRM: meio megabyte de áudio somaria meio megabyte
a cada leitura de uma rota que já é cara — e som de aviso é gosto de cada um,
não configuração da equipe.

    node scripts/teste-som-venda.mjs --base=https://...

Uma armadilha já paga: o botão "Ouvir" escolhe a opção E toca, e o `play` lia
o estado ANTERIOR — cada botão tocava o som de cima. A escolha vai como
argumento, não pelo estado.

## Fluxo ponta a ponta

    node scripts/e2e-fluxo.mjs --base=https://...   as duas jornadas
    node scripts/e2e-fluxo.mjs --so=desktop         uma só

34 passos por aparelho (desktop 1440 no Chromium, iPhone 13 no WebKit), do
closer abrindo horário até o número aparecer em Leads, Financeiro, Visão
geral, Métricas e Desempenho. As contas de auditoria nascem e morrem dentro
do próprio script (`com-auditoria.mjs`, `try/finally`).

Duas coisas que o teste aprendeu a medir direito, e que valem para o próximo
que mexer nele:

- **As duas jornadas usam as mesmas contas e rodam em sequência**, então o que
  a segunda vê inclui o que a primeira deixou: as contagens esperadas são
  multiplicadas por quantas jornadas já passaram.
- **A Visão geral mostra o período inteiro**, com as vendas de verdade dentro.
  O que prova que a venda de teste entrou é a DIFERENÇA da receita antes e
  depois do lançamento, nunca procurar "1.234,56" no texto da tela.
- **Venda de MENTORIA não entra em Compradores.** A base é LTA, LTG e RatoAds
  (`BUYER_BASE_LINES`), e isso é desenho. O teste cobra a regra.
- **`resolveBuyer` unifica comprador por TELEFONE.** Venda de teste com um
  telefone qualquer pode grudar na ficha de um comprador de verdade; no teste,
  o vínculo é só pelo e-mail de auditoria.

## A troca Operação / Meu desempenho

    node scripts/medir-troca-visao.mjs --base=https://...

A chave troca a FONTE dos números da Visão geral, e trocar de fonte não pode
mexer na tela. O que mexia, medido com `PerformanceObserver` de `layout-shift`
em 1440 e em 390:

- a **barra de filtros** ganhava a caixa "Pessoa" e perdia a de SDR (ou de
  Closer): a barra mudava de altura e tudo embaixo pulava. Hoje as caixas são
  as mesmas nos dois modos, desligadas onde não se aplicam;
- a **legenda dos donuts** tinha três linhas num modo e uma no outro, e os
  dois `distribution-empty` apareciam e desapareciam. Hoje as LINHAS são as da
  operação nos dois modos, com zero onde a pessoa não vendeu, e o aviso só
  aparece quando não há nem linha;
- as linhas vinham **ordenadas por valor**, então trocavam de lugar entre si.
  Hoje é ordem alfabética;
- as **caixas de número** acompanhavam a largura do texto (`R$ X` →
  `R$ X`), o que move a borda num `space-between`. Hoje têm largura
  reservada e `tabular-nums`;
- o **aviso de "sem função"** era uma caixa que nascia no topo. Hoje é o
  rodapé dos próprios cartões, que mostram "—".

O medidor tira um retrato da geometria de TODO elemento antes e depois: o
`layout-shift` às vezes entrega o deslocamento sem dizer de quem é, e sem o
retrato consertar é tentativa e erro.

Onde está hoje: altura da página, grade, cartões e painéis idênticos antes e
depois, nenhum elemento de HTML fora de lugar, **CLS 0,0004 em 1440 e 0,0007 em
390** (o limite "bom" do Google é 0,1). O que sobra é o desenho da área do
gráfico, que muda porque o dado mudou.

## Conferência da leva no ar

    node scripts/conferir-leva.mjs
    node scripts/conferir-leva.mjs --so=lead

Dezoito itens conferidos no CRM publicado, com print em
`auditoria-celular/leva/`: formulário de lead (obrigatórios, canal, as dez
origens na ordem), telefone repetido **nos quatro desfechos**, menu dos três
pontinhos, diálogo do CRM no lugar do alerta do navegador, "sem leitura" fora,
modal sem tranco, faixa da call, "Suas calls de hoje", sino, som, painel de
admin e console sem erro.

O desfecho **cliente** (card em WIN) lança uma venda no DOCUMENTO para existir:
ela é cancelada antes do passo seguinte, e o lead é apagado no `finally`, que
leva a venda com ele (`lead.apagar` filtra `s.sales`). A tabela `sales` do D1,
onde moram as vendas de verdade, não é tocada. `lead.lixeira` recusa card com
venda ativa — é a trava que evita esconder receita —, então cancelar vem antes.

Duas armadilhas que ele ensinou:

- **`getBoundingClientRect` devolve a caixa VISUAL.** A animação de entrada do
  modal é uma escala de 4%: uma caixa de 350px a 96% nasce 7px mais baixa, e o
  medidor leu isso como "o modal pulou". Posição de layout é `offsetTop`, que
  ignora `transform`.
- **Hash na URL de entrada não leva à tela.** O CRM escreve o hash, não lê:
  `goto(BASE + "/#pipeline")` abre a Visão geral. A tela se escolhe com
  `window.location.hash` DEPOIS de o app estar de pé.

## Sobreposição de elementos

    node scripts/varrer-sobreposicao.mjs --base=https://...

Quatro larguras (390 no WebKit, 768, 1440, 1920), todas as telas do menu e os
estados de cada uma (menu aberto, trilho, gaveta, popovers, modal, histórico,
toast). Em cada estado ele pergunta, por `elementFromPoint`, se algum elemento
visível tem outro desenhado por cima, e se algum texto termina cortado.

Não conta como defeito o que é feito para cobrir: quem está na frente dentro
de um elemento posicionado com `z-index >= 10` (ou `sticky`) que não contém a
vítima é overlay legítimo. Também não conta elemento rolado para fora da
própria caixa de rolagem, culpado transparente (`opacity: 0`) e caixa sem nada
pintado dentro — as três fontes de alarme falso que apareceram na primeira
rodada.

## Origem do funil

A lista que a equipe usa tem dez origens: YouTube, Story de isca, Story com
formulário, Chamou pelo story (direct), Grupo de networking, WhatsApp, Aluno
LTG, Aluno LTA, Indicação, Outro. Elas moram em `templates`, em
`lib/operations.ts`, e o formulário as mostra **nessa ordem**
(`ORIGENS_EM_ORDEM`), com o que não está na lista no fim.

**A ORDEM DO `templates` NUNCA PODE SER REARRANJADA.** O id do funil é o índice
(`funnel:<operação>:<i>`): trocar duas linhas de lugar renomeia, em silêncio, a
origem de todo lead já cadastrado. Origem nova entra no FIM.

    node scripts/origens-do-funil.mjs            adiciona na operação o que falta
    node scripts/arquivar-origens-antigas.mjs    ensaio
    node scripts/arquivar-origens-antigas.mjs --arquivar

`ensureProject` só semeia origens quando a operação não tem nenhuma, então
origem nova em operação que já existe precisa do primeiro script (ele chama
`funnel.defaults`, que é idempotente). As quatro antigas (Story · isca → página
de vendas, Story · formulário, Tráfego pago, Direto / indicação / outros) foram
**arquivadas, não apagadas**: lead já cadastrado aponta para elas, e apagar
reescreveria a história de quem veio de onde.

## Telefone duplicado

`lib/telefone.ts` compara por **DDD + os oito últimos dígitos**, porque
"(11) 8877-6655" e "(11) 98877-6655" são o mesmo telefone antes e depois do nono
dígito e o CRM tem cadastro dos dois tempos. O preço é um empate possível entre
um fixo e um celular com os mesmos oito dígitos — um aviso a mais numa
combinação rara, contra um card duplicado numa combinação comum.

São quatro desfechos, e só o primeiro tranca o cadastro:

| situação | o que acontece |
|---|---|
| card vivo no pipeline | **bloqueia** e oferece abrir o card que existe |
| card em WIN (já comprou) | avisa e deixa cadastrar |
| card em LOSS | avisa com o motivo da perda e deixa cadastrar |
| na lixeira | oferece restaurar, que preserva o histórico |

O aviso aparece **debaixo do campo, enquanto se digita** — e não num alerta
depois de clicar em salvar, quando o SDR já preencheu a ficha inteira. No
formulário de lead, obrigatórios são só **Nome, Telefone e Canal de contato**.

## Reset das métricas

O CRM rodou três semanas sendo testado antes de a equipe entrar, e closer que
abre o painel e vê "3 calls" que não aconteceram para de acreditar no painel
inteiro. `lib/reset.ts` guarda em `state.reset` duas coisas: a **data de início
da operação** e a **lista do que foi arquivado** (cards, calls, tarefas,
follow-ups).

- `semArquivados` é o filtro da TELA, aplicado dentro de `visibleState`: o card
  de teste sai do pipeline, a call sai da agenda.
- `depoisDoReset` é o filtro das MÉTRICAS (`/api/metricas` e `/api/desempenho`):
  tira o arquivado e o que nasceu antes da data de início.
- **A VENDA não entra nessa conta.** Dinheiro recebido continua inteiro na Visão
  geral e no Financeiro, e card com venda ativa nem pode ser arquivado — o
  comando recusa.

Nada é apagado: apagar `state.reset` devolve tudo.

    node scripts/reset-metricas.mjs              ensaio: lista e não grava
    node scripts/reset-metricas.mjs --aplicar
    node scripts/reset-metricas.mjs --desfazer
    node scripts/conferir-reset.mjs              Desempenho zerou? dinheiro ficou? lead novo conta?

Aplicado em **25/11/2026 23:45 (Brasília)**: 2 cards, 3 calls, 1 tarefa e 1
follow-up arquivados; 171 vendas ativas e o faturamento de novembro
(R$ X) intactos.

## O CRM no celular

    node scripts/teste-celular-call.mjs --base=https://...

Marca uma call inteira pelo iPhone emulado (WebKit, `isMobile`, `hasTouch`),
digitando letra por letra com `keyboard.type` e tocando com `tap()`. Grava
vídeo em `auditoria-celular/celular-call/`. Existe por causa de 30/11, quando
um SDR filmou o celular tentando marcar uma call e não conseguiu por dois
motivos diferentes:

- **`onFechar` como dependência do efeito do `Modal` fechava o teclado a cada
  tecla.** Quem usa o modal passa `onFechar={()=>setModal(null)}`, arrow
  function NOVA a cada render — então o efeito que trava a rolagem do fundo e
  manda o foco para dentro do modal rodava a CADA LETRA digitada. E o foco ia
  para o primeiro focalizável em ordem de documento, que é o **X do
  cabeçalho**: no iPhone o teclado fechava e reabria letra por letra, e o nome
  que estava sendo digitado sumia. O efeito agora roda uma vez (a função mais
  nova mora numa referência) e procura o primeiro CAMPO, não o primeiro botão.
  A mesma armadilha vale para qualquer efeito com um callback nas dependências.
- **Esperar o `click` não funciona no dedo quando a tela se move.** No cartão
  "Confirmar call", tocar no lead só piscava a linha: com o teclado aberto, o
  dedo encostando no item tira o foco do campo de busca, o teclado fecha, a
  folha muda de lugar — e o alvo debaixo do dedo no fim do gesto não é mais o
  mesmo, então o WebKit não dispara `click` nenhum. Hoje o toque decide no
  **`pointerup`**, que para o dedo é sempre entregue no elemento do
  `pointerdown` (captura implícita), com `preventDefault` no `pointerdown` para
  segurar o blur.

Três regras que saíram disso, e valem para qualquer controle que o celular use:

- **Toque decide no `pointerup`, mouse e teclado no `click`.** Os dois convivem,
  mas o `click` que o navegador ainda sintetiza depois de um toque tem de ser
  engolido por uns 700ms — **seja qual for o botão em que ele caia**. Exigir que
  seja o mesmo botão não serve: a ação troca o conteúdo do cartão no mesmo
  quadro e o clique fantasma cai em quem passou a ocupar aquele ponto da tela
  (tocar o X para tirar o lead reescolhia, na hora, o lead que estava embaixo).
  E quem marca a hora é só o toque: se o clique de mouse marcasse também, o
  clique seguinte do SDR no desktop seria descartado como eco — foi assim que
  marcar call parou de funcionar no 1440 por uma rodada.
- **Arrastar para rolar não é escolher.** Acima de 10px entre o `pointerdown` e
  o `pointerup`, o gesto não conta: a lista de leads rola com o dedo em cima
  dos próprios itens.
- **`position: fixed` no iOS se ancora na janela de LAYOUT**, que não encolhe
  quando o teclado abre. Folha de baixo precisa da `visualViewport`:
  `innerHeight - visualViewport.height - visualViewport.offsetTop` vira a
  variável `--teclado`, que o CSS soma ao `bottom` e desconta da altura máxima.
  Sem isso a folha fica atrás do teclado e a barra de acessórios cobre os
  botões. E o componente precisa saber que está em modo folha
  (`matchMedia('(max-width: 900px)')`): posicionar como popover ancorado o que o
  CSS desenha como folha é o que fazia o cartão nascer no meio da tela.

Mais duas coisas que o teste cobra:

- **A barra da Agenda tem DUAS LINHAS no celular** — `[avatar + nome do closer
  + Trocar]` e `[Hoje ‹ › data por extenso]`, cada uma na sua caixa
  (`.cal-de-quem` e `.cal-nav-datas`). Soltas numa linha que não quebrava, elas
  se sobrepunham em 390px ("Trocar closeHoje") e a data saía cortada. O botão
  diz "Trocar" mas o NOME ACESSÍVEL é "Trocar closer" — é por ele que o
  `e2e-fluxo` acha o botão.
- **O ícone de menu da Agenda só existe para quem tem painel lateral.** Para o
  SDR puro a lateral nunca é desenhada, e o botão era um segundo hambúrguer
  logo abaixo do do CRM, que não fazia nada.

E o "+ Novo lead" de dentro do cartão **volta com o lead escolhido**: o id vinha
no callback desde sempre e era descartado pela Agenda, então o SDR cadastrava o
lead e precisava achá-lo de novo na busca.

## Quem manda na paleta é o `orbital.css`

**`app/orbital.css` redefine `.app` INTEIRO** — todos os tokens, mais o
`background` com os gradientes — e carrega DEPOIS do `globals.css`. Trocar a
cor só no `globals.css` não muda nada na tela: foi o que aconteceu na primeira
leva da paleta nova, que subiu e não apareceu. Quem muda a cor mexe nos dois, e
confere no ar com um print, não com o arquivo.

O mesmo vale para `:root{background}`, que existe nos dois arquivos: essa cor é
a que aparece ATRÁS da barra de status do iPhone instalado (`viewport-fit=cover`)
e no repique da rolagem. Diferente do fundo do app, ela vira uma faixa de outro
tom acima do cabeçalho.

## O recorte da tela mora em QUATRO variáveis, e só nelas

`app/area-segura.css` define `--inset-topo`, `--inset-base`, `--inset-esq` e
`--inset-dir`, e **não existe mais nenhum `env(safe-area-inset-*)` solto** no
projeto. Antes metade dos arquivos usava `env()` direto, e isso custou duas
vezes:

- o botão flutuante e o pé da gaveta ficavam fora de qualquer simulação, porque
  motor headless devolve 0 para `env()` sempre — o teste dizia "ok" sobre um
  botão que estava dentro da barra de gestos;
- cada arquivo tinha a sua conta, então metade da tela respeitava o recorte e a
  outra metade não.

**Cada inset é aplicado em UM lugar.** As laterais entram no `.app` (o flex de
fora, que não tem `padding` em faixa nenhuma) — nunca no `.shell`, que já tem
`padding: 14px` no celular e perderia o gutter. O topo entra só em quem encosta
no alto: o `.topbar` (que é `sticky top:0`, então o `padding` do pai não o
salva) e a gaveta. Embaixo **não se acrescenta nada**: `.fab`, `.folha`,
`.sidebar-bottom`, `.cal-pop`, `.m-rodape` e os avisos de call já somam o inset
de baixo.

A primeira versão errou os três: pôs `padding` lateral no `.topbar` (que no
celular é ZERO de propósito, o gutter vem do `.shell`) e no `.main`, estreitando
o conteúdo em relação ao cabeçalho; e descontou o inset de CIMA da altura do
`.modal` depois de já ter aumentado o `padding-top` do `.modal-overlay`, e da
`.folha`, que é de baixo.

    node scripts/auditoria-area-segura.mjs --rodada=depois

Sete perfis (iPhone 14, 14 Pro, 15 Pro Max, SE, Android, 1440 e 1920), três
papéis, oito telas mais gaveta e botão flutuante. Ele injeta os quatro números
no `:root` e desenha uma faixa vermelha sobre a área do recorte: o que estiver
debaixo dela está errado. Duas medidas que NÃO servem, e as duas acusaram
defeito em tela que nunca foi tocada: comparar o `padding` do `.topbar` com o
do `.main` (eles são diferentes por design em toda faixa) e medir a CAIXA de
uma folha colada na borda (ela encosta mesmo; quem não pode entrar na faixa é o
botão de dentro).

## A paleta e a marca

Desde 01/12 o CRM é o **navy quase preto da arte dele**: fundo `#000817`, menu e
cards em `#06122a`, borda `#12294d`, e dois feixes de luz azul (`#0469d0` no
canto superior esquerdo, `#004da6` no inferior direito) como UM `background` do
`.app`, parado e com `background-attachment: fixed`. Nada animado: a Visão geral
tem donut, gráfico e lista grande, e luz que recalcula a cada rolagem é custo em
cima do que já pesa. O azul de ação é `#1c63ff → #0a4fd0`, com **texto branco** —
o `#111f3b` que havia no botão primário não tem contraste sobre azul profundo.

O tema claro zera os dois feixes (`--brilho-um`/`--brilho-dois` viram
`transparent`): luz azul sobre fundo claro vira sujeira.

A marca virou o **"N" MAIÚSCULO prateado** (degradê `#f5f5f5 → #a9adb8` com um
reflexo diagonal) no quadrado navy com o brilho no canto. O maiúsculo não é só
gosto: num favicon de 16px o "n" minúsculo perde a diferença entre as duas
pernas e vira um borrão, e o "N" guarda a diagonal, que é o que o olho
reconhece. O CSS está em `app/marca.css` (dois planos de `background` com
`background-clip: text, border-box`, que é o que separa a letra do quadrado) e o
mesmo desenho sai em PNG e SVG pelo gerador.

**Trocar a marca é rodar o gerador, e o `?v=` tem de mudar junto.** Ele nasce da
data (`%Y%m%d`), então duas gerações no MESMO dia saem com a mesma versão e o
navegador continua servindo o ícone velho. Passe a versão na mão:

    ICONE_V=20261201-navy python scripts/gerar-icones-pwa.py

## Os ícones e o favicon

    python scripts/gerar-icones-pwa.py

Gera **tudo** a partir de uma fonte só: o `favicon.svg`, o `favicon.ico`
(16/32/48), o `apple-touch-icon` de 180, os do manifest de 192 e 512, a versão
maskable, o próprio `manifest.webmanifest` e o `lib/icones.ts` com a versão.
Trocar a marca é rodar o script; os três sobem juntos.

**O ícone é o LOGO DE VERDADE: o "n" minúsculo da Manrope ExtraBold, branco,
no quadrado azul `#5e8aff`** — o mesmo `.logo-mark` do menu lateral. Até 30/11
era um "N" maiúsculo desenhado com quatro linhas, que ninguém reconhecia. A
fonte é baixada do Google Fonts (OFL) para `.sites-runtime/fontes/` e
instanciada no peso 800; ela não fica versionada.

Quatro coisas que o script resolve e que, erradas, aparecem como "borda branca"
ou "quadrado preto" na tela de início:

- **No SVG a letra vira PATH.** Num SVG com `font-family: Manrope` o navegador
  precisaria TER a Manrope para desenhar o favicon, e a aba abre antes de
  qualquer fonte da web carregar.
- **Nos PNG quem rasteriza é o FreeType** (o Pillow por baixo), e não um
  achatamento de contorno em polígonos: o "n" da Manrope tem DOIS contornos, e
  juntar os dois com união acerta num glifo e erra no outro.
- **O apple-touch-icon não pode ter alfa nenhum.** O iPhone não respeita
  transparência ali: pinta PRETO onde houver. Ele sai quadrado e opaco, e quem
  arredonda é o próprio iOS.
- **O maskable sangra até a borda e encolhe a letra** para os 80% centrais, que
  é a zona segura do recorte do Android.

O `?v=` nos links fura o cache — navegador guarda favicon por semanas e não
repara que o arquivo mudou, só que o endereço mudou. Ele tem de bater no HTML
e no manifest, senão o Android baixa o ícone velho pelo manifest enquanto a aba
mostra o novo; por isso o manifest é gerado, e não editado à mão.

**`theme_color` e `background_color` continuam `#070b16`**, que é o fundo do
CRM. Trocar para o azul do logo faria o PWA abrir numa tela azul clara e
escurecer meio segundo depois, um flash a cada abertura.

    node scripts/conferir-marca-e-aviso.mjs --base=https://...

confere os três no ar, num navegador: lê os pixels de cada PNG num canvas (para
responder "apareceu o logo?" e não "o arquivo existe?"), compara o `?v=` do HTML
com o do manifest, abre o convite de aviso no iPhone emulado e checa o som
padrão.

## Regras de interface

- **Telas desligadas ficam em `lib/telas.ts`, com `desligada: true`.** Em 20/11
  saíram Automações (ninguém usava) e Lixeira (a lista derrubava a página). A
  exclusão de lead continua suave: nada é apagado, e restaurar se faz por
  script.
- **`contactOf` já devolveu `undefined` com um `!` em cima.** O documento
  visível é filtrado, então existem cards cujo contato não veio junto; quem
  fazia `contactOf(state, d).name` numa lista dessas derrubava a árvore inteira
  do React e a tela virava "This page couldn't load". Hoje ele devolve um
  contato de reserva. Vale a regra: em lista grande, nunca confiar em `!`.
- **Arrasto na grade segue a POSIÇÃO do ponteiro, não o `onPointerEnter`.**
  Com o botão do mouse apertado, o React para de chamar o `onPointerEnter` dos
  elementos seguintes — o evento nativo chega (dá para ver com um ouvinte
  cru), o manipulador não. O arrasto da Agenda marcava só o bloco onde
  começou. Hoje um único ouvinte de `pointermove` pergunta quem está embaixo
  do ponteiro e lê `data-dia`/`data-min` do bloco.
- **`visibleState` ZERA `sales` para quem não vê dinheiro.** Qualquer selo ou
  conta da interface que dependa de "existe venda neste lead" precisa de um
  campo próprio no card (`vendaRegistrada`), e não da lista de vendas — foi
  assim que o "Venda a registrar" ficou aceso para sempre na tela do closer.
- **Modal abre na POSIÇÃO FINAL, só com fade e uma escala de 4%.** O
  `modalIn` original animava `margin-top` de 8px até 0: o conteúdo nascia
  deslocado e escorregava para o lugar (o "pulo"), e margem é layout, então
  cada quadro refazia a conta da caixa que rola. O keyframe foi REESCRITO em
  `app/animacao.css`, que é o último arquivo a carregar — quem usa aquele nome
  está espalhado por `globals.css`, `overview.css` e componentes antigos.
- **`html { scrollbar-gutter: stable }` existe por causa dos modais.** Todo
  modal trava a rolagem do fundo (`body.style.overflow = 'hidden'`), a barra de
  rolagem desaparece e a tela alarga uns 15px: o card que estava debaixo do
  cursor salta para o lado no instante do clique.
- **Nunca usar emoji na interface.** Nada de 🔥🌤🥶 em selo, menu, toast, tabela
  ou card. Ícone é SVG do lucide-react, que já está no projeto, com cor vinda
  das variáveis do tema. Vale para tela, e-mail e qualquer texto que o usuário
  veja. (Decidido em 19/11/2026.)
