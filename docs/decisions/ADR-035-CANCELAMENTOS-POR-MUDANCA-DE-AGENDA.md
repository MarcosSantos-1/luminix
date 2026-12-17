# ADR-035 — Cancelamentos por mudança de agenda e dia exclusivo de locação

Status: Accepted

Data: 2026-11-22

Substitui em parte: ADR-031 ("fechar um período não cancela atendimentos já marcados").

## Contexto

Reduzir o horário de um dia, fechar um dia ou um período, ou reservar o dia de uma locação
deixava atendimentos marcados "órfãos" na agenda: a cliente não era avisada e a gestora só via
uma contagem. O legado (Charme & Bela) resolvia com prévia dos afetados + confirmação + aviso.

## Decisão

- **Antes/depois na mesma transação.** `luminix.schedule_fitting_appointments(clinic)` (migration 0057) devolve os atendimentos futuros abertos que a agenda da cliente ainda ofereceria: dia do
  espaço, data/semana própria da profissional (mesma regra de `freeSlots`), fechamentos, aparelho
  alugado e dia exclusivo. A rota lê o conjunto, aplica a mudança e compara
  (`schedule-impact.ts`). Afetado = cabia antes e não cabe depois. Atendimentos marcados de
  propósito fora do horário (chave mestra) nunca "cabem" e não são cancelados por mudanças
  posteriores.
- **Confirmação.** Sem `confirmCancellations`, a transação é desfeita e a API responde **409**
  `{ error: 'Schedule impact', total, affected: [{ clientId, name, phone, photoUrl,
appointments[] }] }`. O admin (`useCancellationGuard`) mostra foto, nome, telefone, quantidade e
  horários; "Cancelar horários e avisar" repete o pedido com `confirmCancellations: true`;
  "Voltar sem salvar" mantém tudo como estava.
- **Cancelamento.** `cancel_for_schedule_change` (SECURITY DEFINER) exige a mesma permissão da
  mudança (`schedule:manage`, `vacation:manage`, `professional:manage` ou `service:manage`),
  grava `status = canceled`, `status_note` (motivo), `canceled_at` e
  `cancellation_origin = 'schedule_change'`. Sessão de pacote volta ao saldo (regra existente).
- **Aviso.** E-mail `appointment_canceled_by_space` após o commit para quem tem e-mail (é
  transacional, não depende de opt-in de marketing). Na área da cliente (web e app), o aviso
  "O espaço cancelou seu horário" com o motivo, derivado do próprio atendimento. WhatsApp entra
  quando a API for conectada, no mesmo ponto (`settleScheduleImpact` devolve a lista).
- **Rotas cobertas:** `availability` (rotina e data especial), `schedule-plan`, `closures`
  (criar/editar), `team/:id` (rotina da profissional), aluguel novo exclusivo,
  `catalog/rentals/:id/exclusive` e remoção de aluguel.
- **Dia exclusivo de locação:** `resource_rentals.exclusive`. Nesses dias a cliente só vê
  horários dos serviços ligados ao aparelho (`exclusive_rental_blocks`). A equipe ainda marca
  outro tratamento, com o aviso `exclusive` (chave mestra). A Agenda marca o dia como
  "Reservado · aparelho".

## Disponibilidade diária do aparelho

Cada locação pode liberar o expediente inteiro ou um turno diário de 4, 6, 8 ou 10 horas com início definido pela equipe. A migration 0058 mantém as locações anteriores disponíveis pelo expediente inteiro. A data especial da clínica prevalece sobre a rotina semanal. Pausas e fechamentos interrompem a janela. Para combos, o atendimento inteiro precisa caber na interseção dos horários dos aparelhos necessários.

A opção **Liberar agendamento nesta locação** controla a agenda da equipe e das clientes. Uma locação pausada mantém suas datas e seu lançamento financeiro. Editar o turno ou pausar a locação passa pela mesma prévia de cancelamentos. O lembrete mensal na Home (carrossel de avisos) abre o aparelho específico quando ele está sem horários liberados até o fim do mês.

**Deixar disponível** (no cadastro do aparelho, `resources.promote`) marca o aparelho para a divulgação: banner 2:1 na página das clientes e post para as redes, ainda a gerar em Marketing. Não muda a agenda.

## Revisão 2026-11-22 — dia fechado × horário reduzido (migration 0059)

`schedule_appointment_states` substitui a comparação "cabia/não cabe" por três estados:
`ok`, `overrun` (começa dentro do expediente e ao menos metade cabe) e `out`.

- **Dia fechado** (data especial fechada, fechamento do espaço, férias/afastamento ou folga da
  profissional): todos os atendimentos daquele dia (ou daquela profissional) são listados e
  cancelados ao confirmar, inclusive os marcados de propósito fora do horário.
- **Horário reduzido:** cancela o que deixa de poder acontecer (`out`). Um atendimento que só
  passa a terminar depois do fechamento (`overrun`) continua marcado e aparece no diálogo em
  "Continuam marcados, mas passam do horário". Ex.: tatuagem 15h–19h com fechamento às 17h fica;
  massagem 16h30–18h com fechamento às 17h é cancelada. Só com `overrun`, o diálogo pede
  "Salvar assim mesmo".
- Horários de atendimento: o botão de salvar de cada aba fica no rodapé, ao lado de "Fechar";
  fechar ou trocar de aba com alterações pendentes pede "Descartar e fechar".

## Consequências

- O e-mail sai em melhor esforço (falha registrada em log, sem fila/retry).
- Pendências em [TD-015](../technical-debt/TD-015-CANCELAMENTOS-POR-MUDANCA-DE-AGENDA.md).

## Dia personalizado do espaço e quem o segue (2026-12-17, migration 0182)

Defeito encontrado na Charme & Bela: o espaço personalizou o dia até 21h, mas a profissional
continuava com o turno habitual até 18h e a área da cliente cruzava os dois, mostrando "Sem horário
disponível" depois das 18h (o painel do gestor agenda fora do expediente, por isso não aparecia).

Regra agora, no site (`onSpaceDay`, `client/routes.ts`) e na proteção de agendamentos
(`schedule_appointment_states`): num dia em que o **espaço** tem horário próprio, segue o espaço
quem é a **única pessoa que atende** ou quem tem **o mesmo primeiro início e último fim** do espaço
naquele dia da semana. Para quem segue, as pausas habituais ficam, mas o fim do turno deixa de
limitar o dia (`open_period_ends`); numa única atendente, um dia que o espaço abriu de propósito
também vale. Quem tem **turno próprio** (início ou fim diferentes) continua dentro do dia do
espaço, como antes, e o horário de um **dia da própria profissional** ("Planejar semanas") segue
valendo dentro do espaço. Em espaço com mais de uma pessoa, quem não trabalha naquele dia da semana
não passa a atender só porque o espaço abriu o dia.
Testes: `personalized-day.test.ts` (reproduz o caso; falha com a regra anterior).
