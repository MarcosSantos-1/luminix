# ADR-046 — Atendimento a domicílio e assinatura do Luminix no Financeiro

Estado: implementado (2026-12-04). Migrations 0094 e 0095.

## Domicílio

- O espaço liga a opção, escolhe os dias da semana e uma taxa fixa (pode ser zero) em Serviços;
  cada serviço marca se também é feito em casa.
- A cliente escolhe "No espaço" ou "Na minha casa" e informa o endereço. O servidor confere
  opção, serviço e dia; a taxa entra no valor antes de sinal ou pagamento. Em "sob consulta" a
  taxa fica registrada à parte.
- O endereço fica no atendimento e, no painel, segue a mesma permissão do telefone.
- Fora do escopo: tempo de deslocamento na agenda, área de cobertura, agendamento em casa feito
  pela equipe e pacotes em casa.
- 0096: todo pedido em casa entra como `scheduled` ("Aguardando aprovação" no painel, com
  Aprovar/Recusar na ficha), mesmo em serviço de confirmação imediata. Em equipe com mais de uma
  pessoa que atende, só quem tem `professionals.home_visits` (Equipe → "Também atende em
  domicílio") recebe pedidos em casa; com uma pessoa só, vale a configuração do espaço.
- A mesma configuração aparece em Serviços e, compacta, em Configurações → Rotina (mesma rota).
- 0097: push para a cliente quando o espaço aprova; cancelamento pelo painel tem origem `clinic`
  e o motivo aparece para a cliente.
- 0098: a cliente busca o endereço (API `/client/address-search`: Places API (New) se ativa no
  Google Cloud, senão Geocoding) e escolhe na lista; o ponto fica em `home_lat/home_lng`. O
  painel mostra mapa embutido (sem chave), rota e distância em linha reta até o endereço
  principal do espaço (`GET .../appointments/:id/home`, geocodificado no servidor com cache).
  A página pública só oferece "Na minha casa" para serviços que alguém que vai até a cliente
  faz (`home_service_ids`); sem ninguém, o painel mostra um aviso. O onboarding marca serviços
  (Detalhes) e pessoas (Equipe) e `apply_onboarding_home` grava ao concluir.
- Distância é em linha reta, não por ruas (Distance Matrix teria custo por consulta).
- 0099: pedido em casa não abre sinal nem pagamento pelo app (paga no dia, depois de aprovado;
  gatilho `home_visit_without_holds` garante). Pagar pelo app depois da aprovação fica pendente:
  o fluxo atual cancela o atendimento quando o pagamento expira. Mudança de horário pelo espaço
  em domicílio é sugestão (`proposed_starts_at`): a cliente aceita (novo horário, aprovado) ou
  recusa (fica como estava). Remarcação pela própria cliente volta a `scheduled`. Domicílio em
  azul na agenda e no dia.
- `public_clinic_projection` virou um complemento sobre `public_clinic_projection_base`: uma
  mudança futura na projeção deve alterar a base.

## Assinatura no Financeiro

Cada espaço tem uma conta fixa de sistema ("Assinatura Luminix"), que recebe baixa como as outras,
mas não pode ser editada nem arquivada. Mensal: R$ 99,90; anual: R$ 75,00 por mês. A baixa é
manual: o pagamento da assinatura não lança a saída sozinho.
