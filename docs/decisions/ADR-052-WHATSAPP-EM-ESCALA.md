# ADR-052 — WhatsApp em escala (fila de envio, configuração no banco e API oficial)

- Data: 2026-12-08
- Estado: proposto (primeira entrega planejada; não implementado)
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

## Fora da primeira entrega (fase 2)

- Número próprio de cada espaço, conectado pelo cadastro incorporado da Meta, com limite e
  qualidade separados.
- Campanhas de marketing pelo WhatsApp, com custo repassado ao espaço.
- Conversa assistida (escolher serviço e horário dentro do WhatsApp).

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
5. Desligar a varredura antiga e o cron do GitHub. Os secrets de espaço deixam de ser lidos.
