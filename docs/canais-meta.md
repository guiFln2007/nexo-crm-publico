# Ligar Instagram Direct e WhatsApp

O código está pronto e testado. O que falta é credencial: enquanto o aplicativo da
Meta não existir e as contas não forem autorizadas, nenhuma mensagem entra, e o painel
de Integrações mostra os dois canais como **não configurada**.

Os dois canais usam o **mesmo** aplicativo e o **mesmo** webhook. Quem separa um do
outro é o campo `object` do corpo que a Meta entrega:

```
object: "instagram"                 -> direct do Instagram
object: "whatsapp_business_account" -> mensagem do WhatsApp
```

## 1. Aplicativo na Meta

1. `developers.facebook.com` → **Criar app** → tipo **Business**.
2. Configurações → Básico: anote o **App Secret**.
3. Invente um **verify token** (qualquer string sua). A Meta usa uma vez só, para
   conferir que o webhook é seu.

## 2. Instagram

1. A conta precisa ser **profissional** (Empresa ou Criador).
2. No aplicativo da Meta, caso de uso **Gerenciar mensagens e conteúdo no Instagram**,
   com uma configuração de **login unificado**. Ela exige um portfólio empresarial
   conectado — não dá para pular.
3. Atribuir **Testador do Instagram** à conta na aba Funções e aceitar o convite em
   `instagram.com/accounts/manage_access/` → aba **Convites do testador**. Essa aba
   só aparece na versão de computador do site; no app do celular ela fica escondida.
4. No passo 2 do painel, **Adicionar conta** e ligar **Assinatura do webhook**.
5. Assinar o campo de webhook **messages** (passo 3).

### O toggle que falta na conta, e que não está no painel

Perfil e mídia respondem, mensagens voltam vazias? É este. Na doc da Meta:

> Instagram Settings > Messages and story replies > Message controls >
> Connected Tools > toggle **Allow Access to Messages**

Em português, **no app do celular**, na conta:

**Configurações → Mensagens e respostas a stories → Controles de mensagem →
Ferramentas conectadas → Permitir acesso a mensagens**

**Não adianta procurar no instagram.com.** Conferido tela por tela em 13/11/2026:
`/accounts/settings/v2/message_controls/` no navegador só mostra "Pedidos de
contato" e "Quem pode adicionar você a conversas em grupo";
`/accounts/professional_account_tools/` só troca o tipo de conta; e
`/accounts/website_permissions/` só leva a "Apps e sites". Ferramentas conectadas
não aparece em nenhuma delas — é exclusivo do app.

Sem isso, `GET /{conta}/conversations` responde `200` com `{"data":[]}` — sem erro
nenhum, o que faz parecer que a conta não tem conversa. Foi o que aconteceu aqui:
`/media` devolvia posts reais e `/conversations` vinha vazio.

Se o toggle não resolver, há mais dois suspeitos, nesta ordem:

1. **Tipo de conta.** A @adsborba está como **Criador de conteúdo**, não Comercial.
   Parte da documentação de mensagens assume conta Business.
2. **Página do Facebook conectada à conta** — a doc lista entre os pré-requisitos
   da API de mensagens do Instagram.

### O id da conta não é um só

A Meta usa ids diferentes para o mesmo perfil, conforme onde se olha:

| Onde aparece | Exemplo |
|---|---|
| Lista de contas do passo 2 (conta de negócio) | `17841439366763237` |
| Seletor de ativos da BM | `1127185710458626` |
| Instagram Login, de um app antigo | `27253980864258323` |

Só o primeiro aceita `/conversations`; os outros respondem *nonexisting field*. Mas
qual deles chega no `entry[].id` do webhook só se descobre no primeiro evento real,
então `INSTAGRAM_ACCOUNTS_JSON` aceita vários e o CRM diz qual id chegou quando
nenhum casa.

## 3. WhatsApp

O número continua funcionando no app do celular — isso se chama **coexistência**, e é
o que permite ler as conversas sem perder o WhatsApp do dia a dia.

1. Conta em `hub.360dialog.com` (ou Meta direto, se preferir).
2. **Antes de começar**: o WhatsApp Business do celular precisa estar na versão
   **2.24.17 ou maior**.
3. No hub: **Connect WhatsApp number** → escolher **coexistência**, não número novo.
4. **Não desregistre o número do app** em momento nenhum.
5. A sincronização tem que terminar em **até 24h**. Passou, não ativa e refaz tudo.
6. Anote o **phone number id**.
7. Assinar os campos de webhook: `messages` e, para a coexistência,
   `smb_message_echoes`.

### O que a coexistência não faz

Grupo, lista de transmissão, chamada e mensagem temporária continuam só no celular.
Isso é regra da Meta, não tem contorno — e é o motivo de a mentoria em grupo ficar
fora deste caminho.

### O que ela faz de bom

Quando você responde pelo celular, a Meta avisa (`smb_message_echoes`) e a resposta
entra na conversa do card como mensagem de saída. O CRM não fica cobrando resposta de
algo que você já respondeu no dedo.

## 4. Segredos

No `.dev.vars` local (e, em produção, `wrangler secret put <NOME>`):

```sh
META_APP_SECRET=            # App Secret do passo 1
META_VERIFY_TOKEN=          # o verify token que você inventou

# Qual conta do Instagram entrega em qual operação do CRM.
# accountId é o ID numérico da conta (entry[].id do webhook).
INSTAGRAM_APP_SECRET=
INSTAGRAM_ACCOUNTS_JSON=[{"accountId":"17841400000000000","project":"Mentoria","username":"@adsborba"}]

# Qual número do WhatsApp entrega em qual operação.
WHATSAPP_ACCOUNTS_JSON=[{"phoneNumberId":"109876543210","project":"Mentoria","display":"+55 48 ..."}]
```

A **operação de destino nunca vem do corpo do webhook**. Quem manda o evento não
escolhe onde o lead cai: isso é decidido aqui, por conta e por número. O nome da
operação tem que existir no CRM, escrito igual.

No relay (`nexo-webhooks`, na Vercel), os mesmos dois:

```sh
vercel env add META_APP_SECRET production
vercel env add META_VERIFY_TOKEN production
```

Têm que ser **iguais** nos dois lados: o relay valida a assinatura na entrada e o CRM
valida de novo quando entrega direto.

## 5. Cadastrar o webhook

No aplicativo da Meta, com o verify token do passo 1:

```
https://<seu relay na Vercel>/api/webhooks/meta
```

Entregando direto pelo túnel, em vez do relay:

```
https://<host do túnel>/api/webhooks/meta
```

A Meta chama uma vez com `GET ...?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`
e espera o challenge de volta em texto puro. Verify token errado responde 403.

## 6. Conferir

1. Abra **Integrações**. Os dois canais devem sair de "não configurada" para
   "sem sinal" assim que os segredos entrarem.
2. Mande um direct de outra conta, ou uma mensagem de outro número.
3. Em segundos: o contato aparece em **Conversas**, com um card em "Leads em conversa"
   na operação certa, e o cartão da fonte vira **ok**.

## O que o CRM faz e o que não faz

| Faz | Não faz |
|---|---|
| Recebe direct e mensagem, cria contato e oportunidade | Envia mensagem (desativado de propósito) |
| Guarda o texto na conversa do card | Baixa mídia — registra "[Imagem recebida…]" |
| Registra a resposta dada pelo celular (echo) | Cria lead a partir de um echo |
| Deduplica por `mid`/`wamid` | Lê grupo, lista de transmissão ou chamada |
| Ignora recibo de entrega e leitura | Responde sozinho |
| — | **Importa o histórico de conversas** |

Sobre a última linha: o CRM recebe mensagem **nova**, por webhook. Puxar a conversa
que já existe é outra coisa — `GET /{conta}/conversations` — e não está implementada.
A doc da Meta ainda avisa que conversa parada há mais de 30 dias na pasta de
solicitações não volta pela API, então nem com ela o histórico seria completo.

Mensagem apagada, reação, mídia sem texto e evento com data no futuro são descartados
e contam em `ignored` na resposta do webhook.
