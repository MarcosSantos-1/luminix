# ADR-052 — WhatsApp em escala (fila de envio, configuração no banco e API oficial)

- Data: 2026-12-08
- Estado: proposto (primeira entrega planejada; modelos enviados à Meta em 2026-12-08; código não implementado)
- Substitui, quando implementado: a configuração por secrets e o timer de varredura da ADR-051

## Contexto

O piloto da ADR-051 funciona para poucos espaços, mas não chega a 1000 clínicas pagantes:

1. **Configuração em secrets.** Cada espaço é uma entrada JSON (`ZAPSTER_CHANNELS`,
   `WHATSAPP_CLOUD_CLINICS`) com `clinicId`, `identityId` e a lista de telefones liberados.
   Adicionar um espaço exige editar o secret e reiniciar a API.
2. **Varredura a cada minuto, por espaço.** `reminders()` percorre todos os espaços e abre de 2 a 4
   transações por espaço (cliente, sinal informado, arte, resumo), cada uma com 5 a 6 idas ao banco,
   em todas as máquinas e também no cron do GitHub. Com 1000 espaços, isso dá cerca de 28 mil
   consultas por minuto por máquina mesmo sem nada para enviar. A rodada passa de um minuto e
   vira um laço contínuo.
3. **Reserva repetida.** Um lembrete fica "devido" por até 24 h e a varredura tenta reservá-lo de
   novo a cada minuto (`INSERT ... ON CONFLICT`), uma escrita inútil por atendimento e por minuto.
4. **Envio em série com timeout de 10 s.** Um provedor lento trava todos os espaços seguintes.
5. **Falha perde o aviso.** Uma reserva sem aceite nunca é reenviada (TD-020).
6. **Identidade emprestada.** O timer age como um membro da equipe (`identityId`) para ler a agenda.
7. **Resposta escolhida pelo telefone.** `SIM`/`RECEBI` procuram o espaço testando todos os
   configurados pelo número de quem respondeu.
8. **Webhook síncrono.** A resposta à Meta espera consultas e o envio da réplica. Com volume, isso
   gera reentregas da Meta e duplicidade.

## Restrições da Meta que mudam o desenho

- **Os limites valem para o portfólio inteiro.** Desde outubro de 2025 o limite de destinatários
  em mensagens iniciadas pela empresa é por portfólio (Kommite) e é compartilhado por todos os
  números dele. Um portfólio novo começa em 250. Depois da verificação da empresa sobe para 2.000
  e depois, automaticamente, para 10 mil, 100 mil e ilimitado, conforme volume e qualidade.
  Mil espaços × cerca de 10 atendimentos por dia são cerca de 10 mil destinatárias por dia: **o
  portfólio não começa com esse limite**. A entrada dos espaços precisa ser gradual e é
  preciso ter canal alternativo.
- **A qualidade é compartilhada.** Um espaço que gere bloqueios ou denúncias derruba a nota
  de todos os outros. Mensagens de marketing são as que mais geram denúncia.
- **Modelo obrigatório e cobrança por mensagem.** Fora da janela de 24 h só vale modelo aprovado.
  Utilidade custa menos que marketing. Desde outubro de 2026 a Meta também cobra as mensagens de
  atendimento. Conferir a tabela de preços do Brasil antes de definir o preço do plano.
- **Ritmo de envio.** O envio é cadenciado por portfólio. O resultado chega pelos webhooks de status.

Referências: [Messaging limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits),
[Throughput](https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput),
[Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).

## Decisão (primeira entrega)

Usar o mesmo padrão do push (migration 0080): **evento no banco → fila → worker**. O transporte
(Cloud API, Zapster ou Uazapi) fica atrás do contrato `Channel` que já existe.

### 1. Configuração no banco

- `whatsapp_settings` (por espaço): ligado/desligado, transporte (`shared` = número oficial do
  Luminix) e quais avisos enviar. É editado pela gestão no painel, sem secret e sem reiniciar.
- Consentimento da cliente: `clinic_clients.whatsapp_opt_in_at` (avisos de agenda), separado do
  `marketing_opt_in` existente. Sem consentimento, nada sai. Esse campo substitui a lista
  `phones` do piloto.
- Os secrets guardam só as credenciais do provedor. Sai `identityId`: a fila é preenchida e lida
  por funções `SECURITY DEFINER` próprias, como no push, sem se passar por um membro da equipe.

### 2. Fila `whatsapp_outbox`

- Colunas: `clinic_id`, `appointment_id`, `kind`, `to_phone`, `template`, `params jsonb`,
  `send_after`, `status` (`pending`/`sending`/`accepted`/`delivered`/`read`/`failed`/`canceled`),
  `attempts`, `next_attempt_at`, `provider_message_id`, `reply_ref`, `error`.
- Chave única `(clinic_id, kind, appointment_id, starts_at)`. Ela guarda o que hoje é a chave de
  envio e permite um novo lembrete quando o horário é remarcado.
- Um trigger em `appointments` (o mesmo ponto do `queue_appointment_push`) grava:
  - **marcado / pedido de sinal / sinal recebido / sinal informado** com `send_after = now()`;
  - **lembrete** com `send_after = starts_at - 24 h` (ou 2 h depois da marcação, como hoje);
  - ao remarcar ou cancelar, marca como `canceled` os itens pendentes daquele horário.
- O resumo do mês vira uma linha por espaço gerada uma vez por mês. A arte aprovada vira uma linha
  gerada na aprovação.
- Índice parcial `(send_after) WHERE status = 'pending'`. Itens antigos são apagados depois de
  90 dias (o conteúdo das conversas continua fora da tabela, como na ADR-051).

### 3. Worker de envio (grupo `worker` do Fly)

- `claim_whatsapp_batch(n)` com `FOR UPDATE SKIP LOCKED` sobre os itens com `send_after <= now()`.
  Várias máquinas podem rodar sem duplicar.
- Envio em paralelo limitado (por exemplo, 10 de cada vez), com o ritmo abaixo do permitido.
- Regra de nova tentativa (resolve o item 1 da TD-020 sem duplicar):
  - **erro com resposta** (429, 5xx, falha de conexão antes do envio): nova tentativa com espera
    crescente, até 5 vezes;
  - **timeout sem resposta**: é ambíguo, porque a mensagem pode ter saído. Vai para `failed` com
    o motivo e não é reenviada; a equipe vê o caso no painel;
  - **erro definitivo** (número sem WhatsApp, modelo recusado, limite do portfólio): `failed`, e o
    aviso cai no **canal alternativo** (push ou e-mail, que já existem).
- O `id` da mensagem devolvido pela Meta é guardado (hoje a resposta é descartada).

### 4. Webhooks: confirmar rápido, processar depois

- `/webhooks/meta` confere a assinatura, grava em `whatsapp_inbox` (sem duplicar pelo `id` da
  mensagem) e responde 200 na hora. O worker processa a caixa de entrada.
- **Status** (enviado, entregue, lido, falhou) atualizam a `whatsapp_outbox` pelo
  `provider_message_id`. Um "falhou" definitivo para aquele telefone suspende os próximos envios.
- **Respostas**: o botão do modelo carrega `reply_ref`, um código aleatório da linha da fila. A
  resposta identifica o espaço e o atendimento por essa referência, ou pelo `context.id` da
  mensagem respondida, e nunca pelo telefone. Isso cumpre a regra da ADR-051 ("o número do
  remetente sozinho não seleciona a clínica"). O texto `SIM <código>` continua valendo como
  alternativa.

### 5. Entrada gradual dos espaços

- Um limite diário configurável, abaixo do limite do portfólio, controla o que vai para o
  WhatsApp. O excedente vai para push ou e-mail.
- Os espaços são ativados em ondas, acompanhando o limite pelo campo
  `whatsapp_business_manager_messaging_limit` da API.
- O número compartilhado envia **só avisos de agenda (utilidade)**. Marketing fica no
  compartilhamento manual (`wa.me`) e no app até a fase 2, para não queimar a qualidade de todos.

### 6. Boas-vindas, pagamento pelo link e agendamento pela conversa (decidido em 2026-12-08)

- **Boas-vindas:** ao salvar uma cliente com celular e com o consentimento marcado pela equipe
  ("a cliente autorizou receber avisos pelo WhatsApp"), sai `boas_vindas_espaco` com o botão
  "Acessar minha área" para o convite da ficha (`/convite/<código>`, ADR-050). Sem
  consentimento, nada sai. A resposta da cliente abre a janela de 24 h da conversa.
- **Pagar sem login:** nova página `/pagar/<código>` no site, com código aleatório de uso só
  daquele atendimento, guardado como hash (mesmo padrão de `/confirmar`, ADR-038). Mostra o Pix
  do espaço com "Já paguei" ou abre o pagamento pela Stripe. O botão "Pagar sinal" de
  `pagamento_do_sinal` aponta para ela.
- **Vários espaços na mesma conversa:** o número compartilhado atende todos. A conversa só
  conhece os espaços que já falaram com aquela cliente por esse número (boas-vindas ou avisos).
  Quando ela escreve sem contexto, recebe a lista desses espaços para escolher. O telefone
  sozinho nunca revela em quais espaços ela é cliente (regra da ADR-051). Um espaço novo entra
  pelo link da página dele.
- **Agendar pela conversa:** listas interativas em sequência (serviço → dia → horário →
  confirmar → "Pagar sinal", se houver), com as mesmas regras de horário e reserva do site.
  Cada lista tem até 10 opções: catálogos maiores usam categorias ou "ver mais". Só agenda pela
  conversa quem já tem ficha naquele espaço com esse celular (o número chega verificado pela
  Meta). O passo da conversa fica guardado por até 24 h.
- **Código necessário:** envio de listas, botões e botão de link com parâmetro em `cloud.ts`
  (hoje só texto, imagem e modelo); leitura de `interactive`/`button` no webhook; tabela do
  estado da conversa.

**Implementado em 2026-12-08 (migration 0119):** página `/pagar/<código>` (Pix do espaço com
"Já paguei" e volta ao Checkout aberto da Stripe), tabela `payment_links` só com o hash, emissão
do link no momento do envio do aviso de sinal (`pagamento_do_sinal` no número oficial; link no
texto na Zapster), consentimento `whatsapp_opt_in_at` na ficha (opção no cadastro do painel) e
boas-vindas `boas_vindas_espaco` com o link do convite para fichas consentidas nas últimas 24 h e
ainda sem conta. Também ligados: `horario_cancelado` (só cancelamento pelo espaço ou automático), `horario_remarcado` (com o horário anterior), `domicilio_aprovado` (uma vez por atendimento) e `proposta_de_horario`. Ainda pelo timer atual e só para os telefones do piloto; a fila desta ADR
continua pendente. Agendamento pela conversa (migration 0120, `whatsapp/booking-chat.ts`): qualquer mensagem de
quem tem ficha ativa no espaço com o mesmo celular abre o fluxo serviço → dia (até 7 com horário
livre em 3 semanas) → horário (até 10, ou digitado) → confirmar; "sair" encerra. Catálogo e
horários são os públicos do site; a reserva usa `whatsapp_book_appointment` (mesma trava e
checagem de conflito do site, origem `client`, pagamento no local). Serviço com sinal fica
aguardando o Pix e a resposta já traz o link `/pagar`. No número compartilhado, a lista de espaços
traz só os configurados onde o telefone tem ficha com consentimento. O passo fica 30 minutos na
chave opaca da conversa; reentregas do mesmo evento são ignoradas. Fora por enquanto: domicílio,
pacotes, escolha de profissional (fica a primeira agenda livre) e mais de 10 serviços.

### 7. Modelos enviados à Meta (2026-12-08, conta de mensagens "Luminix Agenda")

Todos em Português (BR), categoria Utilidade, com amostras fictícias. Variáveis na ordem abaixo.

| Modelo                          | Variáveis                                       | Botão                                                             |
| ------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| `agendamento_marcado`           | espaço, serviço, horário                        | —                                                                 |
| `lembrete_atendimento`          | espaço, serviço, horário                        | —                                                                 |
| `confirme_presenca`             | espaço, serviço, horário, referência            | respostas "Sim" e "Remarcar"                                      |
| `pedido_de_sinal`               | espaço, serviço, horário, valor                 | — (substituído por `pagamento_do_sinal`)                          |
| `pagamento_do_sinal`            | espaço, serviço, horário, valor                 | link "Pagar sinal": `https://luminix.beauty/pagar/{{1}}`          |
| `sinal_informado` (para a dona) | cliente, serviço, horário, valor, referência    | —                                                                 |
| `sinal_recebido`                | espaço, valor, horário                          | — (a Meta reclassificou como Marketing: não usar)                 |
| `sinal_confirmado`              | espaço, valor, horário                          | — (substitui `sinal_recebido`)                                    |
| `horario_remarcado`             | espaço, serviço, novo horário, horário anterior | —                                                                 |
| `horario_cancelado`             | espaço, serviço, horário                        | —                                                                 |
| `domicilio_aprovado`            | espaço, serviço, horário                        | —                                                                 |
| `proposta_de_horario`           | espaço, serviço, horário proposto               | link fixo "Ver proposta": `/cliente/agenda`                       |
| `boas_vindas_espaco`            | espaço                                          | link "Acessar minha área": `https://luminix.beauty/convite/{{1}}` |

Em 2026-12-10 entrou no código `atendimento_concluido` (enviado à Meta no mesmo dia, categoria
Utilidade), enviado até 24 h depois de concluir o atendimento. Variáveis: espaço, serviço,
horário, resumo (pagamento recebido e sessão do pacote, ou “Registrado no seu histórico.”).
Corpo:

```
✅ *{{1}}*

Seu atendimento foi concluído.

💆 {{2}}
📅 {{3}}
🧾 {{4}}

Obrigada pela visita.
```

Lições da análise: a palavra "Código" levou a Meta a sugerir a categoria Autenticação (usar
"Referência"); tom afetivo ("💖 … Até lá!") levou a reclassificação como Marketing (usar texto de
aviso). No código, trocar `sinal_recebido` por `sinal_confirmado` e `pedido_de_sinal` por
`pagamento_do_sinal`. A tela de modelos avisa validade padrão de 10 minutos para utilidade: se os
lembretes se perderem com o celular desligado, definir validade maior por modelo.

### 8. Arte e banner pela conversa da dona (2026-12-08, migration 0121)

- Só o telefone do perfil do espaço, num canal configurado para ele, e identidade com
  `marketing:manage`. Vale no número de suporte (Zapster) e no oficial.
- Começa por `arte`, `post`, `story` ou `banner` no início da mensagem (perguntas como "como faço
  uma arte?" continuam no suporte). Perguntas fixas: o que criar, sobre o que, confirmar. A IA
  fica na criação da peça (motor da ADR-048, mesmos limites de custo do painel).
- Banner é o de atendimento especial (data de aparelho liberada); só aparece no app e na área da
  cliente depois de `PUBLICAR <referência>`.
- A peça pronta volta pela conversa uma vez, no timer atual (a máquina precisa estar ligada).
- Arte feita no painel também vai para a dona assim que fica pronta (antes só depois de aprovada).
- `whatsapp/owner-art.ts` é o primeiro comando da dona; financeiro e agenda entram como outros
  comandos no mesmo ponto, com a mesma autorização. Dados financeiros pelo WhatsApp pedem antes
  uma confirmação mais forte que o número do telefone.
- Também em 2026-12-08: o número oficial passou a tratar `SIM`, `REMARCAR` e `RECEBI` (antes só
  os outros provedores tratavam).
- Pendente: modelo `novidade_do_espaco` não foi criado na Meta, então o envio de arte para
  clientes pelo número oficial não funciona; fotos e arquivos recebidos são ignorados.

### 9. Agenda do dia para a gestora (2026-12-08)

- Só no número **Luminix** (suporte, conversa com o espaço). O **Luminix Agenda** fica com as
  clientes: boas-vindas, lembretes, solicitações, cadastro e sinal.
- Bom dia uma vez por dia com os atendimentos de hoje (ou agenda livre), para o telefone do perfil
  que esteja em `phones` do suporte. Cada espaço tem um minuto fixo entre 6h00 e 7h59 (muitos abrem cedo), no máximo 8
  envios por rodada, e nada depois do meio-dia.
- Consulta pela conversa: `agenda`, `agenda amanhã`, `agenda da semana` e variações curtas.
- Depende do timer: com a Machine parada, só sai se o cron do GitHub a acordar.
- Pendente: opção para desligar o bom dia; na API oficial, exigiria modelo aprovado.

## Fora da primeira entrega (fase 2)

- Número próprio de cada espaço, conectado pelo cadastro incorporado da Meta, com limite e
  qualidade separados.
- Campanhas de marketing pelo WhatsApp, com custo repassado ao espaço.
- Avisos de presente (comprado, resgatado, agendado), que hoje saem só por push.

## Consequências

- O custo no banco passa a ser proporcional às mensagens, e não ao número de espaços × minutos.
  Uma leitura indexada a cada poucos segundos substitui ~28 mil consultas por minuto.
- O timer por minuto e o cron do GitHub deixam de ser necessários para os avisos.
- Novos avisos viram um `kind` novo no trigger, sem varredura nova.
- Exige migrations (tabelas, trigger, funções e consentimento), um modelo aprovado por tipo de
  aviso e a tela de configuração no painel. Os testes atuais de `whatsapp-notices` precisam ser
  reescritos sobre a fila.
- Pré-requisito externo: verificação da empresa no portfólio Kommite (CNPJ). Sem ela, o limite
  é 250 destinatárias por dia e o envio para o Brasil continua bloqueado.

## Ordem de implementação sugerida

1. Migration: `whatsapp_settings`, consentimento, `whatsapp_outbox`, `whatsapp_inbox`, funções e
   trigger. Os espaços do piloto são migrados a partir dos secrets atuais.
2. Worker de envio + regra de nova tentativa + canal alternativo.
3. Webhook assíncrono com status e respostas por referência.
4. Painel: ligar o WhatsApp, escolher os avisos e ver as falhas. Na ficha: consentimento.
5. Página `/pagar/<código>` e boas-vindas automáticas com consentimento no cadastro.
6. Agendamento pela conversa (seção 6).
7. Desligar a varredura antiga e o cron do GitHub. Os secrets de espaço deixam de ser lidos.
