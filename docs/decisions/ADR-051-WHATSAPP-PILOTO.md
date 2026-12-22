# ADR-051 — WhatsApp no piloto

Usar Uazapi com instâncias independentes para cada clínica e para o suporte Luminix. A API de agenda continua responsável pela disponibilidade, reserva, identidade e sinal. O telefone recebido identifica a conversa. O vínculo com a ficha continua pelo fluxo autenticado da ADR-050.

## Fluxo de produto definido em 7 de dezembro de 2026

O destino é operar dois números compartilhados do Luminix. A configuração abaixo descreve o piloto implementado, que ainda associa uma instância a cada clínica.

- **Central Luminix** (nome provisório) conversa com gestores. É o canal de suporte e relacionamento para avisos, novidades, relatórios mensais em PDF e entrega de criativos. Gerar arte dentro da conversa continua em avaliação. Para acessar conteúdo privado, o gestor precisa estar autenticado e autorizado para o espaço.
- **Luminix Clientes** envia, em nome do espaço identificado na mensagem, o convite da ficha, confirmações, lembretes e comunicações autorizadas de Marketing. Em Adicionar cliente, a equipe cadastra a ficha e confirma o envio do convite. O link leva à área autenticada para preencher a anamnese e consultar o histórico. Se a equipe já preencheu a ficha, o convite vincula a conta à ficha existente da mesma clínica (ADR-050). CPF isolado não autoriza o acesso.
- Uma resposta a lembrete ou convite deve carregar uma referência verificada pelo servidor para o espaço e, quando aplicável, o agendamento. Numa conversa iniciada pela cliente, perguntar qual espaço ela deseja quando houver ambiguidade. Confirmar, remarcar e cancelar passam pelas regras da agenda, com nova confirmação antes de efetivar uma alteração. O número do remetente sozinho não seleciona a clínica nem dá acesso a histórico ou anamnese.

## Ativação

1. Conectar o número do espaço à instância Uazapi por QR e publicar o catálogo. Identificar o UUID da clínica e a identidade de um membro ativo com leitura de clientes e agenda.
2. Configurar no Fly os secrets `UAZAPI_ORIGIN` (origem HTTPS do servidor, sem barra final) e `UAZAPI_CHANNELS` (array JSON). Uma entrada por clínica tem o formato `{"clinicId":"UUID","identityId":"UUID","phones":["5511999999999"],"token":"TOKEN_DA_INSTANCIA"}`. Para suporte usar uma entrada só com token e phones. Incluir apenas números que concordaram com o piloto. Remover um número da lista interrompe os novos envios. O número da própria instância é conectado no provedor.
3. Em cada instância configurar webhook para `https://luminix-api.fly.dev/webhooks/uazapi`, evento `messages`, exclusão `wasSentByApi`, sem sufixos por evento/tipo. O receptor autentica o token do envelope e usa a associação do servidor. Grupos e mensagens da própria conta são descartados.
4. Para acordar a Machine durante períodos ociosos, cadastrar o mesmo secret aleatório de pelo menos 32 caracteres em Fly e GitHub Actions como `WHATSAPP_TIMER_SECRET` e ativar a variável de repositório `WHATSAPP_TIMERS_ENABLED=true`. O workflow consulta lembretes a cada 15 minutos, sujeito a atraso do GitHub. A Machine ativa também consulta a cada minuto.
5. De um telefone autorizado, enviar “Olá”, escolher um serviço e enviar seu número e uma data. Conferir horários contra o portal, concluir a reserva no site e conferir na agenda. Para validar um lembrete, usar uma reserva entre 15 minutos e 24 horas no futuro, com o telefone internacional na ficha ativa. Conferir a conversa após duas execuções do timer.
6. Para um criativo final do motor de Marketing, o consumidor autenticado chama `POST /clinics/:clinicId/whatsapp/creative` com `clientId`, `generationId` e `requestKey` (UUID reutilizado nas tentativas da mesma ação). Exige gestão de marketing, ficha ativa, opt-in, número liberado e imagem pronta da clínica. A URL assinada do R2 é gerada no servidor. No painel, abra a peça aprovada em Marketing, escolha Enviar por WhatsApp e confirme a cliente.
7. Para suporte, testar “Stripe” e “Agenda” com a instância dedicada. A equipe acompanha a conversa pelo número conectado.

## API oficial (2026-12-08)

O +55 11 92820-7105 ("Luminix Agenda") usa a Cloud API e atende todos os espaços; o código está
pronto e fica inativo sem os secrets. O +55 11 99170-3410 (suporte) continua no app WhatsApp
Business e não é registrado na API. A Uazapi fica como alternativa se a verificação falhar.

- Secrets: `WHATSAPP_CLOUD_TOKEN` (usuário do sistema), `WHATSAPP_CLOUD_PHONE_ID`,
  `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (16+ caracteres) e `WHATSAPP_CLOUD_CLINICS`
  (`[{"clinicId","identityId","phones"}]`, lista do piloto). Uma clínica não pode estar nos dois
  provedores.
- Webhook `https://luminix-api.fly.dev/webhooks/meta`, campo `messages`, assinado com o app secret.
- Recebidas: o espaço é identificado pelo link `luminix.beauty/c/<slug>` na mensagem. Sem ele, a
  resposta pede o link.
- Modelos em `pt_BR` a aprovar na Meta antes de enviar:
  - `lembrete_atendimento` (utilidade): "Olá! Lembrete do seu atendimento no espaço {{1}} em {{2}}
    (horário de Brasília). Se precisar mudar, fale com o espaço."
  - `novidade_do_espaco` (marketing, cabeçalho de imagem): "Novidade do espaço {{1}}: {{2}} Para
    não receber mais, avise o espaço."
- Ainda não implementado: confirmação de agendamento, convite da ficha pelo número oficial,
  confirmar/remarcar pela conversa e recibos de entrega.

## IA no suporte (2026-12-08)

Na instância sem clínica (suporte), com `OPENAI_API_KEY`, a resposta vem do modelo de texto, só com
informações públicas do produto. O texto da conversa é enviado à OpenAI (`store: false`); o
contexto fica em memória por até uma hora. Mensagem digitada no próprio celular, pedido de atendente
ou assunto de conta pausam a IA nessa conversa por 12 horas (migration 0117, chave opaca). O webhook
precisa excluir apenas `wasSentByApi`, para receber o que é digitado no celular. O piloto continua
limitado aos telefones da lista.

**Atualização 2026-12-13 — guia do painel, memória compartilhada e ritmo humano.**

- **Guia:** `whatsapp/support-knowledge.ts` descreve onde fica cada coisa no painel, com os nomes
  reais dos botões (Início, Agenda, Clientes, ficha, Serviços, Configurações, Recebimentos, Site,
  Marketing, comandos da conversa). Vai inteiro nas instruções, que são o prefixo fixo do pedido e
  ficam em cache no provedor. Busca por trechos (RAG com embeddings) só quando o guia passar de
  ~30 mil tokens. Botão renomeado no painel exige atualizar o guia.
- **Resposta:** 1 a 3 mensagens curtas (`messages[]`) e `handoff`. Pode usar emoji com moderação.
  Fora do guia, a IA não inventa: chama a equipe. Perguntada, diz que é assistente virtual.
- **Memória:** as últimas 12 falas das últimas 6 horas ficam em `whatsapp_support_turns`
  (migration 0163), com chave opaca da conversa e sem telefone, para que as duas máquinas `app`
  tenham o mesmo contexto. É exceção consciente à regra de não guardar conversas, limitada ao
  suporte com donas de espaço; nada de clientes dos espaços. O limite de 20 mensagens por hora
  passa a ser contado no banco.
- **Ritmo humano (Zapster):** o webhook responde 204 na hora e a resposta segue em segundo plano:
  ~2 s para marcar como lida, "digitando…" (`until_next_message`) durante a IA, tempo de digitação
  de ~40 ms por caractere (3 a 14 s, com variação) e ~2,5 s entre as mensagens. Cada mensagem tem
  sua chave de envio (`in:<id>`, `in:<id>:1`…), então reentrega não duplica. Um 429 da Zapster
  espera o `Retry-After` uma vez.

## Zapster (2026-12-08)

Alternativa à Uazapi, que bloqueou novas assinaturas. Secret `ZAPSTER_CHANNELS`, com `token` e
`instanceId` da instância, `hook` (32 a 90 caracteres aleatórios), `phones` e, para um espaço,
`clinicId` e `identityId`. Cadastrar `https://luminix-api.fly.dev/webhooks/zapster/<hook>` com os
eventos `message.received` e `message.sent`. A documentação lida não descreve assinatura do
webhook, por isso o endereço é secreto e essa rota não entra no log. Formatos de envio e de evento
vieram da documentação e ainda precisam ser confirmados com uma instância real.

## Avisos automáticos (2026-12-08)

`notices.ts` deriva os avisos do estado gravado, no mesmo timer dos lembretes; a chave de envio
garante uma vez cada.

- Cliente (número do espaço/Agenda): agendamento marcado, pedido de sinal, sinal recebido e
  lembrete. Reserva importada não gera aviso; o lembrete espera 2 horas após a marcação.
- Dona (instância de suporte, para os espaços configurados): arte aprovada e resumo do mês anterior
  nos dias 1 a 5, em texto (sem PDF). O telefone do perfil precisa estar em `phones` do suporte, e a
  identidade configurada precisa de `marketing:manage` e `finance:manage`.
- Na API oficial faltam aprovar, além de `lembrete_atendimento`: `agendamento_marcado` ({{1}}
  espaço, {{2}} data), `pedido_de_sinal` (espaço, data, valor, prazo) e `sinal_recebido` (espaço,
  valor, data).

## Entrega e migração

A migration 0114 persiste um hash da chave de envio antes de chamar o provedor. Um aceite HTTP marca a submissão. Em falha ambígua, conferir o histórico da instância pelo track_id antes de qualquer reenvio. Uma chave já reservada retorna already_claimed. O registro guarda datas de tentativa e aceite; o conteúdo das conversas fica fora da tabela. Lembretes usam o identificador da reserva e seu início, permitindo outro lembrete após remarcação. Reservas canceladas são excluídas na consulta.

O contrato Sender concentra a submissão de texto e imagem. Para adotar a Cloud API, implementar o transporte e a autenticação do webhook da Meta, mapear números por clínica e cadastrar templates aprovados para lembretes e Marketing conforme as regras vigentes. Antes de trocar, suspender o canal Uazapi da clínica e reconciliar os envios em aberto. O piloto não acompanha recibos de entrega/leitura.

Referências do provedor: [início rápido](https://docs.uazapi.com/docs/getting-started) e [evento de mensagens](https://docs.uazapi.com/webhook/messages).

## Respostas pelo WhatsApp (2026-12-08)

- `RECEBI <código>` / `NAO RECEBI <código>`: só do telefone do perfil do espaço, para sinal
  informado. O segundo cancela o horário e avisa a cliente.
- `SIM` / `REMARCAR` (código opcional se houver um único horário): só do telefone da ficha, para
  horário marcado pela equipe nas próximas 48 h. Remarcar apenas avisa o espaço.
- Botões existem só na Zapster (recurso beta do provedor); sem eles vale a resposta escrita.
- Na API oficial, aprovar também `confirme_presenca`; os parâmetros atuais estão em `notices.ts`.
  Os avisos à dona (sinal ou presente informado, sinal a devolver) saem sempre pelo número de
  suporte.

## Envio pelo atendimento (2026-12-10)

"Pedir confirmação" e "Enviar lembrete" enviam pelo canal do espaço (`POST
/clinics/:clinicId/appointments/:appointmentId/whatsapp`), no máximo um por minuto. O horário do
envio fica no atendimento (migration 0140) e deixa de valer após remarcar. `SIM` com código vale
para qualquer data futura; sem código, só nas próximas 48 h.

## Confirmação, reconfirmação e recuperação (2026-12-10)

Avisos de horário ainda não confirmado levam à tela `/confirmar/<token>` (no número oficial, pelo
botão `/c/_ok-<token>` dos modelos `_link`). A tela pede a conta Luminix para confirmar, remarcar
ou cancelar. Remarcação pela equipe exige nova confirmação (migration 0142). Recuperação de conta
pela ficha envia o link só ao e-mail de login. Modelo opcional a criar na Meta:
`confirme_presenca_link` (hoje o pedido de confirmação com botão usa `lembrete_atendimento_link`).

## Mensagens de atendimento sem aceite prévio (2026-12-10)

Por decisão do dono do produto, avisos do próprio atendimento (marcação, remarcação, cancelamento,
confirmação e lembrete) vão para toda cliente cadastrada com celular. Divulgação, aniversário,
voucher e retorno continuam exigindo aceite. Riscos: a Meta exige opt-in e pedido de parada, e
reclamações afetam o número compartilhado; hoje não há opção por cliente para parar lembretes.

## Segundo chip para as clientes (2026-12-22)

A verificação da empresa na Meta depende de trocar o telefone no CNPJ (30 a 45 dias). Por decisão
do dono do produto, um segundo chip, não oficial (Zapster), assume **todas** as mensagens às
clientes quando o secret `WHATSAPP_CLIENT_CHIP` (`{"token","instanceId","hook"}`) existir. Sem
ele, nada muda.

- Vale para todos os espaços ligados no painel. O número oficial e os números próprios de espaços
  deixam de falar com clientes; respostas enviadas ao número oficial são ignoradas.
- Avisos à dona, suporte, agenda e artes continuam no número de suporte.
- Mensagens em texto livre, sem modelos. Listas viram opções numeradas.
- Webhook: `https://luminix-api.fly.dev/webhooks/zapster/<hook>`, eventos `message.received` e
  `message.sent`.
- Ligar: `../utilidades/zapster/chip-clientes.ps1`. Voltar ao oficial:
  `fly secrets unset WHATSAPP_CLIENT_CHIP -a luminix-api`.
- Riscos: o WhatsApp pode banir o número sem aviso e todos os espaços param juntos; não há intervalo
  forçado entre envios. O e-mail ainda cita o número oficial (`agendaWhatsapp` em
  `shared/integrations/email/layout.ts`): trocar quando o número novo existir.
