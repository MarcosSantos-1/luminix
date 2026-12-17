# ADR-037 — Sinal por Pix do espaço e regras aplicadas

Status: Accepted (migration 0063, rotas `/client/*` e `/clinics/:id/appointments/:id/deposit/confirm`,
Configurações → Regras e combinados, área da cliente no site).

Data: 2026-11-23

Substitui em parte: ADR-019 e ADR-020 quanto à cobrança. Continua valendo que o sinal é
configurado por serviço (`deposit_scope = 'selected'` + `services.deposit_required`), que a
retenção nunca passa do sinal e os três destinos da ADR-020.

## Contexto

O sinal era só configuração: nada era cobrado, e a tela de Regras prometia um sistema que não
existia. A cobrança dependia do Stripe (ADR-016), que exige cadastro, tem taxa e ainda não está
ativo para a maioria dos espaços. Na prática, salões e studios já pedem sinal por Pix pelo
WhatsApp, à mão.

## Decisão

O Luminix organiza o sinal sem tocar no dinheiro: **a cliente paga no Pix do próprio espaço e a
equipe confirma**.

1. **Configuração:** em Regras e combinados, o espaço informa a política de sinal, os serviços,
   a chave Pix e um nome opcional. Sem chave Pix, o sinal depende do pagamento pelo app.
2. **Reserva:** a cliente confirma que aceita pagar o sinal antes de reservar pelo app. A reserva
   manual entra como `scheduled`, com `deposit_status = 'awaiting'`, valor congelado e prazo de até
   uma hora, limitado ao início do atendimento.
3. **Pagamento:** após agendar, o app abre a confirmação com a chave Pix e o código com valor.
   “Já paguei” muda o estado para `reported` e mantém o mesmo prazo.
4. **Confirmação:** a equipe confere o extrato e confirma com permissão `agenda:manage`.
   A operação é idempotente e gera uma entrada Pix. A migration 0109 bloqueia confirmação
   após o prazo e as ações de status, cancelamento manual e remarcação enquanto o sinal está
   pendente. Se o prazo passar e houver um pagamento, a equipe pode criar outro agendamento.
5. **Expiração:** o banco cancela os estados `awaiting` e `reported` com origem `deposit_expired`.
   A API varre reservas vencidas a cada minuto enquanto o Fly está ativo e também expira antes das
   leituras e escritas relevantes. Com a máquina parada, a primeira consulta de agenda ou
   disponibilidade aplica a expiração antes de devolver horários. O prazo já bloqueia confirmações.
6. **Apps antigos:** uma reserva manual com sinal sem `deposit: 'pix'` recebe 409. O site e o
   app Expo declaram suporte ao Pix.

### Regras aplicadas (TD-009)

- Antecedência e janela já valiam nos horários livres.
- Cancelar segue o prazo do serviço, depois o prazo dos especiais (`manual_release`), depois o do
  espaço (`client_change_deadline_minutes`).
- Remarcar sem prazo próprio segue esse mesmo prazo de cancelamento.
- Uma reserva aguardando sinal pode ser desistida a qualquer momento (nada foi pago).

### Tela

Regras e combinados deixa de embutir as etapas do onboarding. Cada regra é uma linha curta com
os valores em chips; o sinal tem cartão próprio, com a lista de serviços e o valor do sinal ao
lado de cada um; "Se a cliente desistir" só aparece com sinal ligado; um resumo "Como a cliente
vê" acompanha as mudanças.

### Onboarding, Stripe e onde confirmar (2026-11-23)

- **Onboarding (Pagamentos):** ao escolher sinal sem recebimento pelo app, abre a explicação
  (`DepositPixExplainer`) e aparecem a chave Pix (tipo reconhecido e máscara ao digitar), o nome
  e o prazo. A chave é obrigatória para seguir. A API valida e normaliza a chave no rascunho e a
  migration 0064 (`persist_completed_pix`) copia para `booking_policies` ao concluir.
- **Configurações:** a mesma explicação abre ao ligar o sinal e no botão “Como funciona?”.
- **Com recebimento pelo app (Stripe):** a tela não pede chave Pix nem mostra a explicação.
  **Pendente:** a cobrança do sinal pelo Stripe ainda não existe (TD-009). Sem chave Pix, o
  servidor não exige sinal, então nesse caso as reservas seguem sem sinal até a cobrança online.
- **Onde confirmar:** a página Início mostra o aviso “Sinais para conferir” sempre que houver
  sinal pendente (os informados pela cliente primeiro), com a lista e “Confirmar recebido”. O
  atendimento na agenda também mostra “Aguardando sinal” / “Sinal informado”.
- Serviços especiais (aparelho alugado) agendados pela cliente nos dias do aparelho seguem o
  mesmo fluxo quando marcados com sinal.

## Alternativas consideradas

- **Esperar o Stripe:** deixaria o recurso parado e cobraria taxa de quem já recebe por Pix.
- **QR Code dinâmico com conciliação automática:** exige PSP/banco com API e credenciais por
  espaço. Fica como evolução (o Stripe também resolve).
- **Job externo:** permitiria persistir o cancelamento enquanto o Fly está parado. A varredura
  no processo e a expiração nas leituras mantêm a política de suspensão do ambiente atual.

## Consequências e riscos

- A conferência é manual: um "Confirmar" por engano registra um pagamento que não existe. O
  lançamento pode ser estornado no Financeiro.
- Devolução e "ficar com o sinal" continuam manuais, combinadas entre espaço e cliente. O Luminix
  registra a regra escolhida e a mostra antes da confirmação.
- A chave Pix do espaço aparece para clientes vinculadas que agendam serviços com sinal.
- Avisos automáticos (sinal confirmado, horário liberado) ainda não são enviados; a cliente vê o
  estado na área dela.

## Quando revisar

Ao ativar pagamento pelo Stripe, notificações por e-mail/WhatsApp ou um job de tarefas agendadas.

## Revisão 2026-12-08 — sem prazo e conferência pelo WhatsApp (migration 0118)

O sinal por Pix manual não vence: o horário fica reservado até o espaço confirmar ou cancelar (pelo
painel ou pelo WhatsApp). Substitui os itens 2 a 5 acima quanto ao prazo. `deposit_due_at` passa a
ser o início do atendimento. Cancelar com sinal pendente é permitido. Risco aceito: uma reserva
nunca paga ocupa o horário até alguém cancelar. O prazo do pagamento pela Stripe não mudou.

## Devolução, "não localizei" e cadastro (2026-12-09, migration 0135)

- **Devolução:** ao cancelar ou marcar falta com sinal Pix confirmado, o banco grava quanto a regra
  manda devolver (`deposit_return_cents`; cancelamento pelo espaço devolve tudo). O painel mostra
  "Sinais para devolver" e o atendimento; "Já devolvi" lança a saída no Financeiro. A cliente vê no
  site, antes de cancelar, quanto o espaço devolve. O app Expo ainda não mostra.
- **"Não localizei":** nunca cancela. O sinal volta a aguardar, a reserva continua e pode ser
  confirmada depois. No WhatsApp, liberar o horário exige responder `CANCELAR <código>`.
- **Cadastro:** Pagamentos virou cinco sub-etapas (onde receber, conta, pacotes, sinal, faltas) e o
  sinal próprio de um serviço (percentual ou valor fixo) é gravado na conclusão. As taxas e prazos
  citados na tela são os públicos da Stripe Brasil em 2026-12-09 (`stripeFees` em
  `payments-step.tsx`); revisar quando mudarem.
- **Site:** o formato Links nasce com os contatos preenchidos, sem galeria; o último passo oferece
  enviar o link pelo número de suporte (`POST .../whatsapp/site-link`, sujeito à lista do piloto).

## Aviso ao gestor no cancelamento e estorno que falha (2026-12-17, migration 0179)

- **Cancelamento pela cliente:** o push do gestor passa a dizer o que fazer com o dinheiro já pago.
  Sinal por Pix: "Devolva o sinal de R$ X por Pix (fora do app)", "Devolva R$ X; R$ Y ficam com o
  espaço" ou "fica com o espaço: nada a devolver", conforme prazo e retenção. Pago no app (Stripe):
  informa se volta tudo, parte ou nada pelo estorno automático. Sem sinal pago, a mensagem não muda.
- **Estorno que a Stripe não concluiu:** `finish_refund` envia push (categoria `deposits`) e o
  Início mostra "Estorno não concluído" até a equipe usar "Tentar de novo" no atendimento.
- Testes: `cancel-deposit.test.ts` (dentro do prazo, fora com 50% e 100% de retenção, sem retenção,
  sinal não pago, cancelamento online fechado) e o cenário de cancelamento da cliente em
  `online-payments.test.ts`. A Stripe é simulada; o estorno real depende da conta conectada.

## Alerta ao cancelar, Pix não conferido e espelho do prazo (2026-12-17, migration 0180)

- **Área da cliente (site):** ao cancelar depois do prazo, quando a regra do espaço fica com o sinal,
  o diálogo vira um alerta ("Atenção: você vai perder o sinal"), com o valor no botão
  ("Cancelar e perder R$ X"). Quando o espaço vai devolver, a cliente lê que o espaço estornará por
  Pix e que, em caso de dúvidas, deve falar com o espaço. O app Expo recebe o mesmo texto, sem o
  destaque vermelho. A prévia (`GET .../cancel`) passa a devolver `pixState` (`confirmed`,
  `reported`, `awaiting`); sinal ainda não pago não é perda.
- **Pix informado e não conferido:** cancelar nesse estado não cria devolução registrada (o dinheiro
  ainda não foi conferido); o push do gestor traz a instrução completa (conferir o extrato e devolver
  ou ficar, pela regra).
- **Cancelamento pelo espaço:** o push da cliente diz que o espaço vai devolver o sinal por Pix (ou
  que o app estorna), com o convite a falar com a clínica.
- **Prazo em três lugares:** "Cancelar até / Remarcar até / Serviços especiais"
  (`cancel-rules.tsx`) aparece em Regras e combinados, em Configurações → Sinal e em Recebimentos →
  Faltas e devoluções. Todos gravam as mesmas regras (`booking-rules`).

## Diálogos na área da cliente e prazo de cancelamento visível (2026-12-17)

- Avisos que pedem atenção deixam de ser cartões dentro da página e viram **diálogo sobre a tela**
  (`AppDialog`, `components/client-app/dialog.tsx`): cancelar um horário e "Antes de confirmar" o
  agendamento. Os cartões coloridos (`ca-flag-note`) restantes ficam como texto simples.
- **Cancelar:** o diálogo mostra o prazo exato do serviço ("Até quinta-feira, 17/12, às 09:00 (8
  horas antes do horário)" ou "Venceu em…"), o que acontece com o valor pago e, quando o espaço fica
  com o sinal, o alerta vermelho com o valor no botão. A prévia (`GET .../cancel`) devolve
  `deadlineAt` e `noticeMinutes`.
- **Agendar:** antes de enviar, o diálogo resume horário, sinal ou pagamento, prazo para cancelar sem
  custo (`cancelNoticeMinutes` na disponibilidade, regra do serviço) e o que acontece depois dele.
- O app Expo ainda usa o texto anterior, sem o diálogo.
